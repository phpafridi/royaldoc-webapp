import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { getLabOrder } from "@/server/services/labs";
import { isStaff } from "@/server/services/access";

export const GET = route<{ id: string }>(async ({ params, user }) => {
  const o = await getLabOrder(user!, params.id);
  if (!isStaff(user!) && user!.role !== "CLINICIAN" && !["RESULTED", "REVIEWED"].includes(o.status)) {
    return { ...o, items: o.items.map((i) => ({ ...i, results: [] })), files: [] };
  }
  return o;
});
