import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { forbidden, unauthorized } from "@/server/errors";
import { ensureSettings } from "@/server/settings";
import { audit } from "@/server/audit";
import { readReceipt } from "@/server/business/purchase";

/** Expense receipt (photo or PDF). Command center (admin) only. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    await ensureSettings();
    const u = await authFromHeaders(req.headers);
    if (!u) throw unauthorized();
    if (u.role !== "ADMIN") throw forbidden();
    const { id } = await ctx.params;
    const f = await readReceipt(id);
    await audit(u.id, "download", "Expense", id, { receipt: true });
    return new NextResponse(new Uint8Array(f.data), { headers: { "content-type": f.type, "content-disposition": `inline; filename="${f.name}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox" } });
  } catch (e) {
    return errorResponse(e);
  }
}
