import { route } from "@/server/http";
import { db } from "@/server/db";
import { getIo } from "@/server/realtime";

export const GET = route(async () => {
  await db.$queryRaw`SELECT 1`;
  return { ok: true, db: "up", sockets: getIo() ? getIo()!.engine.clientsCount : "not attached", time: new Date() };
}, { auth: false });
