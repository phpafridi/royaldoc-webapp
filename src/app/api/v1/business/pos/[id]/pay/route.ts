import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { payVendor } from "@/server/business/purchase";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return payVendor(user!, params.id, await body(req, V.payment), ip);
});
