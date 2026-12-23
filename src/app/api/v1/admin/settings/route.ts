import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { saveSettings, settingsForAdmin, systemInfo } from "@/server/settings";
import { audit } from "@/server/audit";

export const GET = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  return { settings: await settingsForAdmin(), system: systemInfo() };
});

/** { changes: { "company.trn": "100…", "mail.smtpUrl": "smtp://…", "billing.vatRate": null } } — null resets to .env/default. */
export const PUT = route(async ({ req, user, ip }) => {
  requireRole(user, ["ADMIN"]);
  const changed = await saveSettings(user!.id, (await body(req, V.settingsSave)).changes);
  await audit(user!.id, "update", "Settings", null, { keys: changed }, ip);
  return { settings: await settingsForAdmin(), system: systemInfo() };
});
