import { route } from "@/server/http";
import { requireRole } from "@/server/auth";
import { giveAppAccess } from "@/server/business/leadBooking";

/** Switch on app sign-in for a patient who booked by phone / WhatsApp / website (or reset their password). */
export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return giveAppAccess(user!, params.id, ip);
});
