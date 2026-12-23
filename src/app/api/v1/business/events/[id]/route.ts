import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { deleteEvent, saveEvent } from "@/server/business/calendar";

export const PUT = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return saveEvent(user!, { ...(await body(req, V.event)), id: params.id }, ip);
});
export const DELETE = route<{ id: string }>(async ({ params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return deleteEvent(user!, params.id, ip).then(() => ({ ok: true }));
});
