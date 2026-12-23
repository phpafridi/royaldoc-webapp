import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { saveEmployee } from "@/server/hr/attendance";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveEmployee(user!, await body(req, V.employee), ip);
});
