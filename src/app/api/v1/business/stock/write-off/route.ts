import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { writeOffExpired } from "@/server/business/stock";

export const POST = route(async ({ user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return writeOffExpired(user!, ip);
});
