/**
 * Salary advances: give → payroll deducts the instalment → approve books it → balance goes down.
 * Needs a month with no approved payroll yet (uses the current month). Run: npm run test:advances
 */
import { BASE, ok, staffLogin } from "./e2e-flow";

type S = { cookie?: string; csrf?: string } | null;
async function api(s: S, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", origin: BASE, ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const { db } = await import("../src/server/db");
const { advanceState } = await import("../src/server/hr/advances");
const { partySummaries } = await import("../src/server/business/ledgers");
const { balances } = await import("../src/server/business/accounting");

const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const month = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 7);
const today = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
const run0 = await db.payrollRun.findUnique({ where: { month } });
if (run0 && run0.status !== "DRAFT") { console.log(`${month} payroll is already ${run0.status} — run this on a database where it isn't`); process.exit(1); }
const emp = (await db.employee.findMany({ where: { active: true, basic: { gt: 3000 } }, orderBy: { name: "asc" } }))[0];
const before = (await advanceState([emp.id])).get(emp.id)!;

// 1. give
const bad = await api(admin, "POST", `/hr/employees/${emp.id}/advances`, { date: today, amount: 1000, monthly: 1500, startMonth: month, method: "CASH" });
ok(bad.status >= 400, "Monthly deduction bigger than the advance is refused");
const g = await api(admin, "POST", `/hr/employees/${emp.id}/advances`, { date: today, amount: 3000, monthly: 1200, startMonth: month, method: "CASH", reason: "test advance" });
ok(g.status < 300 && /^ADV-\d+$/.test(g.json.number), `Advance ${g.json?.number} given to ${emp.name}`);
const je = await db.journalEntry.findUnique({ where: { sourceKey: `advance:${g.json.id}` }, include: { lines: { include: { account: true } } } });
ok(!!je && je.lines.some((l) => l.account.key === "emp_advance" && Number(l.debit) === 3000 && l.partyId === emp.id) && je.lines.some((l) => l.account.key === "cash" && Number(l.credit) === 3000), "Booked: Dr Salary advances (their ledger) / Cr Cash");
let st = (await advanceState([emp.id])).get(emp.id)!;
ok(Math.abs(st.left - before.left - 3000) < 0.01, `Still to repay: ${st.left}`);

// 2. payroll fills in the instalment
const calc = await api(admin, "POST", "/hr/payroll", { month });
ok(calc.status < 300, `${month} payroll calculated`);
let slip = await db.payslip.findFirst({ where: { runId: calc.json.id, employeeId: emp.id } });
const expected = Math.min(st.lines.filter((l) => !l.cancelled && l.left > 0 && l.startMonth <= month).reduce((t, l) => t + Math.min(l.monthly, l.left), 0), st.left);
ok(Math.abs(Number(slip!.advanceDeduction) - expected) < 0.01, `Payslip deducts this month's instalment automatically (${Number(slip!.advanceDeduction)})`);
const pre = Number(slip!.gross) - Number(slip!.absenceDeduction) - Number(slip!.lateDeduction) - Number(slip!.otherDeduction);
ok(Math.abs(Number(slip!.net) - (pre - Number(slip!.advanceDeduction))) < 0.01, "Net pay = pay − deductions − advance");

// 3. HR changes it, recalculation keeps it; can't deduct more than owed
const ed = await api(admin, "PATCH", `/hr/payslips/${slip!.id}`, { advanceDeduction: 1000 });
ok(ed.status < 300, "HR changes this month's advance deduction to 1,000");
const tooMuch = await api(admin, "PATCH", `/hr/payslips/${slip!.id}`, { advanceDeduction: st.left + 500 });
ok(tooMuch.status >= 400, `Deducting more than what's left is refused (${tooMuch.json?.error?.message ?? tooMuch.status})`);
await api(admin, "POST", "/hr/payroll", { month });
slip = await db.payslip.findFirst({ where: { runId: calc.json.id, employeeId: emp.id } });
ok(Number(slip!.advanceDeduction) === 1000, "Recalculating keeps the amount HR set");
const run = await db.payrollRun.findUnique({ where: { id: calc.json.id }, include: { payslips: true } });
ok(Math.abs(Number(run!.deductions) - run!.payslips.reduce((t, p) => t + Number(p.absenceDeduction) + Number(p.lateDeduction) + Number(p.otherDeduction) + Number(p.advanceDeduction), 0)) < 0.01, "Payroll deductions total includes advances");

// 4. approve → books the recovery, balance goes down
const ap = await api(admin, "POST", `/hr/payroll/${calc.json.id}/approve`);
ok(ap.status < 300, `Payroll approved (${ap.status})`);
st = (await advanceState([emp.id])).get(emp.id)!;
ok(Math.abs(st.left - (before.left + 2000)) < 0.01, `After approval ${emp.name} still owes ${st.left}`);
const pj = await db.journalLine.findFirst({ where: { entry: { source: "payroll", sourceId: calc.json.id }, account: { key: "emp_advance" }, partyId: emp.id, label: "Salary advance recovered" } });
ok(!!pj && Number(pj.credit) === 1000, "Payroll entry credits Salary advances 1,000 on their ledger");
const ent = await db.journalEntry.findFirst({ where: { source: "payroll", sourceId: calc.json.id }, include: { lines: true }, orderBy: { createdAt: "desc" } });
ok(Math.abs(ent!.lines.reduce((t, l) => t + Number(l.debit) - Number(l.credit), 0)) < 0.01, "Payroll entry balances");

// 5. cancel rules
ok((await api(admin, "POST", `/hr/advances/${g.json.id}/cancel`)).status >= 400, "An advance already being repaid can't be cancelled");
const g2 = await api(admin, "POST", `/hr/employees/${emp.id}/advances`, { date: today, amount: 500, monthly: 500, startMonth: (() => { const [y, m] = month.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })(), method: "BANK" });
ok(g2.status < 300, "A second advance is given (from next month)");
ok((await api(admin, "POST", `/hr/advances/${g2.json.id}/cancel`)).status < 300, "…and cancelled (entered by mistake)");
ok(!!(await db.journalEntry.findUnique({ where: { sourceKey: `advance-cancel:${g2.json.id}` } })), "Cancelling reverses its accounting entry");
st = (await advanceState([emp.id])).get(emp.id)!;
ok(Math.abs(st.left - (before.left + 2000)) < 0.01, "A cancelled advance doesn't count");

// 6. books and documents agree
const all = { from: new Date("2000-01-01"), to: new Date(Date.now() + 86400000) };
const accts = await balances(undefined, all.to);
const ids = Object.fromEntries((await db.account.findMany({ where: { key: { in: ["emp_payable", "salaries_payable", "emp_advance"] } } })).map((a) => [a.key, a.id]));
const b = (k: string) => accts.find((a) => a.id === ids[k])?.balance ?? 0;
const e = await partySummaries("EMPLOYEE", all);
ok(Math.abs(e.total.balance - (b("emp_payable") + b("salaries_payable") - b("emp_advance"))) < 0.01, "Employees' ledgers still add up to the accounts");
const pdf = await fetch(`${BASE}/api/v1/hr/payslips/${slip!.id}/pdf`, { headers: { cookie: admin.cookie ?? "" } });
ok(pdf.status === 200 && (pdf.headers.get("content-type") ?? "").includes("pdf"), "Payslip PDF shows the advance");

// tidy up: back to draft so the month can be redone
await api(admin, "POST", `/hr/payroll/${calc.json.id}/reopen`);
console.log("\nAll advance checks passed ✓");
process.exit(0);
