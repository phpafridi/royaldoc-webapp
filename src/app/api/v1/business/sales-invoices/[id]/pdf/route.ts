import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { forbidden, unauthorized } from "@/server/errors";
import { ensureSettings } from "@/server/settings";
import { audit } from "@/server/audit";
import { salesInvoicePdf } from "@/server/business/pdf";

/** Customer tax invoice PDF. Command center (admin) only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const u = await authFromHeaders(req.headers);
    if (!u) throw unauthorized();
    if (u.role !== "ADMIN") throw forbidden();
    const { id } = await ctx.params;
    const f = await salesInvoicePdf(id);
    await audit(u.id, "download", "SalesInvoice", id, {});
    return new NextResponse(new Uint8Array(f.data), { headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${f.name}"`, "cache-control": "private, no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
