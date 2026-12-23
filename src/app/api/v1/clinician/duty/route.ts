import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { recordLocation, setDuty } from "@/server/services/bookings";

/** { onDuty, lat?, lng? } — going on duty records where the clinician is right now. */
export const POST = route(async ({ req, user }) => {
  const b = await body(req, V.duty);
  if (b.onDuty && b.lat != null && b.lng != null) await recordLocation(user!, { lat: b.lat, lng: b.lng });
  return setDuty(user!, b.onDuty);
});
