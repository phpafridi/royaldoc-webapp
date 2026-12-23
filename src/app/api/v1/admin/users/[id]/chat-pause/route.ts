import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { setChatPause } from "@/server/services/support";

/** Do not disturb: { hours: 4 } pauses this person's chat for 4 hours, { hours: null } until turned back on, { hours: 0 } resumes. */
export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN", "DISPATCHER"]);
  return setChatPause(user!, params.id, await body(req, V.chatPause), ip);
});
