import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { reverseManual } from "@/server/business/accounting";

export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return reverseManual(user!, params.id, ip).then(() => ({ ok: true }));
});
