import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";

export const GET = route(async ({ user }) =>
  db.notification.findMany({ where: { userId: user!.id }, orderBy: { createdAt: "desc" }, take: 50 }));

export const POST = route(async ({ user }) => {
  await db.notification.updateMany({ where: { userId: user!.id, readAt: null }, data: { readAt: new Date() } });
  return { ok: true };
});
