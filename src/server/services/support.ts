import type { AuthUser } from "../auth";
import { db } from "../db";
import { ApiError, badRequest, forbidden, notFound } from "../errors";
import { audit } from "../audit";
import { S } from "../settings";
import { emit, room } from "../realtime";
import { notify } from "../notify";
import { isStaff } from "./access";

/** Patients and clinicians chat with the Royal Doctor team (dispatch / admin answer in /admin/support). */
export const SUPPORT_EV = "support:message";

const threadInclude = { user: { select: { id: true, name: true, phone: true, role: true, chatPausedUntil: true } } };

export async function listThreads(u: AuthUser, status?: "OPEN" | "CLOSED") {
  return db.supportThread.findMany({
    where: { ...(isStaff(u) ? {} : { userId: u.id }), ...(status ? { status } : {}) },
    include: { ...threadInclude, messages: { orderBy: { createdAt: "desc" }, take: 1 } },
    orderBy: { lastMessageAt: "desc" },
    take: 100,
  });
}

async function access(u: AuthUser, id: string) {
  const t = await db.supportThread.findUnique({ where: { id }, include: threadInclude });
  if (!t) throw notFound("Conversation");
  if (!isStaff(u) && t.userId !== u.id) throw forbidden();
  return t;
}

export async function getThread(u: AuthUser, id: string) {
  const t = await access(u, id);
  await db.supportThread.update({ where: { id }, data: isStaff(u) ? { staffUnread: 0 } : { userUnread: 0 } });
  const messages = await db.supportMessage.findMany({ where: { threadId: id }, orderBy: { createdAt: "asc" }, include: { sender: { select: { name: true } } } });
  return { ...t, messages };
}

/** Do-not-disturb: staff paused this person's chat (for some hours, or until turned back on). */
async function assertChatOpen(u: AuthUser) {
  if (isStaff(u)) return;
  const me = await db.user.findUnique({ where: { id: u.id }, select: { chatPausedUntil: true } });
  const until = me?.chatPausedUntil;
  if (until && until > new Date()) {
    const { company } = S();
    const when = until.getFullYear() >= 9999 ? "until our team turns it back on" : `until ${until.toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} (Dubai time)`;
    throw new ApiError(423, "chat_paused", `Chat is paused ${when}. For anything urgent, call ${company.phone}. In an emergency call 998.`);
  }
}

/** Staff: pause a person's chat for N hours, or indefinitely (hours = null), or resume (hours = 0). */
export async function setChatPause(staff: AuthUser, userId: string, input: { hours: number | null; note?: string | null }, ip?: string | null) {
  if (!isStaff(staff)) throw forbidden();
  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target) throw notFound("User");
  if (isStaff({ id: target.id, role: target.role, name: target.name })) throw badRequest("Staff chats can't be paused");
  const until = input.hours === 0 ? null : input.hours == null ? new Date("9999-12-31T00:00:00Z") : new Date(Date.now() + input.hours * 3600000);
  await db.user.update({ where: { id: userId }, data: { chatPausedUntil: until, chatPausedNote: until ? input.note?.trim() || null : null } });
  await audit(staff.id, until ? "chat_pause" : "chat_resume", "User", userId, { hours: input.hours }, ip);
  emit(room.user(userId), "account:updated", { chatPausedUntil: until?.toISOString() ?? null });
  emit(room.ops, "support:thread", { userId });
  return { userId, chatPausedUntil: until ? (until.getFullYear() >= 9999 ? "indefinite" : until.toISOString()) : null };
}

export async function startThread(u: AuthUser, input: { subject: string; body: string; bookingId?: string }) {
  if (isStaff(u)) throw forbidden("Staff reply to existing conversations");
  await assertChatOpen(u);
  const t = await db.supportThread.create({ data: { userId: u.id, subject: input.subject.trim() || "Question", bookingId: input.bookingId, staffUnread: 0 } });
  await postMessage(u, t.id, input.body);
  return getThread(u, t.id);
}

export async function postMessage(u: AuthUser, threadId: string, body: string) {
  const text = body.trim();
  if (!text) throw badRequest("Write a message");
  if (text.length > 2000) throw badRequest("Message is too long");
  const t = await access(u, threadId);
  const fromStaff = isStaff(u);
  if (!fromStaff) await assertChatOpen(u);
  const msg = await db.supportMessage.create({ data: { threadId, senderId: u.id, fromStaff, body: text }, include: { sender: { select: { name: true } } } });
  await db.supportThread.update({
    where: { id: threadId },
    data: { lastMessageAt: msg.createdAt, status: "OPEN", ...(fromStaff ? { userUnread: { increment: 1 } } : { staffUnread: { increment: 1 } }) },
  });
  const payload = { threadId, message: msg, subject: t.subject, user: t.user };
  emit([room.user(t.userId), room.ops], SUPPORT_EV, payload);
  if (fromStaff) await notify([t.userId], { type: "support", title: "Royal Doctor team replied", body: text.slice(0, 140), data: { threadId }, ar: { title: "رد فريق رويال دكتور", body: text.slice(0, 140) } });
  return msg;
}

export async function closeThread(u: AuthUser, threadId: string) {
  await access(u, threadId);
  const t = await db.supportThread.update({ where: { id: threadId }, data: { status: "CLOSED" } });
  emit([room.user(t.userId), room.ops], SUPPORT_EV, { threadId, closed: true });
  return t;
}
