/**
 * Calendar: one view of visits (booked appointments and ASAP visits), clinician shifts and team
 * events (meetings, training, leave, reminders). Events can be downloaded as .ics for phones.
 */
import type { EventKind } from "@/generated/prisma/enums.ts";
import { db } from "../db";
import { badRequest, notFound } from "../errors";
import { audit } from "../audit";
import type { AuthUser } from "../auth";

export type CalItem = { id: string; kind: "visit" | "shift" | "event"; title: string; sub?: string; start: string; end: string; allDay?: boolean; tone: string; href?: string; eventKind?: EventKind; attendees?: { id: string; name: string }[]; location?: string | null; notes?: string | null };

const VISIT_MIN = (min?: number | null) => (min ?? 60) * 60000;

export async function calendarRange(from: Date, to: Date): Promise<CalItem[]> {
  const [visits, shifts, events] = await Promise.all([
    db.booking.findMany({
      where: { status: { not: "CANCELLED" }, OR: [{ scheduledFor: { gte: from, lt: to } }, { scheduledFor: null, createdAt: { gte: from, lt: to } }] },
      include: { patient: { select: { name: true } }, service: { select: { name: true, durationMin: true } }, clinician: { include: { user: { select: { name: true } } } }, address: { select: { area: true } } },
      take: 1000,
    }),
    db.shift.findMany({ where: { startsAt: { lt: to }, endsAt: { gt: from } }, include: { clinician: { include: { user: { select: { name: true } } } } }, take: 1000 }),
    db.calendarEvent.findMany({ where: { startsAt: { lt: to }, endsAt: { gt: from } }, include: { attendees: { include: { user: { select: { id: true, name: true } } } } }, take: 1000 }),
  ]);
  return [
    ...visits.map((b) => {
      const start = b.scheduledFor ?? b.createdAt;
      return {
        id: b.id, kind: "visit" as const, title: `${b.code} · ${b.service.name}`, sub: `${b.patient.name} · ${b.address.area}${b.clinician ? ` · ${b.clinician.user.name}` : " · unassigned"}${b.scheduledFor ? "" : " · ASAP"}`,
        start: start.toISOString(), end: new Date(start.getTime() + VISIT_MIN(b.service.durationMin)).toISOString(),
        tone: b.status === "COMPLETED" ? "gray" : b.clinicianId ? "navy" : "gold", href: `/admin/bookings/${b.id}`,
      };
    }),
    ...shifts.map((s) => ({ id: s.id, kind: "shift" as const, title: `${s.clinician.user.name} on shift`, sub: s.note ?? undefined, start: s.startsAt.toISOString(), end: s.endsAt.toISOString(), tone: "green", href: "/admin/schedule" })),
    ...events.map((e) => ({
      id: e.id, kind: "event" as const, title: e.title, sub: e.attendees.map((a) => a.user.name).join(", ") || undefined, start: e.startsAt.toISOString(), end: e.endsAt.toISOString(), allDay: e.allDay,
      tone: e.kind === "LEAVE" ? "red" : e.kind === "TRAINING" ? "violet" : e.kind === "REMINDER" ? "amber" : "blue", eventKind: e.kind, attendees: e.attendees.map((a) => a.user), location: e.location, notes: e.notes,
    })),
  ].sort((a, z) => a.start.localeCompare(z.start));
}

export async function saveEvent(u: AuthUser, input: { id?: string; title: string; kind: EventKind; date: string; start?: string; end?: string; endDate?: string; allDay: boolean; location?: string; notes?: string; attendeeIds: string[] }, ip?: string | null) {
  const startsAt = new Date(`${input.date}T${input.allDay ? "00:00" : input.start ?? "09:00"}:00+04:00`);
  const endsAt = input.allDay ? new Date(`${input.endDate ?? input.date}T23:59:59+04:00`) : new Date(`${input.endDate ?? input.date}T${input.end ?? "10:00"}:00+04:00`);
  if (endsAt <= startsAt) throw badRequest("The end must be after the start");
  const data = { title: input.title, kind: input.kind, startsAt, endsAt, allDay: input.allDay, location: input.location, notes: input.notes };
  const row = await db.$transaction(async (tx) => {
    const e = input.id ? await tx.calendarEvent.update({ where: { id: input.id }, data }) : await tx.calendarEvent.create({ data: { ...data, createdById: u.id } });
    await tx.calendarAttendee.deleteMany({ where: { eventId: e.id } });
    if (input.attendeeIds.length) await tx.calendarAttendee.createMany({ data: [...new Set(input.attendeeIds)].map((userId) => ({ eventId: e.id, userId })) });
    return e;
  });
  await audit(u.id, input.id ? "update" : "create", "CalendarEvent", row.id, { title: row.title }, ip);
  return row;
}

export async function deleteEvent(u: AuthUser, id: string, ip?: string | null) {
  const e = await db.calendarEvent.findUnique({ where: { id } });
  if (!e) throw notFound("Event");
  await db.calendarEvent.delete({ where: { id } });
  await audit(u.id, "delete", "CalendarEvent", id, { title: e.title }, ip);
}

const ics = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, "\\n");

/** iCalendar file so the event can be added to a phone or Outlook calendar. */
export async function eventIcs(id: string) {
  const e = await db.calendarEvent.findUnique({ where: { id } });
  if (!e) throw notFound("Event");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Royal Doctor//Command Center//EN", "BEGIN:VEVENT",
    `UID:${e.id}@royaldoctor`, `DTSTAMP:${ics(new Date())}`, `DTSTART:${ics(e.startsAt)}`, `DTEND:${ics(e.endsAt)}`,
    `SUMMARY:${esc(e.title)}`, ...(e.location ? [`LOCATION:${esc(e.location)}`] : []), ...(e.notes ? [`DESCRIPTION:${esc(e.notes)}`] : []),
    "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}
