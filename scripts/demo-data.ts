/**
 * Fills an EMPTY demo database with realistic, fictional data for screenshots and the walkthrough video.
 * Never run against your real database. Usage:
 *   DATABASE_URL=postgresql://…/royal_demo npm run db:seed && npm run dev   (server on the demo DB)
 *   npx tsx scripts/demo-data.ts
 */
import ExcelJS from "exceljs";
import { xlsxBuffer } from "../src/server/hr/sheet";
import { writeFileSync, mkdirSync } from "node:fs";
import { api, login, staffLogin } from "./e2e-flow";

const must = async (p: Promise<{ json: any }>, what: string) => { void what; return (await p).json; };
const now = new Date(Date.now() + 4 * 3600000);
const today = now.toISOString().slice(0, 10);
const plus = (d: number) => new Date(now.getTime() + d * 86400000).toISOString().slice(0, 10);
const M = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7); // last month
const CUR = today.slice(0, 7);
const { db } = await import("../src/server/db");
if ((await db.lead.count()) > 0) { console.error("This database already has business data — demo data is for an empty demo database only."); process.exit(1); }

const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");
const lab = await staffLogin("lab@theroyaldoctor.com", "Lab");
const ahmed = await login("ahmed", "Ahmed");
const fatima = await login("fatima", "Fatima");
const cl: Record<string, Awaited<ReturnType<typeof login>>> = {};
for (const u of ["dr.ayesha", "dr.omar", "nurse.maria", "nurse.rania", "hassan"]) cl[u] = await login(u, u);
const users = await db.user.findMany({ where: { username: { in: Object.keys(cl) } } });
const uid = (u: string) => users.find((x) => x.username === u)!.id;
const cfg = (await api(null, "GET", "/config")).json;

// ── More patient families (register → profile with home pin → consent) ──
const families = [
  { name: "Mariam Al Suwaidi", username: "mariam.s", lat: 25.0657, lng: 55.1713, area: "Dubai Marina", line1: "Marina Gate 2, Apt 1804", ins: "Daman" },
  { name: "Rohan Mehta", username: "rohan.m", lat: 25.1972, lng: 55.2744, area: "Downtown Dubai", line1: "Boulevard Heights T1, Apt 2210", ins: "AXA" },
  { name: "Elena Petrova", username: "elena.p", lat: 25.1124, lng: 55.2008, area: "Al Barsha", line1: "Villa 14, Street 23", ins: undefined },
  { name: "Khalid Haddad", username: "khalid.h", lat: 25.2285, lng: 55.3273, area: "Deira", line1: "Al Rigga Tower, Apt 605", ins: "Oman Insurance" },
];
const fam: Record<string, { s: any; patientId: string; addressId: string }> = {};
for (const f of families) {
  const r = await api(null, "POST", "/auth/register", { name: f.name, username: f.username, password: "Demo2026x", phone: `+97150${Math.floor(1000000 + Math.random() * 8999999)}` });
  const s = { token: r.json.token, name: f.name, events: [] } as any;
  await must(api(s, "PUT", "/me/profile", { name: f.name, dob: "1986-04-12", gender: f.name.startsWith("Rohan") || f.name.startsWith("Khalid") ? "M" : "F", emergencyName: "Family contact", emergencyPhone: "050 222 3344", insurer: f.ins, insuranceNo: f.ins ? "MEM-" + Math.floor(Math.random() * 1e6) : undefined, address: { label: "Home", line1: f.line1, area: f.area, emirate: "Dubai", lat: f.lat, lng: f.lng } }), "profile");
  await api(s, "POST", "/me/consent", { version: cfg.consentVersion });
  const p = (await api(s, "GET", "/patients")).json[0];
  const a = (await api(s, "GET", "/addresses")).json[0];
  fam[f.username] = { s, patientId: p.id, addressId: a.id };
}
const ahPt = (await api(ahmed, "GET", "/patients")).json;
const ahAd = (await api(ahmed, "GET", "/addresses")).json[0];
await api(ahmed, "POST", "/me/consent", { version: cfg.consentVersion });
await api(fatima, "POST", "/me/consent", { version: cfg.consentVersion });

for (const u of Object.keys(cl)) {
  const c = await db.clinicianProfile.findFirst({ where: { userId: uid(u) } });
  await api(cl[u], "POST", "/clinician/location", { lat: c!.lat ?? 25.1, lng: c!.lng ?? 55.2 });
  if (u !== "nurse.rania") await api(cl[u], "POST", "/clinician/duty", { onDuty: true, lat: c!.lat ?? 25.1, lng: c!.lng ?? 55.2 });
}

// ── Business setup: books, vendors, stock ──
const accounts = await db.account.findMany();
const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
await must(api(admin, "POST", "/business/journal", { date: `${M}-01`, memo: "Opening bank balance", lines: [{ accountId: acc("1010"), debit: 250000 }, { accountId: acc("3000"), credit: 250000 }] }), "opening");
await must(api(admin, "POST", "/business/journal", { date: `${M}-01`, memo: "Petty cash float", lines: [{ accountId: acc("1000"), debit: 5000 }, { accountId: acc("1010"), credit: 5000 }] }), "petty");
const v1 = await must(api(admin, "POST", "/business/vendors", { name: "Gulfline Medical Supplies LLC", contactName: "Sameer Nair", phone: "+971 4 335 1200", email: "orders@gulfline.example", trn: "100245678900003", address: "Al Qusais Industrial Area 2, Dubai", paymentTerms: 30 }), "v1");
const v2 = await must(api(admin, "POST", "/business/vendors", { name: "Emirates Pharma Distribution", contactName: "Lina Farouk", phone: "+971 4 887 4400", email: "sales@epd.example", trn: "100367812300003", address: "Dubai Healthcare City", paymentTerms: 45 }), "v2");
const stock = (await api(admin, "GET", "/business/stock")).json;
const P = (sku: string) => stock.products.find((p: any) => p.sku === sku);
const po = async (vendor: any, items: [string, number, number][], receive: boolean, billNo: string) => {
  const o = await must(api(admin, "POST", "/business/pos", { vendorId: vendor.id, expectedDate: plus(3), lines: items.map(([s, q, c]) => ({ productId: P(s).id, description: P(s).name, qty: q, unitCost: c, vatRate: P(s).vatRate })) }), "po");
  await must(api(admin, "POST", `/business/pos/${o.id}/confirm`), "confirm");
  if (receive) {
    const lines = await db.poLine.findMany({ where: { poId: o.id }, orderBy: { sort: "asc" } });
    await must(api(admin, "POST", `/business/pos/${o.id}/receive`, { billNo, date: `${M}-04`, lines: lines.map((l, i) => ({ lineId: l.id, qty: l.qty, batchNo: `${billNo.slice(0, 3)}${2400 + i}`, expiry: i % 4 === 1 ? plus(40) : plus(420 + i * 30) })) }), "receive");
  }
  return o;
};
const po1 = await po(v1, [["CON-CAN-22G", 400, 1.8], ["CON-SET-IV", 300, 2.1], ["CON-SYR-5ML", 600, 0.35], ["CON-SWAB", 30, 9], ["CON-GLOVE-M", 40, 14], ["CON-DRESS", 120, 6.5], ["CON-TUBE-EDTA", 300, 0.9], ["EQP-OXI", 6, 95], ["EQP-BPM", 4, 180]], true, "GML-88213");
const po2 = await po(v2, [["MED-PCM-IV1G", 120, 9.5], ["MED-CEF-1G", 80, 12.5], ["MED-OND-4MG", 100, 3.5], ["MED-NS-500", 200, 4.2], ["MED-RL-500", 100, 4.6], ["MED-VITC-500", 150, 2.8]], true, "EPD-55120");
await po(v1, [["CON-CAN-22G", 200, 1.75], ["EQP-NEB", 3, 240], ["CON-GLOVE-M", 30, 14]], false, "");
await must(api(admin, "POST", `/business/pos/${po1.id}/pay`, { amount: 4000, method: "BANK_TRANSFER", date: `${M}-20`, reference: "TT 449102" }), "pay v1");
const po2row = await db.purchaseOrder.findUniqueOrThrow({ where: { id: po2.id } });
await must(api(admin, "POST", `/business/pos/${po2.id}/pay`, { amount: Number(po2row.billed), method: "BANK_TRANSFER", date: `${M}-25`, reference: "TT 449388" }), "pay v2");
// bags
const bags = await db.stockLocation.findMany({ where: { kind: "BAG" } });
const fresh = (await api(admin, "GET", "/business/stock")).json;
for (const b of bags) for (const [sku, q] of [["MED-NS-500", 8], ["CON-CAN-22G", 20], ["CON-SET-IV", 15], ["CON-SYR-5ML", 30], ["MED-PCM-IV1G", 6], ["MED-OND-4MG", 6], ["CON-SWAB", 2], ["CON-DRESS", 6]] as const)
  await api(admin, "POST", "/business/stock/transfer", { productId: P(sku).id, qty: q, fromId: fresh.warehouseId, toId: b.id, note: "Weekly bag top-up" });

// ── Visits: completed (with notes, Rx, supplies), live, waiting, booked ──
type V = { s: any; patientId: string; addressId: string; svc: string; who?: string; until?: string; pay?: string; symptoms?: string; dx?: string; supplies?: [string, number][]; rx?: boolean; at?: string };
const visit = async (v: V) => {
  const b = await must(api(v.s, "POST", "/bookings", { patientId: v.patientId, serviceSlug: v.svc, addressId: v.addressId, symptoms: v.symptoms, ...(v.at ? { scheduledFor: new Date(`${v.at}:00+04:00`).toISOString() } : {}), payment: v.pay ? { method: v.pay } : undefined }), "booking");
  if (!v.who) return b;
  await must(api(sana, "POST", `/bookings/${b.id}/assign`, { clinicianId: uid(v.who) }), "assign");
  const steps = ["accept", "en_route", "arrived", "start", "complete"];
  for (const st of steps.slice(0, steps.indexOf(v.until ?? "complete") + 1)) {
    if (st === "complete") {
      await must(api(cl[v.who], "PUT", `/bookings/${b.id}/visit-note`, { complaint: v.symptoms ?? "Review", diagnosis: v.dx ?? "Stable, routine review", plan: "Fluids, rest; review if symptoms persist", bpSystolic: 118 + Math.floor(Math.random() * 14), bpDiastolic: 74 + Math.floor(Math.random() * 8), pulse: 72 + Math.floor(Math.random() * 18), tempC: 36.8, spo2: 98 }), "note");
      if (v.rx) await must(api(cl[v.who], "POST", `/bookings/${b.id}/prescriptions`, { items: [{ drugName: "Paracetamol", strength: "500 mg", form: "tablet", dose: "1 tablet", route: "oral", frequencyLabel: "3× daily", times: ["08:00", "14:00", "20:00"], durationDays: 5, asNeeded: false }, { drugName: "Oral rehydration salts", strength: "sachet", form: "powder", dose: "1 sachet in 200 ml water", route: "oral", frequencyLabel: "after each loose stool", times: [], durationDays: 3, asNeeded: true }] }), "rx");
      for (const [sku, q] of v.supplies ?? []) await must(api(cl[v.who], "POST", `/bookings/${b.id}/supplies`, { productId: P(sku).id, qty: q }), "supply");
      const inv = (await api(v.s, "GET", `/bookings/${b.id}`)).json.invoices?.[0];
      if (inv?.dueMethod === "CASH") await api(cl[v.who], "POST", `/invoices/${inv.id}/cash-received`);
    }
    await must(api(cl[v.who], "POST", `/bookings/${b.id}/status`, { action: st }), st);
  }
  return b;
};
const F = (k: string) => fam[k];
await visit({ ...F("mariam.s"), svc: "iv-therapy", who: "nurse.maria", pay: "CARD", symptoms: "Dehydration after gastroenteritis", dx: "Mild dehydration", supplies: [["MED-NS-500", 1], ["CON-CAN-22G", 1], ["CON-SET-IV", 1], ["MED-OND-4MG", 1]], rx: true });
await visit({ s: ahmed, patientId: ahPt[1]?.id ?? ahPt[0].id, addressId: ahAd.id, svc: "doctor-consultation", who: "dr.ayesha", pay: "INSURANCE", symptoms: "Fever and sore throat for 2 days", dx: "Acute pharyngitis", rx: true });
await visit({ ...F("rohan.m"), svc: "doctor-consultation", who: "dr.omar", pay: "CASH", symptoms: "Back pain after gym", dx: "Lumbar muscle strain", rx: true });
await visit({ ...F("elena.p"), svc: "wound-care", who: "nurse.maria", pay: "CARD", symptoms: "Post-surgery dressing change", dx: "Healing well, no infection", supplies: [["CON-DRESS", 2], ["CON-SWAB", 1]] });
await visit({ ...F("khalid.h"), svc: "iv-therapy", who: "nurse.maria", pay: "CARD", symptoms: "Vitamin drip", dx: "Wellness infusion", supplies: [["MED-VITC-500", 2], ["MED-NS-500", 1], ["CON-CAN-22G", 1], ["CON-SET-IV", 1]] });
await visit({ ...F("mariam.s"), svc: "nurse-on-call", who: "nurse.maria", until: "en_route", pay: "CARD", symptoms: "Injection — prescribed antibiotic" });
const fatAd = (await api(fatima, "GET", "/addresses")).json[0] ?? (await api(fatima, "POST", "/addresses", { label: "Home", line1: "Villa 31, Street 6", area: "Jumeirah 2", emirate: "Dubai", lat: 25.2113, lng: 55.2466 })).json;
await visit({ s: fatima, patientId: (await api(fatima, "GET", "/patients")).json[0].id, addressId: fatAd.id, svc: "doctor-consultation", who: "dr.ayesha", until: "arrived", pay: "CARD", symptoms: "Migraine, nausea" });
await visit({ ...F("khalid.h"), svc: "doctor-consultation", pay: "CARD", symptoms: "High fever since this morning, 39.1 °C" });
await visit({ ...F("elena.p"), svc: "nurse-on-call", pay: "CASH", symptoms: "Blood pressure check for elderly mother" });
for (const [k, d, svc] of [["rohan.m", 1, "doctor-consultation"], ["mariam.s", 1, "iv-therapy"], ["khalid.h", 2, "wound-care"], ["elena.p", 3, "elderly-care"], ["rohan.m", 4, "nurse-on-call"]] as const) {
  for (const t of ["10:30", "11:30", "13:00", "15:00", "16:30", "18:00"]) {
    const r = await fetch(`http://localhost:3000/api/v1/bookings`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${F(k).s.token}` }, body: JSON.stringify({ patientId: F(k).patientId, serviceSlug: svc, addressId: F(k).addressId, symptoms: "Booked by phone", scheduledFor: new Date(`${plus(d)}T${t}:00+04:00`).toISOString(), payment: { method: "CASH" } }) });
    if (r.status === 200) break;
  }
}

// ── CRM, quotations, customer invoices ──
const leads = [
  { title: "24/7 nurse on call for hotel guests", name: "Rashid Al Amiri", company: "Azure Bay Resort", phone: "+971 4 555 0101", email: "rashid@azurebay.example", source: "Hotel", interest: "Nurse on Call", value: 18000, stage: "QUALIFIED" },
  { title: "Annual flu vaccination — 120 staff", name: "Priya Sharma", company: "Meridian Logistics FZE", phone: "+971 4 222 8800", email: "hr@meridian.example", source: "Corporate", interest: "Vaccination", value: 14400, stage: "QUOTED" },
  { title: "Post-op nursing, 2 weeks", name: "Omar Siddiqui", phone: "+971 50 412 7788", source: "Referral", interest: "Elderly Care", value: 6300, stage: "NEW" },
  { title: "Weekly IV wellness for spa members", name: "Chloé Martin", company: "Serene Spa JLT", phone: "+971 4 431 2200", source: "Website", interest: "IV Therapy", value: 9600, stage: "CONTACTED" },
  { title: "Doctor on call — film production", name: "Daniel Wu", company: "Falcon Studios", phone: "+971 55 300 1122", source: "Phone", interest: "Doctor Consultation", value: 7500, stage: "WON" },
  { title: "Home physio for father", name: "Noura Al Ketbi", phone: "+971 56 778 9911", source: "WhatsApp", interest: "Respiratory Care", value: 2400, stage: "LOST" },
];
const leadIds: string[] = [];
for (const l of leads) {
  const r = await must(api(admin, "POST", "/business/leads", { ...l, stage: undefined, nextAction: "Call back with pricing", nextActionAt: new Date(now.getTime() + (leadIds.length - 2) * 86400000).toISOString() }), "lead");
  leadIds.push(r.id);
  await api(admin, "POST", `/business/leads/${r.id}/activity`, { kind: "call", body: `Spoke with ${l.name.split(" ")[0]} — interested, wants a proposal.` });
  if (l.stage !== "NEW" && l.stage !== "CONTACTED") await api(admin, "PUT", `/business/leads/${r.id}/stage`, { stage: l.stage === "QUOTED" ? "QUALIFIED" : l.stage, lostReason: l.stage === "LOST" ? "Chose a provider closer to Abu Dhabi" : undefined });
}
const c1 = await must(api(admin, "POST", `/business/leads/${leadIds[1]}/customer`), "cust");
await must(api(admin, "PUT", `/business/customers/${c1.id}`, { kind: "COMPANY", name: "Meridian Logistics FZE", contactName: "Priya Sharma", phone: "+971 4 222 8800", email: "hr@meridian.example", trn: "100512398700003", address: "JAFZA South, Dubai" }), "cust2");
await must(api(admin, "POST", "/business/quotes", { customerId: c1.id, leadId: leadIds[1], validUntil: plus(21), terms: "50% on confirmation, balance after the vaccination day.", lines: [{ description: "On-site flu vaccination day (2 nurses, 1 doctor)", qty: 1, unitPrice: 2500, vatRate: 0.05 }, { description: "Influenza vaccine dose, administered", qty: 120, unitPrice: 85, discountPct: 10, vatRate: 0.05 }] }), "q1");
const c2 = await must(api(admin, "POST", `/business/leads/${leadIds[4]}/customer`), "cust");
await must(api(admin, "PUT", `/business/customers/${c2.id}`, { kind: "COMPANY", name: "Falcon Studios", contactName: "Daniel Wu", phone: "+971 55 300 1122", trn: "100777451200003", address: "Dubai Studio City" }), "cust3");
const q2 = await must(api(admin, "POST", "/business/quotes", { customerId: c2.id, leadId: leadIds[4], validUntil: plus(10), lines: [{ serviceSlug: "doctor-consultation", description: "Doctor on set — 12-hour shift", qty: 5, unitPrice: 1400, vatRate: 0.05 }, { productId: P("EQP-OXI").id, description: "Pulse oximeter (kept on set)", qty: 1, unitPrice: 150, vatRate: 0.05 }] }), "q2");
await must(api(admin, "PUT", `/business/quotes/${q2.id}/status`, { status: "SENT" }), "sent");
await must(api(admin, "PUT", `/business/quotes/${q2.id}/status`, { status: "ACCEPTED" }), "acc");
const si = await must(api(admin, "POST", `/business/quotes/${q2.id}/invoice`), "si");
await must(api(admin, "POST", `/business/sales-invoices/${si.id}/issue`), "issue");
await must(api(admin, "POST", `/business/sales-invoices/${si.id}/payments`, { amount: 3700, method: "BANK_TRANSFER", date: plus(-2), reference: "FS-PAY-2291" }), "pay");
const c3 = await must(api(admin, "POST", "/business/customers", { kind: "COMPANY", name: "Azure Bay Resort", contactName: "Rashid Al Amiri", phone: "+971 4 555 0101", trn: "100338845500003", address: "Palm Jumeirah, Dubai" }), "c3");
const si2 = await must(api(admin, "POST", "/business/sales-invoices", { customerId: c3.id, issueDate: `${M}-28`, dueDate: plus(-3), lines: [{ serviceSlug: "doctor-consultation", description: "Guest doctor visits — November", qty: 9, unitPrice: 350, vatRate: 0.05 }, { serviceSlug: "iv-therapy", description: "Guest IV hydration", qty: 4, unitPrice: 320, vatRate: 0.05 }] }), "si2");
await must(api(admin, "POST", `/business/sales-invoices/${si2.id}/issue`), "issue2");

// ── Expenses ──
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64").toString("base64");
for (const [d, code, desc, payee, amount, vat, from, emp] of [
  [`${CUR}-01`, "6010", "Office & clinic rent — month", "Barsha Heights Properties", 18000, 900, "BANK", ""],
  [`${CUR}-03`, "6030", "DEWA electricity & water", "DEWA", 2140, 107, "BANK", ""],
  [`${CUR}-05`, "6030", "Mobile lines for clinicians", "du", 1260, 63, "BANK", ""],
  [`${CUR}-08`, "6020", "Fuel — clinician cars", "ENOC", 1480, 74, "CASH", ""],
  [plus(-3), "6020", "Parking & Salik", "RTA", 365, 0, "EMPLOYEE", "Nurse Maria L."],
  [`${CUR}-10`, "6040", "Instagram & Google ads", "Meta / Google", 3200, 160, "BANK", ""],
  [`${CUR}-12`, "6050", "DHA facility licence renewal", "Dubai Health Authority", 6500, 0, "BANK", ""],
] as const) await must(api(admin, "POST", "/business/expenses", { date: d, accountId: acc(code), description: desc, payee, amount, vat, paidFrom: from, employeeName: emp || undefined, receipt: { data: png, type: "image/png" } }), "expense");

// ── Calendar ──
const staffIds = (await db.user.findMany({ where: { role: { not: "PATIENT" } } })).map((u) => u.id);
await must(api(admin, "POST", "/business/events", { title: "Monthly clinical governance meeting", kind: "MEETING", date: plus(2), start: "10:00", end: "11:30", location: "Head office, Al Barsha", attendeeIds: staffIds.slice(0, 6) }), "ev1");
await must(api(admin, "POST", "/business/events", { title: "BLS refresher training", kind: "TRAINING", date: plus(5), start: "14:00", end: "17:00", location: "Training room", attendeeIds: [uid("nurse.maria"), uid("nurse.rania")] }), "ev2");
await must(api(admin, "POST", "/business/events", { title: "Nurse Rania — annual leave", kind: "LEAVE", date: plus(8), endDate: plus(14), allDay: true, attendeeIds: [uid("nurse.rania")] }), "ev3");
await must(api(admin, "POST", "/business/events", { title: "VAT return due (Q4)", kind: "REMINDER", date: plus(20), allDay: true, attendeeIds: [] }), "ev4");

// ── HR: employees, biometric files, holidays, payroll ──
const emps = [
  ["E-001", "1001", "Dr. Ayesha Malik", "General Practitioner", "Medical", 22000, 8000, 1500, "dr.ayesha", "09:00", "18:00"],
  ["E-002", "1002", "Dr. Omar Khalil", "Family Physician", "Medical", 20000, 7500, 1500, "dr.omar", "09:00", "18:00"],
  ["E-003", "1003", "Maria Lopez", "Registered Nurse", "Nursing", 7000, 2500, 800, "nurse.maria", "08:00", "17:00"],
  ["E-004", "1004", "Rania Haddad", "Registered Nurse", "Nursing", 6800, 2500, 800, "nurse.rania", "08:00", "17:00"],
  ["E-005", "1005", "Hassan Rahimi", "Respiratory Therapist", "Therapy", 9000, 3000, 1000, "hassan", "09:00", "18:00"],
  ["E-006", "1006", "Grace Okafor", "Night Nurse", "Nursing", 7200, 2500, 800, "", "20:00", "08:00"],
  ["E-007", "1007", "Sana Qureshi", "Dispatcher", "Operations", 6000, 2000, 600, "", "08:00", "17:00"],
  ["E-008", "1008", "Imran Shaikh", "Driver", "Operations", 2800, 900, 0, "", "07:00", "16:00"],
  ["E-009", "1009", "Lea Fontaine", "Accountant", "Finance", 9500, 3000, 800, "", "09:00", "18:00"],
  ["E-010", "1010", "Yusuf Bello", "Driver", "Operations", 2800, 900, 0, "", "07:00", "16:00"],
] as const;
const empIds: Record<string, string> = {};
for (const [i, [code, dev, name, des, dept, basic, housing, transport, user, ss, se]] of emps.entries()) {
  const cash = des === "Driver";
  const e = await must(api(admin, "POST", "/hr/employees", {
    code, deviceId: dev, name, designation: des, department: dept, joinDate: i === 9 ? `${M}-12` : `202${3 + (i % 3)}-0${(i % 8) + 1}-01`, payMethod: cash ? "CASH" : "BANK", bankName: cash ? undefined : "Emirates NBD",
    iban: cash ? undefined : `AE07033${String(1234567890123456 + i).padStart(16, "0")}`, routingCode: cash ? undefined : "302620122", laborCardNo: `8${String(4012345678901 + i * 17).padStart(13, "0")}`,
    basic, housing, transport, otherAllowance: 0, shiftStart: ss, shiftEnd: se, breakMin: 60, weeklyOff: des.includes("Night") ? [5] : [0], noDeductions: des.startsWith("General") || des.startsWith("Family"), noOvertime: des.startsWith("General") || des.startsWith("Family"),
    userId: user ? uid(user) : null, nationality: ["Pakistan", "Egypt", "Philippines", "Lebanon", "Iran", "Nigeria", "Pakistan", "India", "France", "Nigeria"][i],
  }), "employee");
  empIds[code] = e.id;
}
// Build ZKTeco-style exports: last month (imported now) and this month so far (imported on camera)
const ws = (rows: [string, string, string, string][]) => { const wb = new ExcelJS.Workbook(); const s = wb.addWorksheet("Att.log report"); s.addRow(["Attendance Record Report"]); s.addRow([]); s.addRow(["Department", "Name", "AC-No.", "Time", "State"]); for (const r of rows) s.addRow(r); return wb; };
const fmt = (d: string, t: string) => { const [y, m, dd] = d.split("-"); let h = +t.slice(0, 2); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${dd}/${m}/${y} ${String(h).padStart(2, "0")}:${t.slice(3)} ${ap}`; };
const addMin = (t: string, m: number) => { let x = +t.slice(0, 2) * 60 + +t.slice(3) + m; x = ((x % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
const rnd = (seed: number) => { let s = seed; return () => (s = (s * 9301 + 49297) % 233280) / 233280; };
const punchesFor = (month: string, untilDay: string) => {
  const r = rnd(month.charCodeAt(6) * 13);
  const rows: [string, string, string, string][] = [];
  const days = Array.from({ length: 31 }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`).filter((d) => !isNaN(Date.parse(d)) && d.slice(0, 7) === month && d < untilDay && new Date(d).getUTCMonth() + 1 === +month.slice(5));
  for (const [i, [code, dev, name, , dept, , , , , ss, se]] of emps.entries()) {
    const off = name.startsWith("Grace") ? 5 : 0;
    for (const d of days) {
      if (i === 9 && d < `${M}-12`) continue;
      const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
      if (wd === off && !(i === 7 && r() < 0.5)) continue; // Imran sometimes works on Sunday
      const x = r();
      if (x < 0.025 && i > 1) continue; // absent now and then
      const lateBy = x > 0.94 ? 20 + Math.floor(r() * 45) : Math.floor(r() * 12) - 8;
      const stay = x > 0.86 && x < 0.94 ? 60 + Math.floor(r() * 180) : Math.floor(r() * 15) - 3;
      const inT = addMin(ss, lateBy), outT = addMin(se, stay);
      rows.push([dept, name, dev, fmt(d, inT)] as any);
      if (!(x > 0.5 && x < 0.515)) { // forgot to punch out
        const outDay = se < ss ? new Date(new Date(`${d}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10) : d;
        rows.push([dept, name, dev, fmt(outDay, outT)] as any);
      }
      void code;
    }
  }
  return rows.map((r2) => [r2[0], r2[1], r2[2], r2[3], ""] as unknown as [string, string, string, string]);
};
const last = ws(punchesFor(M, `${CUR}-01`) as any);
const lastBuf = await xlsxBuffer(last);
const pv = await must(api(admin, "POST", "/hr/attendance/preview", { file: { name: `ZK_AttLog_${M}.xlsx`, data: lastBuf.toString("base64") } }), "preview");
await must(api(admin, "POST", "/hr/attendance/import", { file: { name: `ZK_AttLog_${M}.xlsx`, data: lastBuf.toString("base64") }, layout: pv.layout, remember: true }), "import");
const curRows = punchesFor(CUR, today);
const cur = ws(curRows as any);
mkdirSync("/tmp/demo", { recursive: true });
writeFileSync(`/tmp/demo/ZK_AttLog_${CUR}.xlsx`, await xlsxBuffer(cur));
for (const [d, n] of [[`${CUR}-02`, "Eid Al Etihad (National Day)"], [`${CUR}-03`, "Eid Al Etihad (National Day)"]]) if (d.slice(0, 7) === CUR) await api(admin, "POST", "/hr/holidays", { date: d, name: n });
await api(admin, "PUT", "/admin/settings", { changes: { "hr.molEstablishmentId": "1000200030004", "hr.wpsRoutingCode": "302620122", "company.trn": "100123456700003" } });
// a few HR corrections last month
const mDays = Array.from({ length: 28 }, (_, i) => `${M}-${String(i + 1).padStart(2, "0")}`).filter((d) => new Date(`${d}T12:00:00Z`).getUTCDay() !== 0);
await api(admin, "PUT", "/hr/attendance/adjust", { employeeId: empIds["E-004"], date: mDays[9], status: "SICK_LEAVE", note: "Sick note — Mediclinic" });
await api(admin, "PUT", "/hr/attendance/adjust", { employeeId: empIds["E-007"], date: mDays[14], status: "PAID_LEAVE", note: "Annual leave (1 day)" });
const run = await must(api(admin, "POST", "/hr/payroll", { month: M }), "payroll");
const slips = await db.payslip.findMany({ where: { runId: run.id }, include: { employee: true } });
const sl = (code: string) => slips.find((s) => s.employee.code === code)!;
await api(admin, "PATCH", `/hr/payslips/${sl("E-003").id}`, { otApproved: true, bonus: 500, note: "Patient compliments bonus" });
await api(admin, "PATCH", `/hr/payslips/${sl("E-008").id}`, { otherDeduction: 300, note: "Salary advance recovered (1 of 3)" });
console.log(`Demo data ready. Current-month biometric file for the video: /tmp/demo/ZK_AttLog_${CUR}.xlsx (${curRows.length} punches)`);
process.exit(0);
