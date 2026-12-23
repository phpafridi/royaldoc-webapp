import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { saveSalesInvoice } from "@/server/business/sales";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveSalesInvoice(user!, { ...(await body(req, V.salesInvoice)), id: params.id }, ip);
});
