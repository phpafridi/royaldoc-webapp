import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, STATUS, time } from "../../_lib/format";
import { NewAppointment } from "./Client";

export default async function Appointments({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  await requireStaff(["ADMIN"]);
  const days = Math.min(60, Math.max(1, Number((await searchParams).days ?? 14)));
  const now = new Date();
  const startToday = new Date(`${new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10)}T00:00:00+04:00`);
  const until = new Date(startToday.getTime() + days * 86400000);
  const [rows, services, unassigned] = await Promise.all([
    db.booking.findMany({ where: { scheduledFor: { gte: startToday, lt: until }, status: { not: "CANCELLED" } }, include: { patient: true, service: true, address: true, clinician: { include: { user: { select: { name: true } } } }, bookedBy: { select: { name: true, phone: true } }, invoices: { where: { kind: "VISIT" }, select: { status: true, dueMethod: true } } }, orderBy: { scheduledFor: "asc" } }),
    db.service.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.booking.count({ where: { scheduledFor: { gte: now }, clinicianId: null, status: "REQUESTED" } }),
  ]);
  const byDay = new Map<string, typeof rows>();
  for (const b of rows) {
    const k = new Date(b.scheduledFor!.getTime() + 4 * 3600000).toISOString().slice(0, 10);
    byDay.set(k, [...(byDay.get(k) ?? []), b]);
  }
  const todayKey = new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10);
  return (
    <>
      <div className="top"><div><h1>Appointments</h1><p>Booked visits by day · book for patients who call or message</p></div><div className="row"><div className="tabs">{[7, 14, 30].map((d) => <Link key={d} href={`?days=${d}`} className={days === d ? "on" : ""}>{d} days</Link>)}</div><Link className="btn ghost" href="/admin/calendar">Calendar view</Link></div></div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Today</div><div className="v">{byDay.get(todayKey)?.length ?? 0}</div></div>
        <div className="card kpi"><div className="l">Next {days} days</div><div className="v">{rows.length}</div></div>
        <div className={`card kpi ${unassigned ? "gold" : ""}`}><div className="l">Waiting for a clinician</div><div className="v">{unassigned}</div><div className="s"><Link href="/admin/dispatch">assign in Dispatch →</Link></div></div>
        <div className="card kpi"><div className="l">Expected revenue</div><div className="v">{aed(rows.reduce((s, b) => s + Number(b.priceAed ?? 0), 0))}</div></div>
      </div>
      <NewAppointment services={services.map((s) => ({ slug: s.slug, name: s.name, price: s.priceAed === null ? "price on request" : `AED ${Number(s.priceAed)}` }))} />
      <div className="col" style={{ gap: 14, marginTop: 18 }}>
        {[...byDay].map(([k, list]) => (
          <div className="card" style={{ padding: 8 }} key={k}>
            <h3 style={{ padding: "8px 10px 0" }}>{new Date(`${k}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Dubai" })}{k === todayKey ? " · today" : ""}<small>{list.length} visit{list.length === 1 ? "" : "s"}</small></h3>
            <table className="t">
              <tbody>
                {list.map((b) => (
                  <tr key={b.id}>
                    <td style={{ width: 70 }}><b className="mono">{time(b.scheduledFor)}</b></td>
                    <td><Link href={`/admin/bookings/${b.id}`}><b>{b.patient.name}</b></Link><div className="muted small">{b.bookedBy.name !== b.patient.name ? `booked by ${b.bookedBy.name} · ` : ""}{b.bookedBy.phone}</div></td>
                    <td>{b.service.name}<div className="muted small">{b.code}</div></td>
                    <td className="small">{b.address.area}, {b.address.emirate}</td>
                    <td>{b.clinician ? b.clinician.user.name : <span className="tag gold">needs a clinician</span>}</td>
                    <td><span className={`tag ${STATUS[b.status]?.tone ?? ""}`}>{STATUS[b.status]?.label ?? b.status}</span>{b.invoices[0] && <div className="muted small">{b.invoices[0].status === "PAID" ? "paid" : b.invoices[0].dueMethod === "CASH" ? "cash at visit" : b.invoices[0].dueMethod === "INSURANCE" ? "insurance" : "unpaid"}</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
        {!rows.length && <div className="card empty">No booked appointments in the next {days} days. ASAP visits are on the Dispatch board.</div>}
      </div>
    </>
  );
}
