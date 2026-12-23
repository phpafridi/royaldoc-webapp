import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";
import { deleteMyAccount } from "@/server/services/account";
import { meViewAsync } from "@/server/services/profile";
import { conflict } from "@/server/errors";

export const GET = route(async ({ user }) => {
  const u = await db.user.findUniqueOrThrow({ where: { id: user!.id }, include: { clinician: true } });
  return { ...(await meViewAsync(u)), clinician: u.clinician };
});

export const PATCH = route(async ({ req, user }) => {
  const b = await body(req, V.updateMe2);
  if (b.email) {
    const taken = await db.user.findFirst({ where: { email: b.email.toLowerCase(), id: { not: user!.id } } });
    if (taken) throw conflict("This email is used by another account");
  }
  const u = await db.user.update({ where: { id: user!.id }, data: { ...b, email: b.email === undefined ? undefined : b.email?.toLowerCase() ?? null } });
  return meViewAsync(u);
});

/** Delete my account (App Store / Play requirement). Body: { "confirm": "DELETE" } */
export const DELETE = route(async ({ req, user, ip }) => {
  await body(req, V.deleteMe);
  return deleteMyAccount(user!, ip);
});
