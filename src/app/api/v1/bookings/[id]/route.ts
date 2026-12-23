import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { audit } from "@/server/audit";
import { assertBookingAccess, isStaff } from "@/server/services/access";
import { bookingDetail } from "@/server/services/bookings";

export const GET = route<{ id: string }>(async ({ params, user, ip }) => {
  await assertBookingAccess(user!, params.id);
  if (isStaff(user!) || user!.role === "CLINICIAN") await audit(user!.id, "view", "Booking", params.id, undefined, ip);
  return bookingDetail(params.id);
});
