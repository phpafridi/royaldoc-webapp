import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { commitImport } from "@/server/hr/attendance";

export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  const b = await body(req, V.importCommit);
  return commitImport(user!, b.file, b.layout, b.remember, ip);
});
