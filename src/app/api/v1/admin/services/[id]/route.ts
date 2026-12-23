import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { deleteService, updateService } from "@/server/services/catalogue";

export const PATCH = route<{ id: string }>(async ({ req, params, user }) => {
  requireRole(user, ["ADMIN"]);
  return updateService(user!, params.id, await body(req, V.serviceInput.partial()));
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, ["ADMIN"]);
  return deleteService(user!, params.id);
});
