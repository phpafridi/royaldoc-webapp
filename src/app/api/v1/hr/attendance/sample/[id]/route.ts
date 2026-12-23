import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { ensureSettings } from "@/server/settings";
import { attendanceSample } from "@/server/hr/documents";

/** Sample attendance file: punches.xlsx · daily.csv · attlog.dat. Admin only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const u = await authFromHeaders(req.headers);
    if (!u) throw unauthorized();
    if (u.role !== "ADMIN") throw forbidden();
    const { id } = await ctx.params;
    if (!["punches.xlsx", "daily.csv", "attlog.dat"].includes(id)) throw notFound("Sample");
    const f = await attendanceSample(id as "punches.xlsx");
    return new NextResponse(new Uint8Array(f.data), { headers: { "content-type": f.type, "content-disposition": `attachment; filename="${f.name}"`, "cache-control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
