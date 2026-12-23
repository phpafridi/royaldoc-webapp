import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { resetWithToken } from "@/server/services/staff";

export const POST = route(async ({ req, ip }) => {
  const b = await body(req, V.reset);
  return resetWithToken(b.token, b.password, ip);
}, { auth: false });
