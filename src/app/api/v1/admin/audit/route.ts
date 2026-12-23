import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";

export const GET = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  const sp = query(req);
  return db.auditLog.findMany({
    where: { ...(sp.get("entity") ? { entity: sp.get("entity")! } : {}), ...(sp.get("entityId") ? { entityId: sp.get("entityId")! } : {}) },
    include: { actor: { select: { name: true, role: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
});
