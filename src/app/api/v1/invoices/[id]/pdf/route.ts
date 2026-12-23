import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders, verifyToken } from "@/server/auth";
import { db } from "@/server/db";
import { errorResponse } from "@/server/http";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { isStaff } from "@/server/services/access";
import { renderInvoicePdf } from "@/server/pdf";
import { audit } from "@/server/audit";
import { ensureSettings } from "@/server/settings";

/** Tax invoice PDF. Auth: bearer/cookie, or ?t= a 10-minute link from POST /invoices/:id/pdf-link. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const { id } = await ctx.params;
    const t = req.nextUrl.searchParams.get("t");
    let allowed = false;
    let actor: string | null = null;
    if (t) {
      const link = await verifyToken(t, { purpose: "invoice_pdf" });
      allowed = link?.id === id;
    } else {
      const u = await authFromHeaders(req.headers);
      if (!u) throw unauthorized();
      const inv = await db.invoice.findUnique({ where: { id }, include: { patient: true } });
      if (!inv) throw notFound("Invoice");
      allowed = isStaff(u) || inv.billedToId === u.id || inv.patient.loginUserId === u.id;
      actor = u.id;
    }
    if (!allowed) throw forbidden();
    const inv = await db.invoice.findUnique({ where: { id }, select: { number: true } });
    if (!inv) throw notFound("Invoice");
    const pdf = await renderInvoicePdf(id);
    await audit(actor, "download", "Invoice", id, { via: t ? "link" : "session" });
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="${inv.number}.pdf"`, "cache-control": "private, no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
