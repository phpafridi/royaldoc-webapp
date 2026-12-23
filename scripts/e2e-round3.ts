/**
 * Fourth end-to-end run: first-time profile + map pins, changing the visit address, clinician location on duty,
 * payment methods from Settings (cash collected by the clinician, insurance claim PDF), chat do-not-disturb,
 * prescription doses without alarms, profile pictures, and patient history for clinicians.
 * Run after `npm run dev` + seed:  npm run test:round3
 */
import { BASE, login, ok, passedCount, registerUser, staffLogin } from "./e2e-flow";

type S = { token?: string; cookie?: string; csrf?: string } | null;
async function api(s: S, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: (ct.includes("json") ? await res.json() : null) as any, res };
}
const PH = () => `+97150${Math.floor(1000000 + Math.random() * 8999999)}`;
const HOME = { label: "Home", line1: "Villa 7, Street 12", area: "Jumeirah Village Circle", emirate: "Dubai", lat: 25.0612, lng: 55.2091, notes: "Gate code 4321" };

console.log(`Royal Doctor round-3 test → ${BASE}\n`);
const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");
const maria = await login("nurse.maria", "Maria");

// ── First-time profile with map pin ──
const r = await registerUser("Layla Hassan");
const layla = r.session;
ok(r.user.profileRequired === true, "New account must complete its profile first");
const kid = await api(layla, "PUT", "/me/profile", { name: "Layla Hassan", dob: "2012-01-01", gender: "F", address: HOME });
ok(kid.status === 400 && /18/.test(kid.json.error.message), `Account holder must be 18+: ${kid.json.error.message}`);
const abroad = await api(layla, "PUT", "/me/profile", { name: "Layla Hassan", dob: "1990-05-20", gender: "F", address: { ...HOME, lat: 51.5, lng: -0.12 } });
ok(abroad.status === 422 && /UAE/.test(abroad.json.error.message), `Map pin must be in the UAE: ${abroad.json.error.message}`);
const prof = await api(layla, "PUT", "/me/profile", { name: "Layla Hassan", dob: "1990-05-20", gender: "F", email: "", emergencyName: "Omar Hassan", emergencyPhone: "050 111 2233", insurer: "Daman", insuranceNo: "DM-7788", conditions: "Asthma", allergies: "Penicillin", address: HOME });
ok(prof.status === 200 && prof.json.profileRequired === false, "Profile saved: DOB, gender, emergency contact, insurance, health, home pin");
const self = (await api(layla, "GET", "/patients")).json.find((p: any) => p.relation === "Self");
ok(self.emergencyPhone === "+971501112233" && self.insurer === "Daman" && self.allergies === "Penicillin", "Patient record holds the profile details");
const addrs = (await api(layla, "GET", "/addresses")).json;
ok(addrs.length === 1 && addrs[0].lat === HOME.lat && addrs[0].notes === "Gate code 4321", "Home address saved with exact coordinates and directions");
await api(layla, "POST", "/me/consent", { version: (await api(null, "GET", "/config")).json.consentVersion });

// ── Payment methods from Settings ──
await api(admin, "PUT", "/admin/settings", { changes: { "payments.card": "false" } });
const cfg = (await api(null, "GET", "/config")).json;
ok(!cfg.paymentMethods.includes("CARD") && cfg.paymentMethods.includes("CASH"), `Settings switch card off → app offers ${cfg.paymentMethods.join(", ")}`);
const noCard = await api(layla, "POST", "/bookings", { patientId: self.id, serviceSlug: "nurse-on-call", addressId: addrs[0].id, payment: { method: "CARD" } });
ok(noCard.status === 400, `Switched-off method refused: ${noCard.json?.error?.message}`);
ok((await api(admin, "PUT", "/admin/settings", { changes: { "payments.cash": "false", "payments.insurance": "false", "payments.applePay": "false" } })).status === 400, "At least one payment method must stay on");
await api(admin, "PUT", "/admin/settings", { changes: { "payments.card": null } });

// ── Cash at the visit ──
const cash = (await api(layla, "POST", "/bookings", { patientId: self.id, serviceSlug: "nurse-on-call", addressId: addrs[0].id, payment: { method: "CASH" } })).json;
const inv = cash.invoices[0];
ok(inv.status === "ISSUED" && inv.dueMethod === "CASH", "Booked with cash: bill stays open, marked ‘cash at the visit’");

// ── Change visit address after booking ──
const office = (await api(layla, "POST", "/addresses", { ...HOME, label: "Work", line1: "Office 1204, Tower B", area: "Dubai Marina", lat: 25.0805, lng: 55.1403, notes: undefined })).json;
const moved = await api(layla, "PUT", `/bookings/${cash.id}/address`, { addressId: office.id });
ok(moved.status === 200 && moved.json.address.id === office.id, "Visit moved to another saved address before the clinician leaves");

// ── Clinician location & duty ──
const offNoLoc = await api(maria, "POST", "/clinician/duty", { onDuty: false });
await api(maria, "POST", "/clinician/location", { lat: 25.07, lng: 55.14 }); // a recent position exists from earlier runs too
const dutyOn = await api(maria, "POST", "/clinician/duty", { onDuty: true, lat: 25.071, lng: 55.141 });
ok(offNoLoc.status === 200 && dutyOn.status === 200 && dutyOn.json.lat === 25.071, "Going on duty records where the clinician is");
const cands = (await api(sana, "GET", `/bookings/${cash.id}/candidates`)).json;
await api(sana, "POST", `/bookings/${cash.id}/assign`, { clinicianId: cands.find((c: any) => c.name.startsWith("Nurse Maria")).id });
ok((await api(layla, "PUT", `/bookings/${cash.id}/address`, { addressId: addrs[0].id })).status === 200, "Address can still change after the clinician is assigned");
for (const a of ["accept", "en_route", "arrived"]) await api(maria, "POST", `/bookings/${cash.id}/status`, { action: a });
ok((await api(layla, "PUT", `/bookings/${cash.id}/address`, { addressId: office.id })).status === 409, "…but not once the clinician has set off");
const collected = await api(maria, "POST", `/invoices/${inv.id}/cash-received`);
ok(collected.status === 200 && collected.json.status === "PAID", "Clinician confirms the cash → bill paid");

// ── Visit notes, prescription, history ──
await api(maria, "PUT", `/bookings/${cash.id}/visit-note`, { complaint: "Wheezing", diagnosis: "Mild asthma flare", plan: "Inhaler, review in 3 days", bpSystolic: 118, bpDiastolic: 76, pulse: 84 });
const rx = (await api(maria, "POST", `/bookings/${cash.id}/prescriptions`, { items: [{ drugName: "Salbutamol inhaler", strength: "100 mcg", form: "inhaler", dose: "2 puffs", route: "inhaled", frequencyLabel: "3× daily", times: ["00:00", "08:00", "16:00"], durationDays: 3, asNeeded: false }] })).json;
await api(maria, "POST", `/bookings/${cash.id}/status`, { action: "complete" });
const hist = await api(maria, "GET", `/clinician/patients/${self.id}/history`);
ok(hist.status === 200 && hist.json.visits[0].visitNote.diagnosis === "Mild asthma flare" && hist.json.visits[0].prescriptions.length === 1, "After the visit the clinician can reopen the patient's history");
const ayesha = await login("dr.ayesha", "Ayesha");
ok((await api(ayesha, "GET", `/clinician/patients/${self.id}/history`)).status === 403, "A clinician who never treated the patient can't");

// ── Doses without alarms ──
const rxView = (await api(layla, "GET", `/prescriptions/${rx.id}`)).json;
const today = rxView.items[0].today;
ok(Array.isArray(today) && today.length >= 1, `Doses listed (${today.length}${rxView.items[0].todayDay ? ", starting tomorrow" : " today"}) so they can be ticked off by hand`);
const tick = await api(layla, "POST", "/doses", { itemId: rxView.items[0].id, scheduledAt: today[0].at, status: "TAKEN" });
ok(tick.status === 200 && (await api(layla, "GET", `/prescriptions/${rx.id}`)).json.items[0].today[0].status === "TAKEN", "Dose marked taken without the alarm");

// ── Insurance + claim PDF ──
const ins = (await api(layla, "POST", "/bookings", { patientId: self.id, serviceSlug: "doctor-consultation", addressId: addrs[0].id, payment: { method: "INSURANCE" } })).json;
const claimInv = (await api(layla, "GET", `/invoices/${ins.invoices[0].id}`)).json;
const claim = claimInv.claims[0];
ok(claim && claim.insurer === "Daman" && claimInv.dueMethod === "INSURANCE", "Paid with insurance → claim sent to Daman");
const adminPdf = await fetch(`${BASE}/api/v1/claims/${claim.id}/pdf`, { headers: { cookie: admin.cookie! } });
ok(adminPdf.status === 200 && adminPdf.headers.get("content-type") === "application/pdf", "Claim PDF opens in the control centre");
const link = (await api(layla, "POST", `/claims/${claim.id}/pdf-link`)).json;
const pdf = await fetch(`${BASE}${link.path}`);
const bytes = Buffer.from(await pdf.arrayBuffer());
ok(pdf.status === 200 && bytes.subarray(0, 4).toString() === "%PDF", `Patient downloads the claim PDF (${Math.round(bytes.length / 1024)} KB)`);
const stranger = (await registerUser("Sara Noor")).session;
ok((await api(stranger, "POST", `/claims/${claim.id}/pdf-link`)).status === 403, "Nobody else can get it");
await api(layla, "POST", `/bookings/${ins.id}/cancel`, { reason: "test" });

// ── Chat do-not-disturb ──
await api(layla, "POST", "/support/threads", { subject: "Question", body: "Hello" });
const lay = (await api(admin, "GET", `/admin/users?q=${r.username}`)).json[0];
await api(sana, "PUT", `/admin/users/${lay.id}/chat-pause`, { hours: 4 });
const blocked = await api(layla, "POST", "/support/threads", { subject: "Question", body: "Hello again" });
ok(blocked.status === 423 && /paused until/.test(blocked.json.error.message), `Chat paused for 4 hours: ${blocked.json.error.message}`);
ok((await api(layla, "GET", "/me")).json.chatPausedUntil !== null, "The app knows chat is paused (shows a notice instead of the box)");
await api(sana, "PUT", `/admin/users/${lay.id}/chat-pause`, { hours: null });
ok((await api(layla, "GET", "/me")).json.chatPausedUntil === "indefinite", "Paused until turned back on");
await api(sana, "PUT", `/admin/users/${lay.id}/chat-pause`, { hours: 0 });
ok((await api(layla, "POST", "/support/threads", { subject: "Question", body: "Back" })).status === 200, "Turned back on → can write again");

// ── Profile picture ──
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const bigPng = Buffer.concat([Buffer.from(PNG, "base64"), Buffer.alloc(200)]).toString("base64");
ok((await api(layla, "PUT", "/me/avatar", { image: Buffer.from("<svg onload=alert(1)>" + "x".repeat(200)).toString("base64") })).status === 400, "Non-image upload refused");
const up = await api(layla, "PUT", "/me/avatar", { image: bigPng });
ok(up.status === 200 && up.json.avatarUrl?.includes("&t="), "Profile picture saved; app gets a signed link");
const img = await fetch(`${BASE}${up.json.avatarUrl}`);
ok(img.status === 200 && img.headers.get("content-type") === "image/png", "Picture opens through the signed link");
ok((await fetch(`${BASE}/api/v1/users/${lay.id}/avatar`)).status === 401, "…and not without it");
const seen = (await api(maria, "GET", `/bookings/${cash.id}`)).json;
ok(!!seen.patient.avatarUrl, "The visiting clinician sees the patient's picture");
ok((await api(layla, "DELETE", "/me/avatar")).json.avatarUrl === null, "Picture removed");

// ── Map key in Settings ──
ok((await api(admin, "PUT", "/admin/settings", { changes: { "maps.tilesUrl": "https://api.maptiler.com/maps/streets-v2/tiles.png" } })).status === 400, "Map tiles address must contain {z}/{x}/{y}");
await api(admin, "PUT", "/admin/settings", { changes: { "maps.tilesUrl": "https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=TEST" } });
ok((await api(null, "GET", "/config")).json.mapTiles?.includes("key=TEST"), "Map key from Settings reaches the maps");
await api(admin, "PUT", "/admin/settings", { changes: { "maps.tilesUrl": null } });

// ── Privacy page ──
const priv = await fetch(`${BASE}/privacy`);
const html = await priv.text();
ok(priv.status === 200 && html.includes("How we protect it") && html.includes("map pin"), "Public privacy page explains collection, location, protection");
ok((await fetch(`${BASE}/privacy?lang=ar`)).status === 200, "…and in Arabic");

console.log(`\n✓ ${passedCount()} round-3 checks passed`);
process.exit(0);
