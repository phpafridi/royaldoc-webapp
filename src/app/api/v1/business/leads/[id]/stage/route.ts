import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { moveLead } from "@/server/business/sales";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return (async () => { const b = await body(req, V.leadStage); return moveLead(user!, params.id, b.stage, b.lostReason, ip); })();
});
