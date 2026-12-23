import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { logDose } from "@/server/services/prescriptions";

/** "Taken" / "Snooze" / "Skip" from the alarm. */
export const POST = route(async ({ req, user }) => {
  const b = await body(req, V.dose);
  return logDose(user!, b.itemId, b.scheduledAt, b.status);
});
