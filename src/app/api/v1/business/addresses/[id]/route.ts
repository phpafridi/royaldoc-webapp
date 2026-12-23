import { z } from "zod";
import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { badRequest, notFound } from "@/server/errors";
import { publishBooking } from "@/server/services/bookings";

const fix = z.object({ lat: z.number(), lng: z.number() });

/** Set the exact map point of a patient's address (e.g. from the location they shared on WhatsApp). */
export const PATCH = route<{ id: string }>(async ({ req, params, user, ip }) => {
  requireRole(user, ["ADMIN", "DISPATCHER"]);
  const { lat, lng } = await body(req, fix);
  if (!(lat > 22 && lat < 27 && lng > 51 && lng < 57)) throw badRequest("Put the pin inside the UAE");
  const a = await db.address.findUnique({ where: { id: params.id } });
  if (!a) throw notFound("Address");
  await db.address.update({ where: { id: a.id }, data: { lat, lng, locationQuality: "pin" } });
  await audit(user!.id, "set_location", "Address", a.id, { from: [a.lat, a.lng], to: [lat, lng] }, ip);
  // open visits at this address: refresh Dispatch, the clinician's app and the visit page
  for (const b of await db.booking.findMany({ where: { addressId: a.id, status: { notIn: ["COMPLETED", "CANCELLED"] } }, select: { id: true } })) await publishBooking(b.id);
  return { ok: true };
});
