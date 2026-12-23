import type { AuthUser } from "../auth";
import { db } from "../db";
import { conflict, forbidden, notFound } from "../errors";
import { audit } from "../audit";
import { addEvent, txn } from "./events";
import { publishBooking } from "./bookings";

export type VisitNoteInput = {
  bpSystolic?: number | null;
  bpDiastolic?: number | null;
  pulse?: number | null;
  tempC?: number | null;
  spo2?: number | null;
  respRate?: number | null;
  glucose?: number | null;
  complaint?: string | null;
  examination?: string | null;
  diagnosis?: string | null;
  icd10?: string | null;
  plan?: string | null;
};

/** Clinician records vitals and notes during the visit; management sees them live. */
export async function saveVisitNote(u: AuthUser, bookingId: string, input: VisitNoteInput, ip?: string | null) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { visitNote: true } });
  if (!b) throw notFound("Booking");
  if (u.role !== "CLINICIAN" || b.clinicianId !== u.id) throw forbidden("Only the assigned clinician can write visit notes");
  if (!["ARRIVED", "IN_PROGRESS", "COMPLETED"].includes(b.status)) throw conflict("Notes are written once you have arrived");
  if (b.status === "COMPLETED" && b.completedAt && Date.now() - b.completedAt.getTime() > 24 * 3600000) {
    throw conflict("Notes are locked 24 hours after the visit — add an addendum through the clinic");
  }
  const had = b.visitNote;
  await txn(async (tx) => {
    await tx.visitNote.upsert({ where: { bookingId }, create: { bookingId, ...input }, update: input });
    if (b.status === "ARRIVED") await tx.booking.update({ where: { id: bookingId }, data: { status: "IN_PROGRESS", startedAt: new Date() } });
    const vitalsNow = input.bpSystolic != null || input.tempC != null || input.spo2 != null || input.pulse != null;
    const vitalsBefore = had && (had.bpSystolic != null || had.tempC != null || had.spo2 != null || had.pulse != null);
    if (vitalsNow && !vitalsBefore) {
      const parts = [
        input.bpSystolic != null && input.bpDiastolic != null ? `BP ${input.bpSystolic}/${input.bpDiastolic}` : null,
        input.tempC != null ? `Temp ${input.tempC}°C` : null,
        input.spo2 != null ? `SpO₂ ${input.spo2}%` : null,
        input.pulse != null ? `Pulse ${input.pulse}` : null,
      ].filter(Boolean);
      await addEvent(tx, bookingId, "vitals", `Vitals recorded · ${parts.join(" · ")}`, u.id);
    }
    if (input.diagnosis && input.diagnosis !== had?.diagnosis) await addEvent(tx, bookingId, "diagnosis", `Diagnosis · ${input.diagnosis}`, u.id);
    await audit(u.id, "update", "VisitNote", bookingId, { fields: Object.keys(input) }, ip, tx);
  });
  return publishBooking(bookingId);
}
