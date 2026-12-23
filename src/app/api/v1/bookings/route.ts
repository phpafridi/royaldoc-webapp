import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import type { BookingStatus, Prisma } from "@/generated/prisma/client.ts";
import { db } from "@/server/db";
import { isStaff } from "@/server/services/access";
import { bookingListInclude, createBooking } from "@/server/services/bookings";

/** Patients: bookings they made or that are for them. Clinicians: their jobs. Staff: all, filterable. */
export const GET = route(async ({ req, user }) => {
  const sp = query(req);
  const status = sp.get("status")?.split(",").filter(Boolean) as BookingStatus[] | undefined;
  const where: Prisma.BookingWhereInput = {};
  if (status?.length) where.status = { in: status };
  if (user!.role === "CLINICIAN") where.clinicianId = user!.id;
  else if (!isStaff(user!)) where.OR = [{ bookedById: user!.id }, { patient: { loginUserId: user!.id } }];
  const q = sp.get("q")?.trim();
  if (q && isStaff(user!)) where.AND = [{ OR: [{ code: { contains: q, mode: "insensitive" } }, { patient: { name: { contains: q, mode: "insensitive" } } }] }];
  return db.booking.findMany({ where, include: bookingListInclude, orderBy: { createdAt: "desc" }, take: Math.min(Number(sp.get("take") ?? 50), 200) });
});

export const POST = route(async ({ req, user, ip }) => createBooking(user!, await body(req, V.createBooking), ip));
