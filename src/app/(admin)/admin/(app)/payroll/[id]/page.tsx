import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed } from "../../../_lib/format";
import { ActionButton } from "../../../_components/biz";
import { AdjustSlip } from "../Adjust";
import type { AdvanceLine } from "@/server/hr/advances";
import { advanceState } from "@/server/hr/advances";

type Calc = { absentDays: number; absenceDeduction: number; lateDeduction: number; overtimePay: number; advancePlan: number };
type Manual = { absentDays?: number; absenceDeduction?: number; lateDeduction?: number; overtimePay?: number; reason?: string | null; by?: string };
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** One plain sentence about the salary advance on this payslip, or null when there's none. */
function advanceNote(p: { advanceDeduction: unknown; advanceEdited: boolean }, owed: number, calc: Calc, lines: AdvanceLine[], month: string, draft: boolean): React.ReactNode {
  if (owed <= 0) return null;
  const taken = Number(p.advanceDeduction);
  const after = Math.max(0, Math.round((owed - taken) * 100) / 100).toFixed(2);
  const later = lines.filter((l) => !l.cancelled && l.left > 0 && l.startMonth > month).sort((a, b) => a.startMonth.localeCompare(b.startMonth))[0];
  const plan = Math.min(calc.advancePlan, owed);
  if (!draft) return taken ? <>Advance: <b>{taken.toFixed(2)}</b> repaid on this payslip · <b>{after}</b> still owed.</> : <>Advance: nothing repaid this month · <b>{owed.toFixed(2)}</b> owed.</>;
  if (taken > 0) return <>Advance: owes <b>{owed.toFixed(2)}</b> · <b>{taken.toFixed(2)}</b> taken this month → <b>{after}</b> still owed after.{p.advanceEdited && taken !== plan ? ` Changed by hand (plan was ${plan.toFixed(2)}).` : !p.advanceEdited && taken < plan ? ` Only part of the ${plan.toFixed(2)} instalment — pay this month is too low.` : ""}</>;
  if (p.advanceEdited) return <>Advance: owes <b>{owed.toFixed(2)}</b> — set to take nothing this month (changed by hand).</>;
  if (plan > 0) return <>Advance: owes <b>{owed.toFixed(2)}</b> — nothing taken because there&apos;s no pay left after deductions.</>;
  if (later) return <>Advance: owes <b>{owed.toFixed(2)}</b> — repayments of {later.monthly.toFixed(2)} a month start in <b>{monthName(later.startMonth)}</b>, so nothing is taken this month. To take some now, press Adjust.</>;
  return <>Advance: owes <b>{owed.toFixed(2)}</b> — nothing taken this month.</>;
}

const h = (m: number) => (m ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}` : "—");

export default async function Run({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const r = await db.payrollRun.findUnique({ where: { id }, include: { payslips: { include: { employee: true }, orderBy: { employee: { name: "asc" } } } } });
  if (!r) notFound();
  const draft = r.status === "DRAFT";
  const pendingOt = r.payslips.filter((p) => !p.otApproved && Number(p.overtimeCalc) > 0);
  const advs = await advanceState(r.payslips.map((p) => p.employeeId));
  // What the employee owed before this payslip (approved / paid payslips are already counted as repaid).
  const owedBefore = (p: { employeeId: string; advanceDeduction: unknown }) => Math.round(((advs.get(p.employeeId)?.left ?? 0) + (r.status === "DRAFT" ? 0 : Number(p.advanceDeduction))) * 100) / 100;
  const advTotal = r.payslips.reduce((t, p) => t + Number(p.advanceDeduction), 0);
  const missing = r.payslips.reduce((s, p) => s + Number((p.details as { missingPunches?: number }).missingPunches ?? 0), 0);
  // Days of the month still to come when it was calculated: paid in full, no absence can be deducted.
  const ahead = Math.max(0, ...r.payslips.map((p) => Number((p.details as { upcoming?: number }).upcoming ?? 0)));
  const lastDay = new Date(Date.UTC(Number(r.month.slice(0, 4)), Number(r.month.slice(5, 7)), 0)).getUTCDate();
  const title = new Date(`${r.month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/payroll">Payroll</Link> /</div><h1>{title} <span className={`tag ${r.status === "PAID" ? "green" : r.status === "APPROVED" ? "" : "gray"}`} style={{ verticalAlign: "middle" }}>{r.status.toLowerCase()}</span></h1><p>{r.payslips.length} employees · net {aed(Number(r.net))}</p></div>
        <div className="row wrap" style={{ justifyContent: "flex-end" }}>
          <a className="btn ghost" href={`/api/v1/hr/payroll/${r.id}/xlsx`}>Excel</a>
          {!draft && <a className="btn ghost" href={`/api/v1/hr/payroll/${r.id}/wps`}>WPS file (.SIF)</a>}
          {draft && <ActionButton label="Recalculate" path="/hr/payroll" body={{ month: r.month }} className="btn ghost" />}
          {draft && pendingOt.length > 0 && <ActionButton label={`Approve all overtime (${pendingOt.length})`} path={`/hr/payroll/${r.id}/approve-overtime`} className="btn ghost" />}
          {draft && <ActionButton label="Approve payroll" path={`/hr/payroll/${r.id}/approve`} className="btn gold" confirmText={`Approve ${title} payroll (net ${aed(Number(r.net))})? Payslips are locked and salaries are booked in Accounting.${ahead ? ` WARNING: ${ahead} day(s) of the month haven't happened yet — they're paid in full and absences on them can't be deducted.` : ""}${pendingOt.length ? ` ${pendingOt.length} employee(s) have overtime NOT approved — it won't be paid.` : ""}`} />}
          {r.status === "APPROVED" && <ActionButton label="Reopen" path={`/hr/payroll/${r.id}/reopen`} className="btn ghost" confirmText="Back to draft? The accounting entry is reversed." />}
          {r.status === "APPROVED" && <ActionButton label="Mark salaries paid" path={`/hr/payroll/${r.id}/paid`} className="btn" confirmText="Salaries transferred (WPS) and cash handed over?" />}
        </div>
      </div>
      {ahead > 0 && (
        <div className="warn-banner" style={{ marginBottom: 14 }}>
          <b>{title} isn&apos;t over yet.</b> When this was calculated, {ahead} day{ahead === 1 ? " was" : "s were"} still to come (up to {lastDay} {title.split(" ")[0]}) — they&apos;re counted as worked and paid in full; absences on them can&apos;t be deducted.{" "}
          {draft ? "Best to import the last attendance and Recalculate after the month ends." : r.status === "APPROVED" ? "Reopen and recalculate after the month ends to make it exact." : "It was paid early — any absences later this month can go on next month's payslip as an “other deduction”."}
        </div>
      )}
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Gross pay</div><div className="v">{aed(Number(r.gross))}</div><div className="s">incl. overtime {aed(Number(r.overtime))}</div></div>
        <div className="card kpi"><div className="l">Deductions</div><div className="v">{aed(Number(r.deductions))}</div><div className="s">{advTotal ? `incl. advances recovered ${aed(advTotal)}` : "absence, lateness, other"}</div></div>
        <div className="card kpi gold"><div className="l">Net to pay</div><div className="v">{aed(Number(r.net))}</div><div className="s">WPS {aed(r.payslips.filter((p) => p.employee.payMethod === "BANK").reduce((s, p) => s + Number(p.net), 0))} · cash {aed(r.payslips.filter((p) => p.employee.payMethod === "CASH").reduce((s, p) => s + Number(p.net), 0))}</div></div>
        <div className={`card kpi ${pendingOt.length || missing ? "gold" : ""}`}><div className="l">To check</div><div className="v">{pendingOt.length}</div><div className="s">overtime awaiting approval · {missing} missing punch{missing === 1 ? "" : "es"}</div></div>
      </div>
      <div className="card" style={{ padding: 8, overflowX: "auto" }}>
        <table className="t" style={{ fontSize: 13 }}>
          <thead><tr><th>Employee</th><th>Attendance</th><th>How the pay is worked out</th><th className="num">Take-home</th><th /></tr></thead>
          <tbody>
            {r.payslips.map((p) => {
              const fixed = Number(p.basic) + Number(p.housing) + Number(p.transport) + Number(p.otherAllowance);
              const det = p.details as { employedDays?: number; daysInMonth?: number; missingPunches?: number; dailyRate?: number; calc?: Calc };
              const calc: Calc = det.calc ?? { absentDays: p.absentDays, absenceDeduction: Number(p.absenceDeduction), lateDeduction: Number(p.lateDeduction), overtimePay: Number(p.overtimeCalc), advancePlan: Number(p.advanceDeduction) };
              const manual = (p.manual ?? {}) as Manual;
              const hand = (k: keyof Manual) => manual[k] !== undefined && manual[k] !== null;
              const owed = owedBefore(p);
              const adv = advanceNote(p, owed, calc, advs.get(p.employeeId)?.lines ?? [], r.month, draft);
              const otMin = p.otNormalMin + p.otNightMin + p.otRestMin;
              const daily = det.dailyRate ?? fixed / 30;
              const line = (label: React.ReactNode, amount: number, sign: "+" | "−", byHand = false, why?: string) => (
                <div className={byHand ? "hand" : undefined}><span>{sign} {label}{byHand ? " ✎" : ""}{why && <span className="why">{why}</span>}</span><span className="mono">{amount.toFixed(2)}</span></div>
              );
              return (
                <tr key={p.id} style={{ verticalAlign: "top" }}>
                  <td><Link href={`/admin/hr/${p.employeeId}?m=${r.month}`}><b>{p.employee.name}</b></Link><div className="muted small">{p.employee.designation ?? ""} · paid by {p.employee.payMethod === "BANK" ? "bank (WPS)" : "cash"}{p.employee.noDeductions ? " · no deductions" : ""}</div></td>
                  <td className="small" style={{ lineHeight: 1.5, minWidth: 140 }}>
                    <div><b>{p.presentDays}</b> of {p.workDays} working days present</div>
                    {p.absentDays ? <div style={{ color: "var(--red)" }}>{p.absentDays} day{p.absentDays === 1 ? "" : "s"} absent{hand("absentDays") ? ` (set by hand; attendance says ${calc.absentDays})` : ""}</div> : hand("absentDays") ? <div className="muted">absences cleared by hand (attendance says {calc.absentDays})</div> : null}
                    {p.unpaidLeaveDays ? <div style={{ color: "var(--amber)" }}>{p.unpaidLeaveDays} unpaid leave</div> : null}
                    {p.paidLeaveDays ? <div className="muted">{p.paidLeaveDays} paid leave</div> : null}
                    {p.lateMin + p.earlyMin ? <div className="muted">{p.lateMin + p.earlyMin} min late / left early</div> : null}
                    {otMin ? <div className="muted">{h(otMin)} h overtime{!p.otApproved ? " · not approved" : ""}</div> : null}
                    {det.missingPunches ? <div style={{ color: "var(--red)" }}>{det.missingPunches} missing punch{det.missingPunches === 1 ? "" : "es"}</div> : null}
                  </td>
                  <td>
                    <div className="paysum">
                      <div><span>Salary{det.employedDays !== det.daysInMonth ? <span className="why">worked {det.employedDays} of {det.daysInMonth} days this month</span> : null}</span><span className="mono">{fixed.toFixed(2)}</span></div>
                      {Number(p.overtimePay) > 0 && line("Overtime", Number(p.overtimePay), "+", hand("overtimePay"))}
                      {Number(p.overtimeCalc) > 0 && !p.otApproved && <div className="muted"><span>Overtime {Number(p.overtimeCalc).toFixed(2)} — not approved, not paid</span></div>}
                      {Number(p.bonus) > 0 && line("Bonus", Number(p.bonus), "+")}
                      {Number(p.absenceDeduction) > 0 && line("Absence", Number(p.absenceDeduction), "−", hand("absentDays") || hand("absenceDeduction"), hand("absenceDeduction") ? undefined : `${p.absentDays + p.unpaidLeaveDays} day${p.absentDays + p.unpaidLeaveDays === 1 ? "" : "s"} × ${daily.toFixed(2)} a day`)}
                      {Number(p.lateDeduction) > 0 && line("Late / early", Number(p.lateDeduction), "−", hand("lateDeduction"))}
                      {Number(p.otherDeduction) > 0 && line("Other deduction", Number(p.otherDeduction), "−")}
                      {Number(p.advanceDeduction) > 0 && line("Advance repayment", Number(p.advanceDeduction), "−", p.advanceEdited)}
                      <div className="tot"><span>= Take-home</span><span className="mono">{Number(p.net).toFixed(2)}</span></div>
                    </div>
                    {adv && <div className="adv-msg">{adv}</div>}
                    {manual.reason && <div className="muted small" style={{ marginTop: 4 }}>✎ {manual.reason}{manual.by ? ` — ${manual.by}` : ""}</div>}
                    {p.note && <div className="muted small" style={{ marginTop: 4 }}>Note on payslip: {p.note}</div>}
                  </td>
                  <td className="num"><b style={{ fontSize: 15 }}>{aed(Number(p.net))}</b></td>
                  <td>
                    <div className="col" style={{ gap: 6, alignItems: "flex-end" }}>
                      {draft && <AdjustSlip id={p.id} name={p.employee.name} month={title} fixed={fixed} daily={daily} unpaid={p.unpaidLeaveDays} calc={calc}
                        now={{ absentDays: p.absentDays, absenceDeduction: Number(p.absenceDeduction), lateDeduction: Number(p.lateDeduction), overtimePay: Number(p.overtimePay), otApproved: p.otApproved, bonus: Number(p.bonus), otherDeduction: Number(p.otherDeduction), advanceDeduction: Number(p.advanceDeduction), note: p.note ?? "" }}
                        manual={{ absentDays: manual.absentDays, absenceDeduction: manual.absenceDeduction, lateDeduction: manual.lateDeduction, overtimePay: manual.overtimePay, reason: manual.reason ?? null }}
                        owed={owed} lateMin={p.lateMin + p.earlyMin} otText={`${h(otMin)} h`} />}
                      <a className="btn sm ghost" href={`/api/v1/hr/payslips/${p.id}/pdf`} target="_blank" rel="noreferrer">Payslip</a>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="muted small">1 day&apos;s pay = monthly salary ÷ 30. Overtime is paid at 125% (150% from 10 pm to 4 am, on rest days and public holidays). Press <b>Adjust</b> on anyone to change their absent days, any deduction, overtime or bonus by hand — the calculated amount is shown next to each box, and your changes stay even after Recalculate. Salary advances are given from the employee&apos;s page (Employees → name → Give advance).</p>
    </>
  );
}
