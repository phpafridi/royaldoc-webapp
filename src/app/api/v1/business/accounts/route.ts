import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { saveAccount } from "@/server/business/accounting";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveAccount(user!, await body(req, V.account), ip);
});
