import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed } from "../../_lib/format";
import { EmployeeForm } from "./EmployeeForm";

export default async function Employees({ searchParams }: { searchParams: Promise<{ q?: string; dept?: string; all?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const [emps, accounts] = await Promise.all([
    db.employee.findMany({ where: { ...(sp.all ? {} : { active: true }), ...(sp.dept ? { department: sp.dept } : {}), ...(sp.q ? { OR: [{ name: { contains: sp.q, mode: "insensitive" } }, { code: { contains: sp.q, mode: "insensitive" } }, { deviceId: sp.q }] } : {}) }, orderBy: [{ active: "desc" }, { name: "asc" }] }),
    db.user.findMany({ where: { role: { not: "PATIENT" }, active: true, employee: null }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } }),
  ]);
  const active = emps.filter((e) => e.active);
  const monthly = (e: (typeof emps)[number]) => Number(e.basic) + Number(e.housing) + Number(e.transport) + Number(e.otherAllowance);
  const depts = [...new Set(emps.map((e) => e.department).filter(Boolean))] as string[];
  const monthStart = new Date(new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 8) + "01T00:00:00+04:00");
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return (
    <>
      <div className="top"><div><h1>Employees</h1><p>Staff records, salaries, shifts and the ID each person uses on the biometric machine</p></div><div className="row"><Link className="btn ghost" href="/admin/attendance">Attendance</Link><Link className="btn gold" href="/admin/payroll">Payroll</Link></div></div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Active employees</div><div className="v">{active.length}</div><div className="s">{active.filter((e) => e.joinDate >= monthStart).length} joined this month</div></div>
        <div className="card kpi gold"><div className="l">Monthly salaries</div><div className="v">{aed(active.reduce((s, e) => s + monthly(e), 0))}</div><div className="s">before overtime and deductions</div></div>
        <div className="card kpi"><div className="l">Paid through WPS</div><div className="v">{active.filter((e) => e.payMethod === "BANK").length}</div><div className="s">{active.filter((e) => e.payMethod === "CASH").length} paid in cash</div></div>
        <div className={`card kpi ${active.some((e) => !e.deviceId) ? "gold" : ""}`}><div className="l">Missing biometric ID</div><div className="v">{active.filter((e) => !e.deviceId).length}</div><div className="s">their punches can only match by name</div></div>
      </div>
      <EmployeeForm accounts={accounts} />
      <form className="row" style={{ margin: "16px 0 12px", gap: 10 }}>
        <input className="input" name="q" defaultValue={sp.q} placeholder="Search name, no. or biometric ID" style={{ width: 280 }} />
        <select className="input" name="dept" defaultValue={sp.dept ?? ""}><option value="">All departments</option>{depts.map((d) => <option key={d}>{d}</option>)}</select>
        <label className="row small"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} /> Include former staff</label>
        <button className="btn ghost">Filter</button>
      </form>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Employee</th><th>Designation</th><th>Biometric ID</th><th>Shift</th><th>Paid by</th><th className="num">Monthly salary</th><th /></tr></thead>
          <tbody>
            {emps.map((e) => (
              <tr key={e.id} style={{ opacity: e.active ? 1 : 0.5 }}>
                <td><Link href={`/admin/hr/${e.id}`}><b>{e.name}</b></Link><div className="muted small mono">{e.code}{e.active ? "" : " · left"}</div></td>
                <td>{e.designation ?? "—"}<div className="muted small">{e.department ?? ""}</div></td>
                <td className="mono">{e.deviceId ?? <span className="tag amber">not set</span>}</td>
                <td className="small">{e.shiftStart}–{e.shiftEnd}<div className="muted">off {e.weeklyOff.map((d) => DAYS[d]).join(", ") || "—"}</div></td>
                <td className="small">{e.payMethod === "BANK" ? "WPS" : "Cash"}{e.noDeductions && <div><span className="tag gray">no deductions</span></div>}{e.noOvertime && <div><span className="tag gray">no overtime</span></div>}</td>
                <td className="num">{aed(monthly(e))}<div className="muted small">basic {aed(Number(e.basic))}</div></td>
                <td><Link className="btn sm ghost" href={`/admin/hr/${e.id}`}>Open</Link></td>
              </tr>
            ))}
            {!emps.length && <tr><td colSpan={7} className="empty">No employees yet — add them above with the ID they use on the biometric machine.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
