import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { createRefund } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN", "FINANCE"]);
  const b = await body(req, V.refund);
  return createRefund(user!, params.id, b.amount, b.reason, ip);
});
