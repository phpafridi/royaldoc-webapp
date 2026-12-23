/**
 * HR & payroll end to end: employees, biometric imports in 4 file layouts (ZKTeco-style .xlsx punch list,
 * attlog.dat, CSV with clock-in/clock-out, HTML ".xls"), daily rules (late, early, absent, overtime,
 * night, rest day, missing punch), HR corrections, holidays, payroll with overtime approval, payslip PDF,
 * Excel, WPS SIF, accounting entries.   Run after `npm run dev` + seed:  npm run test:hr
 */
import ExcelJS from "exceljs";
import { xlsxBuffer } from "../src/server/hr/sheet";
import { BASE, ok, passedCount, staffLogin } from "./e2e-flow";

type S = { cookie?: string; csrf?: string } | null;
async function api(s: S, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", origin: BASE, ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: (ct.includes("json") ? await res.json() : null) as any, res };
}
const must = async (p: Promise<{ status: number; json: any }>, what: string) => { const r = await p; if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json)}`); return r.json; };
const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64");
const near = (a: number, b: number) => Math.abs(a - b) < 0.02;

console.log(`Royal Doctor HR & payroll test → ${BASE}\n`);
const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");
const { db } = await import("../src/server/db");

// A past month so every day counts. Use the month before last to stay clear of today.
const now = new Date(Date.now() + 4 * 3600000);
const M = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
const days = Array.from({ length: new Date(Date.UTC(+M.slice(0, 4), +M.slice(5), 0)).getUTCDate() }, (_, i) => `${M}-${String(i + 1).padStart(2, "0")}`);
const wd = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const work = days.filter((d) => wd(d) !== 0); // Sunday off
const R = Math.random().toString(36).slice(2, 6).toUpperCase();
// clean any previous run of this test for the month (only its own employees' data and the run)
const old = await db.payrollRun.findUnique({ where: { month: M } });
if (old) { await db.journalEntry.deleteMany({ where: { source: "payroll", sourceId: old.id } }); await db.payrollRun.delete({ where: { id: old.id } }); }

// ── Access & employees ──
ok((await api(sana, "POST", "/hr/employees", {})).status === 403, "HR is admin only");
const base = { joinDate: `${M.slice(0, 4)}-01-15`, payMethod: "BANK", bankName: "Emirates NBD", routingCode: "302620122", basic: 6000, housing: 2000, transport: 500, otherAllowance: 0, shiftStart: "09:00", shiftEnd: "18:00", breakMin: 60, weeklyOff: [0], noDeductions: false, noOvertime: false };
const badIban = await api(admin, "POST", "/hr/employees", { ...base, code: `T${R}1`, deviceId: `9${R}1`, name: "Bad Iban", iban: "AE12" });
ok(badIban.status >= 400 && /IBAN/.test(badIban.json.error.message), `IBAN is checked: ${badIban.json.error.message}`);
const devA = `${Date.now() % 100000}1`, devB = `${Date.now() % 100000}2`, devC = `${Date.now() % 100000}3`;
const A = await must(api(admin, "POST", "/hr/employees", { ...base, code: `T${R}A`, deviceId: devA, name: `Aisha Rahman ${R}`, designation: "Registered Nurse", department: "Nursing", laborCardNo: "12345678901234", iban: "AE070331234567890123456" }), "emp A");
const B = await must(api(admin, "POST", "/hr/employees", { ...base, code: `T${R}B`, deviceId: devB, name: `Bilal Khan ${R}`, designation: "Driver", department: "Operations", payMethod: "CASH", iban: "", basic: 2500, housing: 800, transport: 0, noDeductions: true }), "emp B");
const C = await must(api(admin, "POST", "/hr/employees", { ...base, code: `T${R}C`, deviceId: devC, name: `Carla Santos ${R}`, designation: "Night Nurse", department: "Nursing", laborCardNo: "12345678901299", iban: "AE070331234567890123499", shiftStart: "20:00", shiftEnd: "08:00", joinDate: `${M}-11` }), "emp C");
ok((await api(admin, "POST", "/hr/employees", { ...base, code: `T${R}X`, deviceId: devA, name: "Dup", iban: "AE070331234567890123456" })).status === 409, "Biometric IDs are unique");

// ── Build A's month of punches (ZKTeco-style .xlsx: AC-No. | Name | Time | State) ──
type P = [string, string, string]; // dev, date, HH:MM
const punches: P[] = [];
const late = work[1], early = work[2], absent = work[3], ot = work[4], night = work[5], missing = work[6], sick = work[7];
const sunday = days.find((d) => wd(d) === 0)!;
for (const d of work) {
  if (d === absent || d === sick) continue;
  const i = d === late ? "09:40" : "08:55";
  const o = d === early ? "17:00" : d === ot ? "21:00" : d === night ? "23:30" : "18:05";
  punches.push([devA, d, i]);
  if (d !== missing) punches.push([devA, d, o]);
}
punches.push([devA, sunday, "10:00"], [devA, sunday, "14:00"]); // worked on rest day
const fmt = (d: string, t: string) => { const [y, m, dd] = d.split("-"); let h = +t.slice(0, 2); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${dd}/${m}/${y} ${String(h).padStart(2, "0")}:${t.slice(3)} ${ap}`; };
const wb = new ExcelJS.Workbook();
const ws = wb.addWorksheet("Att.log report");
ws.addRow(["Attendance Record Report"]); ws.addRow([`${M}-01 ~ ${days[days.length - 1]}`]); ws.addRow([]);
ws.addRow(["Department", "Name", "AC-No.", "Time", "State", "New State", "Exception"]);
for (const [dev, d, t] of punches) ws.addRow(["Nursing", `Aisha Rahman ${R}`, Number(dev), fmt(d, t), t < "12:00" ? "C/In" : "C/Out", "", "OK"]);
ws.addRow(["Unknown", "Visitor", 99999, fmt(work[0], "10:00"), "C/In", "", ""]);
const xlsx = await xlsxBuffer(wb);
const pv = await must(api(admin, "POST", "/hr/attendance/preview", { file: { name: "AttLog.xlsx", data: b64(xlsx) } }), "preview");
ok(pv.layout.headerRow >= 2 && pv.columns[pv.layout.id] === "AC-No." && pv.columns[pv.layout.datetime] === "Time", `Columns found automatically (ID = “${pv.columns[pv.layout.id]}”, date-time = “${pv.columns[pv.layout.datetime]}”)`);
ok(pv.found.punches === punches.length + 1 && pv.found.unmatched.some((u: string) => u.startsWith("99999")), `Preview: ${pv.found.punches} punches, ${pv.found.matched} of ${pv.found.people} people matched; unknown ID 99999 flagged`);
const imp = await must(api(admin, "POST", "/hr/attendance/import", { file: { name: "AttLog.xlsx", data: b64(xlsx) }, layout: pv.layout, remember: true }), "import");
ok(imp.punches === punches.length && imp.unmatched.length === 1, `Imported ${imp.punches} punches; 1 unknown person listed`);
const again = await must(api(admin, "POST", "/hr/attendance/import", { file: { name: "AttLog.xlsx", data: b64(xlsx) }, layout: pv.layout, remember: false }), "import again");
ok(again.punches === 0 && again.skipped === punches.length, "Importing the same file again adds nothing (duplicates skipped)");

// ── Other layouts: attlog.dat (B), CSV in/out (C, night shift), HTML .xls ──
const dat = work.slice(0, 10).flatMap((d) => [`  ${devB}\t${d} 08:58:12\t1\t0\t1\t0`, `  ${devB}\t${d} 18:02:40\t1\t1\t1\t0`]).join("\r\n");
const pd = await must(api(admin, "POST", "/hr/attendance/preview", { file: { name: "1_attlog.dat", data: b64(dat) }, layout: { headerRow: -1, id: 0, name: null, datetime: 1, date: null, time: null, in: null, out: null, dayFirst: true } }), "dat preview");
ok(pd.found.punches === 20 && pd.found.matched === 1, "ZKTeco attlog.dat (no header) read: 20 punches");
await must(api(admin, "POST", "/hr/attendance/import", { file: { name: "1_attlog.dat", data: b64(dat) }, layout: pd.layout, remember: false }), "dat import");
const cDays = days.filter((d) => d >= `${M}-11` && wd(d) !== 0);
const csv = ["Emp ID,Employee Name,Date,Clock In,Clock Out", ...cDays.slice(0, -1).map((d) => `${devC},Carla Santos ${R},${d.split("-").reverse().join("/")},19:55,08:03`)].join("\n");
// night shift: the 08:03 belongs to the NEXT morning — the export lists it on the same row, so give it its own row dated next day
const csvNight = ["Emp ID,Employee Name,Date,Clock In,Clock Out", ...cDays.slice(0, -1).flatMap((d) => { const n = new Date(new Date(`${d}T12:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10); return [`${devC},Carla Santos ${R},${d.split("-").reverse().join("/")},19:55,`, `${devC},Carla Santos ${R},${n.split("-").reverse().join("/")},,08:03`]; })].join("\n");
void csv;
const pc = await must(api(admin, "POST", "/hr/attendance/preview", { file: { name: "attendance.csv", data: b64(csvNight) } }), "csv preview");
ok(pc.columns[pc.layout.in] === "Clock In" && pc.columns[pc.layout.out] === "Clock Out" && pc.columns[pc.layout.date] === "Date", "CSV with Date / Clock In / Clock Out columns recognised");
await must(api(admin, "POST", "/hr/attendance/import", { file: { name: "attendance.csv", data: b64(csvNight) }, layout: pc.layout, remember: false }), "csv import");
const html = `<html><body><table><tr><td>No.</td><td>Name</td><td>Date</td><td>Times</td></tr><tr><td>${devB}</td><td>Bilal</td><td>${work[12].split("-").reverse().join("-")}</td><td>08:50<br>13:00<br>18:10</td></tr></table></body></html>`;
const ph = await must(api(admin, "POST", "/hr/attendance/preview", { file: { name: "report.xls", data: b64(html) } }), "html preview");
ok(ph.found.punches === 3, "“.xls” that is really an HTML table read (3 times in one cell)");
const biff = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0]);
const old2 = await api(admin, "POST", "/hr/attendance/preview", { file: { name: "old.xls", data: b64(biff) } });
ok(old2.status === 400 && /Save As/.test(old2.json.error.message), "Old binary .xls gets a clear “Save As .xlsx” message");

// ── Daily rules for A ──
const { monthFor } = await import("../src/server/hr/attendance");
let mA = await monthFor(A.id, M);
const day = (d: string) => mA.days.find((x) => x.date === d)!;
ok(day(late).lateMin === 40 && day(work[0]).lateMin === 0, "Late: 09:40 = 40 min late; 08:55 is fine (15 min grace)");
ok(day(early).earlyMin === 60, "Left at 17:00 = 60 min early");
ok(day(absent).status === "ABSENT", "No punches on a working day = absent");
ok(day(ot).otNormalMin === 180 && day(ot).otNightMin === 0, "Stayed till 21:00 = 3 h overtime at 125%");
ok(day(night).otNormalMin === 240 && day(night).otNightMin === 90, "Till 23:30 = 4 h at 125% + 1.5 h night (after 10 pm) at 150%");
ok(day(sunday).otRestMin === 240 && day(sunday).status === "PRESENT", "Worked 4 h on Sunday (rest day) = 150%");
ok(day(missing).missingPunch && day(missing).status === "PRESENT", "Forgot to punch out → flagged, counted present");
const mC = await monthFor(C.id, M);
const cFirst = mC.days.find((d) => d.date === cDays[0])!;
ok(cFirst.in === "19:55" && cFirst.out === "08:03" && cFirst.lateMin === 0 && cFirst.otNormalMin === 0, "Night shift 20:00–08:00: next-morning punch-out counted on the shift day");
ok(mC.days.filter((d) => d.date < `${M}-11`).every((d) => d.status === "NOT_EMPLOYED"), "Days before joining aren't counted");

// ── HR corrections & holidays ──
ok((await api(admin, "PUT", "/hr/attendance/adjust", { employeeId: A.id, date: sick, status: "SICK_LEAVE", note: "" })).status >= 400, "A correction needs a reason");
await must(api(admin, "PUT", "/hr/attendance/adjust", { employeeId: A.id, date: sick, status: "SICK_LEAVE", note: "Sick note from clinic" }), "sick");
await must(api(admin, "PUT", "/hr/attendance/adjust", { employeeId: A.id, date: missing, outTime: "18:00", note: "Forgot to punch out — confirmed by supervisor" }), "fix punch");
const hol = await must(api(admin, "POST", "/hr/holidays", { date: work[20], name: "Test public holiday" }), "holiday");
mA = await monthFor(A.id, M);
ok(day(sick).status === "SICK_LEAVE" && !day(missing).missingPunch && day(missing).out === "18:00", "Sick leave set; missing punch-out fixed by HR");
ok(day(work[20]).otRestMin > 0 && !day(work[20]).scheduled, "Working on a public holiday = 150% overtime");

// ── Payroll ──
ok((await api(admin, "POST", "/hr/payroll", { month: "2099-01" })).status >= 400, "Can't run payroll for a future month");
const run = await must(api(admin, "POST", "/hr/payroll", { month: M }), "payroll");
const slip = async (id: string) => db.payslip.findFirstOrThrow({ where: { runId: run.id, employeeId: id } });
let sA = await slip(A.id);
const daily = 8500 / 30, perMin = daily / 480;
ok(sA.absentDays === 1 && near(Number(sA.absenceDeduction), daily), `Aisha: 1 day absent → AED ${Number(sA.absenceDeduction).toFixed(2)} (8,500 ÷ 30)`);
ok(near(Number(sA.lateDeduction), (40 + 60) * perMin), `Late 40 + early 60 min → AED ${Number(sA.lateDeduction).toFixed(2)}`);
const hourly = 6000 / 30 / 8;
const expOt = hourly * ((3 + 4) * 1.25 + 1.5 * 1.5 + (4 + (Number(sA.otRestMin) / 60 - 4)) * 1.5);
ok(near(Number(sA.overtimeCalc), expOt) && !sA.otApproved && Number(sA.overtimePay) === 0, `Overtime calculated AED ${Number(sA.overtimeCalc).toFixed(2)} — waiting for approval, not paid yet`);
ok(sA.paidLeaveDays === 1, "Sick leave is paid (no deduction)");
const sB = await slip(B.id);
ok(Number(sB.absenceDeduction) === 0 && Number(sB.lateDeduction) === 0 && sB.absentDays > 0, "Bilal is marked “no deductions” — absent days not deducted");
const sC = await slip(C.id);
const cDaysInMonth = days.filter((d) => d >= `${M}-11`).length;
ok(near(Number(sC.basic), 6000 * cDaysInMonth / days.length), `Carla joined on the 11th → basic pro-rated to AED ${Number(sC.basic).toFixed(2)}`);
await must(api(admin, "PATCH", `/hr/payslips/${sA.id}`, { otApproved: true, bonus: 250, otherDeduction: 500, note: "Advance recovered (Nov)" }), "approve ot");
sA = await slip(A.id);
const expNet = 8500 + Number(sA.overtimeCalc) + 250 - Number(sA.absenceDeduction) - Number(sA.lateDeduction) - 500;
ok(sA.otApproved && near(Number(sA.net), expNet), `Overtime approved + AED 250 bonus − AED 500 advance → net AED ${Number(sA.net).toFixed(2)}`);
const re = await must(api(admin, "POST", "/hr/payroll", { month: M }), "recalc");
sA = await slip(A.id);
ok(re.id === run.id && sA.otApproved && Number(sA.bonus) === 250, "Recalculating keeps approvals, bonuses and deductions");
const xl = await fetch(`${BASE}/api/v1/hr/payroll/${run.id}/xlsx`, { headers: { cookie: admin.cookie! } });
const xb = Buffer.from(await xl.arrayBuffer());
ok(xl.status === 200 && xb.subarray(0, 2).toString() === "PK", "Payroll Excel (payroll + attendance sheets)");
const pdf = await fetch(`${BASE}/api/v1/hr/payslips/${sA.id}/pdf`, { headers: { cookie: admin.cookie! } });
ok(pdf.status === 200 && Buffer.from(await pdf.arrayBuffer()).subarray(0, 4).toString() === "%PDF", "Payslip PDF");
ok((await api(admin, "GET", `/hr/payroll/${run.id}/wps`)).status === 409, "WPS file only after approval");
await must(api(admin, "POST", `/hr/payroll/${run.id}/approve`), "approve");
ok((await api(admin, "PATCH", `/hr/payslips/${sA.id}`, { bonus: 1 })).status === 409, "Approved payroll is locked");
await must(api(admin, "PUT", "/admin/settings", { changes: { "hr.molEstablishmentId": null, "hr.wpsRoutingCode": null } }), "reset first");
const noIds = await api(admin, "GET", `/hr/payroll/${run.id}/wps`);
ok(noIds.status === 400 && /establishment/.test(noIds.json.error.message), "WPS needs the MOHRE establishment ID in Settings");
await must(api(admin, "PUT", "/admin/settings", { changes: { "hr.molEstablishmentId": "1234567890123", "hr.wpsRoutingCode": "302620122" } }), "settings");
const wps = await fetch(`${BASE}/api/v1/hr/payroll/${run.id}/wps`, { headers: { cookie: admin.cookie! } });
const sif = await wps.text();
const lines = sif.trim().split("\r\n");
const allBank = await db.payslip.findMany({ where: { runId: run.id, employee: { payMethod: "BANK" }, net: { gt: 0 } }, include: { employee: true } });
const missingIds = allBank.filter((p) => !p.employee.laborCardNo || !p.employee.iban || !p.employee.routingCode);
if (missingIds.length) ok(wps.status === 400, `WPS lists bank-paid staff missing IDs (${missingIds.length}) — from other test data`);
else ok(wps.status === 200 && lines[0].startsWith("EDR,") && lines[lines.length - 1].startsWith("SCR,1234567890123,302620122,") && lines.at(-1)!.includes(",AED,"), `WPS SIF: ${lines.length - 1} EDR lines + SCR trailer`);
const entries = await db.journalEntry.findMany({ where: { source: "payroll", sourceId: run.id }, include: { lines: true } });
const approvedOn = entries[0]?.date;
const bal = entries.every((e) => Math.abs(e.lines.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0)) < 0.001);
ok(entries.length === 1 && bal, "Approval booked: salaries expense / salaries payable (balanced)");
await must(api(admin, "POST", `/hr/payroll/${run.id}/reopen`), "reopen");
const rev = await db.journalEntry.findFirst({ where: { sourceKey: { startsWith: `payroll-reopen:${run.id}` } } });
ok(!!rev && rev.date.getTime() === approvedOn?.getTime(), "Reopening reverses the entry on the same date (the month's figures stay right)");
await must(api(admin, "POST", `/hr/payroll/${run.id}/approve`), "approve 2");
await must(api(admin, "POST", `/hr/payroll/${run.id}/paid`), "paid");
const final = await db.payrollRun.findUniqueOrThrow({ where: { id: run.id } });
const pay = await db.journalEntry.findFirstOrThrow({ where: { sourceKey: `payroll-paid:${run.id}` }, include: { lines: { include: { account: true } } } });
ok(final.status === "PAID" && pay.lines.some((l) => l.account.key === "bank") && pay.lines.some((l) => l.account.key === "cash"), "Paid: WPS salaries from bank, Bilal's from cash");
ok((await api(admin, "POST", `/hr/payroll/${run.id}/reopen`)).status === 409, "Paid payroll can't be reopened");
const { balances, gratuity } = { ...(await import("../src/server/business/accounting")), ...(await import("../src/server/hr/payroll")) };
const tb = await balances();
ok(Math.abs(tb.reduce((s, a) => s + a.debit - a.credit, 0)) < 0.01, "Books still balance after payroll");
const g = gratuity({ basic: 6000, joinDate: new Date("2019-01-01"), leftDate: new Date("2026-01-01") });
ok(Math.abs(g.amount - (200 * 21 * 5 + 200 * 30 * (g.years - 5))) < 10, `Gratuity estimate: 7 years on AED 6,000 basic ≈ AED ${g.amount.toLocaleString()}`);

// ── Sample files: each downloads and imports cleanly with the auto-detected columns ──
for (const k of ["punches.xlsx", "daily.csv", "attlog.dat"]) {
  const r = await fetch(`${BASE}/api/v1/hr/attendance/sample/${k}`, { headers: { cookie: admin.cookie! } });
  const buf = Buffer.from(await r.arrayBuffer());
  const pv2 = await must(api(admin, "POST", "/hr/attendance/preview", { file: { name: k, data: buf.toString("base64") } }), `sample ${k}`);
  ok(r.status === 200 && pv2.found.punches > 0 && pv2.found.unreadable === 0 && pv2.found.matched === pv2.found.people, `Sample ${k}: ${pv2.found.punches} punches read, everyone matched`);
}
ok((await fetch(`${BASE}/api/v1/hr/attendance/sample/x.exe`, { headers: { cookie: admin.cookie! } })).status === 404, "Only the three sample types exist");

// tidy: this test's holiday
await api(admin, "DELETE", `/hr/holidays/${hol.id}`);
await must(api(admin, "PUT", "/admin/settings", { changes: { "hr.molEstablishmentId": null, "hr.wpsRoutingCode": null } }), "reset");
console.log(`\n✓ ${passedCount()} HR checks passed`);
process.exit(0);
