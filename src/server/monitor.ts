import { db } from "./db";
import { S } from "./settings";

/**
 * Error capture without a third-party service: every unhandled server error and every crash
 * reported by the apps is stored (ClientError, visible at /admin/errors) and, if ERROR_WEBHOOK_URL
 * is set, posted to Slack/Teams. To use Sentry instead, call Sentry.captureException here.
 */
export async function captureError(err: unknown, context: Record<string, unknown> = {}, source = "server", userId?: string | null) {
  const e = err instanceof Error ? err : new Error(String(err));
  console.error(JSON.stringify({ level: "error", source, message: e.message, stack: e.stack?.split("\n").slice(0, 6).join(" | "), ...context }));
  try {
    await db.clientError.create({
      data: { source, message: e.message.slice(0, 1000), stack: e.stack?.slice(0, 8000), context: JSON.parse(JSON.stringify(context)), userId: userId ?? null },
    });
  } catch {
    // never let monitoring break the request
  }
  const hook = S().errorWebhook;
  if (hook) {
    void fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `🚨 Royal Doctor ${source}: ${e.message}` }) }).catch(() => undefined);
  }
}
