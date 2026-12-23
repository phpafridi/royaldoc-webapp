import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { STAFF, requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { conflict } from "@/server/errors";
import { audit } from "@/server/audit";
import { hashPassword } from "@/server/security";
import { checkAppPassword, checkUsername, normalizePhone, normalizeUsername } from "@/server/services/auth";

export const GET = route(async ({ user }) => {
  requireRole(user, STAFF);
  return db.clinicianProfile.findMany({ include: { user: { select: { id: true, name: true, username: true, phone: true, active: true } } }, orderBy: { user: { name: "asc" } } });
});

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  const b = await body(req, V.createClinician);
  const phone = normalizePhone(b.phone);
  const username = normalizeUsername(b.username);
  checkUsername(username);
  checkAppPassword(b.password, { username, name: b.name });
  if (await db.user.findUnique({ where: { phone } })) throw conflict("A user with this phone already exists");
  if (await db.user.findUnique({ where: { username } })) throw conflict("That username is taken");
  const u = await db.user.create({
    data: { name: b.name, phone, username, passwordHash: await hashPassword(b.password), role: "CLINICIAN", clinician: { create: { type: b.type, licenseNo: b.licenseNo, specialty: b.specialty } } },
    select: { id: true, name: true, username: true, phone: true, role: true, clinician: true },
  });
  await audit(user!.id, "create", "Clinician", u.id, { licenseNo: b.licenseNo }, ip);
  return u;
});
