import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";

export const POST = route(async ({ req, user }) => {
  const b = await body(req, V.device);
  return db.device.upsert({ where: { pushToken: b.pushToken }, create: { ...b, userId: user!.id }, update: { userId: user!.id, platform: b.platform } });
});

/** Sign-out: stop pushes to this phone for this user. { pushToken } */
export const DELETE = route(async ({ req, user }) => {
  const b = await body(req, V.device.pick({ pushToken: true }));
  const r = await db.device.deleteMany({ where: { pushToken: b.pushToken, userId: user!.id } });
  return { removed: r.count };
});
