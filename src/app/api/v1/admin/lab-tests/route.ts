import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { createLabTest } from "@/server/services/catalogue";

export const POST = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  return createLabTest(user!, await body(req, V.labTestInput));
});
