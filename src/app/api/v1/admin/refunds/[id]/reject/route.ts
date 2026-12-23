import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { rejectRefund } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN", "FINANCE"]);
  await rejectRefund(user!, params.id, (await body(req, V.refundReject)).note, ip);
  return { ok: true };
});
