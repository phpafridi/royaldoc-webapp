import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { adjustDay } from "@/server/hr/attendance";

/** HR correction for a day: leave, sick, a forgotten punch. Empty = back to what the machine says. */
export const PUT = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return (await adjustDay(user!, await body(req, V.adjust), ip)) ?? { cleared: true };
});
