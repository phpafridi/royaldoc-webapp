import { z } from "zod";
import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import { addBlock, securityOverview } from "@/server/services/securityAdmin";

const block = z.object({ ip: z.string().trim().min(2).max(64), minutes: z.number().int().min(5).max(525600).nullable().default(null), reason: z.string().trim().max(200).nullish() });

export const GET = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return securityOverview();
});

/** Block an address: { ip, minutes (null = until removed), reason }. */
export const POST = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return addBlock(user!, await body(req, block), ip);
});
