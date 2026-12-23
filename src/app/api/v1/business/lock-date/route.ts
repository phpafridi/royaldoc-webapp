import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { setLockDate } from "@/server/business/accounting";

export const PUT = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return (async () => { await setLockDate(user!, (await body(req, V.lockDate)).date, ip); return { ok: true }; })();
});
