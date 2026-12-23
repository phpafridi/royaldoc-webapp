import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { transfer } from "@/server/business/stock";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return transfer(user!, await body(req, V.transfer), ip).then(() => ({ ok: true }));
});
