import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { badRequest } from "@/server/errors";
import { availability } from "@/server/services/shifts";

/** ?service=doctor-consultation&date=2026-12-09 → hourly slots with availability (Dubai time). */
export const GET = route(async ({ req }) => {
  const sp = query(req);
  const service = sp.get("service"), date = sp.get("date");
  if (!service || !date) throw badRequest("service and date are required");
  return availability(service, date);
});
