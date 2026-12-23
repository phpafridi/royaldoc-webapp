import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { assertPatientAccess, isStaff } from "@/server/services/access";
import { labOrderInclude } from "@/server/services/labs";

export const GET = route<{ id: string }>(async ({ params, user }) => {
  await assertPatientAccess(user!, params.id);
  const rows = await db.labOrder.findMany({ where: { patientId: params.id }, include: labOrderInclude, orderBy: { createdAt: "desc" } });
  // Patients see values only once the lab has released them.
  return isStaff(user!) || user!.role === "CLINICIAN"
    ? rows
    : rows.map((o) => (["RESULTED", "REVIEWED"].includes(o.status) ? o : { ...o, items: o.items.map((i) => ({ ...i, results: [] })), files: [] }));
});
