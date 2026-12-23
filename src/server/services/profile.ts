import { customerForAppUser } from "../business/sales";
import type { AuthUser } from "../auth";
import { db } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { audit } from "../audit";
import { checkName, normalizeUaeMobile, publicUser } from "./auth";
import { consentRequired } from "./account";
import { avatarUrl } from "../avatars";

type Address = { label: string; line1: string; area: string; emirate: string; lat: number; lng: number; notes?: string | null };

/** The signed-in account as the app sees it. */
export function meView(u: {
  id: string; name: string; role: string; username: string | null; phone: string | null; email: string | null; locale: string;
  consentVersion: string | null; profileCompletedAt: Date | null; avatarAt: Date | null; chatPausedUntil: Date | null; chatPausedNote: string | null;
}) {
  const paused = u.chatPausedUntil && u.chatPausedUntil > new Date() ? u.chatPausedUntil : null;
  return {
    ...publicUser(u),
    locale: u.locale,
    consentRequired: consentRequired(u),
    profileRequired: u.role === "PATIENT" && !u.profileCompletedAt,
    avatarUrl: null as string | null, // filled by meViewAsync (signed link)
    chatPausedUntil: paused ? (paused.getFullYear() >= 9999 ? "indefinite" : paused.toISOString()) : null,
    chatPausedNote: paused ? u.chatPausedNote : null,
  };
}

/** meView plus a signed profile-picture link. */
export async function meViewAsync(u: Parameters<typeof meView>[0]) {
  return { ...meView(u), avatarUrl: await avatarUrl(u) };
}

function age(dob: string) {
  const d = new Date(`${dob}T00:00:00Z`);
  const now = new Date();
  let a = now.getUTCFullYear() - d.getUTCFullYear();
  if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) a--;
  return a;
}

/**
 * First-time profile: saves the account holder's own patient record (date of birth, gender, emergency contact,
 * insurance, health notes) and their home address with its map pin, then marks the profile complete.
 */
export async function completeProfile(u: AuthUser, input: {
  name: string; dob: string; gender: "F" | "M"; email?: string | null; emergencyName?: string | null; emergencyPhone?: string | null;
  insurer?: string | null; insuranceNo?: string | null; conditions?: string | null; allergies?: string | null; address: Address;
}, ip?: string | null) {
  const name = checkName(input.name);
  const a = age(input.dob);
  if (a < 18) throw badRequest("Date of birth: the account holder must be 18 or older — add children as family members after signing up");
  if (a > 120) throw badRequest("Date of birth: please check the year, e.g. 1985-04-12");
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
  if (email && (await db.user.findFirst({ where: { email, id: { not: u.id } } }))) throw conflict("This email is used by another account");
  const emergencyPhone = input.emergencyPhone?.trim() ? normalizeUaeMobile(input.emergencyPhone) : null;
  if (emergencyPhone && !input.emergencyName?.trim()) throw badRequest("Emergency contact: add their name too");
  if (input.insuranceNo?.trim() && !input.insurer?.trim()) throw badRequest("Insurance: add the insurance company too, e.g. Daman");

  const me = await db.user.findUniqueOrThrow({ where: { id: u.id } });
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: u.id }, data: { name, email, profileCompletedAt: new Date() } });
    const self = await tx.patient.findFirst({ where: { OR: [{ accountId: u.id, relation: "Self" }, { loginUserId: u.id }] } });
    const data = {
      name, dob: new Date(`${input.dob}T00:00:00Z`), gender: input.gender, phone: me.phone,
      emergencyName: input.emergencyName?.trim() || null, emergencyPhone,
      insurer: input.insurer?.trim() || null, insuranceNo: input.insuranceNo?.trim() || null,
      conditions: input.conditions?.trim() || null, allergies: input.allergies?.trim() || null,
    };
    if (self) await tx.patient.update({ where: { id: self.id }, data });
    else await tx.patient.create({ data: { ...data, accountId: u.id, loginUserId: u.id, relation: "Self" } });
    const home = await tx.address.findFirst({ where: { userId: u.id, label: input.address.label } });
    if (home) await tx.address.update({ where: { id: home.id }, data: input.address });
    else await tx.address.create({ data: { ...input.address, userId: u.id } });
  });
  await customerForAppUser(u.id).catch(() => undefined); // keep the Customers record in step (name, email)
  await audit(u.id, "profile_complete", "User", u.id, { area: input.address.area }, ip);
  return meViewAsync(await db.user.findUniqueOrThrow({ where: { id: u.id } }));
}

// ── addresses ──
export async function updateAddress(u: AuthUser, id: string, patch: Partial<Address>) {
  const a = await db.address.findFirst({ where: { id, userId: u.id } });
  if (!a) throw notFound("Address");
  return db.address.update({ where: { id }, data: patch });
}

/** An address used by past visits stays in their records, so it's hidden from the list rather than erased. */
export async function deleteAddress(u: AuthUser, id: string) {
  const a = await db.address.findFirst({ where: { id, userId: u.id }, include: { _count: { select: { bookings: true } } } });
  if (!a) throw notFound("Address");
  const open = await db.booking.count({ where: { addressId: id, status: { in: ["REQUESTED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } } });
  if (open) throw conflict("A visit is booked at this address — change the visit's address first");
  if (a._count.bookings) {
    await db.address.update({ where: { id }, data: { userId: u.id, label: `${a.label} (removed)`, notes: a.notes } });
    // hide: move to a removed state by renaming; listing filters "(removed)"
    return { ok: true, kept: true };
  }
  await db.address.delete({ where: { id } });
  return { ok: true };
}
