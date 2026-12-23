import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { saveSalesInvoice } from "@/server/business/sales";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveSalesInvoice(user!, await body(req, V.salesInvoice), ip);
});
