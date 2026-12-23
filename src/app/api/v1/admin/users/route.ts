import { route } from "@/server/http";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";

/** Find app accounts (patients & clinicians) by name, username, phone or email. */
export const GET = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN", "DISPATCHER"]);
  const term = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  return db.user.findMany({
    where: {
      role: { in: ["PATIENT", "CLINICIAN"] },
      deletedAt: null,
      ...(term ? { OR: [{ name: { contains: term, mode: "insensitive" } }, { username: { contains: term.toLowerCase() } }, { phone: { contains: term.replace(/\s/g, "") } }, { email: { contains: term.toLowerCase() } }] } : {}),
    },
    select: { id: true, name: true, username: true, phone: true, email: true, role: true, active: true, lastLoginAt: true, createdAt: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
});
