/**
 * End-to-end check of the whole visit flow over REST + Socket.IO, against a running server
 * with seeded data:   npm run dev   (other terminal)   then   npm run test:flow
 *
 * Ahmed books a doctor for his mother Fatima → dispatch assigns Dr. Ayesha → live tracking →
 * vitals, prescription with dose times, 4 lab tests (separate bill) → completion → Fatima's
 * alarms (her phone only) → dose taken → lab results with numbers & flags → doctor review with a
 * new prescription → rating → KPIs. Every real-time event is asserted on the receiving socket.
 */
import { pathToFileURL } from "node:url";
import { io, type Socket } from "socket.io-client";

const BASE = process.env.API_URL ?? "http://localhost:3000";
let passed = 0;
function ok(cond: unknown, msg: string): asserts cond {
  if (!cond) {
    console.error(`✗ ${msg}`);
    process.exit(1);
  }
  passed++;
  console.log(`✓ ${msg}`);
}

type Session = { token?: string; cookie?: string; csrf?: string; name: string; socket?: Socket; events: { ev: string; data: any }[] };

async function api(s: Session | null, method: string, path: string, body?: unknown, expect = 200) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}),
      ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => null);
  if (res.status !== expect) {
    console.error(method, path, res.status, JSON.stringify(json));
    throw new Error(`Expected ${expect}, got ${res.status}`);
  }
  return { json, res };
}

const APP_PW = process.env.SEED_APP_PASSWORD ?? "Demo2026";

/** App sign-in with username + password (seeded demo accounts use SEED_APP_PASSWORD, default Demo2026). */
async function login(username: string, name: string, password = APP_PW): Promise<Session> {
  const v = await api(null, "POST", "/auth/login", { username, password });
  return { token: v.json.token, name, events: [] };
}

/** Register a fresh patient account with a random username. */
async function registerUser(name: string, extra: { phone?: string; email?: string } = {}) {
  // valid UAE mobile is required at sign-up
  const username = `test.${Math.random().toString(36).slice(2, 10)}`;
  const password = "Testing123";
  const phone = extra.phone ?? `+97150${Math.floor(1000000 + Math.random() * 8999999)}`;
  const v = await api(null, "POST", "/auth/register", { name, username, password, ...extra, phone });
  return { session: { token: v.json.token, name, events: [] } as Session, username, password, user: v.json.user };
}

async function staffLogin(email: string, name: string): Promise<Session> {
  const { res } = await api(null, "POST", "/auth/staff/login", { email, password: process.env.SEED_STAFF_PASSWORD ?? "RoyalDoctor!2026" });
  const jar = res.headers.getSetCookie().map((c) => c.split(";")[0]);
  const csrf = jar.find((c) => c.startsWith("rd_csrf="))!.slice("rd_csrf=".length);
  return { cookie: jar.join("; "), csrf, name, events: [] };
}

function connect(s: Session): Promise<void> {
  s.socket = io(BASE, {
    transports: ["websocket"],
    auth: s.token ? { token: s.token } : undefined,
    extraHeaders: s.cookie ? { cookie: s.cookie } : undefined,
  });
  s.socket.onAny((ev, data) => s.events.push({ ev, data }));
  return new Promise((resolve, reject) => {
    s.socket!.on("connect", () => resolve());
    s.socket!.on("connect_error", reject);
  });
}

async function waitFor(s: Session, ev: string, pred: (d: any) => boolean = () => true, ms = 4000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hit = s.events.find((e) => e.ev === ev && pred(e.data));
    if (hit) return hit.data;
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`${s.name} did not receive "${ev}" within ${ms} ms`);
}

const emitAck = (s: Session, ev: string, payload: unknown) =>
  new Promise<any>((resolve) => s.socket!.emit(ev, payload, (res: any) => resolve(res)));

async function main() {
  console.log(`Royal Doctor flow test → ${BASE}\n`);
  const ahmed = await login("Ahmed", "Ahmed"); // usernames are not case-sensitive
  const fatima = await login("fatima", "Fatima");
  const ayesha = await login("dr.ayesha", "Dr. Ayesha");
  const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");
  const lab = await staffLogin("lab@theroyaldoctor.com", "Lab");
  const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
  ok(ahmed.token && fatima.token && ayesha.token && sana.cookie && lab.cookie, "OTP login (patients, clinician) and staff login");
  await Promise.all([ahmed, fatima, ayesha, sana, lab, admin].map(connect));
  ok(true, "6 sockets connected with JWT / session cookie");

  // ── Consent (required before booking) ──
  const legal = (await api(null, "GET", "/legal?lang=ar")).json;
  ok(legal.version && legal.sections.length >= 5 && /خصوصيتك/.test(legal.title), "Privacy notice & consent text available (Arabic too)");
  const me0 = (await api(ahmed, "GET", "/me")).json;
  if (me0.consentRequired) {
    const fam0 = (await api(ahmed, "GET", "/patients")).json as any[];
    const addr0 = (await api(ahmed, "GET", "/addresses")).json[0];
    const blocked = await fetch(`${BASE}/api/v1/bookings`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ahmed.token}` }, body: JSON.stringify({ patientId: fam0[0].id, serviceSlug: "doctor-consultation", addressId: addr0.id }) });
    ok(blocked.status === 403 && (await blocked.json()).error.code === "consent_required", "Booking is blocked until the patient accepts the privacy notice");
    await api(ahmed, "POST", "/me/consent", { version: legal.version });
  }
  ok(!(await api(ahmed, "GET", "/me")).json.consentRequired, "Ahmed accepted the consent");
  await api(fatima, "POST", "/me/consent", { version: legal.version });

  // ── Booking ──
  const family = (await api(ahmed, "GET", "/patients")).json as any[];
  const mother = family.find((p) => p.relation === "Mother");
  ok(mother && mother.loginUserId, "Ahmed's family includes his mother, linked to her own phone");
  const address = (await api(ahmed, "GET", "/addresses")).json[0];
  const booking = (await api(ahmed, "POST", "/bookings", {
    patientId: mother.id, serviceSlug: "doctor-consultation", addressId: address.id, symptoms: "Fever and sore throat", payment: { method: "APPLE_PAY" },
  })).json;
  ok(/^RD-\d+$/.test(booking.code) && booking.status === "REQUESTED", `Booking ${booking.code} created`);
  ok(booking.invoices.length === 1 && booking.invoices[0].status === "PAID" && booking.invoices[0].total === 299, "Visit bill INV paid with Apple Pay · AED 299");
  const n = booking.code.slice(3);
  await waitFor(sana, "booking:new", (d) => d.id === booking.id);
  ok(true, "Dispatch received booking:new in real time");
  await waitFor(sana, "invoice:updated");
  ok(true, "Finance/ops received invoice:updated");

  // ── Dispatch ──
  const candidates = (await api(sana, "GET", `/bookings/${booking.id}/candidates`)).json as any[];
  ok(candidates[0].type === "DOCTOR" && candidates[0].distanceKm !== null, `Nearest matching clinician first: ${candidates[0].name} · ${candidates[0].distanceKm} km`);
  ok(candidates.every((c) => c.type === "DOCTOR"), `Only doctors are offered for a doctor consultation (${candidates.length})`);
  const maria = ((await api(sana, "GET", "/admin/clinicians")).json as any[]).find((c) => c.type === "NURSE");
  const wrong = await api(sana, "POST", `/bookings/${booking.id}/assign`, { clinicianId: maria.userId }, 409);
  ok(true, `Assigning a nurse to a doctor consultation is refused: ${wrong.json.error.message}`);
  const ayeshaId = candidates.find((c) => c.name.startsWith("Dr. Ayesha")).id;
  await api(sana, "POST", `/bookings/${booking.id}/assign`, { clinicianId: ayeshaId });
  await waitFor(ayesha, "job:offer", (d) => d.id === booking.id);
  ok(true, "Dr. Ayesha received job:offer live");
  await waitFor(ahmed, "booking:updated", (d) => d.id === booking.id && d.status === "ASSIGNED");
  ok(true, "Ahmed saw status ASSIGNED live");

  // ── Clinician on the way + live tracking ──
  ok((await emitAck(ahmed, "booking:watch", { bookingId: booking.id })).ok, "Ahmed watches the booking room");
  {
    const st = (await registerUser("Stranger")).session;
    await connect(st);
    const res = await emitAck(st, "booking:watch", { bookingId: booking.id });
    ok(!res.ok, "A stranger cannot watch someone else's booking");
    await api(st, "GET", `/bookings/${booking.id}`, undefined, 403);
    ok(true, "…nor read it over REST (403)");
    st.socket!.close();
  }
  await api(ayesha, "POST", `/bookings/${booking.id}/status`, { action: "accept" });
  await api(ayesha, "POST", `/bookings/${booking.id}/status`, { action: "en_route" });
  const path = [[25.18, 55.25], [25.15, 55.23], [25.12, 55.21], [25.097, 55.201]];
  for (const [lat, lng] of path) {
    const r = await emitAck(ayesha, "clinician:location", { lat, lng, heading: 210, bookingId: booking.id });
    ok(r.ok, `GPS ${lat}, ${lng} accepted`);
  }
  const loc = await waitFor(ahmed, "clinician:location", (d) => d.lat === 25.097);
  ok(loc.etaMinutes !== null && loc.etaMinutes <= 2, `Ahmed sees the car move live · ETA ${loc.etaMinutes} min`);
  await waitFor(sana, "clinician:location", (d) => d.lat === 25.097);
  ok(true, "Dispatch map gets the same live location");
  const notWatching = fatima.events.filter((e) => e.ev === "clinician:location").length;
  ok(notWatching === 0, "Location only goes to sockets watching that booking");
  await api(ayesha, "POST", `/bookings/${booking.id}/status`, { action: "arrived" });

  // ── Visit: vitals, prescription with timing, lab tests ──
  await api(ayesha, "PUT", `/bookings/${booking.id}/visit-note`, { bpSystolic: 128, bpDiastolic: 82, tempC: 38.4, spo2: 97, pulse: 96, complaint: "Fever, sore throat 2 days" });
  await waitFor(sana, "booking:event", (d) => d.type === "vitals");
  ok(true, "Management sees 'vitals recorded' on the timeline live");
  await api(ayesha, "PUT", `/bookings/${booking.id}/visit-note`, { diagnosis: "Acute pharyngitis", icd10: "J02.9" });
  const rx = (await api(ayesha, "POST", `/bookings/${booking.id}/prescriptions`, {
    items: [
      { drugName: "Paracetamol", strength: "500 mg", dose: "1 tablet", frequencyLabel: "3× daily", times: ["14:00", "08:00", "20:00"], withFood: "after", durationDays: 5 },
      { drugName: "Throat lozenges", dose: "1 lozenge", frequencyLabel: "Every 4 h if needed", asNeeded: true, intervalHours: 4, durationDays: 3 },
    ],
  })).json;
  ok(/^RX-\d+$/.test(rx.code) && rx.items[0].times.join() === "08:00,14:00,20:00" && rx.items[0].totalDoses === 15, `Prescription ${rx.code}: Paracetamol 08:00/14:00/20:00 × 5 days = 15 doses`);
  await waitFor(fatima, "prescription:issued", (d) => d.id === rx.id);
  ok(true, "Fatima's phone got prescription:issued live");

  const lab1 = (await api(ayesha, "POST", `/bookings/${booking.id}/lab-tests`, { tests: ["CBC", "CRP"] })).json;
  ok(lab1.invoice.total === 180, "CBC + CRP → lab bill AED 180");
  const lab2 = (await api(ayesha, "POST", `/bookings/${booking.id}/lab-tests`, { tests: ["VITD", "THROAT", "CBC"] })).json;
  ok(lab2.items.length === 4 && lab2.invoice.total === 470 && lab2.invoice.number === `INV-${n}-L`, `Added Vitamin D + Throat swab → 4 tests · ${lab2.invoice.number} · AED 470 (duplicate CBC ignored)`);
  await waitFor(ahmed, "notification", (d) => d.type === "lab_bill" && d.title.includes("470"));
  ok(true, "Ahmed notified: 'Lab tests bill · AED 470'");
  const detail = (await api(ahmed, "GET", `/bookings/${booking.id}`)).json;
  const kinds = detail.invoices.map((i: any) => `${i.kind}:${i.total}:${i.status}`).sort();
  ok(kinds.join() === "LAB:470:ISSUED,VISIT:299:PAID", "Two separate bills on the booking: visit 299 (paid), lab 470 (unpaid)");

  await api(ayesha, "POST", `/bookings/${booking.id}/status`, { action: "complete" });
  await waitFor(ahmed, "notification", (d) => d.title === "Visit completed");
  ok(true, "Visit completed → Ahmed notified");

  // ── Reminders: only on Fatima's phone ──
  const items = rx.items.map((i: any) => ({ itemId: i.id, enabled: !i.asNeeded }));
  const denied = await fetch(`${BASE}/api/v1/prescriptions/${rx.id}/reminders`, { method: "PUT", headers: { "content-type": "application/json", authorization: `Bearer ${ahmed.token}` }, body: JSON.stringify({ items }) });
  ok(denied.status === 403, "Ahmed cannot set the alarm — it rings only on the patient's own phone");
  const schedule = ((await api(fatima, "PUT", `/prescriptions/${rx.id}/reminders`, { items, sound: true })).json as any[]).filter((r) => r.prescriptionId === rx.id);
  ok(schedule.length === 1 && schedule[0].times.join() === "08:00,14:00,20:00", `Fatima's phone: alarm for ${schedule[0].drug} at ${schedule[0].times.join(", ")}`);
  ok(((await api(ahmed, "GET", "/me/reminders")).json as any[]).every((r) => r.patient.id !== mother.id), "Ahmed's phone has no alarms for Fatima's medicine");
  const firstDose = schedule[0].doses[0];
  const dose = (await api(fatima, "POST", "/doses", { itemId: schedule[0].itemId, scheduledAt: firstDose, status: "TAKEN" })).json;
  ok(dose.progress.taken === 1 && dose.progress.total === 15, "Fatima tapped Taken → dose 1 of 15");
  await waitFor(ahmed, "dose:logged", (d) => d.taken === 1);
  ok(true, "Ahmed sees his mother's dose taken, live");

  // ── Pay lab bill ──
  const paid = (await api(ahmed, "POST", `/invoices/${lab2.invoice.id}/pay`, { method: "APPLE_PAY" })).json;
  ok(paid.status === "PAID", `${paid.number} paid`);
  await api(ayesha, "DELETE", `/bookings/${booking.id}/lab-tests?code=CRP`, undefined, 409);
  ok(true, "Paid lab order cannot be edited");

  // ── Lab results with numbers ──
  const before = (await api(fatima, "GET", `/lab-orders/${lab2.id}`)).json;
  ok(before.items.every((i: any) => i.results.length === 0), "Patient cannot see values before the lab releases them");
  const cbc = [12.6, 13.4, 81, 14, 268, 4.31, 38.2, 88.6];
  const comps = lab2.items.find((i: any) => i.test.code === "CBC").test.components;
  const released = (await api(lab, "PUT", `/lab-orders/${lab2.id}/results`, {
    reportNo: "LR-88213",
    final: true,
    items: [
      { testCode: "CBC", values: comps.map((c: any, k: number) => ({ componentId: c.id, valueNum: cbc[k] })) },
      { testCode: "CRP", values: [{ name: "CRP", valueNum: 24 }] },
      { testCode: "VITD", values: [{ name: "25-OH Vitamin D", valueNum: 18 }] },
      { testCode: "THROAT", values: [
        { name: "Culture", valueText: "Growth", flag: "POSITIVE" },
        { name: "Organism", valueText: "Streptococcus pyogenes (Group A)", flag: "POSITIVE" },
        { name: "Sensitivity", valueText: "Sensitive: penicillin, amoxicillin" },
      ] },
    ],
  })).json;
  const flags = Object.fromEntries(released.items.flatMap((i: any) => i.results.map((r: any) => [r.name, r.flag])));
  ok(flags["WBC (white cells)"] === "HIGH" && flags["Lymphocytes"] === "LOW" && flags["Haemoglobin"] === "NORMAL" && flags["CRP"] === "HIGH" && flags["25-OH Vitamin D"] === "LOW",
    "Flags computed from reference ranges: WBC HIGH, Lymph LOW, Hb NORMAL, CRP HIGH, Vit D LOW");
  ok(released.summary.flagged === 7, `Summary: ${released.summary.values} values, ${released.summary.flagged} flagged`);
  await waitFor(fatima, "notification", (d) => d.type === "lab_result");
  await waitFor(ahmed, "lab:updated", (d) => d.id === lab2.id);
  ok(true, "Fatima and Ahmed notified: results ready");
  const seen = (await api(fatima, "GET", `/lab-orders/${lab2.id}`)).json;
  const wbc = seen.items.find((i: any) => i.test.code === "CBC").results.find((r: any) => r.name.startsWith("WBC"));
  ok(wbc.valueNum === 13.4 && wbc.unit === "×10³/µL" && wbc.refLow === 4 && wbc.refHigh === 11, "Patient sees WBC 13.4 ×10³/µL (ref 4.0–11.0) with unit and range");

  // ── Doctor review + new prescription → alarms update automatically ──
  const toReview = (await api(ayesha, "GET", "/lab-orders?review=1")).json as any[];
  ok(toReview.some((o) => o.id === lab2.id), "Dr. Ayesha has the results in her review list");
  await api(ayesha, "POST", `/lab-orders/${lab2.id}/review`, { note: "Strep throat confirmed (culture positive, WBC 13.4, CRP 24). Vitamin D low at 18 ng/mL. Starting amoxicillin and vitamin D3." });
  const rx2 = (await api(ayesha, "POST", "/prescriptions", {
    patientId: mother.id,
    items: [
      { drugName: "Amoxicillin", strength: "500 mg", form: "capsule", dose: "1 capsule", frequencyLabel: "3× daily", times: ["08:00", "14:00", "20:00"], durationDays: 10 },
      { drugName: "Vitamin D3", strength: "50,000 IU", form: "capsule", dose: "1 capsule", frequencyLabel: "Weekly · Friday", times: ["09:00"], weekdays: [5], durationDays: 56 },
    ],
  })).json;
  ok(rx2.items[0].totalDoses === 30 && rx2.items[1].totalDoses === 8, "Follow-up Rx: Amoxicillin 30 doses, Vitamin D3 weekly × 8");
  await waitFor(fatima, "prescription:issued", (d) => d.id === rx2.id && d.remindersUpdated);
  const sched2 = ((await api(fatima, "GET", "/me/reminders")).json as any[]).filter((r) => [rx.id, rx2.id].includes(r.prescriptionId));
  ok(sched2.length === 3, "Fatima's alarms updated automatically (Paracetamol, Amoxicillin, Vitamin D3)");

  // ── Rating + KPIs + audit ──
  await api(ahmed, "POST", `/bookings/${booking.id}/rating`, { stars: 5, comment: "Very kind and quick." });
  const kpis = (await api(admin, "GET", "/admin/kpis")).json;
  ok(kpis.revenueToday.visit >= 299 && kpis.revenueToday.lab >= 470 && kpis.rating.count >= 1, `KPIs: revenue today AED ${kpis.revenueToday.total} (visit ${kpis.revenueToday.visit} · lab ${kpis.revenueToday.lab}), rating ${kpis.rating.avg}`);
  const auditRows = (await api(admin, "GET", `/admin/audit?entity=Booking&entityId=${booking.id}`)).json as any[];
  ok(auditRows.length >= 6, `Audit log has ${auditRows.length} entries for ${booking.code}`);
  const tl = (await api(sana, "GET", `/bookings/${booking.id}`)).json.events.map((e: any) => e.type);
  ok(["requested", "payment", "assigned", "accept", "en_route", "arrived", "vitals", "diagnosis", "prescription", "lab_order", "complete", "lab_result", "lab_review", "rating"].every((t) => tl.includes(t)), `Timeline: ${tl.join(" → ")}`);

  for (const s of [ahmed, fatima, ayesha, sana, lab, admin]) s.socket?.close();
  console.log(`\nAll ${passed} checks passed (visit flow).`);
}

export { api, login, registerUser, staffLogin, connect, waitFor, ok, BASE };
export type { Session };
export const passedCount = () => passed;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main().catch((e) => {
  console.error(e);
  process.exit(1);
});
