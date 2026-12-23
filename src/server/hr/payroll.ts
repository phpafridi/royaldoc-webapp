/**
 * Monthly payroll (UAE).
 *  - Fixed pay: basic + housing + transport + other, pro-rated by calendar days if joined/left in the month.
 *  - Daily rate = monthly salary ÷ 30; minute rate = daily rate ÷ scheduled working minutes.
 *  - Deductions (Settings → HR): absent days + unpaid leave (+ late / early minutes in "standard" mode).
 *  - Overtime (Labour Law Art. 19): hourly = basic (or full salary) ÷ 30 ÷ working hours;
 *    125 % normal, 150 % 10 pm–4 am, 150 % rest days and public holidays. Paid once approved.
 *  - Approve → books: Dr salaries / Cr salaries payable (+ advances recovered). Pay → Dr payable / Cr bank & cash.
 */
import { db } from "../db";
import { Prisma } from "@/generated/prisma/client.ts";
import { badRequest, conflict, notFound } from "../errors";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { S } from "../settings";
import { post, r2, reverse, num } from "../business/accounting";
import { daysOfMonth, dubaiDate, monthOf } from "./attendance";
import { advanceState, dueThisMonth } from "./advances";

const monthBounds = (month: string) => {
  const days = daysOfMonth(month);
  return { days, first: days[0], last: days[days.length - 1], start: new Date(`${days[0]}T00:00:00+04:00`), end: new Date(`${days[days.length - 1]}T23:59:59+04:00`) };
};

type Emp = Awaited<ReturnType<typeof db.employee.findMany>>[number];
/** Values HR typed in by hand on a payslip; each one replaces the calculated value until it's cleared. */
export type Manual = { absentDays?: number; absenceDeduction?: number; lateDeduction?: number; overtimePay?: number; reason?: string | null; by?: string; at?: string };
const MANUAL_KEYS = ["absentDays", "absenceDeduction", "lateDeduction", "overtimePay"] as const;
type Keep = { bonus: number; otherDeduction: number; advanceDeduction: number; advanceEdited: boolean; note: string | null; otApproved: boolean; manual: Manual | null } | undefined;
type AdvState = Awaited<ReturnType<typeof advanceState>>;

async function slipFor(emp: Emp, month: string, keep: Keep, adv?: AdvState) {
  const hr = S().hr;
  const { days, first, last } = monthBounds(month);
  const att = await monthOf(emp, month);
  const t = att.totals;
  const join = dubaiDate(emp.joinDate), left = emp.leftDate ? dubaiDate(emp.leftDate) : null;
  const employedDays = days.filter((d) => d >= join && (!left || d <= left)).length;
  const factor = employedDays / days.length;
  const full = { basic: num(emp.basic), housing: num(emp.housing), transport: num(emp.transport), other: num(emp.otherAllowance) };
  const monthly = full.basic + full.housing + full.transport + full.other;
  const fixed = { basic: r2(full.basic * factor), housing: r2(full.housing * factor), transport: r2(full.transport * factor), other: r2(full.other * factor) };
  const shiftMin = (() => { const [sh, sm] = emp.shiftStart.split(":").map(Number); const [eh, em] = emp.shiftEnd.split(":").map(Number); let d = eh * 60 + em - (sh * 60 + sm); if (d <= 0) d += 1440; return d - emp.breakMin; })();
  const daily = monthly / 30;
  const perMin = daily / Math.max(60, shiftMin);
  const deduct = !emp.noDeductions && hr.deductions !== "none";
  const m: Manual = keep?.manual ?? {};
  const calcAbsence = deduct ? r2((t.absent + t.unpaidLeave) * daily) : 0;
  const calcLate = deduct && hr.deductions === "standard" ? r2((t.lateMin + t.earlyMin) * perMin) : 0;
  const absentDays = m.absentDays ?? t.absent;
  const absenceDeduction = m.absenceDeduction ?? (m.absentDays !== undefined ? r2((m.absentDays + t.unpaidLeave) * daily) : calcAbsence);
  const lateDeduction = m.lateDeduction ?? calcLate;
  const hourly = (hr.overtimeBasis === "gross" ? monthly : full.basic) / 30 / Math.max(1, shiftMin / 60);
  const overtimeCalc = emp.noOvertime ? 0 : r2(hourly * ((t.otNormalMin / 60) * 1.25 + (t.otNightMin / 60) * 1.5 + (t.otRestMin / 60) * 1.5));
  const otApproved = m.overtimePay !== undefined ? true : keep?.otApproved ?? !hr.overtimeApproval;
  const overtimePay = m.overtimePay ?? (otApproved ? overtimeCalc : 0);
  const bonus = keep?.bonus ?? 0, otherDeduction = keep?.otherDeduction ?? 0;
  const gross = r2(fixed.basic + fixed.housing + fixed.transport + fixed.other + overtimePay + bonus);
  const before = Math.max(0, r2(gross - absenceDeduction - lateDeduction - otherDeduction));
  // Salary advance: this month's instalment (or what HR set), never more than what's left or than the pay.
  const owed = adv?.get(emp.id)?.left ?? 0;
  const advanceEdited = !!keep?.advanceEdited;
  const advanceDeduction = r2(Math.min(advanceEdited ? keep!.advanceDeduction : dueThisMonth(adv?.get(emp.id), month, before), owed, before));
  const net = r2(before - advanceDeduction);
  return {
    employeeId: emp.id,
    basic: fixed.basic, housing: fixed.housing, transport: fixed.transport, otherAllowance: fixed.other,
    workDays: t.workDays, presentDays: t.present, absentDays, unpaidLeaveDays: t.unpaidLeave, paidLeaveDays: t.paidLeave,
    lateMin: t.lateMin, earlyMin: t.earlyMin, otNormalMin: t.otNormalMin, otNightMin: t.otNightMin, otRestMin: t.otRestMin,
    absenceDeduction, lateDeduction, overtimeCalc, otApproved, overtimePay, bonus, otherDeduction, advanceDeduction, advanceEdited, note: keep?.note ?? null, gross, net,
    ...(keep?.manual ? { manual: keep.manual } : {}),
    details: { period: [first, last], employedDays, upcoming: att.days.filter((d) => d.status === "UPCOMING").length, daysInMonth: days.length, dailyRate: r2(daily), hourlyOt: r2(hourly), missingPunches: t.missingPunches,
      // what the system worked out, so the page can show "calculated" next to anything changed by hand
      calc: { absentDays: t.absent, absenceDeduction: calcAbsence, lateDeduction: calcLate, overtimePay: overtimeCalc, advancePlan: dueThisMonth(adv?.get(emp.id), month, Number.MAX_SAFE_INTEGER) },
      deductionMode: deduct ? hr.deductions : "none", days: att.days.map((d) => ({ d: d.date.slice(8), s: d.status, i: d.in, o: d.out, l: d.lateMin, e: d.earlyMin, ot: d.otNormalMin + d.otNightMin + d.otRestMin, m: d.missingPunch })) },
  };
}

const totals = (slips: { gross: number; net: number; absenceDeduction: number; lateDeduction: number; otherDeduction: number; advanceDeduction: number; overtimePay: number }[]) => ({
  gross: r2(slips.reduce((s, p) => s + p.gross, 0)),
  deductions: r2(slips.reduce((s, p) => s + p.absenceDeduction + p.lateDeduction + p.otherDeduction + p.advanceDeduction, 0)),
  overtime: r2(slips.reduce((s, p) => s + p.overtimePay, 0)),
  net: r2(slips.reduce((s, p) => s + p.net, 0)),
});

const employeesFor = (month: string) => {
  const { start, end } = monthBounds(month);
  return db.employee.findMany({ where: { joinDate: { lte: end }, OR: [{ leftDate: null }, { leftDate: { gte: start } }], AND: [{ OR: [{ active: true }, { leftDate: { gte: start } }] }] }, orderBy: { name: "asc" } });
};

/** Create the month's run, or recalculate a draft (keeps bonuses, deductions, notes and overtime approvals). */
export async function calculateRun(u: AuthUser, month: string, ip?: string | null) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw badRequest("Month must look like 2026-12");
  if (month > dubaiDate(new Date()).slice(0, 7)) throw badRequest("You can't run payroll for a future month");
  const existing = await db.payrollRun.findUnique({ where: { month }, include: { payslips: true } });
  if (existing && existing.status !== "DRAFT") throw conflict(`${month} payroll is already ${existing.status.toLowerCase()} — reopen it to recalculate`);
  const emps = await employeesFor(month);
  if (!emps.length) throw badRequest("No employees for this month — add employees first");
  const keep = new Map(existing?.payslips.map((p) => [p.employeeId, { bonus: num(p.bonus), otherDeduction: num(p.otherDeduction), advanceDeduction: num(p.advanceDeduction), advanceEdited: p.advanceEdited, note: p.note, otApproved: p.otApproved, manual: (p.manual as Manual | null) ?? null }]) ?? []);
  const adv = await advanceState(emps.map((e) => e.id));
  const slips: Awaited<ReturnType<typeof slipFor>>[] = [];
  for (const e of emps) slips.push(await slipFor(e, month, keep.get(e.id), adv));
  const run = await db.$transaction(async (tx) => {
    const r = existing ?? (await tx.payrollRun.create({ data: { month, byId: u.id } }));
    await tx.payslip.deleteMany({ where: { runId: r.id } });
    await tx.payslip.createMany({ data: slips.map((s) => ({ ...s, runId: r.id })) });
    return tx.payrollRun.update({ where: { id: r.id }, data: totals(slips) });
  });
  await audit(u.id, existing ? "recalculate" : "create", "PayrollRun", run.id, { month, employees: slips.length }, ip);
  return run;
}

/** HR edits on one payslip while the run is a draft: approve overtime, bonus, other deduction, note. */
type SlipInput = { otApproved?: boolean; overtimePay?: number | null; bonus?: number; otherDeduction?: number; advanceDeduction?: number; note?: string | null; absentDays?: number | null; absenceDeduction?: number | null; lateDeduction?: number | null; reason?: string | null; reset?: boolean };

/**
 * HR edits on one payslip while the run is a draft. Any calculated line can be typed in by hand
 * (absent days, absence / late deductions, overtime); null puts that line back to the calculated value,
 * reset puts all of them back. Hand values survive Recalculate.
 */
export async function editPayslip(u: AuthUser, id: string, input: SlipInput, ip?: string | null) {
  const p = await db.payslip.findUnique({ where: { id }, include: { run: true } });
  if (!p) throw notFound("Payslip");
  if (p.run.status !== "DRAFT") throw conflict("This payroll is approved — reopen it to change payslips");
  const det = p.details as { dailyRate?: number; calc?: { absentDays: number; absenceDeduction: number; lateDeduction: number; overtimePay: number; advancePlan: number }; daysInMonth?: number };
  const calc = det.calc ?? { absentDays: p.absentDays, absenceDeduction: num(p.absenceDeduction), lateDeduction: num(p.lateDeduction), overtimePay: num(p.overtimeCalc), advancePlan: num(p.advanceDeduction) };
  const daily = det.dailyRate ?? 0;
  let manual: Manual = input.reset ? {} : { ...((p.manual as Manual | null) ?? {}) };
  for (const k of MANUAL_KEYS) {
    const v = input[k];
    if (v === undefined) continue;
    if (v === null) delete manual[k];
    else manual[k] = r2(v);
  }
  if (input.otApproved === false) delete manual.overtimePay;
  if (manual.absentDays !== undefined && (manual.absentDays < 0 || manual.absentDays > (det.daysInMonth ?? 31) || !Number.isInteger(manual.absentDays))) throw badRequest(`Absent days must be a whole number from 0 to ${det.daysInMonth ?? 31}`);
  const has = MANUAL_KEYS.some((k) => manual[k] !== undefined);
  const user = has ? await db.user.findUnique({ where: { id: u.id }, select: { name: true } }) : null;
  manual = has ? { ...manual, reason: input.reason === undefined ? manual.reason ?? null : input.reason?.trim() || null, by: user?.name ?? "Admin", at: new Date().toISOString() } : {};

  const absentDays = manual.absentDays ?? calc.absentDays;
  const absenceDeduction = manual.absenceDeduction ?? (manual.absentDays !== undefined ? r2((manual.absentDays + p.unpaidLeaveDays) * daily) : calc.absenceDeduction);
  const lateDeduction = manual.lateDeduction ?? calc.lateDeduction;
  const otApproved = manual.overtimePay !== undefined ? true : input.otApproved ?? (input.reset ? p.otApproved : p.otApproved);
  const overtimePay = manual.overtimePay ?? (otApproved ? num(p.overtimeCalc) : 0);
  const bonus = r2(input.bonus ?? num(p.bonus));
  const otherDeduction = r2(input.otherDeduction ?? num(p.otherDeduction));
  if ([bonus, otherDeduction, absenceDeduction, lateDeduction, overtimePay].some((x) => x < 0) || (input.advanceDeduction ?? 0) < 0) throw badRequest("Amounts can't be negative");
  const gross = r2(num(p.basic) + num(p.housing) + num(p.transport) + num(p.otherAllowance) + overtimePay + bonus);
  const before = r2(gross - absenceDeduction - lateDeduction - otherDeduction);
  const owed = (await advanceState([p.employeeId])).get(p.employeeId)?.left ?? 0;
  let advanceDeduction: number, advanceEdited: boolean;
  if (input.advanceDeduction !== undefined) {
    advanceDeduction = r2(input.advanceDeduction); advanceEdited = true;
    if (advanceDeduction > owed + 0.001) throw badRequest(owed > 0 ? `Only AED ${owed.toFixed(2)} of advances is left to recover` : "This employee has no salary advance to recover");
  } else if (input.reset || !p.advanceEdited) {
    advanceDeduction = r2(Math.max(0, Math.min(calc.advancePlan, owed, before))); advanceEdited = false; // follow the plan, within the new pay
  } else {
    advanceDeduction = num(p.advanceDeduction); advanceEdited = true;
  }
  const net = r2(before - advanceDeduction);
  if (net < 0) throw badRequest(`Deductions (AED ${r2(gross - net).toFixed(2)}) are more than the pay for the month (AED ${gross.toFixed(2)})`);
  const row = await db.payslip.update({ where: { id }, data: { absentDays, absenceDeduction, lateDeduction, otApproved, overtimePay, bonus, otherDeduction, advanceDeduction, advanceEdited, manual: has ? manual : Prisma.DbNull, note: input.note === undefined ? p.note : input.note, gross, net } });
  const all = await db.payslip.findMany({ where: { runId: p.runId } });
  await db.payrollRun.update({ where: { id: p.runId }, data: totals(all.map((s) => ({ gross: num(s.gross), net: num(s.net), absenceDeduction: num(s.absenceDeduction), lateDeduction: num(s.lateDeduction), otherDeduction: num(s.otherDeduction), advanceDeduction: num(s.advanceDeduction), overtimePay: num(s.overtimePay) }))) });
  await audit(u.id, input.reset ? "reset" : "edit", "Payslip", id, input, ip);
  return row;
}

export async function approveAllOvertime(u: AuthUser, runId: string, ip?: string | null) {
  const slips = await db.payslip.findMany({ where: { runId, otApproved: false, overtimeCalc: { gt: 0 } } });
  for (const s of slips) await editPayslip(u, s.id, { otApproved: true }, ip);
  return { approved: slips.length };
}

/** Lock the run and book the salary cost. */
export async function approveRun(u: AuthUser, id: string, ip?: string | null) {
  const run = await db.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id }, include: { payslips: { include: { employee: { select: { id: true, name: true } } } } } });
    if (!r) throw notFound("Payroll");
    if (r.status !== "DRAFT") throw conflict("Already approved");
    // An advance can only be recovered once, even if two months were drafted at the same time.
    const adv = await advanceState(r.payslips.map((p) => p.employeeId));
    const over = r.payslips.filter((p) => num(p.advanceDeduction) > (adv.get(p.employeeId)?.left ?? 0) + 0.001);
    if (over.length) throw conflict(`Advance deduction is more than what's left for: ${over.map((p) => p.employee.name).join(", ")} — recalculate this payroll`);
    const earned = r2(r.payslips.reduce((s, p) => s + num(p.gross) - num(p.absenceDeduction) - num(p.lateDeduction), 0));
        const n = (await tx.journalEntry.count({ where: { source: "payroll", sourceId: id } })) + 1;
    await post(tx, {
      key: `payroll:${id}:${n}`, date: new Date(`${monthBounds(r.month).last}T18:00:00+04:00`), memo: `Salaries ${r.month} · ${r.payslips.length} employees`, source: "payroll", sourceId: id, by: u.id,
      lines: [
        { account: "salaries", debit: earned },
        // one line per employee, so each person's ledger shows the salary owed and paid
        ...r.payslips.map((p) => ({ account: "salaries_payable", credit: num(p.net), partner: p.employee.name, party: { type: "EMPLOYEE" as const, id: p.employee.id } })),
        ...r.payslips.map((p) => ({ account: "emp_advance", credit: num(p.advanceDeduction), label: "Salary advance recovered", partner: p.employee.name, party: { type: "EMPLOYEE" as const, id: p.employee.id } })),
        ...r.payslips.map((p) => ({ account: "emp_advance", credit: num(p.otherDeduction), label: "Other deductions", partner: p.employee.name, party: { type: "EMPLOYEE" as const, id: p.employee.id } })),
      ],
    });
    return tx.payrollRun.update({ where: { id }, data: { status: "APPROVED", approvedAt: new Date() } });
  });
  await audit(u.id, "approve", "PayrollRun", id, {}, ip);
  return run;
}

/** Back to draft (only before paying): the booking is reversed. */
export async function reopenRun(u: AuthUser, id: string, ip?: string | null) {
  const run = await db.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id } });
    if (!r) throw notFound("Payroll");
    if (r.status !== "APPROVED") throw conflict(r.status === "PAID" ? "Salaries were already paid — correct it in next month's payroll" : "It's still a draft");
    const n = await tx.journalEntry.count({ where: { source: "payroll", sourceId: id, sourceKey: { startsWith: `payroll:${id}:` } } });
    // Same date as the entry it cancels, so the month's figures go back to exactly what they were.
    const orig = await tx.journalEntry.findUnique({ where: { sourceKey: `payroll:${id}:${n}` } });
    await reverse(tx, `payroll:${id}:${n}`, `payroll-reopen:${id}:${n}`, `Salaries ${r.month} reopened`, u.id, orig?.date ?? new Date());
    return tx.payrollRun.update({ where: { id }, data: { status: "DRAFT", approvedAt: null } });
  });
  await audit(u.id, "reopen", "PayrollRun", id, {}, ip);
  return run;
}

/** Salaries paid (after the WPS file is processed and cash salaries handed over). */
export async function markPaid(u: AuthUser, id: string, ip?: string | null) {
  const run = await db.$transaction(async (tx) => {
    const r = await tx.payrollRun.findUnique({ where: { id }, include: { payslips: { include: { employee: { select: { id: true, name: true, payMethod: true } } } } } });
    if (!r) throw notFound("Payroll");
    if (r.status !== "APPROVED") throw conflict(r.status === "PAID" ? "Already paid" : "Approve the payroll first");
    const bank = r2(r.payslips.filter((p) => p.employee.payMethod === "BANK").reduce((s, p) => s + num(p.net), 0));
    const cash = r2(r.payslips.filter((p) => p.employee.payMethod === "CASH").reduce((s, p) => s + num(p.net), 0));
    await post(tx, { key: `payroll-paid:${id}`, date: new Date(), memo: `Salaries ${r.month} paid · WPS AED ${bank.toFixed(2)}${cash ? ` · cash AED ${cash.toFixed(2)}` : ""}`, source: "payroll", sourceId: id, by: u.id, lines: [...r.payslips.map((p) => ({ account: "salaries_payable", debit: num(p.net), partner: p.employee.name, party: { type: "EMPLOYEE" as const, id: p.employee.id } })), { account: "bank", credit: bank }, { account: "cash", credit: cash }] });
    return tx.payrollRun.update({ where: { id }, data: { status: "PAID", paidAt: new Date() } });
  });
  await audit(u.id, "paid", "PayrollRun", id, {}, ip);
  return run;
}

/**
 * WPS Salary Information File (SIF) for the bank / exchange house.
 * EDR per employee: EDR,PersonID,AgentRouting,IBAN,PayStart,PayEnd,Days,FixedPay,VariablePay,LeaveDays
 * SCR trailer:      SCR,EmployerID,AgentRouting,FileDate,FileTime,MMYYYY,EDRCount,Total,AED,Reference
 */
export async function wpsFile(id: string) {
  const r = await db.payrollRun.findUnique({ where: { id }, include: { payslips: { include: { employee: true } } } });
  if (!r) throw notFound("Payroll");
  if (r.status === "DRAFT") throw conflict("Approve the payroll before making the WPS file");
  const hr = S().hr;
  if (!hr.molEstablishmentId || !hr.wpsRoutingCode) throw badRequest("Add your MOHRE establishment ID and bank routing code in Settings → HR & payroll first");
  const slips = r.payslips.filter((p) => p.employee.payMethod === "BANK" && num(p.net) > 0);
  const missing = slips.filter((p) => !p.employee.laborCardNo || !p.employee.iban || !p.employee.routingCode).map((p) => p.employee.name);
  if (missing.length) throw badRequest(`Missing labour card ID, IBAN or routing code for: ${missing.join(", ")}`);
  const { first, last, days } = monthBounds(r.month);
  const f = (n: number) => n.toFixed(2);
  const edr = slips.map((p) => {
    const fixed = num(p.basic) + num(p.housing) + num(p.transport) + num(p.otherAllowance) - num(p.absenceDeduction) - num(p.lateDeduction) - num(p.otherDeduction) - num(p.advanceDeduction);
    const variable = num(p.net) - fixed;
    return ["EDR", p.employee.laborCardNo, p.employee.routingCode, p.employee.iban, first, last, String(days.length), f(Math.max(0, fixed)), f(Math.max(0, variable)), String(p.unpaidLeaveDays + p.paidLeaveDays)].join(",");
  });
  const now = new Date(Date.now() + 4 * 3600000);
  const total = slips.reduce((s, p) => s + num(p.net), 0);
  const scr = ["SCR", hr.molEstablishmentId, hr.wpsRoutingCode, now.toISOString().slice(0, 10), now.toISOString().slice(11, 16).replace(":", ""), `${r.month.slice(5)}${r.month.slice(0, 4)}`, String(edr.length), f(total), "AED", `SAL${r.month.replace("-", "")}`].join(",");
  const name = `${hr.molEstablishmentId}${now.toISOString().slice(2, 10).replace(/-/g, "")}${now.toISOString().slice(11, 19).replace(/:/g, "")}.SIF`;
  return { name, text: [...edr, scr].join("\r\n") + "\r\n" };
}

/** End-of-service gratuity estimate (UAE): 21 days' basic per year for the first 5 years, 30 days after; max 2 years' pay. */
export function gratuity(emp: { basic: unknown; joinDate: Date; leftDate: Date | null }, asOf = new Date()) {
  const end = emp.leftDate ?? asOf;
  const years = (end.getTime() - emp.joinDate.getTime()) / (365.25 * 86400000);
  if (years < 1) return { years: r2(years), amount: 0, note: "Less than 1 year of service — no gratuity yet" };
  const daily = num(emp.basic) / 30;
  const amount = Math.min(daily * 21 * Math.min(years, 5) + daily * 30 * Math.max(0, years - 5), num(emp.basic) * 24);
  return { years: r2(years), amount: r2(amount), note: "Estimate on current basic salary (unlimited contract, employer-ended or resignation after 1 year)" };
}
