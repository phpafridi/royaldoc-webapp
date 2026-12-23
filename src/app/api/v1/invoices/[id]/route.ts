import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { forbidden, notFound } from "@/server/errors";
import { isStaff } from "@/server/services/access";
import { invoiceInclude } from "@/server/services/billing";

export const GET = route<{ id: string }>(async ({ params, user }) => {
  const inv = await db.invoice.findUnique({
    where: { id: params.id },
    include: { ...invoiceInclude, patient: true, booking: { select: { id: true, code: true, service: { select: { name: true, nameAr: true } } } }, labOrder: { select: { id: true, code: true, collectedAt: true } } },
  });
  if (!inv) throw notFound("Invoice");
  if (!isStaff(user!) && inv.billedToId !== user!.id && inv.patient.loginUserId !== user!.id) throw forbidden();
  return inv;
});
