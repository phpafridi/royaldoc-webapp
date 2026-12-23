import { NextResponse, type NextRequest } from "next/server";
import { authFromHeaders, verifyToken } from "@/server/auth";
import { errorResponse } from "@/server/http";
import { notFound, unauthorized } from "@/server/errors";
import { readAvatar } from "@/server/avatars";

/** Profile picture. Needs a signed link (?t=, from avatarUrl) or a signed-in session (web control centre). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    const t = req.nextUrl.searchParams.get("t");
    const ok = t ? (await verifyToken(t, { purpose: "avatar" }))?.id === id : !!(await authFromHeaders(req.headers));
    if (!ok) throw unauthorized();
    const a = await readAvatar(id);
    if (!a) throw notFound("Photo");
    return new NextResponse(new Uint8Array(a.buf), {
      headers: { "content-type": a.mime, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'" },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
