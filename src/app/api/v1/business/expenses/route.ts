import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { createExpense } from "@/server/business/purchase";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return createExpense(user!, await body(req, V.expense), ip);
});
