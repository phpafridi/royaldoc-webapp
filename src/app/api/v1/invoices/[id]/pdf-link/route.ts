import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { S } from "@/server/settings";
import { signPurposeToken } from "@/server/auth";
import { forbidden, notFound } from "@/server/errors";
import { isStaff } from "@/server/services/access";

/** A 10-minute link the app opens in the phone's browser / PDF viewer (no sign-in needed while it lasts). */
export const POST = route<{ id: string }>(async ({ params, user }) => {
  const inv = await db.invoice.findUnique({ where: { id: params.id }, include: { patient: true } });
  if (!inv) throw notFound("Invoice");
  if (!isStaff(user!) && inv.billedToId !== user!.id && inv.patient.loginUserId !== user!.id) throw forbidden();
  const t = await signPurposeToken(inv.id, "invoice_pdf", "10m");
  const path = `/api/v1/invoices/${inv.id}/pdf?t=${encodeURIComponent(t)}`;
  // `path` is relative so the app uses the server it is connected to; `url` (public address) for emails/sharing.
  return { path, url: `${S().appUrl}${path}`, expiresInSeconds: 600 };
});
