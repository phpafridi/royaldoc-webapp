import { route, query } from "@/server/http";
import { requireRole } from "@/server/auth";
import { db } from "@/server/db";

/** Appointments: find an app account by name, phone or username → its family members and saved addresses. */
export const GET = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  const q = query(req).get("q")?.trim() ?? "";
  if (q.length < 2) return [];
  const digits = q.replace(/\D/g, "");
  const users = await db.user.findMany({
    where: {
      role: "PATIENT", active: true, deletedAt: null,
      OR: [
        { name: { contains: q, mode: "insensitive" } },
        { username: { contains: q.toLowerCase() } },
        ...(digits.length >= 4 ? [{ phone: { contains: digits.slice(-9) } }] : []),
        { managedPatients: { some: { name: { contains: q, mode: "insensitive" } } } },
      ],
    },
    include: { managedPatients: { orderBy: { createdAt: "asc" } }, addresses: { where: { NOT: { label: "(removed)" } }, orderBy: { createdAt: "asc" } } },
    take: 12,
  });
  return users.map((u) => ({
    id: u.id, name: u.name, phone: u.phone, username: u.username,
    patients: u.managedPatients.map((p) => ({ id: p.id, name: p.name, relation: p.relation, insurer: p.insurer })),
    addresses: u.addresses.map((a) => ({ id: a.id, label: a.label, line: `${a.line1}, ${a.area}` })),
  }));
});
