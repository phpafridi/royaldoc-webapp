import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { completeRefund } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN", "FINANCE"]);
  return completeRefund(user!, params.id, ip);
});
