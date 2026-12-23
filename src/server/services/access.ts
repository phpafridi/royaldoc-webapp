import type { AuthUser } from "../auth";
import { STAFF } from "../auth";
import { db } from "../db";
import { forbidden, notFound } from "../errors";

export const isStaff = (u: AuthUser) => STAFF.includes(u.role);

/** Patients this user may act for: those on their account, plus their own linked record. */
export async function patientIdsFor(u: AuthUser): Promise<string[]> {
  const rows = await db.patient.findMany({
    where: { OR: [{ accountId: u.id }, { loginUserId: u.id }] },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function assertPatientAccess(u: AuthUser, patientId: string) {
  const p = await db.patient.findUnique({ where: { id: patientId } });
  if (!p) throw notFound("Patient");
  if (isStaff(u)) return p;
  if (p.accountId === u.id || p.loginUserId === u.id) return p;
  if (u.role === "CLINICIAN") {
    const seen = await db.booking.count({ where: { patientId, clinicianId: u.id } });
    if (seen) return p;
  }
  throw forbidden();
}

/** Who may see a booking: staff, the person who booked, the patient's own login, the assigned clinician. */
export async function assertBookingAccess(u: AuthUser, bookingId: string) {
  const b = await db.booking.findUnique({
    where: { id: bookingId },
    include: { patient: { select: { loginUserId: true, accountId: true } } },
  });
  if (!b) throw notFound("Booking");
  if (isStaff(u)) return b;
  if (b.bookedById === u.id || b.patient.loginUserId === u.id || b.patient.accountId === u.id) return b;
  if (u.role === "CLINICIAN" && b.clinicianId === u.id) return b;
  throw forbidden();
}

export function assertClinicianOf(u: AuthUser, b: { clinicianId: string | null }) {
  if (u.role !== "CLINICIAN" || b.clinicianId !== u.id) throw forbidden("Only the assigned clinician can do this");
}
