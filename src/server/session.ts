import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Role } from "@/generated/prisma/enums.ts";
import { SESSION_COOKIE, STAFF, verifyToken, type AuthUser } from "./auth";
import { ensureSettings } from "./settings";

/** Management app: current staff user from the session cookie, or redirect to the sign-in page. */
export async function requireStaff(roles: Role[] = STAFF): Promise<AuthUser> {
  await ensureSettings();
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await verifyToken(token);
  if (!user || !STAFF.includes(user.role)) redirect("/admin/login");
  if (!roles.includes(user.role)) redirect("/admin?denied=1");
  return user;
}
