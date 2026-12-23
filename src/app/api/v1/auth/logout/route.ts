import { NextResponse } from "next/server";
import { route } from "@/server/http";
import { clearSession } from "@/server/cookies";

export const POST = route(async () => clearSession(NextResponse.json({ ok: true })), { auth: false });
