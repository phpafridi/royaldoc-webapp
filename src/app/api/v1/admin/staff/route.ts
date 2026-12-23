import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { createStaff, listStaff } from "@/server/services/staff";

export const GET = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return listStaff();
});

/** Creates the account and returns a one-time temporary password (also emailed). */
export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return createStaff(user!, await body(req, V.staffCreate), ip);
});
