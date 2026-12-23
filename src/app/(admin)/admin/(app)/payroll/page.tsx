import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { S } from "@/server/settings";
import { aed, dateTime } from "../../_lib/format";
import { NewRun } from "./Client";

export default async function Payroll() {
  await requireStaff(["ADMIN"]);
  const runs = await db.payrollRun.findMany({ include: { _count: { select: { payslips: true } } }, orderBy: { month: "desc" }, take: 24 });
  const now = new Date(Date.now() + 4 * 3600000);
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (now.getUTCDate() >= 25 ? 0 : 1), 1)).toISOString().slice(0, 7);
  const hr = S().hr;
  return (
    <>
      <div className="top"><div><h1>Payroll</h1><p>Salaries from attendance · overtime approval · payslips · WPS file for the bank</p></div><div className="row"><Link className="btn ghost" href="/admin/attendance">Attendance</Link><Link className="btn ghost" href="/admin/settings">Payroll rules</Link></div></div>
      <div className="grid g2" style={{ marginBottom: 18 }}>
        <div className="card"><h3>Run payroll</h3><p className="muted small" style={{ marginTop: 0 }}>Import the month&apos;s attendance first. You can recalculate a draft as often as you like — approvals, bonuses and deductions you entered are kept.</p><NewRun month={last} /></div>
        <div className="card"><h3>Rules in use <small><Link href="/admin/settings">change</Link></small></h3>
          <dl className="dl">
            <dt>Deductions</dt><dd>{hr.deductions === "standard" ? "absence, unpaid leave, late & early" : hr.deductions === "absence" ? "absence and unpaid leave only" : "none (manual)"}</dd>
            <dt>Late grace</dt><dd>{hr.graceMin} min</dd>
            <dt>Overtime</dt><dd>from {hr.otMinimumMin} min after the shift · on {hr.overtimeBasis === "basic" ? "basic" : "full"} salary · {hr.overtimeApproval ? "paid after approval" : "paid automatically"}</dd>
            <dt>WPS</dt><dd>{hr.molEstablishmentId && hr.wpsRoutingCode ? `employer ${hr.molEstablishmentId}` : "add employer ID and routing code in Settings"}</dd>
          </dl>
        </div>
      </div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Month</th><th>Employees</th><th className="num">Gross</th><th className="num">Deductions</th><th className="num">Overtime</th><th className="num">Net pay</th><th>Status</th></tr></thead>
          <tbody>
            {runs.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/admin/payroll/${r.id}`}><b>{new Date(`${r.month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</b></Link></td>
                <td>{r._count.payslips}</td>
                <td className="num">{aed(Number(r.gross))}</td><td className="num">{aed(Number(r.deductions))}</td><td className="num">{aed(Number(r.overtime))}</td><td className="num"><b>{aed(Number(r.net))}</b></td>
                <td><span className={`tag ${r.status === "PAID" ? "green" : r.status === "APPROVED" ? "" : "gray"}`}>{r.status.toLowerCase()}</span><div className="muted small">{r.paidAt ? `paid ${dateTime(r.paidAt)}` : r.approvedAt ? `approved ${dateTime(r.approvedAt)}` : ""}</div></td>
              </tr>
            ))}
            {!runs.length && <tr><td colSpan={7} className="empty">No payroll yet — pick a month above.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
