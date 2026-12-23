import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { badRequest, forbidden, unauthorized } from "@/server/errors";
import { ensureSettings } from "@/server/settings";
import { audit } from "@/server/audit";
import { payrollXlsx } from "@/server/hr/documents";

/** Payroll and attendance as Excel. Admin only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const u = await authFromHeaders(req.headers);
    if (!u) throw unauthorized();
    if (u.role !== "ADMIN") throw forbidden();
    const { id } = await ctx.params;
    if (!id) throw badRequest("Missing id");
    const f = await payrollXlsx(id);
    await audit(u.id, "download", "PayrollRun", id, { xlsx: true });
    return new NextResponse(new Uint8Array(f.data), { headers: { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "content-disposition": `attachment; filename="${f.name}"`, "cache-control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
