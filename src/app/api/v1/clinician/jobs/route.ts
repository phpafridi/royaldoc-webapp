import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { forbidden } from "@/server/errors";
import { bookingListInclude } from "@/server/services/bookings";

export const GET = route(async ({ user }) => {
  if (user!.role !== "CLINICIAN") throw forbidden();
  const [active, recent, profile] = await Promise.all([
    db.booking.findMany({ where: { clinicianId: user!.id, status: { in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } }, include: bookingListInclude, orderBy: { assignedAt: "asc" } }),
    db.booking.findMany({ where: { clinicianId: user!.id, status: { in: ["COMPLETED", "CANCELLED"] } }, include: bookingListInclude, orderBy: { completedAt: "desc" }, take: 20 }),
    db.clinicianProfile.findUniqueOrThrow({ where: { userId: user!.id } }),
  ]);
  return { profile, active, recent };
});
