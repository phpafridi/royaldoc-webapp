import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { setQuoteStatus } from "@/server/business/sales";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return (async () => setQuoteStatus(user!, params.id, (await body(req, V.quoteStatus)).status, ip))();
});
