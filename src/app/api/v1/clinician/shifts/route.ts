import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { forbidden } from "@/server/errors";
import { listShifts } from "@/server/services/shifts";

/** My shifts for the next 14 days. */
export const GET = route(async ({ user }) => {
  if (user!.role !== "CLINICIAN") throw forbidden();
  const from = new Date(Date.now() - 12 * 3600000);
  return listShifts(from, new Date(from.getTime() + 14 * 86400000), user!.id);
});
