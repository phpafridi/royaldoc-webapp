/** Payroll hand adjustments: every line can be typed in, survives Recalculate, and resets. Needs a DRAFT run. */
import "dotenv/config";
import { db } from "../src/server/db";
import { BASE, staffLogin } from "./e2e-flow";

let pass = 0; const fails: string[] = [];
const ok = (c: unknown, m: string) => { if (c) { pass++; console.log("✓", m); } else { fails.push(m); console.log("✗", m); } };
const n = (x: unknown) => Number(x);
const admin: any = await staffLogin("admin@theroyaldoctor.com", "RoyalDoctor!2026");
const finance: any = await staffLogin("finance@theroyaldoctor.com", "RoyalDoctor!2026").catch(() => null);
const call = async (s: any, method: string, path: string, body?: unknown) => {
  const r = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", cookie: s.cookie, "x-csrf-token": s.csrf, origin: BASE }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j: any = null; try { j = JSON.parse(t); } catch { /* */ } return { status: r.status, json: j, text: t };
};

const draft0 = await db.payrollRun.findFirst({ where: { status: "DRAFT" }, orderBy: { month: "desc" } });
if (!draft0) throw new Error("No draft payroll to test on");
await call(admin, "POST", "/hr/payroll", { month: draft0.month }); // fresh calculation
const run = (await db.payrollRun.findFirst({ where: { month: draft0.month }, include: { payslips: { include: { employee: true } } } }))!;
// someone with a salary big enough to play with
const slip = run.payslips.filter((p) => !p.employee.noDeductions).sort((a, b) => n(b.basic) - n(a.basic))[0];
const daily = (slip.details as any).dailyRate as number;
const calc = (slip.details as any).calc;
ok(calc && typeof calc.absentDays === "number", "Calculated values are stored next to the payslip");
console.log(`   testing on ${slip.employee.name}, ${run.month}, daily ${daily}`);

// 1. absent days by hand
let r = await call(admin, "PATCH", `/hr/payslips/${slip.id}`, { absentDays: 2, reason: "biometric missed punches" });
let s = await db.payslip.findUniqueOrThrow({ where: { id: slip.id } });
ok(r.status === 200 && s.absentDays === 2, `Absent days can be set by hand (${r.status})`);
ok(Math.abs(n(s.absenceDeduction) - Math.round((2 + s.unpaidLeaveDays) * daily * 100) / 100) < 0.011, `…absence deduction follows: ${n(s.absenceDeduction)}`);
const gross = n(s.gross);
ok(Math.abs(n(s.net) - (gross - n(s.absenceDeduction) - n(s.lateDeduction) - n(s.otherDeduction) - n(s.advanceDeduction))) < 0.011, "…and take-home adds up");
ok((s.manual as any)?.reason === "biometric missed punches" && (s.manual as any)?.by, "…with the reason and who changed it");

// 2. deduction amounts and overtime by hand
r = await call(admin, "PATCH", `/hr/payslips/${slip.id}`, { absenceDeduction: 50, lateDeduction: 12.5, overtimePay: 100 });
s = await db.payslip.findUniqueOrThrow({ where: { id: slip.id } });
ok(n(s.absenceDeduction) === 50 && n(s.lateDeduction) === 12.5, "Absence and late deductions can be typed in");
ok(n(s.overtimePay) === 100 && s.otApproved, "Overtime can be typed in (and is then paid)");
ok(Math.abs(n(s.gross) - (n(s.basic) + n(s.housing) + n(s.transport) + n(s.otherAllowance) + 100 + n(s.bonus))) < 0.011, "…gross includes it");

// 3. run totals follow
const rr = await db.payrollRun.findUniqueOrThrow({ where: { id: run.id }, include: { payslips: true } });
ok(Math.abs(n(rr.net) - rr.payslips.reduce((t, p) => t + n(p.net), 0)) < 0.05, "Payroll totals follow the change");

// 4. survives recalculate
r = await call(admin, "POST", "/hr/payroll", { month: run.month });
s = await db.payslip.findFirstOrThrow({ where: { runId: run.id, employeeId: slip.employeeId } });
ok(r.status === 200 && n(s.absenceDeduction) === 50 && n(s.lateDeduction) === 12.5 && n(s.overtimePay) === 100 && s.absentDays === 2, `Hand changes stay after Recalculate (${r.status})`);

// 5. one line back to calculated
r = await call(admin, "PATCH", `/hr/payslips/${s.id}`, { lateDeduction: null });
s = await db.payslip.findUniqueOrThrow({ where: { id: s.id } });
ok(n(s.lateDeduction) === n(calc.lateDeduction) && (s.manual as any).lateDeduction === undefined, "Emptying a box puts that line back to the calculated amount");

// 6. guards
ok((await call(admin, "PATCH", `/hr/payslips/${s.id}`, { absenceDeduction: 999999 })).status === 400, "Deductions bigger than the pay are refused");
ok((await call(admin, "PATCH", `/hr/payslips/${s.id}`, { absentDays: 40 })).status === 422, "Impossible absent days are refused");
ok((await call(admin, "PATCH", `/hr/payslips/${s.id}`, { lateDeduction: -5 })).status === 422, "Negative amounts are refused");
if (finance) ok((await call(finance, "PATCH", `/hr/payslips/${s.id}`, { absentDays: 0 })).status === 403, "Only admins can change payslips");

// 7. reset everything
r = await call(admin, "PATCH", `/hr/payslips/${s.id}`, { reset: true });
s = await db.payslip.findUniqueOrThrow({ where: { id: s.id } });
ok(r.status === 200 && s.manual === null && s.absentDays === calc.absentDays && n(s.absenceDeduction) === n(calc.absenceDeduction), "“Undo hand changes” puts every line back");

// 8. the page renders
const pg = await fetch(`${BASE}/admin/payroll/${run.id}`, { headers: { cookie: admin.cookie } });
const html = await pg.text();
ok(pg.status === 200 && html.includes("How the pay is worked out") && html.includes("Take-home"), "Payroll page shows the pay as a sum");

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log("FAILED:\n - " + fails.join("\n - ")); process.exit(1); }
console.log("All payroll adjustment checks passed ✓");
process.exit(0);
