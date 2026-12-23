import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { db } from "@/server/db";

/** Full test catalogue with components and reference ranges. ?q= searches code and name. */
export const GET = route(async ({ req }) => {
  const q = query(req).get("q")?.trim();
  const terms = q ? q.split(/[ ,]+/).filter(Boolean) : [];
  return db.labTest.findMany({
    where: { active: true, ...(terms.length ? { OR: terms.flatMap((t) => [{ name: { contains: t, mode: "insensitive" as const } }, { code: { contains: t, mode: "insensitive" as const } }]) } : {}) },
    include: { components: { orderBy: { sortOrder: "asc" } } },
    orderBy: { name: "asc" },
  });
});
