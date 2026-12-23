import { route } from "@/server/http";
import { requireRole } from "@/server/auth";
import { undoUse } from "@/server/business/stock";

/** Remove a line recorded by mistake; the items go back where they came from. */
export const DELETE = route<{ id: string; moveId: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["CLINICIAN", "ADMIN"]);
  return undoUse(user!, params.id, params.moveId, ip);
});
