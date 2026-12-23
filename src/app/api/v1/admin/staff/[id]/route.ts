import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { updateStaff } from "@/server/services/staff";

export const PATCH = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return updateStaff(user!, params.id, await body(req, V.staffPatch), ip);
});
