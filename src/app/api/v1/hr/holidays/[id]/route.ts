import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { deleteHoliday } from "@/server/hr/attendance";

export const DELETE = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  await deleteHoliday(user!, params.id, ip);
  return { ok: true };
});
