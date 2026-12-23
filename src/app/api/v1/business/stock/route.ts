import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { stockSummary } from "@/server/business/stock";

export const GET = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return stockSummary();
});
