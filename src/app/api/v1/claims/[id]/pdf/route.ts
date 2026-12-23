import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders, verifyToken } from "@/server/auth";
import { db } from "@/server/db";
import { errorResponse } from "@/server/http";
import { forbidden, notFound, unauthorized } from "@/server/errors";
import { isStaff } from "@/server/services/access";
import { renderClaimPdf } from "@/server/pdf";
import { audit } from "@/server/audit";
import { ensureSettings } from "@/server/settings";

/** Insurance claim PDF. Auth: bearer/cookie (staff or the payer), or ?t= a 10-minute link from POST /claims/:id/pdf-link. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const { id } = await ctx.params;
    const claim = await db.insuranceClaim.findUnique({ where: { id }, include: { invoice: { include: { patient: true } } } });
    if (!claim) throw notFound("Claim");
    const t = req.nextUrl.searchParams.get("t");
    let actor: string | null = null;
    if (t) {
      const link = await verifyToken(t, { purpose: "claim_pdf" });
      if (link?.id !== id) throw forbidden();
    } else {
      const u = await authFromHeaders(req.headers);
      if (!u) throw unauthorized();
      if (!isStaff(u) && claim.invoice.billedToId !== u.id && claim.invoice.patient.loginUserId !== u.id) throw forbidden();
      actor = u.id;
    }
    const pdf = await renderClaimPdf(id);
    await audit(actor, "download", "InsuranceClaim", id, { via: t ? "link" : "session" });
    return new NextResponse(new Uint8Array(pdf), {
      headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="Claim-${claim.invoice.number}.pdf"`, "cache-control": "private, no-store" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
