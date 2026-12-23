import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { correctEntry } from "@/server/business/accounting";

/** Correct an automatic entry: it's cancelled by its mirror image and the corrected version is posted. */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return correctEntry(user!, params.id, await body(req, V.journal), ip);
});
