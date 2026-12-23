import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { saveEmployee } from "@/server/hr/attendance";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveEmployee(user!, { ...(await body(req, V.employee)), id: params.id }, ip);
});
