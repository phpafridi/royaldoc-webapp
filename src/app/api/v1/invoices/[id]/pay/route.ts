import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { payInvoice } from "@/server/services/billing";

export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  const b = await body(req, V.pay);
  return payInvoice(user!, params.id, b.method, b.token, ip);
});
