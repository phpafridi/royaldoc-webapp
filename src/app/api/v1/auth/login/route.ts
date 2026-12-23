import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { login } from "@/server/services/auth";

/** App sign-in (patients & clinicians): { username, password } → { token, user }. */
export const POST = route(async ({ req, ip }) => {
  const b = await body(req, V.login);
  return login(b.username, b.password, ip);
}, { auth: false });
