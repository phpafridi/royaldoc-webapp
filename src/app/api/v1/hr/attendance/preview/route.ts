import { route, body } from "@/server/http";
import { requireRole } from "@/server/auth";
import * as V from "@/server/hr/schemas";
import { previewImport } from "@/server/hr/attendance";

/** Read a biometric export and show the columns found, before importing. */
export const POST = route(async ({ req, user }) => {
  requireRole(user, ["ADMIN"]);
  const b = await body(req, V.importPreview);
  return previewImport(b.file, b.layout);
});
