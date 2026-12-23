import { route } from "@/server/http";
import { hashPassword } from "@/server/security";
import { revokeSessions } from "@/server/auth";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { badRequest, notFound } from "@/server/errors";
import { audit } from "@/server/audit";
import { tempAppPassword } from "@/server/services/auth";

/**
 * Admin sets a temporary password for an app user who forgot theirs (there is no SMS/email recovery yet).
 * The password is returned once so the admin can give it to the person; they can change it in the app.
 */
export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  const u = await db.user.findUnique({ where: { id: params.id } });
  if (!u || u.deletedAt) throw notFound("Account");
  if (u.role !== "PATIENT" && u.role !== "CLINICIAN") throw badRequest("Staff passwords are reset under Staff accounts");
  const password = tempAppPassword();
  await db.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(password) } });
  await revokeSessions(u.id); // signs them out of any phone that still has the old password
  await audit(user!.id, "reset_password", "User", u.id, { username: u.username }, ip);
  return { username: u.username, password };
});
