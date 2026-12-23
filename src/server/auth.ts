import { SignJWT, jwtVerify } from "jose";
import type { Role } from "@/generated/prisma/enums.ts";
import { env } from "./env";
import { forbidden, unauthorized } from "./errors";

export type AuthUser = { id: string; role: Role; name: string };

const key = new TextEncoder().encode(env.jwtSecret);
export const SESSION_COOKIE = "rd_session";

/** `tv` = the account's tokenVersion: bumping it (password change/reset, "sign out everywhere") ends every old sign-in. */
export async function signToken(u: AuthUser & { tokenVersion?: number }, ttl = "30d"): Promise<string> {
  return new SignJWT({ role: u.role, name: u.name, tv: u.tokenVersion ?? 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(u.id)
    .setIssuedAt()
    .setExpirationTime(ttl)
    .sign(key);
}

/** Short cache of "is this account still active" so deleted/deactivated users lose access within 30 s. */
const g = globalThis as unknown as { __rdActive?: Map<string, { ok: boolean; role: Role; tv: number; at: number }> };
const activeCache = (g.__rdActive ??= new Map());
export const forgetActive = (userId: string) => activeCache.delete(userId);

async function stillActive(id: string): Promise<{ ok: boolean; role?: Role; tv: number }> {
  const hit = activeCache.get(id);
  if (hit && Date.now() - hit.at < 30_000) return hit;
  const { db } = await import("./db");
  const u = await db.user.findUnique({ where: { id }, select: { active: true, role: true, tokenVersion: true } });
  const v = { ok: !!u?.active, role: (u?.role ?? "PATIENT") as Role, tv: u?.tokenVersion ?? 0, at: Date.now() };
  activeCache.set(id, v);
  return v;
}

export async function verifyToken(token: string | undefined | null, opts: { purpose?: string } = {}): Promise<AuthUser | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    if ((payload.purpose ?? undefined) !== opts.purpose) return null;
    if (opts.purpose) return { id: payload.sub, role: payload.role as Role, name: String(payload.name ?? "") };
    const a = await stillActive(payload.sub);
    if (!a.ok) return null;
    if (Number(payload.tv ?? 0) !== a.tv) return null; // signed out everywhere (password changed or reset)
    return { id: payload.sub, role: a.role ?? (payload.role as Role), name: String(payload.name ?? "") };
  } catch {
    return null;
  }
}

/** Short-lived single-purpose token, e.g. a PDF download link the app can open in the browser. */
export async function signPurposeToken(subject: string, purpose: string, ttl = "10m", extra: Record<string, string> = {}) {
  return new SignJWT({ purpose, ...extra }).setProtectedHeader({ alg: "HS256" }).setSubject(subject).setIssuedAt().setExpirationTime(ttl).sign(key);
}

export function readCookie(header: string | null | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/** Bearer token (mobile app) or session cookie (management web app). */
export async function authFromHeaders(h: Headers): Promise<AuthUser | null> {
  const authz = h.get("authorization");
  const bearer = authz?.startsWith("Bearer ") ? authz.slice(7) : undefined;
  return verifyToken(bearer ?? readCookie(h.get("cookie"), SESSION_COOKIE));
}

export const STAFF: Role[] = ["ADMIN", "DISPATCHER", "FINANCE", "LAB"];
export const OPS: Role[] = ["ADMIN", "DISPATCHER"];

export function requireRole(u: AuthUser | null, roles: Role[]): AuthUser {
  if (!u) throw unauthorized();
  if (!roles.includes(u.role)) throw forbidden();
  return u;
}

/** Ends every existing sign-in of this account (used after password change/reset). */
export async function revokeSessions(userId: string) {
  const { db } = await import("./db");
  const u = await db.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } }, select: { tokenVersion: true } });
  forgetActive(userId);
  return u.tokenVersion;
}
