import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { assignBooking } from "@/server/services/bookings";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => assignBooking(user!, params.id, (await body(req, V.assign)).clinicianId, ip));
