import { route } from "@/server/http";
import { requireRole } from "@/server/auth";
import { liftBlock } from "@/server/services/securityAdmin";

/** Unblock an address (every active block of that address is lifted). */
export const DELETE = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return liftBlock(user!, params.id, ip);
});
