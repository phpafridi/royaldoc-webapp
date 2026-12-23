import { route, query } from "@/server/http";
import { requireRole } from "@/server/auth";
import { searchLedgers } from "@/server/business/ledgers";

/** Accounting search box: suppliers, customers, employees, insurers and accounts with their balance. */
export const GET = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  const q = query(req).get("q")?.trim() ?? "";
  if (q.length < 1) return [];
  return searchLedgers(q.slice(0, 60));
});
