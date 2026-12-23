import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { saveHoliday } from "@/server/hr/attendance";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveHoliday(user!, await body(req, V.holiday), ip);
});
