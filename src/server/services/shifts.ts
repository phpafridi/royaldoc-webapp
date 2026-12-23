import type { ClinicianType } from "@/generated/prisma/enums.ts";
import type { AuthUser } from "../auth";
import { db } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { audit } from "../audit";
import { CLINIC_TZ_OFFSET_MIN } from "./prescriptions";

const H = 3600000;
/** Local (Dubai) midnight for a YYYY-MM-DD date, as a UTC instant. */
export const localMidnight = (ymd: string) => new Date(new Date(`${ymd}T00:00:00Z`).getTime() - CLINIC_TZ_OFFSET_MIN * 60000);

export async function listShifts(from: Date, to: Date, clinicianId?: string) {
  return db.shift.findMany({
    where: { startsAt: { lt: to }, endsAt: { gt: from }, ...(clinicianId ? { clinicianId } : {}) },
    include: { clinician: { include: { user: { select: { name: true, active: true } } } } },
    orderBy: { startsAt: "asc" },
  });
}

/** Adds a shift (optionally repeated on the following days). Overlaps for the same clinician are refused. */
export async function addShifts(u: AuthUser, input: { clinicianId: string; startsAt: string; endsAt: string; note?: string; repeatDays?: number }) {
  const c = await db.clinicianProfile.findUnique({ where: { userId: input.clinicianId } });
  if (!c) throw notFound("Clinician");
  const s0 = new Date(input.startsAt), e0 = new Date(input.endsAt);
  if (!(e0 > s0)) throw badRequest("The shift must end after it starts");
  if (e0.getTime() - s0.getTime() > 16 * H) throw badRequest("A shift can be at most 16 hours");
  const days = Math.min(Math.max(input.repeatDays ?? 0, 0), 27);
  const created = [];
  for (let d = 0; d <= days; d++) {
    const startsAt = new Date(s0.getTime() + d * 24 * H), endsAt = new Date(e0.getTime() + d * 24 * H);
    const clash = await db.shift.findFirst({ where: { clinicianId: input.clinicianId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
    if (clash) {
      if (d === 0) throw conflict("This overlaps another shift for this clinician");
      continue;
    }
    created.push(await db.shift.create({ data: { clinicianId: input.clinicianId, startsAt, endsAt, note: input.note, createdById: u.id } }));
  }
  await audit(u.id, "create", "Shift", input.clinicianId, { count: created.length });
  return created;
}

export async function removeShift(u: AuthUser, id: string) {
  const s = await db.shift.delete({ where: { id } }).catch(() => null);
  if (!s) throw notFound("Shift");
  await audit(u.id, "delete", "Shift", id, { clinicianId: s.clinicianId });
  return { ok: true };
}

/** Clinicians of a type on shift for the whole window [start, end). */
export async function onShift(type: ClinicianType, start: Date, end: Date) {
  const rows = await db.shift.findMany({
    where: { startsAt: { lte: start }, endsAt: { gte: end }, clinician: { type, user: { active: true } } },
    select: { clinicianId: true },
  });
  return [...new Set(rows.map((r) => r.clinicianId))];
}

/**
 * Bookable hourly slots for a service on a date (Dubai time): a slot is free when more clinicians of
 * the right type are on shift than visits already booked for that hour.
 */
export async function availability(serviceSlug: string, ymd: string) {
  const service = await db.service.findUnique({ where: { slug: serviceSlug } });
  if (!service) throw notFound("Service");
  const day = localMidnight(ymd);
  if (Number.isNaN(day.getTime())) throw badRequest("Date must be YYYY-MM-DD");
  const dur = service.durationMin * 60000;
  const [shifts, booked] = await Promise.all([
    db.shift.findMany({ where: { startsAt: { lt: new Date(day.getTime() + 24 * H) }, endsAt: { gt: day }, clinician: { type: service.clinicianType, user: { active: true } } } }),
    db.booking.findMany({
      where: { scheduledFor: { gte: new Date(day.getTime() - H), lt: new Date(day.getTime() + 25 * H) }, status: { notIn: ["CANCELLED", "COMPLETED"] }, service: { clinicianType: service.clinicianType } },
      select: { scheduledFor: true },
    }),
  ]);
  const now = Date.now();
  const slots = [];
  for (let h = 7; h <= 22; h++) {
    const start = new Date(day.getTime() + h * H);
    const end = new Date(start.getTime() + dur);
    const staff = new Set(shifts.filter((s) => s.startsAt <= start && s.endsAt >= end).map((s) => s.clinicianId)).size;
    const taken = booked.filter((b) => Math.abs(b.scheduledFor!.getTime() - start.getTime()) < H).length;
    slots.push({ startsAt: start.toISOString(), available: start.getTime() > now + H && staff > taken, clinicians: staff, booked: taken });
  }
  return { service: service.slug, date: ymd, slots };
}

/** Used when booking for a later time: refuse if nobody is on shift. */
export async function assertSlotAvailable(serviceSlug: string, when: Date) {
  const ymd = new Date(when.getTime() + CLINIC_TZ_OFFSET_MIN * 60000).toISOString().slice(0, 10);
  const { slots } = await availability(serviceSlug, ymd);
  const slot = slots.find((s) => Math.abs(new Date(s.startsAt).getTime() - when.getTime()) < 30 * 60000);
  if (!slot?.available) throw conflict("No clinician is available at that time — please pick another slot");
}
