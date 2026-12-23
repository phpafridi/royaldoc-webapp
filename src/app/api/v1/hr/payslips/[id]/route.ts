import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { editPayslip } from "@/server/hr/payroll";

export const PATCH = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return editPayslip(user!, params.id, await body(req, V.payslip), ip);
});
