import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { cancelPo } from "@/server/business/purchase";

export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return cancelPo(user!, params.id, ip);
});
