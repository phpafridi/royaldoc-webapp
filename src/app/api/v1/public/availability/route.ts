import { route, query } from "@/server/http";
import { badRequest } from "@/server/errors";
import { availability } from "@/server/services/shifts";

/** Website booking: which hours have a free clinician (only the times — not how many staff are on shift). */
export const GET = route(async ({ req }) => {
  const sp = query(req);
  const service = sp.get("service") ?? "", date = sp.get("date") ?? "";
  if (!/^[a-z0-9-]{1,80}$/.test(service) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest("service and date are required");
  const r = await availability(service, date);
  return { date, times: r.slots.filter((s) => s.available).map((s) => s.startsAt) };
}, { auth: false });
