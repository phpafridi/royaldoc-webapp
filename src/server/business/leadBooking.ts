/**
 * Book a home visit straight from a CRM lead. Uses the person's app account when they have one; otherwise creates
 * it (with a temporary password staff can send them), adds their address with the map pin dispatch needs, books
 * the visit, notes it on the lead and, if asked, marks the lead Won.
 */
import { randomInt } from "node:crypto";
import { db } from "../db";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { badRequest, conflict, notFound } from "../errors";
import { hashPassword } from "../security";
import { geocodeAddress, type LocationQuality } from "../geo";
import { S } from "../settings";
import { visitToken } from "../services/bookings";
import { checkName, normalizeUaeMobile } from "../services/auth";
import { createBooking } from "../services/bookings";
import { assertSlotAvailable } from "../services/shifts";
import { byPhone, customerForAppUser, moveLead } from "./sales";

export type LeadBookingInput = {
  account: { mode: "existing"; userId: string } | { mode: "new"; name: string; phone: string; email?: string | null; appAccess?: boolean };
  patient: { mode: "existing"; patientId: string } | { mode: "new"; name: string; relation: string; gender?: "F" | "M" | null; dob?: string | null };
  address: { mode: "existing"; addressId: string } | { mode: "new"; label: string; line1: string; area: string; emirate: string; lat?: number | null; lng?: number | null; notes?: string | null };
  serviceSlug: string; date: string; time: string; symptoms?: string | null;
  payWith: "CASH" | "INSURANCE" | "LATER"; markWon: boolean;
  channel?: "phone" | "whatsapp" | "walk-in" | "website" | "email";
};

const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];

/** App accounts that look like this lead (same mobile or email, or already linked through Customers). */
export async function accountsForLead(leadId: string) {
  const lead = await db.lead.findUnique({ where: { id: leadId }, include: { customer: true } });
  if (!lead) throw notFound("Lead");
  const ids = new Set<string>();
  if (lead.customer?.userId) ids.add(lead.customer.userId);
  for (const u of await byPhone(lead.phone, (l4) => db.user.findMany({ where: { role: "PATIENT", deletedAt: null, phone: { contains: l4 } }, select: { id: true, phone: true }, take: 50 }))) ids.add(u.id);
  if (lead.email) for (const u of await db.user.findMany({ where: { role: "PATIENT", deletedAt: null, email: lead.email.toLowerCase() }, select: { id: true } })) ids.add(u.id);
  return accountCards([...ids]);
}

export async function accountCards(ids: string[]) {
  const rows = await db.user.findMany({
    where: { id: { in: ids }, role: "PATIENT", deletedAt: null },
    select: { id: true, name: true, phone: true, username: true, managedPatients: { select: { id: true, name: true, relation: true, insurer: true }, orderBy: { createdAt: "asc" } }, addresses: { select: { id: true, label: true, line1: true, area: true, emirate: true }, orderBy: { createdAt: "desc" } } },
  });
  return rows.map((u) => ({ id: u.id, name: u.name, phone: u.phone, username: u.username, patients: u.managedPatients, addresses: u.addresses.map((a) => ({ id: a.id, label: a.label, line: `${a.line1}, ${a.area}, ${a.emirate}` })) }));
}

/** Readable but strong: e.g. "Kite-4827-Moon" (letters, digits, both cases; ~40 bits). Staff send it once; the patient changes it. */
function tempPassword() {
  const words = ["Kite", "Moon", "Palm", "Dune", "Pearl", "Falcon", "Oasis", "Coral", "Cedar", "Amber", "River", "Sky", "Lotus", "Sand", "Star", "Wave", "Jade", "Saffron", "Nile", "Olive"];
  const w = () => words[randomInt(words.length)];
  return `${w()}-${String(randomInt(1000, 10000))}-${w().toLowerCase()}${randomInt(10, 100)}`;
}

async function freeUsername(name: string) {
  const base = (name.toLowerCase().normalize("NFKD").replace(/[^a-z]/g, "").slice(0, 12) || "patient").padEnd(3, "x");
  for (let i = 0; i < 30; i++) {
    const u = `${base}${randomInt(100, 10000)}`;
    if (!(await db.user.findUnique({ where: { username: u }, select: { id: true } }))) return u;
  }
  throw conflict("Couldn't pick a username — try again");
}

export async function bookFromLead(u: AuthUser, leadId: string, input: LeadBookingInput, ip?: string | null) {
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw notFound("Lead");
  // check the visit first, so a bad time doesn't leave a half-made account behind
  const at = new Date(`${input.date}T${input.time}:00+04:00`);
  if (!Number.isFinite(at.getTime())) throw badRequest("Pick the date and time of the visit");
  if (at.getTime() < Date.now() - 60_000) throw badRequest("Pick a time in the future");
  const service = await db.service.findUnique({ where: { slug: input.serviceSlug } });
  if (!service?.active) throw badRequest("Pick a service");
  if (input.address.mode === "new") {
    const a = input.address;
    if (!EMIRATES.includes(a.emirate)) throw badRequest("Pick the emirate");
    if (a.lat != null && a.lng != null && !(a.lat > 22 && a.lat < 27 && a.lng > 51 && a.lng < 57)) throw badRequest("Put the pin on the map at the patient's home (inside the UAE)");
    if (a.lat == null && a.area.trim().length < 2) throw badRequest("Type the area (e.g. Al Barsha 1) or drop the pin on the map");
  }
  await assertSlotAvailable(service.slug, at); // a clinician is free then — checked before anything is created

  // 1. the app account
  let accountId: string, login: { username: string; password: string } | null = null, createdAccount = false;
  if (input.account.mode === "existing") {
    const acc = await db.user.findUnique({ where: { id: input.account.userId } });
    if (!acc || acc.role !== "PATIENT" || acc.deletedAt) throw badRequest("That app account can't be used");
    accountId = acc.id;
  } else {
    const name = checkName(input.account.name);
    const phone = normalizeUaeMobile(input.account.phone);
    const email = input.account.email?.trim().toLowerCase() || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw badRequest("Email: enter a valid email, e.g. name@example.com");
    const taken = await db.user.findUnique({ where: { phone }, select: { name: true, role: true } });
    if (taken) throw conflict(taken.role === "PATIENT" ? `This mobile already has an app account (${taken.name}) — choose “Existing app account” instead` : "This mobile belongs to a staff or clinician account");
    if (email && (await db.user.findUnique({ where: { email }, select: { id: true } }))) throw conflict("This email already has an account — choose “Existing app account”, or leave the email empty");
    // no app by default: the account just holds their visits, addresses and bills. App access can be switched on later.
    const app = input.account.appAccess === true;
    const username = app ? await freeUsername(name) : null;
    const password = app ? tempPassword() : null;
    const acc = await db.user.create({ data: { name, username, phone, email, role: "PATIENT", passwordHash: password ? await hashPassword(password) : null } });
    await db.patient.create({ data: { accountId: acc.id, loginUserId: acc.id, name, relation: "Self", phone } });
    await customerForAppUser(acc.id).catch(() => null);
    await audit(u.id, "create_for_patient", "User", acc.id, { username, appAccess: app, fromLead: leadId }, ip);
    accountId = acc.id; createdAccount = true;
    if (username && password) login = { username, password };
  }

  // 2. who the visit is for
  let patientId: string;
  if (input.patient.mode === "existing") {
    const p = await db.patient.findUnique({ where: { id: input.patient.patientId } });
    if (!p || p.accountId !== accountId) throw badRequest("Pick the patient from this account");
    patientId = p.id;
  } else if (input.patient.relation === "Self") {
    const self = await db.patient.findFirst({ where: { accountId, relation: "Self" } });
    patientId = self?.id ?? (await db.patient.create({ data: { accountId, name: checkName(input.patient.name), relation: "Self" } })).id;
  } else {
    patientId = (await db.patient.create({ data: { accountId, name: checkName(input.patient.name), relation: input.patient.relation, gender: input.patient.gender ?? null, dob: input.patient.dob ? new Date(`${input.patient.dob}T00:00:00+04:00`) : null } })).id;
  }

  // 3. the visit (a new address is saved to the account, with its pin)
  const a = input.address;
  let point: { lat: number; lng: number; quality: LocationQuality } | null = null;
  if (a.mode === "new") point = a.lat != null && a.lng != null ? { lat: a.lat, lng: a.lng, quality: "pin" } : await geocodeAddress(a.line1, a.area, a.emirate);
  const booking = await createBooking(u, {
    patientId, serviceSlug: service.slug, scheduledFor: at.toISOString(), symptoms: input.symptoms || lead.interest || undefined,
    ...(a.mode === "existing" ? { addressId: a.addressId } : { address: { label: a.label || "Home", line1: a.line1, area: a.area, emirate: a.emirate, lat: point!.lat, lng: point!.lng, locationQuality: point!.quality, notes: a.notes || undefined } }),
    payment: input.payWith === "LATER" ? undefined : { method: input.payWith },
    channel: input.channel ?? channelOf(lead.source),
  }, ip).catch(async (e) => {
    if (createdAccount) { // don't leave a half-made account behind (e.g. the slot was taken a second ago)
      await db.customer.deleteMany({ where: { userId: accountId } }).catch(() => null);
      await db.user.delete({ where: { id: accountId } }).catch(() => null);
    }
    throw e;
  });

  // 4. the lead: linked customer, a note on the timeline, and Won if asked
  const customer = await customerForAppUser(accountId);
  const when = at.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" });
  const patient = await db.patient.findUniqueOrThrow({ where: { id: patientId }, select: { name: true } });
  await db.lead.update({ where: { id: leadId }, data: { ...(customer && !lead.customerId ? { customerId: customer.id } : {}), nextAction: null, nextActionAt: null } });
  await db.leadActivity.create({ data: { leadId, kind: "visit", body: `Visit booked · ${booking.code} · ${service.name} for ${patient.name} · ${when}${login ? `\nApp account created: @${login.username}` : createdAccount ? "\nNo app — follows the visit by link" : ""}`, byId: u.id } });
  if (input.markWon && !["WON", "LOST"].includes(lead.stage)) await moveLead(u, leadId, "WON", undefined, ip);
  await audit(u.id, "book_visit", "Lead", leadId, { booking: booking.code }, ip);
  const visitUrl = `${S().appUrl}/v/${booking.publicToken}`;
  return { bookingId: booking.id, code: booking.code, login, visitUrl, when, service: service.name, patient: patient.name, location: point?.quality ?? null, phone: (await db.user.findUnique({ where: { id: accountId }, select: { phone: true } }))?.phone ?? null };
}

/** Lead source → booking channel. */
function channelOf(source: string | null): LeadBookingInput["channel"] {
  const x = (source ?? "").toLowerCase();
  if (x.includes("whatsapp")) return "whatsapp";
  if (x.includes("walk")) return "walk-in";
  if (x.includes("email")) return "email";
  if (x.includes("website") || x.includes("ad")) return "website";
  return "phone";
}

/** The private "follow your visit" link of a booking (made on first use for older bookings). */
export async function visitLink(bookingId: string) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, select: { publicToken: true } });
  if (!b) throw notFound("Booking");
  const token = b.publicToken ?? (await db.booking.update({ where: { id: bookingId }, data: { publicToken: visitToken() } })).publicToken!;
  return `${S().appUrl}/v/${token}`;
}

/** Switch on app sign-in for a patient account that has none (or reset it): a new username + temporary password. */
export async function giveAppAccess(u: AuthUser, userId: string, ip?: string | null) {
  const acc = await db.user.findUnique({ where: { id: userId } });
  if (!acc || acc.role !== "PATIENT" || acc.deletedAt) throw notFound("Patient account");
  const username = acc.username ?? (await freeUsername(acc.name));
  const password = tempPassword();
  await db.user.update({ where: { id: userId }, data: { username, passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } } });
  await audit(u.id, acc.passwordHash ? "reset_app_password" : "give_app_access", "User", userId, { username }, ip);
  return { username, password, phone: acc.phone, name: acc.name };
}
