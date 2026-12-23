import { customerForAppUser } from "../business/sales";
import { randomInt } from "node:crypto";
import { db } from "../db";
import { badRequest, conflict, forbidden, unauthorized } from "../errors";
import { assertNotLocked, assertRegisterAllowed, checkPassword, hashPassword, passwordMatches, recordAttempt } from "../security";
import type { Role } from "@/generated/prisma/enums.ts";
import { signToken, type AuthUser } from "../auth";
import { audit } from "../audit";
import { meView, meViewAsync } from "./profile";

/** UAE numbers: accepts 05x…, 5x…, 9715x…, +9715x… and returns E.164 (+9715XXXXXXXX). */
export function normalizePhone(raw: string) {
  const d = raw.replace(/[^\d+]/g, "");
  let p = d.startsWith("+") ? d : d.startsWith("00") ? `+${d.slice(2)}` : d.startsWith("971") ? `+${d}` : d.startsWith("0") ? `+971${d.slice(1)}` : `+971${d}`;
  if (!/^\+\d{9,15}$/.test(p)) throw badRequest("Mobile number: enter a UAE number, e.g. 050 123 4567");
  return p;
}

/*
 * Phone one-time codes are switched off for now: app accounts register and sign in with a username + password.
 * (The OtpCode table is kept so codes can be brought back later as a second step or for password recovery.)
 */

export const normalizeUsername = (u: string) => u.trim().toLowerCase();
export function checkUsername(u: string) {
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) throw badRequest("Username: 3–30 characters, only letters, numbers, dots, dashes or underscores (no spaces), e.g. ahmed.m");
  if (/^[._-]|[._-]$/.test(u)) throw badRequest("Username can't start or end with . - or _");
}
/** App passwords: at least 8 characters, letters and numbers, not common, not the username or name. */
export function checkAppPassword(p: string, ctx: { username?: string | null; email?: string | null; name?: string | null } = {}) {
  checkPassword(p, { ...ctx, min: 8 });
}

/** Full name: 2–80 letters (any language), spaces, dots, hyphens and apostrophes. */
export function checkName(raw: string) {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 80) throw badRequest("Full name: 2–80 letters, e.g. Ahmed Al Mansoori");
  if (!/^[\p{L}\p{M}][\p{L}\p{M} .'\u2019-]*$/u.test(name)) throw badRequest("Full name: letters only (no numbers or symbols), e.g. Ahmed Al Mansoori");
  return name;
}

/** UAE mobile numbers only (050/052/054/055/056/058 …), returned as +9715XXXXXXXX. */
export function normalizeUaeMobile(raw: string) {
  const p = normalizePhone(raw);
  if (!/^\+9715[0-9]{8}$/.test(p)) throw badRequest("Mobile number: enter a UAE mobile, e.g. 050 123 4567");
  return p;
}

async function session(user: Parameters<typeof meView>[0] & { role: Role; tokenVersion: number }) {
  const au: AuthUser & { tokenVersion: number } = { id: user.id, role: user.role, name: user.name, tokenVersion: user.tokenVersion };
  return {
    token: await signToken(au),
    user: await meViewAsync(user),
  };
}

/** Make sure a patient account has its own "Self" record, and link family records added with this phone number. */
async function linkPatient(user: { id: string; name: string; phone: string | null }) {
  if (user.phone) await db.patient.updateMany({ where: { phone: user.phone, loginUserId: null }, data: { loginUserId: user.id } });
  const self = await db.patient.findFirst({ where: { OR: [{ accountId: user.id, relation: "Self" }, { loginUserId: user.id }] } });
  if (!self) await db.patient.create({ data: { accountId: user.id, loginUserId: user.id, name: user.name, relation: "Self", phone: user.phone } });
}

/**
 * Patient registration. Everything is checked on the server (the app checks too, for quick messages):
 * name, username, UAE mobile (required — the clinician calls before arriving), optional email, strong password.
 * Then the app walks the person through their profile and home address (profileRequired).
 */
export async function register(input: { name: string; username: string; password: string; phone?: string | null; email?: string | null }, ip?: string | null) {
  await assertRegisterAllowed(ip ?? null);
  const name = checkName(input.name);
  const username = normalizeUsername(input.username);
  checkUsername(username);
  if (RESERVED.has(username)) throw badRequest("Username: that name is reserved — choose another");
  if (!input.phone?.trim()) throw badRequest("Mobile number: required, so the clinician can call you before the visit — e.g. 050 123 4567");
  const phone = normalizeUaeMobile(input.phone);
  const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw badRequest("Email: enter a valid email, e.g. name@example.com");
  checkAppPassword(input.password, { username, email, name });
  // One generic message for "taken" so registration can't be used to list who has an account by name.
  if (await db.user.findUnique({ where: { username } })) throw conflict("That username is taken — try another");
  const taken = await db.user.findUnique({ where: { phone }, select: { passwordHash: true } });
  if (taken && !taken.passwordHash) throw conflict("We already have your visits under this mobile (you booked by phone, WhatsApp or our website). Call or WhatsApp us and we'll switch on the app for you in a minute.");
  if (taken) throw conflict("This mobile number already has an account — sign in instead, or call us to recover it");
  if (email && (await db.user.findUnique({ where: { email } }))) throw conflict("This email already has an account — sign in instead");
  const user = await db.user.create({ data: { name, username, phone, email, role: "PATIENT", passwordHash: await hashPassword(input.password), lastLoginAt: new Date() } });
  await recordAttempt("register", username, ip ?? null, true);
  await linkPatient(user);
  await customerForAppUser(user.id).catch((e) => console.error("[customers] app sign-up", e)); // shows in Customers
  await audit(user.id, "register", "User", user.id, { username }, ip);
  return session(user);
}
const RESERVED = new Set(["admin", "administrator", "root", "support", "royaldoctor", "royal.doctor", "dispatch", "finance", "lab", "system", "help", "info", "doctor", "nurse"]);

/** App sign-in for patients and clinicians. Staff use the management app (email + password). */
export async function login(rawUsername: string, password: string, ip?: string | null) {
  const username = normalizeUsername(rawUsername);
  await assertNotLocked("app", username, ip ?? null);
  const user = await db.user.findUnique({ where: { username } });
  const ok = await passwordMatches(password, user?.deletedAt ? null : user?.passwordHash);
  if (!user || !ok) {
    await recordAttempt("app", username, ip ?? null, false);
    await audit(user?.id, "login_failed", "User", user?.id, { username }, ip);
    throw unauthorized("Username or password is not right. Passwords are case-sensitive.");
  }
  if (user.role !== "PATIENT" && user.role !== "CLINICIAN") {
    await recordAttempt("app", username, ip ?? null, false);
    throw unauthorized("Username or password is not right. Passwords are case-sensitive.");
  }
  if (!user.active) throw forbidden("This account is disabled. Please contact us.");
  await recordAttempt("app", username, ip ?? null, true);
  if (user.role === "PATIENT") await linkPatient(user);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, "login", "User", user.id, { via: "password" }, ip);
  return session(user);
}

/** Readable temporary password for admin resets, e.g. "Pearl-4821-Dune". */
export function tempAppPassword() {
  const w = ["Royal", "Gold", "Ruby", "Cedar", "Pearl", "Falcon", "Oasis", "Amber", "Coral", "Dune", "Palm"];
  return `${w[randomInt(w.length)]}-${randomInt(1000, 10000)}-${w[randomInt(w.length)]}`;
}

export async function staffLogin(rawEmail: string, password: string, ip?: string | null) {
  const email = rawEmail.trim().toLowerCase();
  await assertNotLocked("staff", email, ip ?? null);
  const user = await db.user.findUnique({ where: { email } });
  const ok = await passwordMatches(password, user?.passwordHash);
  if (!user || !ok || user.role === "PATIENT" || user.role === "CLINICIAN") {
    await recordAttempt("staff", email, ip ?? null, false);
    await audit(user?.id, "login_failed", "User", user?.id, { email }, ip);
    throw unauthorized("Email or password is not right");
  }
  if (!user.active) throw forbidden("This account is disabled");
  await recordAttempt("staff", email, ip ?? null, true);
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit(user.id, "login", "User", user.id, { via: "password" }, ip);
  const au = { id: user.id, role: user.role, name: user.name, tokenVersion: user.tokenVersion };
  return { token: await signToken(au, "12h"), user: { ...publicUser(user), mustChangePassword: user.mustChangePassword } };
}

export function publicUser(u: { id: string; name: string; role: string; phone: string | null; email: string | null; username?: string | null }) {
  return { id: u.id, name: u.name, role: u.role, username: u.username ?? null, phone: u.phone, email: u.email };
}
