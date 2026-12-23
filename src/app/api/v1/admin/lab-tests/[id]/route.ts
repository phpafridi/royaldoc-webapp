import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { deleteLabTest, getLabTest, updateLabTest } from "@/server/services/catalogue";
import { db } from "@/server/db";
import { audit } from "@/server/audit";

export const GET = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, ["ADMIN"]);
  return getLabTest(params.id);
});

/** Full update (all fields + measured values), or a quick change: { priceAed } / { active }. */
export const PATCH = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  const raw = await req.json().catch(() => ({}));
  if (raw && typeof raw === "object" && !("components" in raw)) {
    const quick = V.labTestPatch.parse(raw);
    const t = await db.labTest.update({ where: { id: params.id }, data: quick });
    await audit(user!.id, "update", "LabTest", params.id, quick, ip);
    return t;
  }
  return updateLabTest(user!, params.id, V.labTestInput.parse(raw));
});

export const DELETE = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, ["ADMIN"]);
  return deleteLabTest(user!, params.id);
});
