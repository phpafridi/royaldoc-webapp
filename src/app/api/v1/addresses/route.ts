import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";

export const GET = route(async ({ user }) =>
  db.address.findMany({ where: { userId: user!.id, NOT: { label: { endsWith: "(removed)" } } }, orderBy: { createdAt: "asc" } }),
);
export const POST = route(async ({ req, user }) => db.address.create({ data: { ...(await body(req, V.addressInput)), userId: user!.id } }));
