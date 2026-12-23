import { route, body } from "@/server/http";
import * as V from "@/server/business/schemas";
import { bookFromWebsite } from "@/server/services/publicBooking";

/** Book a home visit from the website (no app, no sign-in). Returns the booking code and a private link to follow it. */
export const POST = route(async ({ req, ip }) => {
  const input = await body(req, V.publicBooking);
  return bookFromWebsite({ ...input, email: input.email || null, patientName: input.patientName ?? null, symptoms: input.symptoms ?? null, address: { ...input.address, notes: input.address.notes ?? null } }, ip);
}, { auth: false });
