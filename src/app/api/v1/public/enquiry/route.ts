import { route, body } from "@/server/http";
import * as V from "@/server/business/schemas";
import { leadFromForm } from "@/server/business/sales";
import { tooMany } from "@/server/errors";

/** Rough per-IP limit for the public form: 5 sends per 10 minutes. */
const hits = new Map<string, number[]>();
function limit(ip: string | null) {
  const key = ip ?? "unknown";
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < 10 * 60_000);
  if (list.length >= 5) throw tooMany("Thanks — we already have your details. We'll call you shortly.");
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.delete(hits.keys().next().value!);
}

/** Facebook / Instagram (utm_source or fbclid) → "Meta ad"; Google → "Google ad"; otherwise "Website". */
function sourceOf(utm?: { source?: string; medium?: string; fbclid?: string }) {
  const s = (utm?.source ?? "").toLowerCase();
  if (utm?.fbclid || /facebook|instagram|meta|^fb$|^ig$/.test(s)) return "Meta ad";
  if (/google|gclid|adwords/.test(s)) return "Google ad";
  if (/tiktok/.test(s)) return "TikTok ad";
  if (/snap/.test(s)) return "Snapchat ad";
  return s ? `Website · ${s}` : "Website";
}

/** The public enquiry form (/enquiry) — the landing page for ads. Creates a CRM lead. */
export const POST = route(async ({ req, ip }) => {
  const input = await body(req, V.enquiry);
  if (input.website) return { ok: true }; // a bot filled the hidden field
  limit(ip);
  const { lead, duplicate } = await leadFromForm({
    name: input.name, phone: input.phone, email: input.email || null, interest: input.interest, area: input.area, message: input.message, bestTime: input.bestTime,
    source: sourceOf(input.utm), campaign: input.utm?.campaign ?? null, adName: input.utm?.content ?? null, formName: "Website enquiry form",
  });
  return { ok: true, ref: lead.id.slice(-6).toUpperCase(), duplicate };
}, { auth: false });
