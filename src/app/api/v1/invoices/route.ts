import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import type { InvoiceKind, InvoiceStatus, Prisma } from "@/generated/prisma/client.ts";
import { db } from "@/server/db";
import { isStaff } from "@/server/services/access";
import { invoiceInclude } from "@/server/services/billing";

/** "My bills": visit and lab invoices, kept separate. Staff: ?kind=VISIT|LAB&status=ISSUED|PAID */
export const GET = route(async ({ req, user }) => {
  const sp = query(req);
  const where: Prisma.InvoiceWhereInput = {};
  if (sp.get("kind")) where.kind = sp.get("kind") as InvoiceKind;
  if (sp.get("status")) where.status = sp.get("status") as InvoiceStatus;
  if (!isStaff(user!)) where.OR = [{ billedToId: user!.id }, { patient: { loginUserId: user!.id } }];
  return db.invoice.findMany({
    where,
    include: { ...invoiceInclude, patient: { select: { id: true, name: true } }, booking: { select: { id: true, code: true } } },
    orderBy: { issuedAt: "desc" },
    take: 100,
  });
});
