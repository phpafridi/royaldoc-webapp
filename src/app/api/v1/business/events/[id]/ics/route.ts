import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { forbidden, unauthorized } from "@/server/errors";
import { ensureSettings } from "@/server/settings";
import { eventIcs } from "@/server/business/calendar";

/** Calendar event as an .ics file (add to phone / Outlook). Command center (admin) only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const u = await authFromHeaders(req.headers);
    if (!u) throw unauthorized();
    if (u.role !== "ADMIN") throw forbidden();
    const { id } = await ctx.params;
    const ics = await eventIcs(id);
    return new NextResponse(ics, { headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="royal-doctor-event.ics"`, "cache-control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
