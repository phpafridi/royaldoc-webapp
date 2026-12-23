import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { approveAllOvertime } from "@/server/hr/payroll";

export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return approveAllOvertime(user!, params.id, ip);
});
