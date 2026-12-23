import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { calculateRun } from "@/server/hr/payroll";

/** Create or recalculate the month payroll. */
export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return calculateRun(user!, (await body(req, V.run)).month, ip);
});
