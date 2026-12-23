import { randomBytes } from "node:crypto";
import type { BookingStatus, PaymentMethod, Prisma } from "@/generated/prisma/client.ts";
import type { AuthUser } from "../auth";
import { OPS } from "../auth";
import { db } from "../db";
import { ApiError, badRequest, conflict, forbidden, notFound } from "../errors";
import { consentRequired } from "./account";
import { avatarUrl } from "../avatars";
import { assertSlotAvailable, onShift } from "./shifts";
import { emit, EV, room } from "../realtime";
import { audit } from "../audit";
import { notify } from "../notify";
import { nextBookingNumber } from "../codes";
import { assertBookingAccess, assertPatientAccess, isStaff } from "./access";
import { createVisitInvoice, invoiceInclude, openRefund, payInvoice } from "./billing";
import { addEvent, listEvents, txn } from "./events";
import { distanceKm, etaMinutes } from "./geo";

export const bookingListInclude = {
  service: { select: { id: true, slug: true, name: true, nameAr: true, category: true, clinicianType: true } },
  patient: { select: { id: true, name: true, relation: true, dob: true, gender: true, loginUserId: true } },
  bookedBy: { select: { id: true, name: true, phone: true } },
  address: true,
  clinician: { select: { userId: true, type: true, lat: true, lng: true, ratingAvg: true, licenseNo: true, user: { select: { name: true, phone: true, avatarAt: true } } } },
  invoices: { select: { id: true, number: true, kind: true, status: true, total: true, dueMethod: true } },
  rating: { select: { stars: true } },
} satisfies Prisma.BookingInclude;

export async function bookingSummary(id: string) {
  return db.booking.findUniqueOrThrow({ where: { id }, include: bookingListInclude });
}

export async function bookingDetail(id: string) {
  const [b, events, lastPing] = await Promise.all([
    db.booking.findUniqueOrThrow({
      where: { id },
      include: {
        ...bookingListInclude,
        patient: true,
        visitNote: true,
        prescriptions: { include: { items: true, prescriber: { select: { name: true } } }, orderBy: { issuedAt: "asc" } },
        labOrders: {
          include: {
            items: { include: { test: { include: { components: { orderBy: { sortOrder: "asc" } } } }, results: { orderBy: { sortOrder: "asc" } } } },
            invoice: { select: { id: true, number: true, status: true, total: true } },
            reviewedBy: { select: { name: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        invoices: { include: invoiceInclude, orderBy: { issuedAt: "asc" } },
        rating: true,
      },
    }),
    listEvents(id),
    db.locationPing.findFirst({ where: { bookingId: id }, orderBy: { createdAt: "desc" } }),
  ]);
  // Signed profile-picture links: the clinician's (for the patient) and the patient's (for the clinician).
  const patientUser = b.patient.loginUserId ? await db.user.findUnique({ where: { id: b.patient.loginUserId }, select: { id: true, avatarAt: true } }) : null;
  const clinicianAvatar = b.clinician ? await avatarUrl({ id: b.clinician.userId, avatarAt: b.clinician.user.avatarAt }) : null;
  return {
    ...b,
    clinician: b.clinician ? { ...b.clinician, user: { ...b.clinician.user, avatarUrl: clinicianAvatar } } : null,
    patient: { ...b.patient, avatarUrl: await avatarUrl(patientUser) },
    events,
    lastLocation: lastPing,
  };
}

/** Pushes the fresh booking to everyone who should see it change live. */
export async function publishBooking(id: string, opts: { isNew?: boolean } = {}) {
  const b = await bookingSummary(id);
  const rooms = [room.booking(id), room.ops, room.user(b.bookedById), room.user(b.patient.loginUserId), room.user(b.clinicianId)];
  emit(rooms, opts.isNew ? EV.bookingNew : EV.bookingUpdated, b);
  if (opts.isNew) emit(room.user(b.bookedById), EV.bookingUpdated, b);
  emit(room.ops, EV.kpi, { reason: "booking" });
  return b;
}

// ───────────── create ─────────────

export type CreateBookingInput = {
  patientId: string;
  serviceSlug: string;
  addressId?: string;
  address?: { label: string; line1: string; area: string; emirate?: string; lat: number; lng: number; notes?: string; locationQuality?: string | null };
  scheduledFor?: string | null;
  symptoms?: string;
  payment?: { method: PaymentMethod; token?: string };
  /** where it came from: app | phone | whatsapp | website | walk-in (default: app for patients, phone for staff) */
  channel?: string;
};

/** Private link token for "follow your visit" without the app (unguessable, ~144 bits). */
export const visitToken = () => randomBytes(18).toString("base64url");

export async function createBooking(u: AuthUser, input: CreateBookingInput, ip?: string | null) {
  if (u.role === "PATIENT") {
    const me = await db.user.findUniqueOrThrow({ where: { id: u.id }, select: { role: true, consentVersion: true } });
    if (consentRequired(me)) throw new ApiError(403, "consent_required", "Please accept the privacy notice before booking");
  }
  const patientRow = await assertPatientAccess(u, input.patientId);
  // Staff booking on a patient's behalf (command center → Appointments): the visit and its bill belong to the patient's account.
  const ownerId = isStaff(u) ? patientRow.accountId : u.id;
  const service = await db.service.findUnique({ where: { slug: input.serviceSlug } });
  if (!service || !service.active) throw badRequest("Unknown service");
  if (!input.addressId && !input.address) throw badRequest("An address is required");
  if (input.scheduledFor && new Date(input.scheduledFor).getTime() < Date.now() - 60_000) throw badRequest("Pick a time in the future");
  if (input.scheduledFor) await assertSlotAvailable(service.slug, new Date(input.scheduledFor));

  const created = await txn(async (tx) => {
    let addressId = input.addressId;
    if (addressId) {
      const a = await tx.address.findUnique({ where: { id: addressId } });
      if (!a || a.userId !== ownerId) throw badRequest("Unknown address");
    } else {
      addressId = (await tx.address.create({ data: { ...input.address!, userId: ownerId } })).id;
    }
    const n = await nextBookingNumber(tx);
    const price = service.priceAed === null ? null : Number(service.priceAed);
    const b = await tx.booking.create({
      data: {
        code: `RD-${n}`,
        patientId: input.patientId,
        bookedById: ownerId,
        serviceId: service.id,
        addressId,
        scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null,
        symptoms: input.symptoms,
        priceAed: price,
        channel: input.channel ?? (u.role === "PATIENT" ? "app" : "phone"),
        publicToken: visitToken(),
      },
    });
    const who = (await tx.patient.findUniqueOrThrow({ where: { id: input.patientId } })).name;
    await addEvent(tx, b.id, "requested", `Requested by ${u.name} for ${who}${input.scheduledFor ? "" : " · as soon as possible"}`, u.id);
    const invoice = price === null ? null : await createVisitInvoice(tx, b, n, { slug: service.slug, name: service.name, priceAed: price });
    if (!invoice) await addEvent(tx, b.id, "quote", "Price on request — the team will confirm a quote", null);
    await audit(u.id, "create", "Booking", b.id, { service: service.slug }, ip, tx);
    return { booking: b, invoice };
  });

  if (created.invoice && input.payment) {
    await payInvoice(u, created.invoice.id, input.payment.method, input.payment.token, ip);
  }
  return publishBooking(created.booking.id, { isNew: true });
}

// ───────────── dispatch ─────────────

export async function clinicianCandidates(bookingId: string) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { address: true, service: true } });
  if (!b) throw notFound("Booking");
  const at = b.scheduledFor ?? new Date();
  const shiftIds = new Set(await onShift(b.service.clinicianType, at, new Date(at.getTime() + b.service.durationMin * 60000)));
  // Only clinicians of the type the service needs (a doctor consultation only goes to doctors).
  const list = await db.clinicianProfile.findMany({
    where: { user: { active: true }, type: b.service.clinicianType },
    include: {
      user: { select: { id: true, name: true, phone: true } },
      bookings: { where: { status: { in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } }, select: { id: true, code: true, status: true } },
    },
  });
  return list
    .map((c) => {
      const km = c.lat != null && c.lng != null ? distanceKm(c.lat, c.lng, b.address.lat, b.address.lng) : null;
      return {
        id: c.userId,
        name: c.user.name,
        phone: c.user.phone,
        type: c.type,
        onDuty: c.onDuty,
        lat: c.lat,
        lng: c.lng,
        ratingAvg: c.ratingAvg,
        activeJobs: c.bookings,
        matchesService: c.type === b.service.clinicianType,
        distanceKm: km === null ? null : Math.round(km * 10) / 10,
        etaMinutes: c.lat != null && c.lng != null ? etaMinutes(c.lat, c.lng, b.address.lat, b.address.lng) : null,
        available: c.onDuty && c.bookings.length === 0,
        onShift: shiftIds.has(c.userId),
      };
    })
    .sort((a, z) => Number(z.matchesService) - Number(a.matchesService) || Number(z.available) - Number(a.available) || Number(z.onShift) - Number(a.onShift) || (a.distanceKm ?? 1e9) - (z.distanceKm ?? 1e9));
}

export async function assignBooking(u: AuthUser, bookingId: string, clinicianId: string, ip?: string | null) {
  if (!OPS.includes(u.role)) throw forbidden();
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { address: true, service: true } });
  if (!b) throw notFound("Booking");
  if (!["REQUESTED", "ASSIGNED"].includes(b.status)) throw conflict(`Cannot assign a booking that is ${b.status.toLowerCase()}`);
  const c = await db.clinicianProfile.findUnique({ where: { userId: clinicianId }, include: { user: true } });
  if (!c) throw notFound("Clinician");
  if (c.type !== b.service.clinicianType) {
    const label: Record<string, string> = { DOCTOR: "a doctor", NURSE: "a nurse", PHYSIO: "a therapist", LAB_TECH: "a lab technician" };
    throw conflict(`${b.service.name} needs ${label[b.service.clinicianType]} — ${c.user.name} is ${label[c.type]}`);
  }
  if (!c.user.active) throw conflict(`${c.user.name}'s account is deactivated`);
  const eta = c.lat != null && c.lng != null ? etaMinutes(c.lat, c.lng, b.address.lat, b.address.lng) : null;
  await txn(async (tx) => {
    await tx.booking.update({ where: { id: bookingId }, data: { status: "ASSIGNED", clinicianId, assignedAt: new Date(), etaMinutes: eta } });
    await addEvent(tx, bookingId, "assigned", `Assigned · ${c.user.name} by ${u.name}`, u.id, { clinicianId });
    await audit(u.id, "assign", "Booking", bookingId, { clinicianId }, ip, tx);
  });
  const summary = await publishBooking(bookingId);
  emit(room.user(clinicianId), EV.jobOffer, summary);
  await notify([clinicianId], {
    type: "job_offer",
    title: `New visit · ${summary.service.name}`,
    body: `${summary.patient.name} · ${summary.address.area}${eta ? ` · ~${eta} min away` : ""}`,
    data: { bookingId },
    ar: { title: `زيارة جديدة · ${summary.service.name}`, body: `${summary.patient.name} · ${summary.address.area}${eta ? ` · على بعد ~${eta} دقيقة` : ""}` },
  });
  return summary;
}

// ───────────── status machine ─────────────

type Action = "accept" | "decline" | "en_route" | "arrived" | "start" | "complete";

const TRANSITIONS: Record<Action, { from: BookingStatus[]; to: BookingStatus; stamp?: keyof Prisma.BookingUpdateInput; label: string }> = {
  accept: { from: ["ASSIGNED"], to: "ACCEPTED", stamp: "acceptedAt", label: "Accepted" },
  decline: { from: ["ASSIGNED"], to: "REQUESTED", label: "Declined — back to dispatch" },
  en_route: { from: ["ACCEPTED"], to: "EN_ROUTE", stamp: "enRouteAt", label: "On the way" },
  arrived: { from: ["EN_ROUTE"], to: "ARRIVED", stamp: "arrivedAt", label: "Arrived" },
  start: { from: ["ARRIVED"], to: "IN_PROGRESS", stamp: "startedAt", label: "Visit started" },
  complete: { from: ["IN_PROGRESS", "ARRIVED"], to: "COMPLETED", stamp: "completedAt", label: "Visit completed" },
};

export async function transition(u: AuthUser, bookingId: string, action: Action, ip?: string | null) {
  const t = TRANSITIONS[action];
  if (!t) throw badRequest("Unknown action");
  const b = await db.booking.findUnique({
    where: { id: bookingId },
    include: { visitNote: true, clinician: { include: { user: true } }, patient: true, address: true },
  });
  if (!b) throw notFound("Booking");
  if (u.role !== "CLINICIAN" || b.clinicianId !== u.id) throw forbidden("Only the assigned clinician can update this visit");
  if (!t.from.includes(b.status)) throw conflict(`Cannot ${action.replace("_", " ")} when the visit is ${b.status.toLowerCase().replace("_", " ")}`);
  if (action === "complete" && !b.visitNote?.diagnosis) throw badRequest("Add a diagnosis before completing the visit");

  const now = new Date();
  await txn(async (tx) => {
    const data: Prisma.BookingUpdateInput = { status: t.to };
    if (t.stamp) (data as Record<string, unknown>)[t.stamp] = now;
    if (action === "decline") Object.assign(data, { clinician: { disconnect: true }, assignedAt: null, etaMinutes: null });
    if (action === "arrived") data.etaMinutes = 0;
    if (action === "en_route" && b.clinician?.lat != null && b.clinician?.lng != null) {
      data.etaMinutes = etaMinutes(b.clinician.lat, b.clinician.lng, b.address.lat, b.address.lng);
    }
    await tx.booking.update({ where: { id: bookingId }, data });
    let label = t.label;
    if (action === "arrived" && b.enRouteAt) label += ` · ${Math.round((now.getTime() - b.enRouteAt.getTime()) / 60000)} min`;
    await addEvent(tx, bookingId, action, label, u.id);
    await audit(u.id, "status", "Booking", bookingId, { action }, ip, tx);
  });

  const summary = await publishBooking(bookingId);
  const family = [b.bookedById, b.patient.loginUserId];
  const name = b.clinician?.user.name ?? "Your clinician";
  if (action === "accept") await notify(family, { type: "booking", title: "Clinician confirmed", body: `${name} accepted the visit for ${b.patient.name}.`, data: { bookingId }, ar: { title: "تم تأكيد الطبيب", body: `قبل ${name} زيارة ${b.patient.name}.` } });
  if (action === "en_route") await notify(family, { type: "booking", title: `${name} is on the way`, body: `Arriving in about ${summary.etaMinutes ?? "—"} min. Track live in the app.`, data: { bookingId }, ar: { title: `${name} في الطريق إليك`, body: `يصل خلال ${summary.etaMinutes ?? "—"} دقيقة تقريباً. تابعه مباشرة في التطبيق.` } });
  if (action === "arrived") await notify(family, { type: "booking", title: `${name} has arrived`, body: `At ${b.address.label} · ${b.address.area}`, data: { bookingId }, ar: { title: `وصل ${name}`, body: `${b.address.area}` } });
  if (action === "complete") await notify(family, { type: "booking", title: "Visit completed", body: `Notes and prescription for ${b.patient.name} are in the app.`, data: { bookingId }, ar: { title: "اكتملت الزيارة", body: `ملاحظات ووصفة ${b.patient.name} متوفرة في التطبيق.` } });
  if (action === "decline") emit(room.ops, EV.jobOffer, { declined: true, booking: summary });
  return summary;
}

/**
 * Change where the visit happens (e.g. after paying the patient realises they'll be at another address).
 * Allowed for the person who booked (or staff) until the clinician sets off.
 */
export async function changeBookingAddress(u: AuthUser, bookingId: string, addressId: string, ip?: string | null) {
  const b = await assertBookingAccess(u, bookingId);
  const staff = isStaff(u);
  if (!staff && b.bookedById !== u.id) throw forbidden("Only the person who booked can change the address");
  if (!["REQUESTED", "ASSIGNED", "ACCEPTED"].includes(b.status)) throw conflict("The clinician is already on the way — please call us to change the address");
  const a = await db.address.findFirst({ where: { id: addressId, userId: b.bookedById } });
  if (!a) throw notFound("Address");
  if (a.id === b.addressId) return publishBooking(bookingId);
  const c = b.clinicianId ? await db.clinicianProfile.findUnique({ where: { userId: b.clinicianId } }) : null;
  const eta = c?.lat != null && c?.lng != null ? etaMinutes(c.lat, c.lng, a.lat, a.lng) : null;
  await txn(async (tx) => {
    await tx.booking.update({ where: { id: bookingId }, data: { addressId: a.id, ...(c ? { etaMinutes: eta } : {}) } });
    await addEvent(tx, bookingId, "address", `Visit address changed to ${a.line1}, ${a.area}`, u.id, { addressId: a.id });
    await audit(u.id, "change_address", "Booking", bookingId, { addressId: a.id }, ip, tx);
  });
  if (b.clinicianId) {
    await notify([b.clinicianId], { type: "booking", title: "Visit address changed", body: `${a.line1}, ${a.area}`, data: { bookingId }, ar: { title: "تغيّر عنوان الزيارة", body: `${a.line1}، ${a.area}` } });
  }
  return publishBooking(bookingId);
}

export async function cancelBooking(u: AuthUser, bookingId: string, reason: string, ip?: string | null) {
  const b = await assertBookingAccess(u, bookingId);
  const staff = isStaff(u);
  if (!staff && u.role === "CLINICIAN") throw forbidden("Clinicians decline instead of cancelling");
  const refunds: { number: string; amount: number; invoiceId: string }[] = [];
  const allowed: BookingStatus[] = staff ? ["REQUESTED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED"] : ["REQUESTED", "ASSIGNED", "ACCEPTED"];
  if (!allowed.includes(b.status)) throw conflict("This visit can no longer be cancelled in the app — please call us");
  await txn(async (tx) => {
    await tx.booking.update({ where: { id: bookingId }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelReason: reason } });
    await tx.invoice.updateMany({ where: { bookingId, status: "ISSUED", payments: { none: { status: "SUCCEEDED" } } }, data: { status: "VOID" } });
    await addEvent(tx, bookingId, "cancelled", `Cancelled by ${u.name}${reason ? ` · ${reason}` : ""}`, u.id);
    await audit(u.id, "cancel", "Booking", bookingId, { reason }, ip, tx);
    // Paid visit → a refund request for finance (completed through the payment gateway).
    const paidInvoices = await tx.invoice.findMany({ where: { bookingId, payments: { some: { status: "SUCCEEDED" } } } });
    for (const inv of paidInvoices) {
      const r = await openRefund(tx, inv.id, `Visit cancelled${reason ? ` · ${reason}` : ""}`, u.id);
      if (r) refunds.push({ number: inv.number, amount: Number(r.amount), invoiceId: inv.id });
    }
  });
  for (const r of refunds) await notify([b.bookedById], { type: "refund", title: "Refund on its way", body: `${r.number} · AED ${r.amount} will be refunded to your card.`, data: { invoiceId: r.invoiceId }, ar: { title: "استرداد المبلغ قيد التنفيذ", body: `${r.number} · سيُسترد ${r.amount} درهم إلى بطاقتك.` } });
  if (b.clinicianId) await notify([b.clinicianId], { type: "booking", title: "Visit cancelled", body: reason || "The patient cancelled the visit.", data: { bookingId }, ar: { title: "أُلغيت الزيارة", body: reason || "ألغى المريض الزيارة." } });
  return publishBooking(bookingId);
}

// ───────────── live location ─────────────

const lastSaved = new Map<string, number>();

/** Clinician location from the app (socket or REST). Broadcasts to the booking room and ops with a fresh ETA. */
export async function recordLocation(
  u: AuthUser,
  p: { lat: number; lng: number; heading?: number | null; speed?: number | null; bookingId?: string | null },
) {
  if (u.role !== "CLINICIAN") throw forbidden();
  if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || Math.abs(p.lat) > 90 || Math.abs(p.lng) > 180) throw badRequest("Invalid coordinates");
  const now = Date.now();
  await db.clinicianProfile.update({ where: { userId: u.id }, data: { lat: p.lat, lng: p.lng, lastSeenAt: new Date() } });

  let booking = p.bookingId
    ? await db.booking.findFirst({ where: { id: p.bookingId, clinicianId: u.id }, include: { address: true } })
    : await db.booking.findFirst({ where: { clinicianId: u.id, status: "EN_ROUTE" }, include: { address: true } });
  if (booking && booking.status !== "EN_ROUTE") booking = null;

  let eta: number | null = null;
  if (booking) {
    eta = etaMinutes(p.lat, p.lng, booking.address.lat, booking.address.lng);
    if (eta !== booking.etaMinutes) await db.booking.update({ where: { id: booking.id }, data: { etaMinutes: eta } });
  }
  // Persist a breadcrumb at most every 10 s per clinician (the live stream itself is not throttled).
  if (now - (lastSaved.get(u.id) ?? 0) > 10_000) {
    lastSaved.set(u.id, now);
    await db.locationPing.create({ data: { clinicianId: u.id, bookingId: booking?.id ?? null, lat: p.lat, lng: p.lng, heading: p.heading ?? null, speed: p.speed ?? null } });
  }
  const payload = { clinicianId: u.id, name: u.name, bookingId: booking?.id ?? null, lat: p.lat, lng: p.lng, heading: p.heading ?? null, etaMinutes: eta, at: new Date(now).toISOString() };
  emit(booking ? [room.booking(booking.id), room.ops] : [room.ops], EV.location, payload);
  return payload;
}

export async function setDuty(u: AuthUser, onDuty: boolean) {
  if (u.role !== "CLINICIAN") throw forbidden();
  if (onDuty) {
    const fresh = await db.locationPing.findFirst({ where: { clinicianId: u.id, createdAt: { gt: new Date(Date.now() - 10 * 60000) } }, select: { id: true } });
    if (!fresh) throw badRequest("Share your location to go on duty — allow location for Royal Doctor, then try again.");
  }
  const c = await db.clinicianProfile.update({ where: { userId: u.id }, data: { onDuty, lastSeenAt: new Date() } });
  emit(room.ops, EV.duty, { clinicianId: u.id, name: u.name, onDuty, lat: c.lat, lng: c.lng });
  emit(room.ops, EV.kpi, { reason: "duty" });
  await audit(u.id, onDuty ? "duty_on" : "duty_off", "Clinician", u.id);
  return c;
}

// ───────────── rating ─────────────

export async function rateBooking(u: AuthUser, bookingId: string, stars: number, comment?: string) {
  const b = await assertBookingAccess(u, bookingId);
  if (u.role === "CLINICIAN") throw forbidden();
  if (b.status !== "COMPLETED" || !b.clinicianId) throw conflict("You can rate after the visit is completed");
  const existing = await db.rating.findUnique({ where: { bookingId } });
  if (existing) throw conflict("This visit is already rated");
  const clinicianId = b.clinicianId;
  await txn(async (tx) => {
    await tx.rating.create({ data: { bookingId, raterId: u.id, clinicianId, stars, comment } });
    const agg = await tx.rating.aggregate({ where: { clinicianId }, _avg: { stars: true }, _count: true });
    await tx.clinicianProfile.update({ where: { userId: clinicianId }, data: { ratingAvg: agg._avg.stars ?? 0, ratingCount: agg._count } });
    await addEvent(tx, bookingId, "rating", `Rated ${stars}★ by ${u.name}`, u.id, { stars });
  });
  await notify([clinicianId], { type: "rating", title: `New ${stars}★ rating`, body: comment || "Thank you for your care.", data: { bookingId } });
  return publishBooking(bookingId);
}
