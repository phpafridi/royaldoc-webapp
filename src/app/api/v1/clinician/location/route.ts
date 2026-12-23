import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { recordLocation } from "@/server/services/bookings";

/** Background GPS from the clinician app (phone locked). Attaches to the active EN_ROUTE job automatically. */
export const POST = route(async ({ req, user }) => recordLocation(user!, await body(req, V.location)));
