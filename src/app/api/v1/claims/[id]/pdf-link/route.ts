import { route } from "@/server/http";
import { db } from "@/server/db";
import { signPurposeToken } from "@/server/auth";
import { forbidden, notFound } from "@/server/errors";
import { isStaff } from "@/server/services/access";

/** A 10-minute download link for the claim PDF (the app prefixes its own server address to `path`). */
export const POST = route<{ id: string }>(async ({ params, user }) => {
  const c = await db.insuranceClaim.findUnique({ where: { id: params.id }, include: { invoice: { include: { patient: true } } } });
  if (!c) throw notFound("Claim");
  if (!isStaff(user!) && c.invoice.billedToId !== user!.id && c.invoice.patient.loginUserId !== user!.id) throw forbidden();
  const t = await signPurposeToken(c.id, "claim_pdf", "10m");
  return { path: `/api/v1/claims/${c.id}/pdf?t=${encodeURIComponent(t)}`, expiresInSeconds: 600 };
});
