import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { S } from "@/server/settings";
import { monthOf } from "@/server/hr/attendance";
import { gratuity } from "@/server/hr/payroll";
import { aed, day } from "../../../_lib/format";
import { EmployeeForm } from "../EmployeeForm";
import { DayEditor } from "./DayEditor";
import { GiveAdvance } from "./Advances";
import { ActionButton } from "../../../_components/biz";
import { advanceState } from "@/server/hr/advances";

const LABEL: Record<string, string> = { PRESENT: "Present", ABSENT: "Absent", PAID_LEAVE: "Leave", SICK_LEAVE: "Sick", UNPAID_LEAVE: "Unpaid", OFF: "Off", HOLIDAY: "Holiday", UPCOMING: "", NOT_EMPLOYED: "—" };
const TONE: Record<string, string> = { PRESENT: "green", ABSENT: "red", PAID_LEAVE: "blue", SICK_LEAVE: "blue", UNPAID_LEAVE: "amber", OFF: "gray", HOLIDAY: "violet", UPCOMING: "gray", NOT_EMPLOYED: "gray" };
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

export default async function Employee({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ m?: string; d?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const sp = await searchParams;
  const e = await db.employee.findUnique({ where: { id }, include: { user: { select: { name: true, role: true } }, payslips: { include: { run: true }, orderBy: { run: { month: "desc" } }, take: 12 } } });
  if (!e) notFound();
  const thisMonth = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : thisMonth;
  const [att, accounts, adjusts] = await Promise.all([
    monthOf(e, month),
    db.user.findMany({ where: { role: { not: "PATIENT" }, active: true, OR: [{ employee: null }, { id: e.userId ?? "" }] }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
    db.attendanceAdjust.findMany({ where: { employeeId: id, date: { startsWith: month } } }),
  ]);
  const sel = att.days.find((d) => d.date === sp.d) ?? null;
  const g = gratuity(e);
  const adv = (await advanceState([e.id])).get(e.id)!;
  const lastRun = await db.payrollRun.findFirst({ where: { status: { in: ["APPROVED", "PAID"] } }, orderBy: { month: "desc" }, select: { month: true } });
  const firstMonth = lastRun && lastRun.month >= thisMonth ? (() => { const [y, m] = thisMonth.split("-").map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`; })() : thisMonth;
  const monthlySalary = Number(e.basic) + Number(e.housing) + Number(e.transport) + Number(e.otherAllowance);
  const mName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  const [y, mm] = month.split("-").map(Number);
  const prev = new Date(Date.UTC(y, mm - 2, 1)).toISOString().slice(0, 7), next = new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 7);
  const lead = (new Date(`${month}-01T12:00:00Z`).getUTCDay() + 6) % 7;
  const t = att.totals;
  const iso = (d: Date | null) => (d ? new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10) : "");
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/hr">Employees</Link> /</div><h1>{e.name}</h1><p>{e.designation ?? "—"}{e.department ? ` · ${e.department}` : ""} · no. {e.code} · biometric ID {e.deviceId ?? "not set"} · joined {day(e.joinDate)}{e.user ? ` · account: ${e.user.name}` : ""}</p></div>
        <div className="row"><Link className="btn ghost" href={`/admin/accounting/party/employee/${e.id}`}>Salary &amp; ledger</Link><a className="btn ghost" href={`/api/v1/hr/attendance/xlsx/${month}`}>Month in Excel</a></div>
      </div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Monthly salary</div><div className="v">{aed(Number(e.basic) + Number(e.housing) + Number(e.transport) + Number(e.otherAllowance))}</div><div className="s">basic {aed(Number(e.basic))} · {e.payMethod === "BANK" ? "WPS" : "cash"}</div></div>
        <div className="card kpi"><div className="l">{new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" })} attendance</div><div className="v">{t.present}/{t.workDays}</div><div className="s">{t.absent} absent · {t.paidLeave} leave · {t.unpaidLeave} unpaid</div></div>
        <div className={`card kpi ${t.lateMin + t.earlyMin > 60 ? "gold" : ""}`}><div className="l">Late + left early</div><div className="v">{t.lateMin + t.earlyMin} min</div><div className="s">{t.missingPunches ? `${t.missingPunches} missing punch${t.missingPunches === 1 ? "" : "es"}` : "no missing punches"}</div></div>
        <div className="card kpi"><div className="l">Overtime</div><div className="v">{hm(t.otNormalMin + t.otNightMin + t.otRestMin)} h</div><div className="s">{hm(t.otNormalMin)} at 125% · {hm(t.otNightMin + t.otRestMin)} at 150%</div></div>
      </div>
      <div className="split">
        <div className="col" style={{ gap: 18 }}>
          <div className="card">
            <div className="row between" style={{ marginBottom: 10 }}>
              <h3 style={{ margin: 0 }}>Attendance</h3>
              <div className="tabs"><Link href={`?m=${prev}`}>←</Link><Link href={`?m=${month}`} className="on">{new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</Link><Link href={`?m=${next}`}>→</Link></div>
            </div>
            <div className="daygrid">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="muted small" style={{ textAlign: "center" }}>{d}</div>)}
              {Array.from({ length: lead }, (_, i) => <div key={`x${i}`} />)}
              {att.days.map((d) => (
                <Link key={d.date} href={`?m=${month}&d=${d.date}`} className={`dc ${sp.d === d.date ? "sel" : ""}`} style={{ opacity: d.status === "NOT_EMPLOYED" || d.status === "UPCOMING" ? 0.45 : 1 }}>
                  <div className="row between"><b>{Number(d.date.slice(8))}</b>{LABEL[d.status] && <span className={`chip ${TONE[d.status]}`} style={{ padding: "0 5px", fontSize: 10.5 }}>{LABEL[d.status]}</span>}</div>
                  {d.in && <div className="mono">{d.in}–{d.out ?? <span style={{ color: "var(--red)" }}>?</span>}</div>}
                  {d.lateMin > 0 && <div style={{ color: "var(--amber)" }}>late {d.lateMin}m</div>}
                  {d.earlyMin > 0 && <div style={{ color: "var(--amber)" }}>early {d.earlyMin}m</div>}
                  {d.otNormalMin + d.otNightMin + d.otRestMin > 0 && <div style={{ color: "var(--navy)" }}>OT {hm(d.otNormalMin + d.otNightMin + d.otRestMin)}</div>}
                  {d.adjusted && <div className="muted">✎ corrected</div>}
                  {d.holiday && <div className="muted">{d.holiday}</div>}
                </Link>
              ))}
            </div>
            <div className="legend" style={{ marginTop: 10 }}><span>Grace {S().hr.graceMin} min (Settings)</span><span>Overtime counts after the shift ends</span><span>Click a day to correct it</span></div>
          </div>
          <EmployeeForm accounts={accounts} edit={{ id: e.id, code: e.code, deviceId: e.deviceId ?? "", name: e.name, userId: e.userId ?? "", designation: e.designation ?? "", department: e.department ?? "", nationality: e.nationality ?? "", emiratesId: e.emiratesId ?? "", laborCardNo: e.laborCardNo ?? "", joinDate: iso(e.joinDate), leftDate: iso(e.leftDate), phone: e.phone ?? "", email: e.email ?? "", payMethod: e.payMethod, bankName: e.bankName ?? "", iban: e.iban ?? "", routingCode: e.routingCode ?? "", basic: Number(e.basic), housing: Number(e.housing), transport: Number(e.transport), otherAllowance: Number(e.otherAllowance), shiftStart: e.shiftStart, shiftEnd: e.shiftEnd, breakMin: e.breakMin, weeklyOff: e.weeklyOff, noDeductions: e.noDeductions, noOvertime: e.noOvertime, active: e.active, notes: e.notes ?? "" }} />
        </div>
        <div className="col" style={{ gap: 18 }}>
          {sel ? (
            <div className="card">
              <h3>{new Date(`${sel.date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}</h3>
              <dl className="dl">
                <dt>Punches</dt><dd className="mono">{sel.punches.join(" · ") || "none"}</dd>
                <dt>Worked</dt><dd>{hm(sel.workedMin)} h</dd>
                <dt>Late / early</dt><dd>{sel.lateMin} / {sel.earlyMin} min</dd>
                <dt>Overtime</dt><dd>{hm(sel.otNormalMin)} normal · {hm(sel.otNightMin)} night · {hm(sel.otRestMin)} rest day</dd>
                {sel.adjusted && <><dt>Correction</dt><dd>{sel.adjusted}</dd></>}
              </dl>
              <DayEditor employeeId={e.id} date={sel.date} current={{ status: sel.status, in: adjusts.find((a) => a.date === sel.date)?.inTime ?? sel.in, out: adjusts.find((a) => a.date === sel.date)?.outTime ?? sel.out, note: sel.adjusted, adjusted: !!sel.adjusted }} />
            </div>
          ) : <div className="card muted">Click a day in the calendar to see punches or correct it (leave, sick, forgotten punch).</div>}
          <div className="card" id="advances">
            <h3>Salary advances</h3>
            <div className="adv-sum">
              <div><span>Given</span><b>{aed(adv.given)}</b></div>
              <div><span>Repaid from salary</span><b style={{ color: "var(--green)" }}>{aed(adv.recovered)}</b></div>
              <div className={adv.left > 0 ? "due" : ""}><span>Still to repay</span><b>{aed(adv.left)}</b></div>
            </div>
            {e.active && <div style={{ marginBottom: 6 }}><GiveAdvance employeeId={e.id} monthlySalary={monthlySalary} firstMonth={firstMonth} /></div>}
            {adv.lines.slice().reverse().map((a) => (
              <div key={a.id} className="adv-row" style={{ opacity: a.cancelled ? 0.5 : 1 }}>
                <div><b>{a.number}</b> · {day(a.date)} · {a.method === "CASH" ? "cash" : "bank"}{a.reference ? ` · ${a.reference}` : ""}<div className="muted small">{a.cancelled ? "cancelled" : `${aed(a.monthly)}/month from ${mName(a.startMonth)}`}{a.reason ? ` · ${a.reason}` : ""}</div></div>
                <div className="num"><b>{aed(a.amount)}</b><div className="small" style={{ color: a.left > 0 ? "var(--amber)" : "var(--green)" }}>{a.cancelled ? "" : a.left > 0 ? `${aed(a.left)} left` : "repaid ✓"}</div></div>
                {!a.cancelled && a.recovered === 0 && <ActionButton label="Cancel" path={`/hr/advances/${a.id}/cancel`} confirmText={`Cancel ${a.number} (${aed(a.amount)})? The accounting entry is reversed. Only do this if it was entered by mistake.`} />}
              </div>
            ))}
            {!adv.lines.length && <div className="muted small">No advances. Use “Give advance” when {e.name.split(" ")[0]} asks for money ahead of salary — payroll then deducts it every month.</div>}
          </div>
          <div className="card">
            <h3>Payslips</h3>
            {e.payslips.map((p) => <div key={p.id} className="row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}><span><Link href={`/admin/payroll/${p.runId}`}>{p.run.month}</Link> <span className={`tag ${p.run.status === "PAID" ? "green" : p.run.status === "APPROVED" ? "" : "gray"}`}>{p.run.status.toLowerCase()}</span></span><span className="row"><b className="mono">{aed(Number(p.net))}</b><a className="btn sm ghost" href={`/api/v1/hr/payslips/${p.id}/pdf`} target="_blank" rel="noreferrer">PDF</a></span></div>)}
            {!e.payslips.length && <div className="muted">None yet.</div>}
          </div>
          <div className="card">
            <h3>End-of-service gratuity</h3>
            <div className="kpi" style={{ padding: 0 }}><div className="v" style={{ fontSize: 24 }}>{aed(g.amount)}</div><div className="s">{g.years} years of service</div></div>
            <p className="muted small" style={{ marginBottom: 0 }}>{g.note}. 21 days&apos; basic per year for the first 5 years, 30 days after.</p>
          </div>
        </div>
      </div>
    </>
  );
}
