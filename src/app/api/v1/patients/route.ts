import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { normalizePhone } from "@/server/services/auth";
import { isStaff } from "@/server/services/access";

/** Family members on my account (plus my own record). Staff can search with ?q= */
export const GET = route(async ({ req, user }) => {
  if (isStaff(user!)) {
    const q = query(req).get("q") ?? "";
    return db.patient.findMany({ where: q ? { name: { contains: q, mode: "insensitive" } } : {}, take: 50, orderBy: { createdAt: "desc" } });
  }
  return db.patient.findMany({ where: { OR: [{ accountId: user!.id }, { loginUserId: user!.id }] }, orderBy: { createdAt: "asc" } });
});

export const POST = route(async ({ req, user }) => {
  const b = await body(req, V.patientInput);
  const phone = b.phone ? normalizePhone(b.phone) : undefined;
  // If that person already has a login, link it now so their alarms ring on their own phone.
  const existing = phone ? await db.user.findUnique({ where: { phone } }) : null;
  return db.patient.create({
    data: { ...b, phone, dob: b.dob ? new Date(b.dob) : undefined, accountId: user!.id, loginUserId: existing?.role === "PATIENT" ? existing.id : undefined },
  });
});
