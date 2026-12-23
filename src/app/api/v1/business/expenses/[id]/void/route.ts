import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { voidExpense } from "@/server/business/purchase";

export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return voidExpense(user!, params.id, ip).then(() => ({ ok: true }));
});
