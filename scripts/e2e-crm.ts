/**
 * This round: app sign-ups become customers; public enquiry form → CRM lead (ad source, duplicates, honeypot);
 * Meta Lead Ads webhook (verify, signature, Graph lookup → lead, idempotent); CRM activities with outcome and
 * next follow-up; Won → customer (linked to the app account by phone); prescriptions from stock (deducted,
 * cost booked, all-or-nothing); place search / labels; hour-and-minute durations.
 * Run against a server started with META_GRAPH_URL=http://127.0.0.1:4599 :  npm run test:crm
 */
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { BASE, login, ok, staffLogin } from "./e2e-flow";
import { labelFromAddress } from "../src/server/geo";
import { mapMetaFields } from "../src/server/business/meta";
import { duration } from "../src/app/(admin)/admin/_lib/format";

type S = { token?: string; cookie?: string; csrf?: string } | null;
async function api(s: S, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}), ...extra },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: (ct.includes("json") ? await res.json() : await res.text()) as any };
}
const must = async (p: Promise<{ status: number; json: any }>, what: string) => {
  const r = await p;
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};
const db = (await import("../src/server/db")).db;
const RUN = Array.from({ length: 5 }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join("");
const phoneTail = String(Math.floor(1000000 + Math.random() * 8999999));

console.log(`Royal Doctor CRM / ads / stock prescriptions test → ${BASE}\n`);
const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");

// ── Pure helpers ──
ok(duration(25) === "25 min" && duration(284) === "4 h 44 min" && duration(120) === "2 h" && duration(null) === "—", "Times show as hours and minutes (284 min → 4 h 44 min)");
const pesh = labelFromAddress({ suburb: "Hayatabad", city: "Peshawar", state: "Khyber Pakhtunkhwa", country: "Pakistan", country_code: "pk" });
ok(pesh.label === "Hayatabad, Peshawar, Pakistan", `Outside the UAE the label never says Dubai: “${pesh.label}”`);
const dxb = labelFromAddress({ suburb: "Al Barsha", city: "Dubai", state: "Dubai", country: "United Arab Emirates", country_code: "ae" });
ok(dxb.label === "Al Barsha, Dubai", `In Dubai: “${dxb.label}”`);
const mf = mapMetaFields([{ name: "full_name", values: ["Layla Haddad"] }, { name: "phone_number", values: ["+971501112233"] }, { name: "email", values: ["layla@example.com"] }, { name: "which_service_do_you_need?", values: ["IV Therapy"] }, { name: "preferred_time", values: ["Evening"] }]);
ok(mf.name === "Layla Haddad" && mf.phone === "+971501112233" && mf.interest === "IV Therapy" && /preferred time: Evening/.test(mf.message ?? ""), "Meta form answers map to name, phone, service and notes");

// ── Place search needs sign-in (not an open proxy) ──
ok((await api(null, "GET", "/geo/search?q=dubai")).status === 401, "Place search needs a signed-in user");

// ── App sign-up → customer ──
const uname = `cust.${RUN}`;
const reg = await must(api(null, "POST", "/auth/register", { name: `Huda Test ${RUN}`, username: uname, password: "Sunrise!2026x", phone: `+97150${phoneTail}` }), "register");
const appUser = await db.user.findUniqueOrThrow({ where: { username: uname } });
let c = await db.customer.findFirst({ where: { userId: appUser.id } });
ok(!!c && c.kind === "PERSON" && c.name === `Huda Test ${RUN}`, "Signing up in the app adds the person to Customers, linked to the account");
void reg;

// ── Public enquiry form ──
const form = { name: `Omar Form ${RUN}`, phone: `+971 55 ${phoneTail}`, interest: "Nurse on Call", area: "JLT", bestTime: "Evening", message: "Mother needs wound dressing", utm: { source: "facebook", campaign: `winter-${RUN}`, content: "video-1" } };
const e1 = await must(api(null, "POST", "/public/enquiry", form), "enquiry");
const lead1 = await db.lead.findFirstOrThrow({ where: { name: `Omar Form ${RUN}` }, include: { activities: true } });
ok(e1.ok && !e1.duplicate && lead1.source === "Meta ad" && lead1.campaign === `winter-${RUN}` && lead1.adName === "video-1", "Form from a Facebook ad → New lead with source “Meta ad”, campaign and ad");
ok(lead1.stage === "NEW" && !!lead1.nextActionAt && lead1.activities.some((a) => a.kind === "form" && /Area: JLT/.test(a.body)), "It's due for a call now, with the answers in the timeline");
const e2 = await must(api(null, "POST", "/public/enquiry", { ...form, message: "Any update?" }), "enquiry again");
ok(e2.duplicate === true && (await db.lead.count({ where: { name: `Omar Form ${RUN}` } })) === 1, "Same phone again → added to the same lead, no duplicate");
ok((await api(null, "POST", "/public/enquiry", { ...form, name: `Bot ${RUN}`, website: "http://spam" })).status === 400 || (await db.lead.count({ where: { name: `Bot ${RUN}` } })) === 0, "A bot filling the hidden field doesn't create a lead");
ok((await api(null, "POST", "/public/enquiry", { name: "A", phone: "1" })).status >= 400, "Name and a real phone number are required");
ok((await api(null, "POST", "/public/enquiry", form, { origin: "https://evil.example" })).status === 403, "Other websites can't post into the form");

// ── Meta Lead Ads webhook ──
const SECRET = `sec-${RUN}`, VERIFY = `verify-${RUN}`;
await must(api(admin, "PUT", "/admin/settings", { changes: { "crm.metaVerifyToken": VERIFY, "crm.metaAppSecret": SECRET, "crm.metaPageToken": `page-token-${RUN}` } }), "settings");
await new Promise((r) => setTimeout(r, 11000)); // settings cache refresh
const v = await fetch(`${BASE}/api/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=12345`);
ok(v.status === 200 && (await v.text()) === "12345", "Meta's verification handshake is answered");
ok((await fetch(`${BASE}/api/v1/webhooks/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1`)).status === 403, "…but not with the wrong verify token");

const LEADGEN = `lg${RUN}`;
let graphHits = 0;
const graph = createServer((req, res) => {
  graphHits++;
  const tokenOk = (req.url ?? "").includes(`access_token=page-token-${RUN}`);
  res.setHeader("content-type", "application/json");
  if (!tokenOk) { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: "bad token" } })); }
  if ((req.url ?? "").startsWith(`/${LEADGEN}?`)) return res.end(JSON.stringify({ id: LEADGEN, ad_name: "Carousel · IV drips", campaign_name: `IV-${RUN}`, form_id: "form77", platform: "ig", field_data: [{ name: "full_name", values: [`Layla Meta ${RUN}`] }, { name: "phone_number", values: [`+97152${String(Number(phoneTail) + 1111111).slice(-7)}`] }, { name: "which_service_do_you_need?", values: ["IV Therapy"] }] }));
  if ((req.url ?? "").startsWith("/form77?")) return res.end(JSON.stringify({ name: "IV drip – Dec" }));
  res.statusCode = 404; res.end("{}");
});
await new Promise<void>((r) => graph.listen(4599, "127.0.0.1", () => r()));
const payload = JSON.stringify({ object: "page", entry: [{ id: "123", time: 1, changes: [{ field: "leadgen", value: { leadgen_id: LEADGEN, form_id: "form77", page_id: "123" } }] }] });
const sign = (b: string, k = SECRET) => "sha256=" + createHmac("sha256", k).update(b).digest("hex");
ok((await fetch(`${BASE}/api/v1/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sign(payload, "nope") }, body: payload })).status === 401, "A lead notification without Meta's signature is rejected");
const w1 = await (await fetch(`${BASE}/api/v1/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sign(payload) }, body: payload })).json();
const metaLead = await db.lead.findFirst({ where: { metaLeadId: LEADGEN } });
ok(w1.created === 1 && !!metaLead && metaLead.name === `Layla Meta ${RUN}` && metaLead.source === "Meta ad · Instagram" && metaLead.campaign === `IV-${RUN}` && metaLead.formName === "IV drip – Dec" && metaLead.interest === "IV Therapy", `Meta instant-form lead read from the Graph API → CRM (${graphHits} Graph calls)`);
const w2 = await (await fetch(`${BASE}/api/v1/webhooks/meta`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": sign(payload) }, body: payload })).json();
ok(w2.created === 0 && (await db.lead.count({ where: { metaLeadId: LEADGEN } })) === 1, "Meta retrying the same lead doesn't make a second one");
graph.close();
await must(api(admin, "PUT", "/admin/settings", { changes: { "crm.metaVerifyToken": null, "crm.metaAppSecret": null, "crm.metaPageToken": null } }), "settings reset");

// ── Activities: outcome, comment, next follow-up ──
const next = new Date(Date.now() + 2 * 86400000);
await must(api(admin, "POST", `/business/leads/${lead1.id}/activity`, { kind: "call", outcome: "no_answer", body: "Rang twice", nextActionAt: new Date(Date.now() + 3600000).toISOString(), nextAction: "Try again" }), "no answer");
let l = await db.lead.findUniqueOrThrow({ where: { id: lead1.id } });
ok(l.stage === "NEW" && l.nextAction === "Try again", "No answer: stays New, follow-up set to try again");
await must(api(admin, "POST", `/business/leads/${lead1.id}/activity`, { kind: "call", outcome: "interested", body: "Wants 5 dressings at home, AED 750", nextActionAt: next.toISOString(), nextAction: "Send the quotation" }), "answered");
l = await db.lead.findUniqueOrThrow({ where: { id: lead1.id } });
const acts = await db.leadActivity.findMany({ where: { leadId: lead1.id, kind: "call" }, orderBy: { at: "asc" } });
ok(l.stage === "CONTACTED" && l.nextAction === "Send the quotation" && Math.abs(+l.nextActionAt! - +next) < 1000, "Answered call: moves to Contacted, next follow-up date saved on the lead");
ok(acts.length === 2 && acts[1].outcome === "interested" && !!acts[1].nextAt, "Each activity keeps its outcome, comment and follow-up date");
ok((await api(admin, "POST", `/business/leads/${lead1.id}/activity`, { kind: "call", body: "" })).status >= 400, "An activity needs a comment");

// ── Won → customer (and linking to the app account by phone) ──
const appLead = await must(api(admin, "POST", "/business/leads", { title: "Home physio", name: `Huda Test ${RUN}`, phone: `050 ${phoneTail}`, source: "Phone" }), "lead for app user");
const won = await must(api(admin, "PUT", `/business/leads/${appLead.id}/stage`, { stage: "WON" }), "won");
ok(won.customer?.id === c!.id, "Won for someone who already signed up in the app → linked to their existing customer (same phone), no duplicate");
const won2 = await must(api(admin, "PUT", `/business/leads/${lead1.id}/stage`, { stage: "WON" }), "won 2");
const c2 = await db.customer.findUnique({ where: { id: won2.customer?.id ?? "" } });
ok(!!c2 && c2.name === `Omar Form ${RUN}` && (await db.lead.findUniqueOrThrow({ where: { id: lead1.id } })).customerId === c2.id, "Dragging a lead to Won adds it to Customers automatically");
ok((await db.leadActivity.count({ where: { leadId: lead1.id, kind: "stage", body: { startsWith: "Added to customers" } } })) === 1, "…and says so in the timeline");

const lostLead = await must(api(admin, "POST", "/business/leads", { title: "Hotel doctor-on-call", name: `Rana Lost ${RUN}`, phone: `+97154${String(Number(phoneTail) + 2222222).slice(-7)}`, source: "Phone" }), "lead to lose");
const lost = await must(api(admin, "PUT", `/business/leads/${lostLead.id}/stage`, { stage: "LOST", lostReason: "price" }), "lost");
const lc = await db.customer.findUnique({ where: { id: lost.customer?.id ?? "" }, include: { leads: true } });
ok(!!lc && lc.leads.some((x) => x.id === lostLead.id && x.stage === "LOST" && x.lostReason === "price"), "Lost leads also go to Customers (tagged Lost · price) and leave the board");

// ── Prescription from stock ──
const ayeshaU = await db.user.findFirstOrThrow({ where: { username: "dr.ayesha" } });
const ayesha = await login("dr.ayesha", "Ayesha");
const ahmed = await login("ahmed", "Ahmed");
const med = await must(api(admin, "POST", "/business/products", { sku: `T-AMX-${RUN.toUpperCase()}`, name: `Amoxicillin 500 mg caps (test ${RUN})`, kind: "MEDICINE", unit: "capsule", reorderLevel: 10, vatRate: 0, trackExpiry: true }), "product");
const stock = await must(api(admin, "GET", "/business/stock"), "stock");
await must(api(admin, "POST", "/business/stock/adjust", { productId: med.id, locationId: stock.warehouseId, countedQty: 40, batchNo: "AMX1", expiry: new Date(Date.now() + 300 * 86400000).toISOString().slice(0, 10), unitCost: 0.5, note: "test stock" }), "adjust");
const bag = await db.stockLocation.findUniqueOrThrow({ where: { clinicianId: ayeshaU.id } });
await must(api(admin, "POST", "/business/stock/transfer", { productId: med.id, qty: 10, fromId: stock.warehouseId, toId: bag.id }), "to bag");
const picks = await must(api(ayesha, "GET", `/clinician/supplies?kind=MEDICINE&q=${RUN}`), "picks");
ok(picks.length === 1 && picks[0].inBag === 10 && picks[0].inStore === 30, "Typing in the prescription box suggests our medicines with bag and store quantities");
const pt = (await api(ahmed, "GET", "/patients")).json[0];
const addr = (await api(ahmed, "GET", "/addresses")).json[0];
const visit = (await api(ahmed, "POST", "/bookings", { patientId: pt.id, serviceSlug: "doctor-consultation", addressId: addr.id, payment: { method: "CASH" } })).json;
await api(ayesha, "POST", "/clinician/duty", { onDuty: true, lat: 25.1, lng: 55.2 });
await must(api(sana, "POST", `/bookings/${visit.id}/assign`, { clinicianId: ayeshaU.id }), "assign");
for (const a of ["accept", "en_route", "arrived"]) await api(ayesha, "POST", `/bookings/${visit.id}/status`, { action: a });
const rxItem = { drugName: med.name, form: "capsule", dose: "1 capsule", frequencyLabel: "3× daily", times: ["08:00", "14:00", "20:00"], durationDays: 5, withFood: "after", productId: med.id };
ok((await api(ayesha, "POST", `/bookings/${visit.id}/prescriptions`, { items: [rxItem] })).status >= 400, "From stock needs the quantity handed over");
ok((await api(ayesha, "POST", "/prescriptions", { patientId: pt.id, items: [{ ...rxItem, dispenseQty: 15 }] })).status >= 400, "Stock can only be given during a visit");
const before = await db.prescription.count({ where: { bookingId: visit.id } });
ok((await api(ayesha, "POST", `/bookings/${visit.id}/prescriptions`, { items: [{ ...rxItem, dispenseQty: 500 }] })).status === 409, "More than we have → refused");
ok((await db.prescription.count({ where: { bookingId: visit.id } })) === before, "…and no prescription is left half-made");
await must(api(ayesha, "POST", `/bookings/${visit.id}/prescriptions`, { items: [{ ...rxItem, dispenseQty: 15 }, { drugName: "Saline nasal spray", form: "drops", dose: "2 sprays", frequencyLabel: "2× daily", times: ["08:00", "20:00"], durationDays: 5 }] }), "rx");
const rx = await db.prescription.findFirstOrThrow({ where: { bookingId: visit.id }, include: { items: true } });
const sum = async (loc: string) => (await db.stockBatch.aggregate({ where: { productId: med.id, locationId: loc }, _sum: { qty: true } }))._sum.qty ?? 0;
ok(rx.items.find((i) => i.productId === med.id)?.dispensedQty === 15 && rx.items.find((i) => !i.productId)?.dispensedQty == null, "Prescription saved: one from stock (15 given), one for an outside pharmacy");
ok((await sum(bag.id)) === 0 && (await sum(stock.warehouseId)) === 25, "15 capsules taken: all 10 from her bag, 5 from the store");
const sup = await must(api(ayesha, "GET", `/bookings/${visit.id}/supplies`), "supplies");
ok(sup.filter((s: any) => s.productId === med.id).reduce((a: number, s: any) => a + s.qty, 0) === 15, "They appear under Supplies used on the visit");
const je = await db.journalEntry.findFirst({ where: { source: "stock", sourceId: visit.id, memo: { contains: "given on" } }, include: { lines: true } });
ok(!!je && je.lines.some((x) => Number(x.debit) === 7.5), "Their cost (15 × AED 0.50) is booked to medical supplies used");

console.log("\nAll CRM / ads / stock-prescription checks passed ✓");
process.exit(0);
