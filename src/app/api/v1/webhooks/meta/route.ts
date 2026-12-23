import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "node:crypto";
import { ensureSettings, S } from "@/server/settings";
import { leadFromForm } from "@/server/business/sales";
import { mapMetaFields } from "@/server/business/meta";

/**
 * Meta (Facebook / Instagram) Lead Ads → CRM.
 * In your Meta app: Webhooks › Page › subscribe to "leadgen" with this URL and the verify token from
 * Settings › CRM & Meta ads. Each new lead is read from the Graph API with the Page access token.
 */
export async function GET(req: NextRequest) {
  await ensureSettings();
  const u = new URL(req.url);
  const ok = u.searchParams.get("hub.mode") === "subscribe" && !!S().meta.verifyToken && u.searchParams.get("hub.verify_token") === S().meta.verifyToken;
  return ok ? new NextResponse(u.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "content-type": "text/plain" } }) : new NextResponse("Forbidden", { status: 403 });
}

/** Graph API base (overridable for tests). */
const GRAPH = (process.env.META_GRAPH_URL || "https://graph.facebook.com/v21.0").replace(/\/$/, "");

type Change = { field: string; value: { leadgen_id?: string; form_id?: string; ad_id?: string; page_id?: string; created_time?: number } };

export async function POST(req: NextRequest) {
  await ensureSettings();
  const raw = await req.text();
  const { appSecret, pageToken } = S().meta;
  // Only Meta knows the app secret: check the signature so nobody else can post fake leads.
  if (!appSecret) return new NextResponse("Meta app secret not set", { status: 503 });
  const sig = req.headers.get("x-hub-signature-256") ?? "";
  const want = "sha256=" + createHmac("sha256", appSecret).update(raw).digest("hex");
  if (sig.length !== want.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return new NextResponse("Bad signature", { status: 401 });

  let payload: { object?: string; entry?: { changes?: Change[] }[] };
  try { payload = JSON.parse(raw); } catch { return new NextResponse("Bad JSON", { status: 400 }); }
  const ids = (payload.entry ?? []).flatMap((e) => (e.changes ?? []).filter((c) => c.field === "leadgen").map((c) => c.value.leadgen_id)).filter((x): x is string => !!x);

  let created = 0;
  for (const id of ids) {
    try {
      if (!pageToken) throw new Error("Page access token not set (Settings › CRM & Meta ads)");
      const res = await fetch(`${GRAPH}/${encodeURIComponent(id)}?fields=field_data,created_time,ad_name,campaign_name,form_id,platform&access_token=${encodeURIComponent(pageToken)}`, { signal: AbortSignal.timeout(10000) });
      const lead = await res.json();
      if (!res.ok) throw new Error(lead?.error?.message ?? `Graph API ${res.status}`);
      let formName: string | null = null;
      if (lead.form_id) {
        const f = await fetch(`${GRAPH}/${encodeURIComponent(lead.form_id)}?fields=name&access_token=${encodeURIComponent(pageToken)}`, { signal: AbortSignal.timeout(8000) }).then((r) => r.json()).catch(() => null);
        formName = f?.name ?? null;
      }
      const m = mapMetaFields(lead.field_data ?? []);
      const r = await leadFromForm({
        name: m.name || "Meta lead", phone: m.phone || "", email: m.email, interest: m.interest, area: m.area, message: m.message,
        source: lead.platform === "ig" ? "Meta ad · Instagram" : "Meta ad", campaign: lead.campaign_name ?? null, adName: lead.ad_name ?? null, formName, metaLeadId: id, answers: m.answers,
      });
      if (!r.duplicate) created++;
    } catch (e) {
      console.error("[meta-leads]", id, (e as Error).message);
    }
  }
  // Always 200 so Meta doesn't keep retrying; failures are in the server log.
  return NextResponse.json({ ok: true, received: ids.length, created });
}
