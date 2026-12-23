import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { completeProfile } from "@/server/services/profile";

/** First-time profile after registration (also used to update it later): personal details + home address with map pin. */
export const PUT = route(async ({ req, user, ip }) => {
  const b = await body(req, V.profileSetup);
  return completeProfile(user!, { ...b, email: b.email || null }, ip);
});
