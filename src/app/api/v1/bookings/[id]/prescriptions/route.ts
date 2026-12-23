import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { notFound } from "@/server/errors";
import { issuePrescription } from "@/server/services/prescriptions";

/** Prescription with dose, exact times and duration for each medicine. */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  const b = await db.booking.findUnique({ where: { id: params.id } });
  if (!b) throw notFound("Booking");
  const input = await body(req, V.prescription);
  return issuePrescription(user!, { ...input, patientId: b.patientId, bookingId: b.id }, ip);
});
