import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { OPS, requireRole } from "@/server/auth";
import { removeShift } from "@/server/services/shifts";

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, OPS);
  return removeShift(user!, params.id);
});
