import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { daysOfMonth, monthOf } from "@/server/hr/attendance";
import { dateTime } from "../../_lib/format";
import { ActionButton } from "../../_components/biz";
import { AttendanceImport, HolidayForm } from "./Import";

const CODE: Record<string, [string, string]> = { PRESENT: ["P", "P"], ABSENT: ["A", "A"], PAID_LEAVE: ["L", "L"], SICK_LEAVE: ["S", "S"], UNPAID_LEAVE: ["U", "U"], OFF: ["·", "O"], HOLIDAY: ["H", "H"], UPCOMING: ["", "N"], NOT_EMPLOYED: ["", "N"] };

export default async function Attendance({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 7);
  const days = daysOfMonth(month);
  const [emps, imports, holidays] = await Promise.all([
    db.employee.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.attendanceImport.findMany({ include: { by: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
    db.publicHoliday.findMany({ where: { date: { gte: `${month.slice(0, 4)}-01-01`, lte: `${month.slice(0, 4)}-12-31` } }, orderBy: { date: "asc" } }),
  ]);
  const rows = await Promise.all(emps.map(async (e) => ({ e, m: await monthOf(e, month) })));
  const [y, mm] = month.split("-").map(Number);
  const prev = new Date(Date.UTC(y, mm - 2, 1)).toISOString().slice(0, 7), next = new Date(Date.UTC(y, mm, 1)).toISOString().slice(0, 7);
  const today = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
  const todayRows = rows.map((r) => r.m.days.find((d) => d.date === today)).filter(Boolean);
  return (
    <>
      <div className="top">
        <div><h1>Attendance</h1><p>From your biometric machine · late, early, absent and overtime worked out per day · corrections by HR</p></div>
        <div className="row"><a className="btn ghost" href={`/api/v1/hr/attendance/xlsx/${month}`}>Download Excel</a><Link className="btn gold" href="/admin/payroll">Payroll</Link></div>
      </div>
      {month === today.slice(0, 7) && (
        <div className="grid g4" style={{ marginBottom: 18 }}>
          <div className="card kpi"><div className="l">In today</div><div className="v">{todayRows.filter((d) => d!.status === "PRESENT").length}/{emps.length}</div><div className="s">from the last import</div></div>
          <div className="card kpi"><div className="l">Late today</div><div className="v">{todayRows.filter((d) => d!.lateMin > 0).length}</div></div>
          <div className="card kpi"><div className="l">Missing punches this month</div><div className="v">{rows.reduce((s, r) => s + r.m.totals.missingPunches, 0)}</div><div className="s">fix them on the employee page</div></div>
          <div className="card kpi"><div className="l">Last import</div><div className="v" style={{ fontSize: 18 }}>{imports[0] ? dateTime(imports[0].createdAt) : "never"}</div><div className="s">{imports[0]?.fileName ?? ""}</div></div>
        </div>
      )}
      <AttendanceImport />
      <div className="card" style={{ marginTop: 18 }}>
        <div className="row between" style={{ marginBottom: 10 }}>
          <h3 style={{ margin: 0 }}>Month overview</h3>
          <div className="tabs"><Link href={`?m=${prev}`}>←</Link><Link href={`?m=${month}`} className="on">{new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</Link><Link href={`?m=${next}`}>→</Link></div>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table className="att">
            <thead><tr><th style={{ textAlign: "left", minWidth: 170 }}>Employee</th>{days.map((d) => <th key={d}>{Number(d.slice(8))}<div style={{ fontWeight: 400 }}>{"SMTWTFS"[new Date(`${d}T12:00:00Z`).getUTCDay()]}</div></th>)}<th>Present</th><th>Absent</th><th>Late</th><th>OT h</th></tr></thead>
            <tbody>
              {rows.map(({ e, m }) => (
                <tr key={e.id}>
                  <td style={{ textAlign: "left" }}><Link href={`/admin/hr/${e.id}?m=${month}`}><b>{e.name}</b></Link><div className="muted" style={{ fontSize: 11 }}>{e.deviceId ? `ID ${e.deviceId}` : "no biometric ID"}</div></td>
                  {m.days.map((d) => { const [txt, cls] = CODE[d.status]; return <td key={d.date}><Link href={`/admin/hr/${e.id}?m=${month}&d=${d.date}`} className={`c ${cls} ${d.lateMin || d.earlyMin ? "late" : ""} ${d.otNormalMin + d.otNightMin + d.otRestMin ? "ot" : ""} ${d.missingPunch ? "miss" : ""}`} title={`${d.date} · ${d.status.toLowerCase()}${d.in ? ` · ${d.in}–${d.out ?? "?"}` : ""}${d.lateMin ? ` · late ${d.lateMin}m` : ""}${d.adjusted ? ` · ${d.adjusted}` : ""}`}>{txt}</Link></td>; })}
                  <td><b>{m.totals.present}</b></td><td style={{ color: m.totals.absent ? "var(--red)" : undefined }}><b>{m.totals.absent}</b></td><td>{m.totals.lateMin + m.totals.earlyMin}m</td><td>{Math.round(((m.totals.otNormalMin + m.totals.otNightMin + m.totals.otRestMin) / 60) * 10) / 10}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={days.length + 5} className="empty">Add employees first (Employees page).</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="legend" style={{ marginTop: 10 }}>
          <span><i className="att"><span className="c P" style={{ display: "inline-block", minWidth: 18, height: 18, lineHeight: "18px" }}>P</span></i> present</span><span><span className="att"><span className="c A" style={{ display: "inline-block", minWidth: 18, height: 18, lineHeight: "18px" }}>A</span></span> absent</span>
          <span>L leave · S sick · U unpaid · H holiday · · day off</span><span style={{ borderBottom: "3px solid var(--amber)" }}>late / early</span><span style={{ borderBottom: "3px solid var(--navy)" }}>overtime</span><span style={{ outline: "2px dashed var(--red)", padding: "0 4px" }}>missing punch</span>
        </div>
      </div>
      <div className="grid g2" style={{ marginTop: 18 }}>
        <div className="card">
          <h3>Public holidays {month.slice(0, 4)} <small>working on these days is paid at 150%</small></h3>
          <HolidayForm />
          {holidays.map((h) => <div key={h.id} className="row between small" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}><span><b className="mono">{h.date}</b> · {h.name}</span><ActionButton label="Remove" method="DELETE" path={`/hr/holidays/${h.id}`} className="btn sm ghost" /></div>)}
          {!holidays.length && <p className="muted small">None added for {month.slice(0, 4)}. Add the UAE public holidays when they&apos;re announced.</p>}
        </div>
        <div className="card">
          <h3>Recent imports</h3>
          {imports.map((i) => <div key={i.id} className="small" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}><b>{i.fileName}</b> · {dateTime(i.createdAt)} · {i.by?.name ?? ""}<div className="muted">{i.punches} new punches{i.skipped ? `, ${i.skipped} already there` : ""}{i.unmatched.length ? ` · not matched: ${i.unmatched.slice(0, 5).join(", ")}${i.unmatched.length > 5 ? "…" : ""}` : ""}</div></div>)}
          {!imports.length && <p className="muted small">No imports yet.</p>}
        </div>
      </div>
    </>
  );
}
