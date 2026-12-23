import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { setClinicianActive } from "@/server/services/staff";

export const PATCH = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return setClinicianActive(user!, params.id, (await body(req, V.clinicianPatch)).active, ip);
});
