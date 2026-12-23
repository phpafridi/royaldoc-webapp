import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/business/schemas";
import { accountsForLead, bookFromLead } from "@/server/business/leadBooking";

/** App accounts that match this lead (same mobile / email / linked customer). */
export const GET = route<{ id: string }>(async ({ params, user }) => {
  requireRole(user, ["ADMIN"]);
  return { accounts: await accountsForLead(params.id) };
});

/** Book a home visit for this lead (creating the app account and address if needed). */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  return bookFromLead(user!, params.id, await body(req, V.leadBooking), ip);
});
