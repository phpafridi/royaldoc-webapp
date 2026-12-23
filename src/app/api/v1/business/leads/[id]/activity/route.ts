import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { logActivity } from "@/server/business/sales";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return logActivity(user!, params.id, await body(req, V.leadActivity), ip);
});
