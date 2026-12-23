import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import type { LabOrderStatus, Prisma } from "@/generated/prisma/client.ts";
import { db } from "@/server/db";
import { forbidden } from "@/server/errors";
import { isStaff } from "@/server/services/access";
import { labOrderInclude } from "@/server/services/labs";

/** Lab queue (staff, ?status=COLLECTED,IN_LAB) or a clinician's results to review (?review=1). */
export const GET = route(async ({ req, user }) => {
  const sp = query(req);
  const where: Prisma.LabOrderWhereInput = {};
  const status = sp.get("status")?.split(",").filter(Boolean) as LabOrderStatus[] | undefined;
  if (status?.length) where.status = { in: status };
  if (user!.role === "CLINICIAN") {
    where.orderedById = user!.id;
    if (sp.get("review")) where.status = "RESULTED";
  } else if (!isStaff(user!)) throw forbidden();
  return db.labOrder.findMany({ where, include: labOrderInclude, orderBy: { createdAt: "desc" }, take: 100 });
});
