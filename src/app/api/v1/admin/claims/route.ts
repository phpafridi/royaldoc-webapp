import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import type { ClaimStatus } from "@/generated/prisma/enums.ts";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";

export const GET = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN", "FINANCE"]);
  const st = query(req).get("status")?.split(",").filter(Boolean) as ClaimStatus[] | undefined;
  return db.insuranceClaim.findMany({
    where: st?.length ? { status: { in: st } } : {},
    include: { invoice: { include: { patient: { select: { name: true } }, booking: { select: { id: true, code: true } } } }, decidedBy: { select: { name: true } } },
    orderBy: { submittedAt: "desc" },
    take: 200,
  });
});
