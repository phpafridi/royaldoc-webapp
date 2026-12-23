import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { changeBookingAddress } from "@/server/services/bookings";

/** { addressId } — move the visit to another saved address (until the clinician is on the way). */
export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => changeBookingAddress(user!, params.id, (await body(req, V.bookingAddress)).addressId, ip));
