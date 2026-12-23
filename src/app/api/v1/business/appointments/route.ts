import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { createBooking } from "@/server/services/bookings";

/** Staff books a visit for a patient (phone or walk-in request). The visit and bill belong to the patient's account. */
export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  const a = await body(req, V.appointment);
  const at = new Date(`${a.date}T${a.time}:00+04:00`);
  return createBooking(user!, { patientId: a.patientId, serviceSlug: a.serviceSlug, addressId: a.addressId, scheduledFor: at.toISOString(), symptoms: a.symptoms, payment: a.payWith === "LATER" ? undefined : { method: a.payWith } }, ip);
});
