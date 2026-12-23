import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { adjust } from "@/server/business/stock";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return adjust(user!, await body(req, V.adjust), ip).then(() => ({ ok: true }));
});
