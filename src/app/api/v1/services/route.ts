import { route } from "@/server/http";
import { db } from "@/server/db";

export const GET = route(async () => db.service.findMany({ where: { active: true }, orderBy: { sortOrder: "asc" } }), { auth: false });
