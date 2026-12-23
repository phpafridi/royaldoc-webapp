import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";

export const GET = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return db.clientError.findMany({ include: { user: { select: { name: true, role: true } } }, orderBy: { createdAt: "desc" }, take: 200 });
});
