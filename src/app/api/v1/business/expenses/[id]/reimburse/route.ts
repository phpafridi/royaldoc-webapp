import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { reimburseExpense } from "@/server/business/purchase";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return (async () => { await reimburseExpense(user!, params.id, (await body(req, V.reimburse)).method, ip); return { ok: true }; })();
});
