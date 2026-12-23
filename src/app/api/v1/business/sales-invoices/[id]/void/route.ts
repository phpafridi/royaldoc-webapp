import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { voidSalesInvoice } from "@/server/business/sales";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return (async () => voidSalesInvoice(user!, params.id, (await body(req, V.voidReason)).reason, ip))();
});
