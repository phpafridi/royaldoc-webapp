import { randomBytes, timingSafeEqual } from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { ApiError, badRequest } from "./errors";
import { env } from "./env";
import { autoBlock } from "./firewall";

/**
 * Sign-in protection.
 *  • Every attempt is stored (LoginAttempt), so limits survive restarts and work across several servers.
 *  • Per account: 5 wrong passwords in 15 min → locked 15 min; 10 in 24 h → locked 1 h.
 *  • Per IP address: 30 failures in 15 min → that address is blocked 15 min (stops password spraying).
 *  • Registration: at most 8 new accounts per IP per hour.
 *  • An address that keeps going (60 failed or refused sign-ins in an hour) goes on the block list (firewall.ts).
 *  • "Forgot password": at most 10 requests per IP per hour. "Change password": wrong current passwords count like sign-ins.
 *  • Unknown usernames take as long as known ones (no account guessing by timing), and the message never
 *    says which of username or password was wrong.
 */
export const LIMITS = {
  account: { max: 5, minutes: 15 },
  accountDay: { max: 10, lockMinutes: 60 },
  ip: { max: 30, minutes: 15 },
  register: { max: 8, minutes: 60 },
  forgot: { max: 10, minutes: 60 },
  autoBlock: { max: 60, minutes: 60, blockMinutes: 60 },
};
export const BCRYPT_COST = 12;

class TooMany extends ApiError {
  constructor(minutes: number, what: string) {
    super(429, "too_many", `${what} Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`, { retryAfterMinutes: minutes });
  }
}

const ago = (min: number) => new Date(Date.now() - min * 60000);

async function failuresSince(where: { key?: string; ip?: string }, since: Date) {
  // failures after the last successful sign-in only (a correct password resets the count)
  const lastOk = where.key ? await db.loginAttempt.findFirst({ where: { key: where.key, success: true, createdAt: { gte: since } }, orderBy: { createdAt: "desc" }, select: { createdAt: true } }) : null;
  const from = lastOk && lastOk.createdAt > since ? lastOk.createdAt : since;
  const rows = await db.loginAttempt.findMany({ where: { ...where, success: false, createdAt: { gt: from } }, orderBy: { createdAt: "asc" }, select: { createdAt: true } });
  return rows;
}

/** Throws 429 while this account or this IP is locked. Call BEFORE checking the password. */
export async function assertNotLocked(kind: "app" | "staff", key: string, ip: string | null) {
  const acc = await failuresSince({ key }, ago(LIMITS.account.minutes));
  if (acc.length >= LIMITS.account.max) {
    const until = acc[acc.length - LIMITS.account.max].createdAt.getTime() + LIMITS.account.minutes * 60000;
    throw new TooMany(Math.max(1, Math.ceil((until - Date.now()) / 60000)), "Too many wrong passwords for this account — it is locked for now.");
  }
  const day = await failuresSince({ key }, ago(24 * 60));
  if (day.length >= LIMITS.accountDay.max) {
    const until = day[day.length - 1].createdAt.getTime() + LIMITS.accountDay.lockMinutes * 60000;
    if (until > Date.now()) throw new TooMany(Math.ceil((until - Date.now()) / 60000), "Too many wrong passwords today — this account is locked for an hour.");
  }
  if (ip) {
    const n = await db.loginAttempt.count({ where: { ip, success: false, createdAt: { gt: ago(LIMITS.ip.minutes) } } });
    if (n >= LIMITS.ip.max) {
      await recordAttempt(kind, "(refused: network limit)", ip, false); // keeps counting towards a block
      throw new TooMany(LIMITS.ip.minutes, "Too many failed sign-ins from this network.");
    }
  }
  void kind;
}

export async function recordAttempt(kind: "app" | "staff" | "register" | "forgot", key: string, ip: string | null, success: boolean) {
  await db.loginAttempt.create({ data: { kind, key, ip, success } });
  if (!success && ip && kind !== "forgot") {
    const n = await db.loginAttempt.count({ where: { ip, success: false, kind: { not: "forgot" }, createdAt: { gt: ago(LIMITS.autoBlock.minutes) } } });
    if (n >= LIMITS.autoBlock.max) await autoBlock(ip, "Repeated failed sign-ins", LIMITS.autoBlock.blockMinutes);
  }
  // keep the table small: drop attempts older than 30 days now and then
  if (Math.random() < 0.01) await db.loginAttempt.deleteMany({ where: { createdAt: { lt: ago(30 * 24 * 60) } } });
}

/** "Forgot password" requests per network (stops using it to flood inboxes). */
export async function assertForgotAllowed(ip: string | null) {
  if (!ip) return;
  const n = await db.loginAttempt.count({ where: { ip, kind: "forgot", createdAt: { gt: ago(LIMITS.forgot.minutes) } } });
  if (n >= LIMITS.forgot.max) throw new TooMany(LIMITS.forgot.minutes, "Too many password reset requests from this network.");
  await db.loginAttempt.create({ data: { kind: "forgot", key: "(forgot)", ip, success: true } });
}

/** Checking the current password when changing it: same limits as signing in, so it can't be guessed. */
export async function checkCurrentPassword(kind: "app" | "staff", key: string, current: string, hash: string | null | undefined, ip: string | null) {
  await assertNotLocked(kind, key, ip);
  const ok = await passwordMatches(current, hash);
  await recordAttempt(kind, key, ip, ok);
  return ok;
}

export async function assertRegisterAllowed(ip: string | null) {
  if (!ip) return;
  const n = await db.loginAttempt.count({ where: { ip, kind: "register", success: true, createdAt: { gt: ago(LIMITS.register.minutes) } } });
  if (n >= LIMITS.register.max) throw new TooMany(LIMITS.register.minutes, "Too many new accounts from this network.");
}

/** Compare against a real bcrypt hash even when the account doesn't exist, so timing doesn't reveal it. */
const DUMMY = bcrypt.hashSync("dummy-password-for-timing", BCRYPT_COST);
export async function passwordMatches(password: string, hash: string | null | undefined) {
  const ok = await bcrypt.compare(password, hash ?? DUMMY);
  return !!hash && ok;
}
export const hashPassword = (p: string) => bcrypt.hash(p, BCRYPT_COST);

const COMMON = new Set(
  "password password1 password12 password123 12345678 123456789 1234567890 qwerty123 qwertyuiop abc12345 abcd1234 iloveyou1 welcome1 welcome123 admin123 letmein1 football1 monkey123 dragon123 sunshine1 princess1 baseball1 trustno1 passw0rd p@ssw0rd 11111111 00000000 asdf1234 zxcvbnm1 dubai123 dubai2024 dubai2025 dubai2026 uae12345 doctor123 royal123 royaldoctor 1q2w3e4r 1qaz2wsx".split(" "),
);

/** App and staff password rules (same message everywhere, with an example). */
export function checkPassword(p: string, ctx: { username?: string | null; email?: string | null; name?: string | null; min?: number } = {}) {
  const min = ctx.min ?? 8;
  if (p.length < min) throw badRequest(`Password: at least ${min} characters (now ${p.length}).`);
  if (p.length > 128) throw badRequest("Password: at most 128 characters.");
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) throw badRequest("Password: use both letters and numbers, e.g. Royal2026.");
  if (/^(.)\1+$/.test(p) || COMMON.has(p.toLowerCase())) throw badRequest("Password: that password is too common — choose another.");
  const low = p.toLowerCase();
  for (const part of [ctx.username, ctx.email?.split("@")[0], ...(ctx.name ?? "").split(/\s+/)]) {
    const w = (part ?? "").toLowerCase();
    if (w.length >= 4 && low.includes(w)) throw badRequest("Password: don't use your name or username in it.");
  }
}

// ── CSRF (management web app, which signs in with a cookie) ──
export const CSRF_COOKIE = "rd_csrf";
export const CSRF_HEADER = "x-csrf-token";
export const newCsrfToken = () => randomBytes(24).toString("base64url");

/** Double-submit check: the header must equal the readable rd_csrf cookie. Plus the request must come from our own site. */
export function csrfOk(headers: Headers, cookieValue: string | undefined) {
  const sent = headers.get(CSRF_HEADER) ?? "";
  if (!cookieValue || !sent || sent.length !== cookieValue.length) return false;
  if (!timingSafeEqual(Buffer.from(sent), Buffer.from(cookieValue))) return false;
  return sameSite(headers);
}

/** Origin (or Referer) must match this site or one of CORS_ORIGINS. Requests with neither (old clients) are allowed. */
export function sameSite(headers: Headers) {
  const origin = headers.get("origin") ?? (headers.get("referer") ? new URL(headers.get("referer")!).origin : null);
  if (!origin) return true;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  try {
    const o = new URL(origin);
    if (host && o.host === host) return true;
    if (env.corsOrigins.includes(origin)) return true;
    if (!env.isProd && /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(o.hostname)) return true;
  } catch {
    return false;
  }
  return false;
}

/**
 * Client IP. server.ts works out the real address (the socket's, or with TRUST_PROXY the one the proxy appended
 * to X-Forwarded-For) and stamps it into x-rd-client-ip, overwriting anything the client sent.
 */
export function clientIp(headers: Headers): string | null {
  return headers.get("x-rd-client-ip");
}
