import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { useOnVisit, visitSupplies } from "@/server/business/stock";

/** Medicines and consumables used on this visit (clinician on the visit, or admin). */
export const GET = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, ["CLINICIAN", "ADMIN"]);
  return visitSupplies(user!, params.id);
});

/** Record items used: taken from the clinician's bag first, then the store (first expiry first). */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["CLINICIAN", "ADMIN"]);
  return useOnVisit(user!, params.id, await body(req, V.useSupply), ip);
});
