/**
 * Salary advances.
 *  - Give: money paid to the employee now (cash or bank) → Dr Salary advances (their ledger) / Cr Cash or Bank.
 *  - Recover: each payroll suggests this month's instalment (the advance's "monthly" amount, never more than
 *    what's left or than their pay). HR can change it on the payslip. Approving payroll books
 *    Cr Salary advances for what was deducted.
 *  - What's left = advances given − amounts deducted on approved / paid payslips, oldest advance first.
 */
import { db } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { num, post, r2, reverse } from "../business/accounting";
import { dubaiDate } from "./attendance";

export type AdvanceLine = { id: string; number: string; date: Date; amount: number; monthly: number; startMonth: string; method: string; reference: string | null; reason: string | null; cancelled: boolean; recovered: number; left: number };

/** Every advance for these employees with what's been recovered and what's left (oldest first). */
export async function advanceState(employeeIds: string[]) {
  const [advs, slips] = await Promise.all([
    db.salaryAdvance.findMany({ where: { employeeId: { in: employeeIds } }, orderBy: [{ date: "asc" }, { number: "asc" }] }),
    db.payslip.findMany({ where: { employeeId: { in: employeeIds }, advanceDeduction: { gt: 0 }, run: { status: { in: ["APPROVED", "PAID"] } } }, select: { employeeId: true, advanceDeduction: true } }),
  ]);
  const out = new Map<string, { lines: AdvanceLine[]; given: number; recovered: number; left: number }>();
  for (const id of employeeIds) {
    let pot = r2(slips.filter((s) => s.employeeId === id).reduce((t, s) => t + num(s.advanceDeduction), 0));
    const lines: AdvanceLine[] = advs.filter((a) => a.employeeId === id).map((a) => {
      const amount = num(a.amount);
      const recovered = a.cancelledAt ? 0 : r2(Math.min(amount, pot));
      if (!a.cancelledAt) pot = r2(pot - recovered);
      return { id: a.id, number: a.number, date: a.date, amount, monthly: num(a.monthly), startMonth: a.startMonth, method: a.method, reference: a.reference, reason: a.reason, cancelled: !!a.cancelledAt, recovered, left: a.cancelledAt ? 0 : r2(amount - recovered) };
    });
    const live = lines.filter((l) => !l.cancelled);
    out.set(id, { lines, given: r2(live.reduce((t, l) => t + l.amount, 0)), recovered: r2(live.reduce((t, l) => t + l.recovered, 0)), left: r2(live.reduce((t, l) => t + l.left, 0)) });
  }
  return out;
}

/** What this month's payroll should deduct: each open advance's instalment, capped by what's left and by the pay. */
export function dueThisMonth(state: { lines: AdvanceLine[] } | undefined, month: string, payAvailable: number) {
  if (!state) return 0;
  const due = state.lines.filter((l) => !l.cancelled && l.left > 0 && l.startMonth <= month).reduce((t, l) => t + Math.min(l.monthly, l.left), 0);
  return r2(Math.max(0, Math.min(due, payAvailable)));
}

const nextNumber = async () => {
  const last = await db.salaryAdvance.findFirst({ orderBy: { createdAt: "desc" }, select: { number: true } });
  const n = last ? Number(last.number.replace(/\D/g, "")) + 1 : 1001;
  return `ADV-${n}`;
};

export async function giveAdvance(u: AuthUser, employeeId: string, input: { date: string; amount: number; monthly: number; startMonth: string; method: "CASH" | "BANK"; reference?: string | null; reason?: string | null }, ip?: string | null) {
  const e = await db.employee.findUnique({ where: { id: employeeId } });
  if (!e) throw notFound("Employee");
  if (!e.active) throw badRequest("This employee has left — advances can't be given");
  const amount = r2(input.amount), monthly = r2(input.monthly);
  if (amount <= 0) throw badRequest("Enter the advance amount");
  if (monthly <= 0) throw badRequest("Enter how much to deduct each month");
  if (monthly > amount) throw badRequest("The monthly deduction can't be more than the advance");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.startMonth)) throw badRequest("Pick the first month to deduct it");
  const date = new Date(`${input.date}T12:00:00+04:00`);
  if (Number.isNaN(date.getTime())) throw badRequest("Pick the date the advance was given");
  if (input.startMonth < dubaiDate(date).slice(0, 7)) throw badRequest("Deductions can't start before the advance was given");
  const started = await db.payrollRun.findFirst({ where: { month: input.startMonth, status: { in: ["APPROVED", "PAID"] } } });
  if (started) throw badRequest(`${input.startMonth} payroll is already approved — start deducting from the next month`);
  const number = await nextNumber();
  const adv = await db.$transaction(async (tx) => {
    const a = await tx.salaryAdvance.create({ data: { number, employeeId, date, amount, monthly, startMonth: input.startMonth, method: input.method, reference: input.reference || null, reason: input.reason || null, byId: u.id } });
    await post(tx, {
      key: `advance:${a.id}`, date, memo: `Salary advance ${number} · ${e.name}${input.reason ? ` · ${input.reason}` : ""}`, source: "advance", sourceId: a.id, by: u.id,
      lines: [
        { account: "emp_advance", debit: amount, partner: e.name, party: { type: "EMPLOYEE", id: e.id }, label: `${number} · ${monthly.toFixed(2)}/month from ${input.startMonth}` },
        { account: input.method === "CASH" ? "cash" : "bank", credit: amount, label: input.reference || undefined },
      ],
    });
    return a;
  });
  await audit(u.id, "create", "SalaryAdvance", adv.id, { employee: e.name, amount, monthly, startMonth: input.startMonth }, ip);
  return adv;
}

/** Cancel an advance entered by mistake — only while nothing has been deducted for it. */
export async function cancelAdvance(u: AuthUser, id: string, ip?: string | null) {
  const a = await db.salaryAdvance.findUnique({ where: { id }, include: { employee: true } });
  if (!a) throw notFound("Advance");
  if (a.cancelledAt) throw conflict("Already cancelled");
  const line = (await advanceState([a.employeeId])).get(a.employeeId)?.lines.find((l) => l.id === id);
  if (line && line.recovered > 0) throw conflict(`AED ${line.recovered.toFixed(2)} has already been deducted from payroll for this advance — it can't be cancelled`);
  await db.$transaction(async (tx) => {
    await reverse(tx, `advance:${id}`, `advance-cancel:${id}`, `Salary advance ${a.number} cancelled · ${a.employee.name}`, u.id, new Date());
    await tx.salaryAdvance.update({ where: { id }, data: { cancelledAt: new Date() } });
  });
  await audit(u.id, "cancel", "SalaryAdvance", id, { number: a.number }, ip);
  return { ok: true };
}
