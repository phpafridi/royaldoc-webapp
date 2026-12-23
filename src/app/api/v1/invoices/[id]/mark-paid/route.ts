import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { markPaid } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN", "FINANCE"]);
  return markPaid(user!, params.id, (await body(req, V.markPaid)).method, ip);
});
