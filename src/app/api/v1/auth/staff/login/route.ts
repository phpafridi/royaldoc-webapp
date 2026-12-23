import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { NextResponse } from "next/server";
import { staffLogin } from "@/server/services/auth";
import { withSession } from "@/server/cookies";

/** Management sign-in (email + password) → session + CSRF cookies (see server/cookies.ts). */
export const POST = route(async ({ req, ip }) => {
  const b = await body(req, V.staffLogin);
  const out = await staffLogin(b.email, b.password, ip);
  const res = NextResponse.json({ user: out.user });
  return withSession(res, out.token);
}, { auth: false });

