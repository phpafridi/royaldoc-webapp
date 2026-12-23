import { consumeOnVisit } from "../business/stock";
import type { DoseStatus } from "@/generated/prisma/enums.ts";
import type { AuthUser } from "../auth";
import { db, type Tx } from "../db";
import { badRequest, forbidden, notFound } from "../errors";
import { emit, EV, room } from "../realtime";
import { audit } from "../audit";
import { notify } from "../notify";
import { addEvent, txn } from "./events";
import { assertPatientAccess, isStaff } from "./access";
import { publishBooking } from "./bookings";

export type RxItemInput = {
  drugName: string;
  strength?: string;
  form?: string;
  dose: string;
  route?: string;
  frequencyLabel: string;
  times: string[]; // "08:00"
  weekdays?: number[]; // 0=Sun…6=Sat; empty = daily
  intervalHours?: number;
  asNeeded?: boolean;
  withFood?: "before" | "after" | "with" | "any";
  durationDays: number;
  startDate?: string; // ISO date; default = today (or tomorrow if every time today has passed)
  instructions?: string;
  productId?: string;
  dispenseQty?: number;
};

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Dubai is UTC+4 with no DST; dose times are local clock times. */
export const CLINIC_TZ_OFFSET_MIN = Number(process.env.CLINIC_TZ_OFFSET_MIN ?? 240);

function localDayStart(d: Date) {
  const local = new Date(d.getTime() + CLINIC_TZ_OFFSET_MIN * 60000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() - CLINIC_TZ_OFFSET_MIN * 60000);
}

/** Every scheduled dose (as UTC instants) of one item — used for progress and dose logging. */
export function doseSchedule(item: { times: string[]; weekdays: number[]; durationDays: number; startDate: Date; asNeeded: boolean }) {
  if (item.asNeeded || !item.times.length) return [];
  const out: Date[] = [];
  const day0 = localDayStart(item.startDate);
  for (let d = 0; d < item.durationDays; d++) {
    const dayStart = new Date(day0.getTime() + d * 86400000);
    const weekday = new Date(dayStart.getTime() + CLINIC_TZ_OFFSET_MIN * 60000).getUTCDay();
    if (item.weekdays.length && !item.weekdays.includes(weekday)) continue;
    for (const t of item.times) {
      const [h, m] = t.split(":").map(Number);
      out.push(new Date(dayStart.getTime() + (h * 60 + m) * 60000));
    }
  }
  return out;
}

function validateItem(i: RxItemInput) {
  if (!i.drugName?.trim()) throw badRequest("Medicine name is required");
  if (!i.asNeeded && !i.times?.length) throw badRequest(`${i.drugName}: add at least one dose time, or mark it as needed`);
  for (const t of i.times ?? []) if (!TIME.test(t)) throw badRequest(`${i.drugName}: "${t}" is not a valid time (use HH:MM)`);
  if (!(i.durationDays >= 1 && i.durationDays <= 365)) throw badRequest(`${i.drugName}: duration must be 1–365 days`);
  for (const w of i.weekdays ?? []) if (!(w >= 0 && w <= 6)) throw badRequest(`${i.drugName}: weekday must be 0–6`);
}

function startFor(i: RxItemInput, now: Date) {
  if (i.startDate) return localDayStart(new Date(i.startDate));
  const today = localDayStart(now);
  const times = [...(i.times ?? [])].sort();
  if (!times.length) return today;
  const [h, m] = times[times.length - 1].split(":").map(Number);
  const lastToday = new Date(today.getTime() + (h * 60 + m) * 60000);
  return lastToday < now ? new Date(today.getTime() + 86400000) : today;
}

export const rxInclude = {
  items: { include: { reminders: true } },
  prescriber: { select: { id: true, name: true } },
  patient: { select: { id: true, name: true, accountId: true, loginUserId: true } },
};

async function nextRxCode(tx: Tx, base: string) {
  const count = await tx.prescription.count({ where: { code: { startsWith: base } } });
  return count ? `${base}-${count + 1}` : base;
}

/** Issued by a clinician — during a visit (bookingId) or after reviewing lab results. */
export async function issuePrescription(
  u: AuthUser,
  input: { patientId: string; bookingId?: string | null; notes?: string; items: RxItemInput[] },
  ip?: string | null,
) {
  if (u.role !== "CLINICIAN") throw forbidden("Only clinicians can prescribe");
  if (!input.items?.length) throw badRequest("Add at least one medicine");
  input.items.forEach(validateItem);
  const patient = await assertPatientAccess(u, input.patientId);
  const fromStock = input.items.filter((i) => i.productId);
  if (fromStock.length && !input.bookingId) throw badRequest("Medicine from our stock can only be given during a visit — choose “Outside pharmacy” instead");
  for (const i of fromStock) if (!i.dispenseQty) throw badRequest(`How many ${i.drugName} are you giving? Enter the quantity handed over.`);
  let base = `RX-${Date.now().toString().slice(-6)}`;
  let visit: { id: string; code: string; clinicianId: string | null; patient: { name: string } } | null = null;
  if (input.bookingId) {
    const b = await db.booking.findUnique({ where: { id: input.bookingId }, include: { patient: { select: { name: true } } } });
    if (!b || b.clinicianId !== u.id || b.patientId !== input.patientId) throw forbidden("Not your visit");
    if (!["ARRIVED", "IN_PROGRESS", "COMPLETED"].includes(b.status)) throw badRequest("Prescriptions are written during or after the visit");
    base = b.code.replace("RD-", "RX-");
    visit = b;
  }
  const now = new Date();
  const rx = await txn(async (tx) => {
    const code = await nextRxCode(tx, base);
    const created = await tx.prescription.create({
      data: {
        code,
        bookingId: input.bookingId ?? null,
        patientId: input.patientId,
        prescriberId: u.id,
        notes: input.notes,
        items: {
          create: input.items.map((i) => ({
            drugName: i.drugName.trim(),
            strength: i.strength,
            form: i.form ?? "tablet",
            dose: i.dose,
            route: i.route ?? "oral",
            frequencyLabel: i.frequencyLabel,
            times: [...(i.times ?? [])].sort(),
            weekdays: i.weekdays ?? [],
            intervalHours: i.intervalHours,
            asNeeded: !!i.asNeeded,
            withFood: i.withFood,
            durationDays: i.durationDays,
            startDate: startFor(i, now),
            instructions: i.instructions,
            productId: i.productId ?? null,
            dispensedQty: i.productId ? i.dispenseQty : null,
          })),
        },
      },
      include: rxInclude,
    });
    // Medicines handed over from our stock: out of her bag (then the store), cost booked — same as supplies used.
    for (const i of fromStock) {
      await consumeOnVisit(tx, { booking: visit!, productId: i.productId!, qty: i.dispenseQty!, byId: u.id, why: `given on ${code}` });
    }
    if (input.bookingId) {
      await addEvent(tx, input.bookingId, "prescription",
        `Prescription ${code} · ${created.items.map((i) => `${i.drugName}${i.strength ? " " + i.strength : ""} (${i.asNeeded ? "as needed" : i.times.join(" · ")}, ${i.durationDays} d)`).join("; ")}`, u.id);
    }
    await audit(u.id, "create", "Prescription", created.id, { items: created.items.length }, ip, tx);
    return created;
  });

  // Existing reminders of the patient's device follow the new prescription automatically.
  await autoEnableReminders(rx.id);
  const payload = { id: rx.id, code: rx.code, patientId: patient.id, bookingId: rx.bookingId };
  emit([room.user(patient.accountId), room.user(patient.loginUserId), room.ops], EV.prescriptionIssued, payload);
  await notify([patient.accountId, patient.loginUserId], {
    type: "prescription",
    title: patient.loginUserId ? "New prescription" : `New prescription for ${patient.name}`,
    body: `${u.name} · ${rx.items.length} medicine${rx.items.length > 1 ? "s" : ""} with dose times`,
    data: { prescriptionId: rx.id },
    ar: { title: patient.loginUserId ? "وصفة طبية جديدة" : `وصفة طبية جديدة لـ ${patient.name}`, body: `${u.name} · ${rx.items.length} دواء مع أوقات الجرعات` },
  });
  if (rx.bookingId) await publishBooking(rx.bookingId);
  return getPrescription(u, rx.id);
}

/** If the patient already uses reminders, new medicines are added to their alarms too. */
async function autoEnableReminders(prescriptionId: string) {
  const rx = await db.prescription.findUniqueOrThrow({ where: { id: prescriptionId }, include: { items: true, patient: true } });
  const deviceUserId = rx.patient.loginUserId ?? rx.patient.accountId;
  const usesReminders = await db.reminder.count({ where: { patientId: rx.patientId, deviceUserId, enabled: true } });
  if (!usesReminders) return;
  for (const item of rx.items.filter((i) => !i.asNeeded)) {
    await db.reminder.upsert({
      where: { itemId_deviceUserId: { itemId: item.id, deviceUserId } },
      create: { itemId: item.id, patientId: rx.patientId, deviceUserId, enabled: true },
      update: { enabled: true },
    });
  }
  emit(room.user(deviceUserId), EV.prescriptionIssued, { id: rx.id, remindersUpdated: true });
}

export async function getPrescription(u: AuthUser, id: string) {
  const rx = await db.prescription.findUnique({ where: { id }, include: { ...rxInclude, items: { include: { reminders: true, doseLogs: true } } } });
  if (!rx) throw notFound("Prescription");
  await assertPatientAccess(u, rx.patientId);
  return {
    ...rx,
    items: rx.items.map((i) => {
      const schedule = doseSchedule(i);
      const taken = i.doseLogs.filter((d) => d.status === "TAKEN").length;
      const endDate = new Date(localDayStart(i.startDate).getTime() + i.durationDays * 86400000);
      // Today's doses (Dubai day) with what was recorded — so anyone with access can tick them off, alarms or not.
      // If nothing is due today (e.g. written late in the evening, starts tomorrow), show the first day that has doses.
      let dayStart = localDayStart(new Date());
      let dayEnd = new Date(dayStart.getTime() + 86400000);
      let todayDay: string | null = null;
      if (!schedule.some((d) => d >= dayStart && d < dayEnd)) {
        const next = schedule.find((d) => d >= dayEnd);
        if (next) { dayStart = localDayStart(next); dayEnd = new Date(dayStart.getTime() + 86400000); todayDay = dayStart.toISOString(); }
      }
      const today = schedule
        .filter((d) => d >= dayStart && d < dayEnd)
        .map((d) => {
          const log = i.doseLogs.find((l) => Math.abs(l.scheduledAt.getTime() - d.getTime()) < 60000);
          return { at: d.toISOString(), status: (log?.status ?? (d.getTime() < Date.now() - 2 * 3600000 ? "MISSED" : "DUE")) as string };
        });
      return { ...i, doseLogs: undefined, endDate, totalDoses: schedule.length || null, takenDoses: taken, reminderOn: i.reminders.some((r) => r.enabled), today, todayDay };
    }),
  };
}

export async function listPrescriptions(u: AuthUser, patientId: string) {
  await assertPatientAccess(u, patientId);
  const rows = await db.prescription.findMany({ where: { patientId }, orderBy: { issuedAt: "desc" }, select: { id: true } });
  return Promise.all(rows.map((r) => getPrescription(u, r.id)));
}

/**
 * Turn reminders on/off. Alarms ring only on the patient's own phone: the caller must be the
 * patient's linked login. For a family member without their own login (e.g. a child), the
 * account holder's phone is used instead.
 */
export async function setReminders(u: AuthUser, prescriptionId: string, items: { itemId: string; enabled: boolean }[], sound = true) {
  const rx = await db.prescription.findUnique({ where: { id: prescriptionId }, include: { patient: true, items: true } });
  if (!rx) throw notFound("Prescription");
  const deviceUserId = rx.patient.loginUserId ?? rx.patient.accountId;
  if (u.id !== deviceUserId) {
    throw forbidden(rx.patient.loginUserId ? `Medicine alarms are set on ${rx.patient.name}'s own phone` : "Only the account holder can set these alarms");
  }
  for (const { itemId, enabled } of items) {
    const item = rx.items.find((i) => i.id === itemId);
    if (!item) throw badRequest("Unknown medicine");
    await db.reminder.upsert({
      where: { itemId_deviceUserId: { itemId, deviceUserId } },
      create: { itemId, patientId: rx.patientId, deviceUserId, enabled, sound },
      update: { enabled, sound },
    });
  }
  await audit(u.id, "reminders", "Prescription", prescriptionId, { items: items.length });
  return myReminderSchedule(u);
}

/** Everything the phone needs to schedule local alarms (works offline once scheduled). */
export async function myReminderSchedule(u: AuthUser) {
  const reminders = await db.reminder.findMany({
    where: { deviceUserId: u.id, enabled: true, item: { prescription: { status: "ACTIVE" } } },
    include: { item: { include: { prescription: { select: { id: true, code: true, prescriber: { select: { name: true } } } } } }, patient: { select: { id: true, name: true } } },
  });
  const now = Date.now();
  return reminders.filter((r) => {
    const end = localDayStart(r.item.startDate).getTime() + r.item.durationDays * 86400000;
    return end > now; // finished courses no longer ring
  }).map((r) => {
    const i = r.item;
    const doses = doseSchedule(i);
    return {
      reminderId: r.id,
      itemId: i.id,
      prescriptionId: i.prescription.id,
      prescriptionCode: i.prescription.code,
      patient: r.patient,
      drug: `${i.drugName}${i.strength ? " " + i.strength : ""}`,
      dose: i.dose,
      withFood: i.withFood,
      instructions: i.instructions,
      times: i.times,
      weekdays: i.weekdays,
      startDate: i.startDate,
      durationDays: i.durationDays,
      sound: r.sound,
      doses: doses.filter((d) => d.getTime() > Date.now() - 6 * 3600000).map((d) => d.toISOString()),
      tzOffsetMin: CLINIC_TZ_OFFSET_MIN,
    };
  });
}

export async function logDose(u: AuthUser, itemId: string, scheduledAt: string, status: DoseStatus) {
  const item = await db.prescriptionItem.findUnique({ where: { id: itemId }, include: { prescription: { include: { patient: true } } } });
  if (!item) throw notFound("Medicine");
  const p = item.prescription.patient;
  if (u.id !== p.loginUserId && u.id !== p.accountId && !isStaff(u)) throw forbidden();
  const at = new Date(scheduledAt);
  if (!doseSchedule(item).some((d) => Math.abs(d.getTime() - at.getTime()) < 60000)) throw badRequest("No dose is scheduled at that time");
  const log = await db.doseLog.upsert({
    where: { itemId_scheduledAt: { itemId, scheduledAt: at } },
    create: { itemId, patientId: p.id, scheduledAt: at, status, recordedById: u.id },
    update: { status, recordedAt: new Date(), recordedById: u.id },
  });
  const taken = await db.doseLog.count({ where: { itemId, status: "TAKEN" } });
  const total = doseSchedule(item).length;
  const progress = { itemId, prescriptionId: item.prescriptionId, status, taken, total, scheduledAt: at.toISOString() };
  // The account holder (e.g. Ahmed) sees adherence live, even though the alarm rang on Fatima's phone.
  emit([room.user(p.accountId), room.user(p.loginUserId)], "dose:logged", progress);
  return { log, progress };
}
