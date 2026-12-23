import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { STAFF, requireRole } from "@/server/auth";
import { dashboardKpis } from "@/server/services/kpis";

export const GET = route(async ({ user }) => {
  requireRole(user, STAFF);
  return dashboardKpis();
});
