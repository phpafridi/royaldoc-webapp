import { route, body } from "@/server/http";
import * as V from "@/server/validation";
import { requireRole } from "@/server/auth";
import { badRequest } from "@/server/errors";
import { S } from "@/server/settings";

export const POST = route(async ({ user }) => {
  requireRole(user, ["ADMIN"]);
  const hook = S().errorWebhook;
  if (!hook) throw badRequest("Set the webhook URL first");
  const r = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "✅ Royal Doctor: test alert from the management app" }) }).catch(() => null);
  if (!r?.ok) throw badRequest(`The webhook did not accept the message${r ? ` (HTTP ${r.status})` : ""}`);
  return { ok: true };
});
