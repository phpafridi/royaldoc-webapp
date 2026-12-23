import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { setReminders } from "@/server/services/prescriptions";

/** Turn alarms on/off. Only the patient's own phone (their login) can do this. Returns this phone's schedule. */
export const PUT = route<{ id: string }>(async ({ req, params, user }) => {
  const b = await body(req, V.reminders);
  return setReminders(user!, params.id, b.items, b.sound);
});
