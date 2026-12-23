import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { saveProduct } from "@/server/business/stock";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveProduct(user!, { ...(await body(req, V.product)), id: params.id }, ip);
});
