import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { assertPatientAccess } from "@/server/services/access";

type P = { id: string };
export const GET = route<P>(async ({ params, user }) => assertPatientAccess(user!, params.id));

export const PATCH = route<P>(async ({ req, params, user }) => {
  const p = await assertPatientAccess(user!, params.id);
  if (p.accountId !== user!.id && p.loginUserId !== user!.id) throw new (await import("@/server/errors")).ApiError(403, "forbidden", "Only the account holder can edit this");
  const b = await body(req, V.patientInput.partial());
  return db.patient.update({ where: { id: params.id }, data: { ...b, dob: b.dob ? new Date(b.dob) : undefined } });
});
