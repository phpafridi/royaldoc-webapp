import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { badRequest, unauthorized } from "@/server/errors";
import { audit } from "@/server/audit";
import { revokeSessions, signToken } from "@/server/auth";
import { checkAppPassword } from "@/server/services/auth";
import { checkCurrentPassword, hashPassword } from "@/server/security";

/** Change my app password: { current, next } → signs out other devices and returns a fresh token for this one. */
export const POST = route(async ({ req, user, ip }) => {
  const b = await body(req, V.appPassword);
  const row = await db.user.findUnique({ where: { id: user!.id } });
  if (!row || !(await checkCurrentPassword("app", row.username ?? row.id, b.current, row.passwordHash, ip ?? null))) throw unauthorized("Current password is not right");
  if (b.current === b.next) throw badRequest("Choose a different password");
  checkAppPassword(b.next, row);
  await db.user.update({ where: { id: user!.id }, data: { passwordHash: await hashPassword(b.next) } });
  const tokenVersion = await revokeSessions(user!.id);
  await audit(user!.id, "password_change", "User", user!.id, {}, ip);
  return { ok: true, token: await signToken({ ...user!, tokenVersion }) };
});
