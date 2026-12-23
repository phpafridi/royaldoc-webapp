import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { badRequest, notFound } from "@/server/errors";
import { addLabTests, removeLabTest } from "@/server/services/labs";

/** Add any number of tests from the catalogue (call again to add more). Lab bill is separate. */
export const POST = route<{ id: string }>(async ({ req, params, user, ip }) => {
  const b = await body(req, V.labTests);
  return addLabTests(user!, params.id, b.tests, b.collected, ip);
});

export const DELETE = route<{ id: string }>(async ({ req, params, user }) => {
  const code = query(req).get("code");
  if (!code) throw badRequest("?code= is required");
  const order = await db.labOrder.findFirst({ where: { bookingId: params.id, status: { in: ["ORDERED", "COLLECTED"] } }, orderBy: { createdAt: "desc" } });
  if (!order) throw notFound("Open lab order");
  return removeLabTest(user!, order.id, code);
});
