import { route, body, query } from "@/server/http";
import * as V from "@/server/validation";
import { authFromHeaders } from "@/server/auth";
import { captureError } from "@/server/monitor";
import { tooMany } from "@/server/errors";

const hits = new Map<string, number[]>();

/** Crash reports from the mobile app and the management app (stored, see /admin/errors). */
export const POST = route(async ({ req, ip }) => {
  const key = ip ?? "unknown";
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60000);
  if (recent.length >= 30) throw tooMany("Too many reports");
  hits.set(key, [...recent, now]);
  const b = await body(req, V.clientError);
  const u = await authFromHeaders(req.headers);
  const err = Object.assign(new Error(b.message), { stack: b.stack });
  await captureError(err, { ...(b.context ?? {}), platform: b.platform, appVersion: b.appVersion }, b.source, u?.id);
  return { ok: true };
}, { auth: false });
