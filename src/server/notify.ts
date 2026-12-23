import { db } from "./db";
import { emit, EV, room } from "./realtime";
import type { Prisma } from "@/generated/prisma/client.ts";
import { S } from "./settings";

/** `ar` is used for recipients whose app is in Arabic. */
type Note = { type: string; title: string; body: string; data?: Prisma.InputJsonValue; ar?: { title: string; body: string } };

/**
 * In-app notification: stored, pushed live over the socket and sent as an Expo push
 * notification to the user's registered devices (when the app is in the background).
 */
export async function notify(userIds: (string | null | undefined)[], n: Note) {
  const ids = [...new Set(userIds.filter((x): x is string => !!x))];
  if (!ids.length) return;
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, locale: true } });
  const arIds = new Set(users.filter((u) => u.locale === "ar" && n.ar).map((u) => u.id));
  const text = (id: string) => (arIds.has(id) ? n.ar! : { title: n.title, body: n.body });
  const rows = await db.$transaction(
    ids.map((userId) => db.notification.create({ data: { userId, type: n.type, ...text(userId), data: n.data } })),
  );
  for (const r of rows) emit(room.user(r.userId), EV.notification, r);
  const en = ids.filter((id) => !arIds.has(id)), ar = ids.filter((id) => arIds.has(id));
  if (en.length) void sendPush(en, n).catch((e) => console.warn("[push] failed", e?.message));
  if (ar.length) void sendPush(ar, { ...n, ...n.ar! }).catch((e) => console.warn("[push] failed", e?.message));
}

async function sendPush(userIds: string[], n: Note) {
  const { pushEnabled, expoToken } = S();
  if (!pushEnabled) return;
  const devices = await db.device.findMany({ where: { userId: { in: userIds } } });
  if (!devices.length) return;
  await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(expoToken ? { authorization: `Bearer ${expoToken}` } : {}),
    },
    body: JSON.stringify(devices.map((d) => ({ to: d.pushToken, title: n.title, body: n.body, data: n.data ?? {}, sound: "default" }))),
  });
}
