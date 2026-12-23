import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { createService } from "@/server/services/catalogue";

export const GET = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return db.service.findMany({ orderBy: { sortOrder: "asc" }, include: { _count: { select: { bookings: true } } } });
});

export const POST = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  return createService(user!, await body(req, V.serviceInput));
});
