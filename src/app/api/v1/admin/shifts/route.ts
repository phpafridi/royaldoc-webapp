import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { OPS, requireRole } from "@/server/auth";
import { addShifts, listShifts } from "@/server/services/shifts";

export const GET = route(async ({ req, user }) => {
  requireRole(user, OPS);
  const sp = query(req);
  const from = sp.get("from") ? new Date(sp.get("from")!) : new Date();
  const to = sp.get("to") ? new Date(sp.get("to")!) : new Date(from.getTime() + 7 * 86400000);
  return listShifts(from, to, sp.get("clinicianId") ?? undefined);
});

export const POST = route(async ({ req, user }) => {
  requireRole(user, OPS);
  return addShifts(user!, await body(req, V.shift));
});
