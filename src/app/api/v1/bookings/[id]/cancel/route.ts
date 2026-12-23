import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { cancelBooking } from "@/server/services/bookings";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => cancelBooking(user!, params.id, (await body(req, V.cancel)).reason, ip));
