import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { savePo } from "@/server/business/purchase";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return savePo(user!, { ...(await body(req, V.po)), id: params.id }, ip);
});
