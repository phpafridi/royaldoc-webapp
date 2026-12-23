import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveBadge, LiveRefresh } from "../../_components/Live";
import { DispatchMap } from "./DispatchMap";
import { AssignButton } from "./AssignButton";
import { aed, STATUS, time, duration } from "../../_lib/format";

export default async function Dispatch() {
  await requireStaff(["ADMIN", "DISPATCHER"]);
  const [requests, active, clinicians] = await Promise.all([
    db.booking.findMany({ where: { status: "REQUESTED" }, include: { service: true, patient: true, address: true, invoices: true }, orderBy: { createdAt: "asc" } }),
    db.booking.findMany({
      where: { status: { in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } },
      include: { service: true, patient: true, address: true, clinician: { include: { user: true } } },
      orderBy: { assignedAt: "asc" },
    }),
    db.clinicianProfile.findMany({
      include: { user: true, bookings: { where: { status: { in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } }, select: { code: true, status: true } } },
      orderBy: [{ onDuty: "desc" }, { user: { name: "asc" } }],
    }),
  ]);

  return (
    <>
      <div className="top">
        <div>
          <h1>Dispatch</h1>
          <p>Assign requests to the nearest available clinician · positions update live</p>
        </div>
        <LiveBadge />
      </div>
      <LiveRefresh events={["booking:new", "booking:updated", "clinician:duty", "job:offer"]} />

      <div className="split">
        <div className="col" style={{ gap: 18, alignSelf: "stretch" }}>
          {/* stays on screen while you scroll the requests, so hovering a clinician always shows the line */}
          <div className="card" style={{ padding: 10, position: "sticky", top: 16, zIndex: 2 }}>
            <DispatchMap
              clinicians={clinicians.map((c) => ({ id: c.userId, name: c.user.name, lat: c.lat, lng: c.lng, onDuty: c.onDuty, busy: c.bookings[0] ? `${c.bookings[0].code} · ${STATUS[c.bookings[0].status].label}` : null }))}
              bookings={[...requests, ...active].map((b) => ({ id: b.id, code: b.code, lat: b.address.lat, lng: b.address.lng, label: `${b.patient.name} · ${b.service.name}` }))}
            />
          </div>
        </div>

        <div className="col" style={{ gap: 18 }}>
          <div className="card">
            <h3>New requests <small>{requests.length}</small></h3>
            <div className="col">
              {requests.length === 0 && <div className="empty">All requests are assigned.</div>}
              {requests.map((b) => {
                const inv = b.invoices.find((i) => i.kind === "VISIT");
                return (
                  <div className="req new" key={b.id}>
                    <div className="row between">
                      <Link href={`/admin/bookings/${b.id}`} className="strong">{b.code}</Link>
                      <span className="muted small">{time(b.createdAt)} · {b.scheduledFor ? `for ${time(b.scheduledFor)}` : "ASAP"}</span>
                    </div>
                    <div style={{ margin: "6px 0" }}>
                      <b>{b.service.name}</b> · {b.patient.name}
                      <div className="muted small">{b.address.label} · {b.address.line1}, {b.address.area}{b.symptoms ? ` · “${b.symptoms}”` : ""}</div>
                      <a className="small" href={`https://www.google.com/maps/search/?api=1&query=${b.address.lat},${b.address.lng}`} target="_blank" rel="noreferrer">Home on map ↗</a>
                      {["area", "emirate"].includes(b.address.locationQuality ?? "") && <span className="tag amber" style={{ marginLeft: 6 }} title="Placed at the area's centre — confirm the exact spot with the patient">≈ approximate location</span>}
                      {b.channel && b.channel !== "app" && <span className="tag gray" style={{ marginLeft: 6 }}>{({ phone: "☎ phone", whatsapp: "💬 WhatsApp", website: "🌐 website", "walk-in": "walk-in", email: "email" } as Record<string, string>)[b.channel] ?? b.channel}</span>}
                    </div>
                    <div className="row between" style={{ flexWrap: "wrap" }}>
                      <span className={`tag ${inv?.status === "PAID" ? "green" : "amber"}`}>{inv ? `${inv.status === "PAID" ? "Paid" : "Unpaid"} · ${aed(inv.total.toString())}` : "Quote needed"}</span>
                      <AssignButton bookingId={b.id} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="card">
            <h3>Clinicians <small>{clinicians.filter((c) => c.onDuty).length} on duty</small></h3>
            <table className="t">
              <tbody>
                {clinicians.map((c) => (
                  <tr key={c.userId}>
                    <td><b>{c.user.name}</b><div className="muted small">{c.type.toLowerCase()} · {c.ratingCount ? `${c.ratingAvg.toFixed(1)}★` : "no ratings"}</div></td>
                    <td className="num">
                      {!c.onDuty ? <span className="tag gray">Off duty</span> : c.bookings[0] ? <span className="tag amber">{c.bookings[0].code}</span> : <span className="tag green">Available</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 18 }}>
        <h3>In progress <small>{active.length} visits</small></h3>
        {active.length === 0 ? <div className="empty">Nothing in progress.</div> : (
          <table className="t">
            <thead><tr><th>Booking</th><th>Patient · area</th><th>Clinician</th><th>Status</th><th className="num">ETA</th></tr></thead>
            <tbody>
              {active.map((b) => (
                <tr key={b.id}>
                  <td><Link className="strong" href={`/admin/bookings/${b.id}`}>{b.code}</Link><div className="muted small">{b.service.name}</div></td>
                  <td>{b.patient.name}<div className="muted small">{b.address.area}</div></td>
                  <td>{b.clinician?.user.name}</td>
                  <td><span className={`tag ${STATUS[b.status].tone}`}>{STATUS[b.status].label}</span></td>
                  <td className="num">{b.status === "EN_ROUTE" ? duration(b.etaMinutes) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
