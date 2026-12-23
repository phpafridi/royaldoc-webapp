import { route, query } from "@/server/http";
import { requireRole } from "@/server/auth";
import { pickList } from "@/server/business/stock";

/** Items a clinician can record on a visit, with what's in her bag and in the store. ?q= searches, ?kind=MEDICINE for the prescription box. */
export const GET = route(async ({ req, user }) => {
  requireRole(user, ["CLINICIAN", "ADMIN"]);
  const kind = query(req).get("kind");
  return pickList(user!, query(req).get("q")?.trim() || undefined, kind === "MEDICINE" || kind === "CONSUMABLE" ? kind : undefined);
});
