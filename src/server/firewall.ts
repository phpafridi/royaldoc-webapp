/**
 * IP firewall: addresses on the block list are refused on every request — pages, API and the live connection.
 *
 * Blocks are added
 *  • automatically, when an address keeps attacking:
 *      – 60 failed / throttled sign-ins within an hour       → 1 hour (24 hours if it happened before this week)
 *      – flooding: over the request limit 3 minutes out of 10 → 1 hour
 *      – scanning for weak spots (/.env, /wp-admin, /.git …)  → 24 hours
 *  • by an admin on Security (for a set time or until removed).
 * Addresses in Settings → Security → "Never block" are never blocked (e.g. the office's fixed IP).
 *
 * The list lives in the database (survives restarts, shared by several servers) and is cached in memory,
 * re-read every 5 seconds, so checking a request costs nothing.
 */
import { isIP } from "node:net";
import { db } from "./db";

type Entry = { until: number | null; reason: string };
type State = { blocked: Map<string, Entry>; at: number; loading?: Promise<void>; never: Set<string>; auto: boolean };
const g = globalThis as unknown as { __rdFirewall?: State };
const st: State = (g.__rdFirewall ??= { blocked: new Map(), at: 0, never: new Set(), auto: true });

/** "::ffff:1.2.3.4" → "1.2.3.4"; anything that isn't an address → null. */
export function normIp(ip: string | null | undefined): string | null {
  const v = (ip ?? "").trim().replace(/^::ffff:/, "");
  return isIP(v) ? v : null;
}

async function load() {
  const now = new Date();
  const rows = await db.ipBlock.findMany({ where: { liftedAt: null, OR: [{ until: null }, { until: { gt: now } }] }, select: { ip: true, until: true, reason: true } });
  const m = new Map<string, Entry>();
  for (const r of rows) {
    const prev = m.get(r.ip);
    const until = r.until ? r.until.getTime() : null;
    // keep the longest block: "until removed" (null) beats any date
    if (!prev) m.set(r.ip, { until, reason: r.reason });
    else if (prev.until !== null && (until === null || until > prev.until)) m.set(r.ip, { until, reason: r.reason });
  }
  const set = await db.setting.findMany({ where: { key: { in: ["security.neverBlock", "security.autoBlock"] } } });
  st.never = new Set((set.find((s) => s.key === "security.neverBlock")?.value ?? "").split(/[\s,]+/).map(normIp).filter(Boolean) as string[]);
  st.auto = (set.find((s) => s.key === "security.autoBlock")?.value ?? "true") !== "false";
  st.blocked = m;
  st.at = Date.now();
}

/** Re-reads the list (every 5 s on its own, or right away after a change). */
export async function refreshBlocks(force = false) {
  if (!force && Date.now() - st.at < 5000) return;
  st.loading ??= load().catch((e) => console.error("[firewall]", e)).finally(() => (st.loading = undefined));
  await st.loading;
}

/** Synchronous check for the request path (uses the cached list; triggers a refresh in the background). */
export function blockedReason(ip: string | null): string | null {
  void refreshBlocks();
  const a = normIp(ip);
  if (!a || st.never.has(a)) return null;
  const e = st.blocked.get(a);
  if (!e) return null;
  if (e.until !== null && e.until < Date.now()) return null;
  return e.reason;
}

export const neverBlock = (ip: string | null) => { const a = normIp(ip); return !!a && st.never.has(a); };

/** Adds an automatic block unless one is already active (or the address is on the never-block list). */
export async function autoBlock(ipRaw: string | null, reason: string, minutes: number) {
  const ip = normIp(ipRaw);
  if (!ip) return;
  await refreshBlocks();
  if (!st.auto || st.never.has(ip) || blockedReason(ip)) return;
  const before = await db.ipBlock.count({ where: { ip, auto: true, createdAt: { gt: new Date(Date.now() - 7 * 86400000) } } });
  const mins = before > 0 ? Math.max(minutes, 24 * 60) : minutes; // repeat offenders: at least a day
  await db.ipBlock.create({ data: { ip, reason, auto: true, until: new Date(Date.now() + mins * 60000) } });
  console.warn(`[firewall] blocked ${ip} for ${mins} min: ${reason}`);
  await refreshBlocks(true);
}

// ───────────── per-request guards used by server.ts ─────────────

type Counter = { n: number; win: number; over: number[]; probes: number[] };
const counters = new Map<string, Counter>();
export const FLOOD = { perMinute: 900, strikes: 3 };

/** Counts a request; returns false when this address is over the limit for this minute. */
export function countRequest(ipRaw: string | null): boolean {
  const ip = normIp(ipRaw);
  if (!ip || st.never.has(ip)) return true;
  const now = Date.now(), minute = Math.floor(now / 60000);
  const c = counters.get(ip) ?? { n: 0, win: minute, over: [], probes: [] };
  if (c.win !== minute) { c.win = minute; c.n = 0; }
  c.n++;
  counters.set(ip, c);
  if (counters.size > 50000) for (const [k, v] of counters) if (v.win < minute - 10) counters.delete(k);
  if (c.n === FLOOD.perMinute + 1) {
    c.over = [...c.over.filter((t) => now - t < 10 * 60000), now];
    if (c.over.length >= FLOOD.strikes) void autoBlock(ip, "Flooding the server with requests", 60);
  }
  return c.n <= FLOOD.perMinute;
}

/** Paths only vulnerability scanners ask for. */
const PROBE = /^\/(\.env|\.git|\.aws|\.ssh|\.htaccess|\.DS_Store|wp-(admin|login|content|includes)|wordpress|xmlrpc\.php|phpmyadmin|pma|myadmin|cgi-bin|vendor\/phpunit|actuator|server-status|HNAP1|boaform|config\.(php|json|yml)|backup|\.svn|owa|autodiscover|solr|jenkins|manager\/html)/i;
export function noteProbe(ipRaw: string | null, path: string) {
  if (!PROBE.test(path)) return;
  const ip = normIp(ipRaw);
  if (!ip || st.never.has(ip)) return;
  const now = Date.now();
  const c = counters.get(ip) ?? { n: 0, win: Math.floor(now / 60000), over: [], probes: [] };
  c.probes = [...c.probes.filter((t) => now - t < 10 * 60000), now];
  counters.set(ip, c);
  if (c.probes.length >= 8) void autoBlock(ip, "Scanning for weak spots (/.env, /wp-admin …)", 24 * 60);
}

/** Largest request body accepted: uploads get more room, everything else 2 MB. */
const UPLOADS = /^\/api\/v1\/(business\/expenses(\/[^/]+\/receipt)?|hr\/attendance\/(import|preview)|lab-orders\/[^/]+\/files|me\/avatar|users\/[^/]+\/avatar)\/?$/;
export function maxBody(path: string) {
  return UPLOADS.test(path) ? 24 * 1024 * 1024 : 2 * 1024 * 1024;
}
