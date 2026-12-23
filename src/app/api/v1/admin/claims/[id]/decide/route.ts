import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { decideClaim } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN", "FINANCE"]);
  return decideClaim(user!, params.id, await body(req, V.claimDecision), ip);
});
