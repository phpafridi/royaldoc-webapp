import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { badRequest, forbidden, unauthorized } from "@/server/errors";
import { ensureSettings } from "@/server/settings";
import { audit } from "@/server/audit";
import { wpsFile } from "@/server/hr/payroll";

/** WPS salary file (SIF) for the bank. Admin only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const u = await authFromHeaders(req.headers);
    if (!u) throw unauthorized();
    if (u.role !== "ADMIN") throw forbidden();
    const { id } = await ctx.params;
    if (!id) throw badRequest("Missing id");
    const f = await wpsFile(id);
    await audit(u.id, "download", "PayrollRun", id, { wps: true });
    return new NextResponse(f.text, { headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": `attachment; filename="${f.name}"`, "cache-control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
