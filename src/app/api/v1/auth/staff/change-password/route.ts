import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { NextResponse } from "next/server";
import { STAFF, requireRole } from "@/server/auth";
import { changePassword } from "@/server/services/staff";
import { withSession } from "@/server/cookies";

/** Changes the password, signs out every other device, and renews this browser's session. */
export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, STAFF);
  const b = await body(req, V.changePassword);
  const out = await changePassword(user!, b.current, b.next, ip);
  return withSession(NextResponse.json({ ok: true }), out.token);
});
