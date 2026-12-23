/**
 * Booking from the website, with no app and no call: service, free time, home (map pin or typed address),
 * name and mobile. The visit lands in Dispatch like any other, marked "Website", and the patient gets a private
 * link to follow it. Their details go on a patient account without app sign-in (switched on later if they want).
 */
import { db } from "../db";
import { badRequest, conflict, tooMany } from "../errors";
import { CONSENT_VERSION } from "../legal";
import { geocodeAddress } from "../geo";
import { S } from "../settings";
import { checkName, normalizeUaeMobile } from "./auth";
import { createBooking } from "./bookings";
import { assertSlotAvailable } from "./shifts";
import { customerForAppUser } from "../business/sales";

export type PublicBookingInput = {
  name: string; phone: string; email?: string | null;
  forWhom: "me" | "other"; patientName?: string | null; relation?: string | null;
  serviceSlug: string; date: string; time: string; symptoms?: string | null;
  address: { line1: string; area: string; emirate: string; lat?: number | null; lng?: number | null; notes?: string | null };
  payWith: "CASH" | "INSURANCE"; lang?: "en" | "ar";
};

const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];

// per network: 4 bookings / 30 min (a family booking two people is fine, a script is not)
const hits = new Map<string, number[]>();
function limitIp(ip: string | null) {
  const k = ip ?? "unknown", now = Date.now();
  const list = (hits.get(k) ?? []).filter((t) => now - t < 30 * 60_000);
  if (list.length >= 4) throw tooMany("You've booked several visits just now — please call us if you need more.");
  list.push(now); hits.set(k, list);
  if (hits.size > 5000) hits.delete(hits.keys().next().value!);
}

export async function bookFromWebsite(input: PublicBookingInput, ip: string | null) {
  const name = checkName(input.name);
  const phone = normalizeUaeMobile(input.phone);
  const email = input.email?.trim().toLowerCase() || null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw badRequest("Please enter a valid email, or leave it empty");
  const service = await db.service.findUnique({ where: { slug: input.serviceSlug } });
  if (!service?.active) throw badRequest("Please choose a service");
  const at = new Date(`${input.date}T${input.time}:00+04:00`);
  if (!Number.isFinite(at.getTime()) || at.getTime() < Date.now() + 30 * 60_000) throw badRequest("Please choose one of the free times shown");
  if (at.getTime() > Date.now() + 60 * 86400_000) throw badRequest("Online booking is open for the next 60 days — call us for later dates");
  const a = input.address;
  if (!EMIRATES.includes(a.emirate)) throw badRequest("Please choose your emirate");
  if (a.lat != null && a.lng != null && !(a.lat > 22 && a.lat < 27 && a.lng > 51 && a.lng < 57)) throw badRequest("Please put the pin on your home in the UAE");
  if (input.forWhom === "other" && !input.patientName?.trim()) throw badRequest("Please enter the patient's name");
  await assertSlotAvailable(service.slug, at);
  limitIp(ip);

  // the account this mobile belongs to (or a new one without app sign-in)
  let acc = await db.user.findUnique({ where: { phone } });
  if (acc && (acc.role !== "PATIENT" || acc.deletedAt)) throw conflict("This mobile can't be used for online booking — please call us");
  if (acc) {
    const today = await db.booking.count({ where: { bookedById: acc.id, channel: "website", createdAt: { gt: new Date(Date.now() - 86400_000) } } });
    if (today >= 3) throw tooMany("This mobile already has several online bookings today — please call us if you need another.");
  }
  if (!acc) {
    const emailFree = email ? !(await db.user.findUnique({ where: { email }, select: { id: true } })) : false;
    acc = await db.user.create({ data: { name, phone, email: emailFree ? email : null, role: "PATIENT", consentVersion: CONSENT_VERSION, consentAt: new Date(), locale: input.lang === "ar" ? "ar" : undefined } });
  } else if (acc.consentVersion !== CONSENT_VERSION) {
    acc = await db.user.update({ where: { id: acc.id }, data: { consentVersion: CONSENT_VERSION, consentAt: new Date() } }); // they just accepted it on the form
  }

  // who the visit is for
  let patient = input.forWhom === "me"
    ? await db.patient.findFirst({ where: { accountId: acc.id, relation: "Self" } })
    : await db.patient.findFirst({ where: { accountId: acc.id, name: { equals: input.patientName!.trim(), mode: "insensitive" } } });
  if (!patient) {
    patient = input.forWhom === "me"
      ? await db.patient.create({ data: { accountId: acc.id, loginUserId: acc.passwordHash ? acc.id : null, name, relation: "Self", phone } })
      : await db.patient.create({ data: { accountId: acc.id, name: checkName(input.patientName!), relation: input.relation && input.relation !== "Self" ? input.relation : "Other" } });
  }

  // where: their pin, or the typed address found on the map (approximate if only the area is known)
  const point = a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng, quality: "pin" as const } : await geocodeAddress(a.line1, a.area, a.emirate);
  const booking = await createBooking({ id: acc.id, role: "PATIENT", name: acc.name }, {
    patientId: patient.id, serviceSlug: service.slug, scheduledFor: at.toISOString(), symptoms: input.symptoms || undefined,
    address: { label: "Home", line1: a.line1, area: a.area, emirate: a.emirate, lat: point.lat, lng: point.lng, locationQuality: point.quality, notes: a.notes || undefined },
    payment: { method: input.payWith }, channel: "website",
  }, ip);
  await customerForAppUser(acc.id).catch(() => null);
  return {
    code: booking.code,
    visitUrl: `${S().appUrl}/v/${booking.publicToken}`,
    token: booking.publicToken,
    when: at.toLocaleString("en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" }),
    service: service.name,
    price: service.priceAed === null ? null : Number(service.priceAed),
    approximate: point.quality === "area" || point.quality === "emirate",
  };
}
