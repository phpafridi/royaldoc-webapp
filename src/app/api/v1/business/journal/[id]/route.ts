import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { entryDetail, updateEntry } from "@/server/business/accounting";

export const GET = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, ["ADMIN"]);
  return entryDetail(params.id);
});

/** Edit a manual entry (date, description, lines). Automatic entries are corrected instead. */
export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return updateEntry(user!, params.id, await body(req, V.journal), ip);
});
