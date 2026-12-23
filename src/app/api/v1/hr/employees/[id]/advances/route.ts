import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { giveAdvance } from "@/server/hr/advances";

/** Give a salary advance: paid now, recovered from payroll each month. */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return giveAdvance(user!, params.id, await body(req, V.advance), ip);
});
