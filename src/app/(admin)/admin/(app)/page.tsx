import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { dashboardKpis } from "@/server/services/kpis";
import { LiveBadge } from "../_components/Live";
import { aed, STATUS, time, duration } from "../_lib/format";

export default async function Dashboard() {
  await requireStaff();
  const [k, active, feed] = await Promise.all([
    dashboardKpis(),
    db.booking.findMany({
      where: { status: { in: ["REQUESTED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } },
      include: { service: true, patient: true, address: true, clinician: { include: { user: true } } },
      orderBy: { createdAt: "asc" },
      take: 12,
    }),
    db.bookingEvent.findMany({ orderBy: { createdAt: "desc" }, take: 14, include: { booking: { select: { id: true, code: true } } } }),
  ]);
  const maxDay = Math.max(1, ...k.last7Days.map((d) => d.count));
  const maxMix = Math.max(1, ...k.serviceMix.map((s) => s.count));

  return (
    <>
      <div className="top">
        <div>
          <h1>Dashboard</h1>
          <p>Today across Dubai · updates live</p>
        </div>
        <LiveBadge />
      </div>

      <div className="grid g4">
        <div className="card kpi gold">
          <div className="l">Revenue today</div>
          <div className="v">{aed(k.revenueToday.total)}</div>
          <div className="s">Visits {aed(k.revenueToday.visit)} · Lab {aed(k.revenueToday.lab)}</div>
        </div>
        <div className="card kpi">
          <div className="l">Bookings today</div>
          <div className="v">{k.bookingsToday}</div>
          <div className="s">{k.awaitingDispatch} waiting for dispatch</div>
        </div>
        <div className="card kpi">
          <div className="l">Active visits</div>
          <div className="v">{k.activeVisits}</div>
          <div className="s">{k.cliniciansOnDuty} clinicians on duty</div>
        </div>
        <div className="card kpi">
          <div className="l">Average rating</div>
          <div className="v">{k.rating.count ? `${k.rating.avg}★` : "—"}</div>
          <div className="s">{k.rating.count} ratings · arrival {k.avgArrivalMin ?? "—"} min avg today</div>
        </div>
      </div>

      <div className="grid g3" style={{ marginTop: 18 }}>
        <div className="card kpi">
          <div className="l">Unpaid invoices</div>
          <div className="v">{k.unpaid.count}</div>
          <div className="s">{aed(k.unpaid.total)} outstanding</div>
        </div>
        <div className="card kpi">
          <div className="l">Lab results pending</div>
          <div className="v">{k.labsPending}</div>
          <div className="s">Samples collected, not yet released</div>
        </div>
        <div className="card">
          <h3>Last 7 days <small>bookings</small></h3>
          <div className="row" style={{ alignItems: "flex-end", height: 70, gap: 8 }}>
            {k.last7Days.map((d) => (
              <div key={d.day} title={`${d.day}: ${d.count}`} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                <div style={{ width: "100%", height: Math.max(4, (d.count / maxDay) * 52), background: "var(--navy)", borderRadius: 6 }} />
                <span className="muted" style={{ fontSize: 11 }}>{new Date(d.day).toLocaleDateString("en-GB", { weekday: "short" })}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="split" style={{ marginTop: 18 }}>
        <div className="card">
          <h3>Live visits <Link href="/admin/dispatch" className="btn sm ghost">Open dispatch</Link></h3>
          {active.length === 0 ? (
            <div className="empty">No active visits right now.</div>
          ) : (
            <table className="t">
              <thead><tr><th>Booking</th><th>Patient</th><th>Service</th><th>Clinician</th><th>Status</th><th className="num">ETA</th></tr></thead>
              <tbody>
                {active.map((b) => (
                  <tr key={b.id}>
                    <td><Link href={`/admin/bookings/${b.id}`} className="strong">{b.code}</Link><div className="muted small">{time(b.createdAt)} · {b.address.area}</div></td>
                    <td>{b.patient.name}</td>
                    <td>{b.service.name}</td>
                    <td>{b.clinician?.user.name ?? <span className="muted">—</span>}</td>
                    <td><span className={`tag ${STATUS[b.status].tone}`}>{STATUS[b.status].label}</span></td>
                    <td className="num">{b.status === "EN_ROUTE" && b.etaMinutes != null ? duration(b.etaMinutes) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <h3 style={{ marginTop: 20 }}>Service mix <small>last 7 days</small></h3>
          <div className="col">
            {k.serviceMix.map((s) => (
              <div key={s.name} className="row">
                <span style={{ width: 170 }} className="small">{s.name}</span>
                <div style={{ flex: 1, background: "var(--bg)", borderRadius: 6, height: 10 }}>
                  <div style={{ width: `${(s.count / maxMix) * 100}%`, height: "100%", background: "var(--gold)", borderRadius: 6 }} />
                </div>
                <b className="mono" style={{ width: 30, textAlign: "right" }}>{s.count}</b>
              </div>
            ))}
            {!k.serviceMix.length && <div className="muted">No bookings yet.</div>}
          </div>
        </div>
        <div className="card">
          <h3>Activity <small>live</small></h3>
          <div className="tl">
            {feed.map((e) => (
              <div className="ev" key={e.id}>
                <div><Link href={`/admin/bookings/${e.booking.id}`} className="strong">{e.booking.code}</Link> · {e.message}</div>
                <div className="when">{time(e.createdAt)}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
