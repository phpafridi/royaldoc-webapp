import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { syncLedger } from "@/server/business/accounting";

export const POST = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return syncLedger().then((posted) => ({ posted }));
});
