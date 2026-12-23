import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { saveAccount } from "@/server/business/accounting";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveAccount(user!, { ...(await body(req, V.account)), id: params.id }, ip);
});
