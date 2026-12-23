import { route } from "@/server/http";
import { requireRole } from "@/server/auth";
import { cancelAdvance } from "@/server/hr/advances";

/** Cancel an advance entered by mistake (only while nothing has been deducted). */
export const POST = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return cancelAdvance(user!, params.id, ip);
});
