import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { OPS, requireRole } from "@/server/auth";
import { clinicianCandidates } from "@/server/services/bookings";

export const GET = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, OPS);
  return clinicianCandidates(params.id);
});
