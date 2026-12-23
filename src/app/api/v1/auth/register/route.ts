import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { register } from "@/server/services/auth";

/** Create a patient account: { name, username, password, phone?, email? } → { token, user }. */
export const POST = route(async ({ req, ip }) => {
  const b = await body(req, V.register);
  return register({ ...b, email: b.email || null }, ip);
}, { auth: false });
