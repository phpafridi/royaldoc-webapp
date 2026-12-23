/** Booking without the app: website form, private visit page, typed address → map, app access later, guards. */
import "dotenv/config";
import { db } from "../src/server/db";
import { BASE, staffLogin } from "./e2e-flow";

let pass = 0; const fails: string[] = [];
const ok = (c: unknown, m: string) => { if (c) { pass++; console.log("✓", m); } else { fails.push(m); console.log("✗", m); } };
const day = (n: number) => new Date(Date.now() + 4 * 3600000 + n * 86400000).toISOString().slice(0, 10);
let ipN = 10;
const post = async (path: string, body: unknown, ip = `198.51.100.${ipN++}`) => {
  const r = await fetch(`${BASE}/api/v1${path}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify(body) });
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, json: j, text: t };
};
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dubai" });

// a service with free times, found the way the website does it (no sign-in)
let svc = ""; const free: { d: string; t: string }[] = [];
for (const s of await db.service.findMany({ where: { active: true }, orderBy: { name: "asc" } })) {
  for (let d = 2; d <= 14 && free.length < 8; d++) {
    const r = await fetch(`${BASE}/api/v1/public/availability?service=${s.slug}&date=${day(d)}`);
    const j: any = await r.json();
    if (d === 2 && !svc) ok(r.status === 200 && Array.isArray(j.times) && !JSON.stringify(j).includes("clinicians"), "Free times are public, without staff numbers");
    for (const x of j.times ?? []) if (free.length < 8) free.push({ d: day(d), t: hhmm(x) });
  }
  if (free.length >= 5) { svc = s.slug; break; }
  free.length = 0;
}
if (!svc) throw new Error("No free slots — add clinician shifts first");
let k = 0;
const slot = () => { const x = free[k++]; return { date: x.d, time: x.t }; };
const phone = `056${String(Date.now()).slice(-7)}`;
const base = { name: "Huda Al Mansoori", phone, email: "", forWhom: "me", serviceSlug: svc, symptoms: "Fever since yesterday", payWith: "CASH", consent: true, address: { emirate: "Dubai", area: "Al Barsha 1", line1: "Villa 14, Street 23", notes: "blue gate" } };

// guards
ok((await post("/public/book", { ...base, ...free[0] && { date: free[0].d, time: free[0].t }, consent: false })).status === 422, "Booking without accepting the privacy notice is refused");
ok((await post("/public/book", { ...base, date: free[0].d, time: free[0].t, website: "http://spam" })).status === 422, "Spam bots (hidden field filled) are refused");
ok((await post("/public/book", { ...base, date: day(-1), time: "10:00" })).status === 400, "A time in the past is refused");
ok(!(await db.user.findFirst({ where: { phone: { contains: phone.slice(-7) } } })), "…nothing is created by a refused booking");

// 1. typed address, no pin
const s1 = slot();
let r = await post("/public/book", { ...base, ...s1 });
ok(r.status === 200 && r.json.code?.startsWith("RD-") && r.json.visitUrl?.includes("/v/"), `Website booking with a typed address works (${r.status} ${r.json?.code ?? r.text.slice(0, 140)})`);
const b1 = await db.booking.findUniqueOrThrow({ where: { code: r.json.code }, include: { address: true, bookedBy: true, patient: true } });
ok(b1.channel === "website" && b1.status === "REQUESTED", "It goes to Dispatch as a request, marked Website");
ok(b1.address.lat > 25.05 && b1.address.lat < 25.15 && b1.address.lng > 55.15 && b1.address.lng < 55.25, `The typed address appears on the map in Al Barsha (${b1.address.lat.toFixed(4)}, ${b1.address.lng.toFixed(4)}, ${b1.address.locationQuality})`);
ok(["street", "area"].includes(b1.address.locationQuality ?? ""), "…and is marked found-from-address / approximate (not a hand pin)");
ok(!b1.bookedBy.passwordHash && !b1.bookedBy.username && b1.bookedBy.consentVersion, "No app account needed (no username or password), consent recorded");
ok(b1.patient.relation === "Self" && b1.patient.name === "Huda Al Mansoori", "The patient is the person booking");
ok(Math.abs(b1.scheduledFor!.getTime() - new Date(`${s1.date}T${s1.time}:00+04:00`).getTime()) < 1000, "At the chosen Dubai time");
const cust = await db.customer.findFirst({ where: { userId: b1.bookedById } });
ok(!!cust, "They appear in Customers");

// 2. the private visit page
const token = r.json.token;
let pg = await fetch(`${BASE}/v/${token}`);
let html = await pg.text();
ok(pg.status === 200 && html.includes("Booked") && html.includes("Al Barsha 1") && html.includes(b1.code), "The visit page shows the booking without signing in");
ok(/noindex/.test(html), "…and search engines are told not to index it");
ok(!html.includes(phone) && !html.includes("Villa 14"), "…without the mobile number or the exact house");
ok((await fetch(`${BASE}/v/${"x".repeat(24)}`)).status === 404 && (await fetch(`${BASE}/v/short`)).status === 404, "A wrong link shows nothing");
await db.booking.update({ where: { id: b1.id }, data: { status: "EN_ROUTE", etaMinutes: 12 } });
html = await (await fetch(`${BASE}/v/${token}`)).text();
ok(html.includes("On the way") && html.includes("12 min"), "When the clinician is on the way, the page shows it with the ETA");
html = await (await fetch(`${BASE}/v/${token}?lang=ar`)).text();
ok(html.includes("في الطريق") && html.includes('dir="rtl"'), "The visit page also works in Arabic");
await db.booking.update({ where: { id: b1.id }, data: { status: "REQUESTED", etaMinutes: null } });

// 3. same mobile, booking for mother, with a pin → same account, new family member, exact location
r = await post("/public/book", { ...base, ...slot(), forWhom: "other", patientName: "Salma Al Mansoori", relation: "Mother", address: { ...base.address, lat: 25.1189, lng: 55.2003 } });
const b2 = r.status === 200 ? await db.booking.findUniqueOrThrow({ where: { code: r.json.code }, include: { address: true, patient: true } }) : null;
ok(b2 && b2.bookedById === b1.bookedById && b2.patient.relation === "Mother", `The same mobile books for their mother on the same account (${r.status})`);
ok(b2?.address.locationQuality === "pin" && b2.address.lat === 25.1189, "With a pin, the exact point is used");

// 4. limits
await post("/public/book", { ...base, ...slot() });
r = await post("/public/book", { ...base, ...slot() });
ok(r.status === 429, `More than 3 online bookings a day from one mobile is refused (${r.status})`);
const ipA = "203.0.113.77";
const results: number[] = [];
for (let i = 0; i < 5; i++) results.push((await post("/public/book", { ...base, phone: `058${String(Date.now() + i).slice(-7)}`, ...free[Math.min(k + i, free.length - 1)] && { date: free[Math.min(k + i, free.length - 1)].d, time: free[Math.min(k + i, free.length - 1)].t } }, ipA)).status);
ok(results.includes(429), `One network can't keep booking (${results.join(",")})`);
const staff = await db.user.findFirst({ where: { role: "CLINICIAN", phone: { not: null } } });
if (staff) ok((await post("/public/book", { ...base, phone: staff.phone!, date: free[free.length - 1].d, time: free[free.length - 1].t })).status === 409, "A staff mobile can't be used for online booking");

// 5. they try to sign up in the app with the same mobile → told to ask for app access
const su = await fetch(`${BASE}/api/v1/auth/register`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.200" }, body: JSON.stringify({ name: "Huda Al Mansoori", username: `huda${Date.now() % 100000}`, phone, password: "Strong-Pass-2026x", consent: true }) });
ok(su.status === 409 && /already have your visits/i.test(await su.text()), "App sign-up with that mobile explains we already have their visits");

// 6. staff switch on the app later
const admin: any = await staffLogin("admin@theroyaldoctor.com", "RoyalDoctor!2026");
const call = async (method: string, path: string, body?: unknown) => {
  const x = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", cookie: admin.cookie, "x-csrf-token": admin.csrf, origin: BASE }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await x.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ } return { status: x.status, json: j, text: t };
};
const acc = await call("POST", `/business/patient-accounts/${b1.bookedById}/app-access`);
ok(acc.status === 200 && acc.json.username && acc.json.password, "Staff can give app access later (username + temporary password)");
const li = await fetch(`${BASE}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.201" }, body: JSON.stringify({ username: acc.json.username, password: acc.json.password }) });
const lj: any = await li.json();
const mine: any = li.status === 200 ? await fetch(`${BASE}/api/v1/bookings`, { headers: { authorization: `Bearer ${lj.token}` } }).then((x) => x.json()) : null;
ok(li.status === 200 && JSON.stringify(mine).includes(b1.code) && JSON.stringify(mine).includes(b2?.code ?? "none"), "…and then sees all their website bookings in the app");

// 7. staff fix an approximate location
const fix = await call("PATCH", `/business/addresses/${b1.addressId}`, { lat: 25.1141, lng: 55.1952 });
const a1 = await db.address.findUniqueOrThrow({ where: { id: b1.addressId } });
ok(fix.status === 200 && a1.locationQuality === "pin" && a1.lat === 25.1141, "Staff can set the exact location (e.g. from the patient's WhatsApp location)");
ok((await call("PATCH", `/business/addresses/${b1.addressId}`, { lat: 48.85, lng: 2.35 })).status === 400, "…but not outside the UAE");

// 8. phone / WhatsApp booking from the CRM without the app, typed address only
const L = await call("POST", "/business/leads", { title: "Nurse visit", name: "Omar Siddiqui", phone: `052${String(Date.now()).slice(-7)}`, source: "WhatsApp" });
const lb = await call("POST", `/business/leads/${L.json.id}/book`, { account: { mode: "new", name: "Omar Siddiqui", phone: L.json.phone ?? `052${String(Date.now()).slice(-7)}`, email: null }, patient: { mode: "new", name: "Omar Siddiqui", relation: "Self" }, address: { mode: "new", label: "Home", line1: "Building 5, flat 302", area: "Jumeirah Lake Towers", emirate: "Dubai", lat: null, lng: null }, serviceSlug: svc, date: free[free.length - 1].d, time: free[free.length - 1].t, payWith: "CASH", markWon: true });
const b3 = lb.status === 200 ? await db.booking.findUniqueOrThrow({ where: { id: lb.json.bookingId }, include: { address: true, bookedBy: true } }) : null;
ok(lb.status === 200 && !lb.json.login && lb.json.visitUrl, `A WhatsApp lead is booked without an app account (${lb.status} ${lb.text.slice(0, 120)})`);
ok(b3?.channel === "whatsapp" && !b3.bookedBy.passwordHash, "…marked WhatsApp, no app login made");
ok(b3 && b3.address.lat > 25.05 && b3.address.lat < 25.09 && ["street", "area"].includes(b3.address.locationQuality ?? ""), "…and the typed JLT address is placed on the map");
const bp = await fetch(`${BASE}/admin/bookings/${b3?.id}`, { headers: { cookie: admin.cookie } });
const bh = await bp.text();
ok(bp.status === 200 && bh.includes("No app") && bh.includes("Send link on WhatsApp") && bh.includes("Give app access"), "The booking page shows: no app, send visit link, give app access");
const dp = await (await fetch(`${BASE}/admin/dispatch`, { headers: { cookie: admin.cookie } })).text();
ok(dp.includes("WhatsApp") || dp.includes("website"), "Dispatch shows where each booking came from");

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log("FAILED:\n - " + fails.join("\n - ")); process.exit(1); }
console.log("All booking-without-the-app checks passed ✓");
process.exit(0);
