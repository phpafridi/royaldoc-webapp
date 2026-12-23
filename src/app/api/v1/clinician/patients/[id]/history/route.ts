import { route } from "@/server/http";
import { db } from "@/server/db";
import { forbidden } from "@/server/errors";
import { assertPatientAccess } from "@/server/services/access";
import { audit } from "@/server/audit";

/**
 * A patient's history for a clinician who has treated them (continuity of care): past visits with
 * vitals, diagnosis and notes, prescriptions and lab results. Every opening is recorded in the audit log.
 */
export const GET = route<{ id: string }>(async ({ params, user, ip }) => {
  if (user!.role !== "CLINICIAN") throw forbidden();
  const patient = await assertPatientAccess(user!, params.id); // only patients this clinician has seen
  const visits = await db.booking.findMany({
    where: { patientId: params.id, status: "COMPLETED" },
    orderBy: { completedAt: "desc" },
    take: 50,
    include: {
      service: { select: { name: true, nameAr: true } },
      clinician: { select: { userId: true, type: true, user: { select: { name: true } } } },
      visitNote: true,
      prescriptions: { include: { items: true }, orderBy: { issuedAt: "asc" } },
      labOrders: { include: { items: { include: { test: { select: { code: true, name: true } }, results: { orderBy: { sortOrder: "asc" } } } } } },
    },
  });
  await audit(user!.id, "view_history", "Patient", params.id, { visits: visits.length }, ip);
  return {
    patient: { id: patient.id, name: patient.name, dob: patient.dob, gender: patient.gender, conditions: patient.conditions, allergies: patient.allergies },
    visits: visits.map((v) => ({ ...v, mine: v.clinician?.userId === user!.id })),
  };
});
