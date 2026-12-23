import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { recordLocation } from "@/server/services/bookings";

/** REST fallback for GPS updates (the app normally streams over the socket). */
export const POST = route<{ id: string }>(async ({ req, params, user }) => recordLocation(user!, { ...(await body(req, V.location)), bookingId: params.id }));
