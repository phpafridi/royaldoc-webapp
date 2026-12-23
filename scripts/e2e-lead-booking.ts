/** Book a visit from a CRM lead: new caller (account + address + pin made on the spot), returning patient, guards. */
import "dotenv/config";
import { db } from "../src/server/db";
import { BASE, staffLogin } from "./e2e-flow";

let pass = 0; const fails: string[] = [];
const ok = (c: unknown, m: string) => { if (c) { pass++; console.log("✓", m); } else { fails.push(m); console.log("✗", m); } };
const admin: any = await staffLogin("admin@theroyaldoctor.com", "RoyalDoctor!2026");
const finance: any = await staffLogin("finance@theroyaldoctor.com", "RoyalDoctor!2026").catch(() => null);
const call = async (s: any, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", ...(s ? { cookie: s.cookie, "x-csrf-token": s.csrf } : {}), origin: BASE }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, json: j, text: t };
};
const day = (n: number) => new Date(Date.now() + 4 * 3600000 + n * 86400000).toISOString().slice(0, 10);
const tail = String(Date.now()).slice(-7);
const phone = `05${tail.slice(0, 1) === "0" ? "5" : "5"}${tail}`; // 055xxxxxxx-ish, unique per run
// a service and future hours that have a free clinician (the test database's shifts vary)
let svc = ""; const free: { d: number; t: string }[] = [];
for (const s of await db.service.findMany({ where: { active: true }, orderBy: { name: "asc" } })) {
  for (let d = 2; d <= 14 && free.length < 6; d++) {
    const av: any = await fetch(`${BASE}/api/v1/availability?service=${s.slug}&date=${day(d)}`, { headers: { cookie: admin.cookie } }).then((x) => x.json());
    for (const sl of av.slots ?? []) if (sl.available && free.length < 6) free.push({ d, t: new Date(sl.startsAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dubai" }) });
  }
  if (free.length >= 3) { svc = s.slug; break; }
  free.length = 0;
}
if (!svc) throw new Error("No service with free clinician slots in the next 2 weeks — add shifts first");
let slot = 0;
const SLOTS = free;
const visit = (n: number, hh: string) => ({ serviceSlug: svc, date: day(n), time: hh, payWith: "CASH" });
async function bookFree(path: string, body: Record<string, unknown>) {
  for (; slot < SLOTS.length; slot++) {
    const r = await call(admin, "POST", path, { ...body, ...visit(SLOTS[slot].d, SLOTS[slot].t) });
    if (!(r.status === 409 && /clinician is available/i.test(r.text))) return r;
  }
  throw new Error("ran out of free slots");
}

// a phone lead from someone with no app account
const L1 = await call(admin, "POST", "/business/leads", { title: "Home visit for back pain", name: "Mariam Haddad", phone, source: "Phone", interest: "Doctor home visit" });
ok(L1.status === 200, `Lead created (${L1.status} ${L1.text.slice(0, 80)})`);
const lead1 = L1.json.id;
let r = await call(admin, "GET", `/business/leads/${lead1}/book`);
ok(r.status === 200 && r.json.accounts.length === 0, "A new caller has no matching app account");

// guards first
const newAcc = { mode: "new", name: "Mariam Haddad", phone, email: null, appAccess: true };
const home = { mode: "new", label: "Home", line1: "Marina Gate 2, flat 1804", area: "Dubai Marina", emirate: "Dubai", lat: 25.0866, lng: 55.1486, notes: "call on arrival" };
r = await call(admin, "POST", `/business/leads/${lead1}/book`, { account: newAcc, patient: { mode: "new", name: "Mariam Haddad", relation: "Self" }, address: { ...home, lat: 51.5, lng: -0.12 }, ...visit(SLOTS[0].d, SLOTS[0].t) });
ok(r.status === 400 && /pin/i.test(r.text), "A pin outside the UAE is refused");
r = await call(admin, "POST", `/business/leads/${lead1}/book`, { account: newAcc, patient: { mode: "new", name: "Mariam Haddad", relation: "Self" }, address: home, ...visit(-2, "10:15") });
ok(r.status === 400 && /future/i.test(r.text), "A time in the past is refused");
ok(!(await db.user.findFirst({ where: { phone: { contains: phone.slice(-7) } } })), "…and nothing half-made is left behind");
if (finance) ok((await call(finance, "POST", `/business/leads/${lead1}/book`, { account: newAcc, patient: { mode: "new", name: "x y", relation: "Self" }, address: home, ...visit(SLOTS[0].d, SLOTS[0].t) })).status === 403, "Only admins can book from the CRM");

// the real booking: account + patient + address + visit in one go
r = await bookFree(`/business/leads/${lead1}/book`, { account: newAcc, patient: { mode: "new", name: "Mariam Haddad", relation: "Self" }, address: home, symptoms: "Lower back pain since Monday", markWon: true });
const booked = SLOTS[slot]; slot++;
ok(r.status === 200 && r.json.code?.startsWith("RD-"), `Visit booked from the lead (${r.status} ${r.json?.code ?? r.text.slice(0, 120)})`);
const login = r.json.login;
ok(login?.username && login?.password && login.password.length >= 12, "A username and temporary password come back to send the patient");
const b = await db.booking.findUniqueOrThrow({ where: { id: r.json.bookingId }, include: { address: true, patient: true, bookedBy: true } });
ok(b.address.lat === 25.0866 && b.address.area === "Dubai Marina", "The visit has the address and map pin (dispatch can use it)");
ok(b.patient.name === "Mariam Haddad" && b.patient.relation === "Self" && b.bookedBy.username === login.username, "It belongs to the new account, for the right patient");
ok(Math.abs(b.scheduledFor!.getTime() - new Date(`${day(booked.d)}T${booked.t}:00+04:00`).getTime()) < 1000, "At the right Dubai time");
const l = await db.lead.findUniqueOrThrow({ where: { id: lead1 }, include: { activities: true, customer: true } });
ok(l.stage === "WON", "The lead is marked Won");
ok(l.activities.some((a) => a.kind === "visit" && a.body.includes(b.code)), "The booking is noted on the lead's timeline");
ok(l.customer?.userId === b.bookedById, "The lead's customer is linked to the app account (one customer, not two)");

// the patient can sign in with what staff sent and sees the visit
const s = await fetch(`${BASE}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: login.username, password: login.password }) });
const sj: any = await s.json();
ok(s.status === 200 && sj.token, "The patient can sign in to the app with the temporary password");
const mine = await fetch(`${BASE}/api/v1/bookings`, { headers: { authorization: `Bearer ${sj.token}` } }).then((x) => x.json()) as any;
ok(JSON.stringify(mine).includes(b.code), "…and sees the visit in the app");

// a second enquiry from the same person: their account is found and reused
const L2 = await call(admin, "POST", "/business/leads", { title: "Visit for my mother", name: "Mariam H", phone: `+971${phone.slice(1)}`, source: "WhatsApp" });
r = await call(admin, "GET", `/business/leads/${L2.json.id}/book`);
const acc = r.json.accounts?.[0];
ok(acc?.username === login.username && acc.addresses.length === 1, "Next time, the same mobile finds their app account and saved address");
r = await call(admin, "POST", `/business/leads/${L2.json.id}/book`, { account: { mode: "new", name: "Mariam H", phone, email: null }, patient: { mode: "new", name: "Mariam H", relation: "Self" }, address: home, ...visit(SLOTS[SLOTS.length - 1].d, SLOTS[SLOTS.length - 1].t) });
ok(r.status === 409, "Creating a second account with the same mobile is refused");
r = await bookFree(`/business/leads/${L2.json.id}/book`, { account: { mode: "existing", userId: acc.id }, patient: { mode: "new", name: "Salma Haddad", relation: "Mother", gender: "F" }, address: { mode: "existing", addressId: acc.addresses[0].id }, markWon: false });
ok(r.status === 200 && !r.json.login, `A family member can be booked on the existing account, same address (${r.status})`);
const b2 = await db.booking.findUniqueOrThrow({ where: { id: r.json.bookingId }, include: { patient: true } });
ok(b2.patient.name === "Salma Haddad" && b2.patient.relation === "Mother" && b2.bookedById === acc.id, "…the mother is added to the family on that account");
ok((await db.lead.findUniqueOrThrow({ where: { id: L2.json.id } })).stage !== "WON", "Leaving “mark Won” off keeps the lead on the board");
const other = await db.patient.findFirst({ where: { accountId: { not: acc.id } } });
if (other) ok((await call(admin, "POST", `/business/leads/${L2.json.id}/book`, { account: { mode: "existing", userId: acc.id }, patient: { mode: "existing", patientId: other.id }, address: { mode: "existing", addressId: acc.addresses[0].id }, ...visit(SLOTS[SLOTS.length - 1].d, SLOTS[SLOTS.length - 1].t) })).status === 400, "A patient from another family can't be booked on this account");

// the page
const pg = await fetch(`${BASE}/admin/crm/${lead1}`, { headers: { cookie: admin.cookie } });
const html = await pg.text();
ok(pg.status === 200 && html.includes("Book visit") && html.includes(b.code), "The lead page shows the Book visit button and the booked visit");

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log("FAILED:\n - " + fails.join("\n - ")); process.exit(1); }
console.log("All CRM booking checks passed ✓");
process.exit(0);
