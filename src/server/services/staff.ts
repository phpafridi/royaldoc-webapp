import { createHash, randomBytes, randomInt } from "node:crypto";
import type { Role } from "@/generated/prisma/enums.ts";
import type { AuthUser } from "../auth";
import { forgetActive, revokeSessions, signToken, STAFF } from "../auth";
import { assertForgotAllowed, checkCurrentPassword, checkPassword as checkStrength, hashPassword, passwordMatches } from "../security";
import { db } from "../db";
import { S } from "../settings";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "../errors";
import { audit } from "../audit";
import { sendMail } from "../mailer";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

/** Staff passwords: at least 10 characters, letters and numbers, not common, not their name or email. */
export function checkPassword(p: string, who: { email?: string | null; name?: string | null } = {}) {
  checkStrength(p, { ...who, min: 10 });
}

/** Readable one-time password, e.g. "Gold-Ruby-4821". */
function tempPassword() {
  const words = ["Royal", "Gold", "Ruby", "Cedar", "Pearl", "Falcon", "Oasis", "Amber", "Coral", "Dune", "Palm", "Sapphire"];
  return `${words[randomInt(words.length)]}-${words[randomInt(words.length)]}-${randomInt(1000, 10000)}`;
}

const pub = (u: { id: string; name: string; email: string | null; role: Role; active: boolean; lastLoginAt: Date | null; mustChangePassword: boolean; createdAt: Date }) =>
  ({ id: u.id, name: u.name, email: u.email, role: u.role, active: u.active, lastLoginAt: u.lastLoginAt, mustChangePassword: u.mustChangePassword, createdAt: u.createdAt });

export async function listStaff() {
  const rows = await db.user.findMany({ where: { role: { in: STAFF } }, orderBy: [{ active: "desc" }, { name: "asc" }] });
  return rows.map(pub);
}

export async function createStaff(admin: AuthUser, input: { name: string; email: string; role: Role }, ip?: string | null) {
  if (!STAFF.includes(input.role)) throw badRequest("Role must be ADMIN, DISPATCHER, FINANCE or LAB");
  const email = input.email.trim().toLowerCase();
  if (await db.user.findUnique({ where: { email } })) throw conflict("A user with this email already exists");
  const password = tempPassword();
  const u = await db.user.create({ data: { name: input.name.trim(), email, role: input.role, passwordHash: await hashPassword(password), mustChangePassword: true } });
  await audit(admin.id, "create", "Staff", u.id, { role: input.role }, ip);
  await sendMail({
    to: email,
    subject: "Your Royal Doctor management account",
    text: `Hello ${u.name},\n\nAn account was created for you on the Royal Doctor management app.\n\nSign in: ${S().appUrl}/admin/login\nEmail: ${email}\nTemporary password: ${password}\n\nYou will be asked to choose your own password when you sign in.`,
  });
  return { user: pub(u), temporaryPassword: password };
}

export async function updateStaff(admin: AuthUser, id: string, input: { name?: string; role?: Role; active?: boolean }, ip?: string | null) {
  const u = await db.user.findUnique({ where: { id } });
  if (!u || !STAFF.includes(u.role)) throw notFound("Staff member");
  if (id === admin.id && (input.active === false || (input.role && input.role !== "ADMIN"))) throw forbidden("You cannot deactivate or demote yourself");
  if (input.role && !STAFF.includes(input.role)) throw badRequest("Invalid role");
  if ((input.active === false || (input.role && input.role !== "ADMIN")) && u.role === "ADMIN") {
    const admins = await db.user.count({ where: { role: "ADMIN", active: true, id: { not: id } } });
    if (!admins) throw conflict("Keep at least one active admin");
  }
  const row = await db.user.update({ where: { id }, data: input });
  forgetActive(id);
  await audit(admin.id, "update", "Staff", id, input, ip);
  return pub(row);
}

export async function adminResetPassword(admin: AuthUser, id: string, ip?: string | null) {
  const u = await db.user.findUnique({ where: { id } });
  if (!u || !STAFF.includes(u.role) || !u.email) throw notFound("Staff member");
  const password = tempPassword();
  await db.user.update({ where: { id }, data: { passwordHash: await hashPassword(password), mustChangePassword: true } });
  await revokeSessions(id);
  await audit(admin.id, "reset_password", "Staff", id, {}, ip);
  await sendMail({ to: u.email, subject: "Your Royal Doctor password was reset", text: `Hello ${u.name},\n\nAn administrator reset your password.\nTemporary password: ${password}\nSign in at ${S().appUrl}/admin/login — you'll choose a new one straight away.` });
  return { temporaryPassword: password };
}

/** "Forgot password": always answers the same way, so it can't be used to find out who has an account. */
export async function requestReset(email: string, ip?: string | null) {
  await assertForgotAllowed(ip ?? null);
  const u = await db.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (u && u.active && STAFF.includes(u.role)) {
    const recent = await db.passwordReset.count({ where: { userId: u.id, createdAt: { gt: new Date(Date.now() - 15 * 60000) } } });
    if (recent < 3) {
      const token = randomBytes(32).toString("base64url");
      await db.passwordReset.create({ data: { userId: u.id, tokenHash: sha(token), expiresAt: new Date(Date.now() + 30 * 60000) } });
      await sendMail({ to: u.email!, subject: "Reset your Royal Doctor password", text: `Hello ${u.name},\n\nReset your password with this link (valid for 30 minutes):\n${S().appUrl}/admin/reset?token=${token}\n\nIf you didn't ask for this, you can ignore this email.` });
      await audit(u.id, "reset_requested", "User", u.id, {}, ip);
    }
  }
  return { ok: true };
}

export async function resetWithToken(token: string, password: string, ip?: string | null) {
  const r = await db.passwordReset.findUnique({ where: { tokenHash: sha(token) }, include: { user: { select: { email: true, name: true } } } });
  if (!r || r.usedAt || r.expiresAt < new Date()) throw unauthorized("This reset link has expired. Ask for a new one.");
  checkPassword(password, r.user);
  await db.$transaction([
    db.user.update({ where: { id: r.userId }, data: { passwordHash: await hashPassword(password), mustChangePassword: false } }),
    db.passwordReset.update({ where: { id: r.id }, data: { usedAt: new Date() } }),
    // other reset links for this account stop working too
    db.passwordReset.updateMany({ where: { userId: r.userId, usedAt: null }, data: { usedAt: new Date() } }),
  ]);
  await revokeSessions(r.userId);
  await audit(r.userId, "password_reset", "User", r.userId, {}, ip);
  return { ok: true };
}

/** Changes the password and signs out every other device; returns a fresh token for this one. */
export async function changePassword(u: AuthUser, current: string, next: string, ip?: string | null) {
  const row = await db.user.findUnique({ where: { id: u.id } });
  if (!row || !(await checkCurrentPassword("staff", row.email ?? row.id, current, row.passwordHash, ip ?? null))) throw unauthorized("Current password is not right");
  if (current === next) throw badRequest("Choose a different password");
  checkPassword(next, row);
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(next), mustChangePassword: false } });
  const tokenVersion = await revokeSessions(u.id);
  await audit(u.id, "password_change", "User", u.id, {}, ip);
  return { ok: true, token: await signToken({ ...u, tokenVersion }, "12h") };
}

export async function setClinicianActive(admin: AuthUser, id: string, active: boolean, ip?: string | null) {
  const c = await db.clinicianProfile.findUnique({ where: { userId: id } });
  if (!c) throw notFound("Clinician");
  if (!active) {
    const busy = await db.booking.count({ where: { clinicianId: id, status: { in: ["ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } } });
    if (busy) throw conflict("This clinician has a visit in progress");
    await db.clinicianProfile.update({ where: { userId: id }, data: { onDuty: false } });
  }
  await db.user.update({ where: { id }, data: { active } });
  forgetActive(id);
  await audit(admin.id, active ? "activate" : "deactivate", "Clinician", id, {}, ip);
  return { ok: true };
}
