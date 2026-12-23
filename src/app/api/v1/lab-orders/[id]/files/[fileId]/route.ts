import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders, verifyToken } from "@/server/auth";
import { errorResponse, route } from "@/server/http";
import { forbidden, unauthorized } from "@/server/errors";
import { audit } from "@/server/audit";
import { ensureSettings } from "@/server/settings";
import { assertFileAccess, deleteLabFile, readLabFile } from "@/server/services/labFiles";

/**
 * The lab report file. Auth: signed-in staff / clinician / patient (same rules as the results),
 * or ?t= a 10-minute link from POST …/link (what the app opens). ?download=1 saves instead of viewing.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string; fileId: string }> }) {
  try {
    await ensureSettings();
    const { id, fileId } = await ctx.params;
    const t = req.nextUrl.searchParams.get("t");
    let actor: string | null = null;
    if (t) {
      const link = await verifyToken(t, { purpose: "lab_file" });
      const [fid, by] = (link?.id ?? "").split(":");
      if (fid !== fileId) throw forbidden();
      actor = by || null;
    } else {
      const u = await authFromHeaders(req.headers);
      if (!u) throw unauthorized();
      await assertFileAccess(u, id, fileId);
      actor = u.id;
    }
    const { file, data } = await readLabFile(fileId);
    if (file.orderId !== id) throw forbidden();
    await audit(actor, "view", "LabReportFile", file.id, { order: file.order.code, patientId: file.order.patientId }, req.headers.get("x-forwarded-for"));
    const name = encodeURIComponent(file.name);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "content-type": file.type,
        "content-length": String(data.length),
        "content-disposition": `${req.nextUrl.searchParams.get("download") ? "attachment" : "inline"}; filename*=UTF-8''${name}`,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; plugin-types application/pdf; sandbox",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export const DELETE = route<{ id: string; fileId: string }>(async ({ params, user, ip }) => deleteLabFile(user!, params.id, params.fileId, ip));
