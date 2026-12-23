import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { badRequest, forbidden, notFound } from "@/server/errors";
import { isStaff } from "@/server/services/access";
import { emailInvoice } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ params, user }) => {
  const inv = await db.invoice.findUnique({ where: { id: params.id }, include: { patient: true, billedTo: true } });
  if (!inv) throw notFound("Invoice");
  if (!isStaff(user!) && inv.billedToId !== user!.id && inv.patient.loginUserId !== user!.id) throw forbidden();
  if (!inv.billedTo.email) throw badRequest("Add an email address in your account first");
  await emailInvoice(inv.id, "copy");
  return { ok: true, to: inv.billedTo.email };
});
