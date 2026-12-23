import type { NextResponse } from "next/server";
import { SESSION_COOKIE } from "./auth";
import { CSRF_COOKIE, newCsrfToken } from "./security";

/**
 * Management web sessions use two cookies:
 *  rd_session — the sign-in itself: httpOnly (page scripts can't read it), SameSite=Strict, Secure in production.
 *  rd_csrf    — a random token the page echoes in the x-csrf-token header on every change (CSRF protection).
 */
export function withSession(res: NextResponse, token: string) {
  const secure = process.env.NODE_ENV === "production";
  res.cookies.set(SESSION_COOKIE, token, { httpOnly: true, sameSite: "strict", secure, path: "/", maxAge: 12 * 3600 });
  res.cookies.set(CSRF_COOKIE, newCsrfToken(), { httpOnly: false, sameSite: "strict", secure, path: "/", maxAge: 12 * 3600 });
  return res;
}

export function clearSession(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(CSRF_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
