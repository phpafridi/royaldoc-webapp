import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { rateBooking } from "@/server/services/bookings";

export const POST = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await body(req, V.rating);
  return rateBooking(user!, params.id, b.stars, b.comment);
});
