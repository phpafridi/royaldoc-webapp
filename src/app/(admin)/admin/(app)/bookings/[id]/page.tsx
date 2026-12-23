import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { audit } from "@/server/audit";
import { bookingDetail } from "@/server/services/bookings";
import { doseSchedule } from "@/server/services/prescriptions";
import { LiveBadge, LiveRefresh } from "../../../_components/Live";
import { DispatchMap } from "../../dispatch/DispatchMap";
import { AssignButton } from "../../dispatch/AssignButton";
import { MarkPaid } from "../../invoices/MarkPaid";
import { RefundButton } from "../../finance/Actions";
import { money } from "@/server/services/billing";
import { visitLink } from "@/server/business/leadBooking";
import { AppAccess, FixLocation, VisitLink } from "./Tools";
import { age, aed, dateTime, FLAG, food, ref, STATUS, time, WEEKDAYS, duration } from "../../../_lib/format";

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireStaff(["ADMIN", "DISPATCHER", "FINANCE"]);
  const { id } = await params;
  const exists = await db.booking.findUnique({ where: { id }, select: { id: true } });
  if (!exists) notFound();
  const b = await bookingDetail(id);
  await audit(user.id, "view", "Booking", id);
  const logs = await db.auditLog.findMany({ where: { OR: [{ entityId: id }, { entityId: { in: [...b.labOrders.map((o) => o.id), ...b.invoices.map((i) => i.id), ...b.prescriptions.map((p) => p.id)] } }] }, include: { actor: true }, orderBy: { createdAt: "desc" }, take: 30 });
  const v = b.visitNote;
  const st = STATUS[b.status];
  const supplyMoves = await db.stockMove.findMany({ where: { bookingId: id, reason: "USE", returnedBy: null }, include: { product: true, from: true }, orderBy: { at: "asc" } });
  const tracking = ["ASSIGNED", "ACCEPTED", "EN_ROUTE"].includes(b.status) && b.clinician;
  const owner = await db.user.findUniqueOrThrow({ where: { id: b.bookedById }, select: { username: true, passwordHash: true, phone: true, lastLoginAt: true } });
  const hasApp = !!owner.passwordHash;
  const link = await visitLink(id);
  const quality = (b.address as { locationQuality?: string | null }).locationQuality ?? "pin";
  const approx = quality === "area" || quality === "emirate";
  const CH: Record<string, string> = { app: "📱 App", phone: "☎ Phone call", whatsapp: "💬 WhatsApp", website: "🌐 Website", "walk-in": "🚶 Walk-in", email: "✉ Email" };
  const channel = (b as { channel?: string | null }).channel ?? "app";

  return (
    <>
      <div className="top">
        <div>
          <div className="row"><Link href="/admin/bookings" className="muted">Bookings</Link><span className="muted">/</span></div>
          <h1 className="row">{b.code} <span className={`tag ${st.tone}`} style={{ fontSize: 14 }}>{st.label}</span></h1>
          <p><span className="tag gray">{CH[channel] ?? channel}</span> {b.service.name} · created {dateTime(b.createdAt)}{b.scheduledFor ? ` · scheduled ${dateTime(b.scheduledFor)}` : " · ASAP"}</p>
        </div>
        <LiveBadge />
      </div>
      <LiveRefresh bookingId={id} events={["booking:updated", "booking:event", "invoice:updated", "lab:updated", "prescription:issued"]} />

      <div className="split">
        <div className="col" style={{ gap: 18 }}>
          <div className="card" style={{ padding: 10 }}>
            <div className="row between" style={{ padding: "4px 8px 10px" }}>
              <b>{tracking ? `Live tracking · ${b.clinician!.user.name}` : "Visit location"}</b>
              {tracking ? <span className="tag amber">ETA {duration(b.etaMinutes)}</span> : (
                <a className="btn sm ghost" href={`https://www.google.com/maps/search/?api=1&query=${b.address.lat},${b.address.lng}`} target="_blank" rel="noreferrer">Open in Google Maps</a>
              )}
            </div>
            <DispatchMap
              small
              clinicians={b.clinician ? [{ id: b.clinician.userId, name: b.clinician.user.name, lat: b.lastLocation?.lat ?? b.clinician.lat, lng: b.lastLocation?.lng ?? b.clinician.lng, onDuty: true }] : []}
              bookings={[{ id: b.id, code: b.code, lat: b.address.lat, lng: b.address.lng, label: `${b.address.label} · ${b.address.area}` }]}
            />
            {approx && <div className="warn-banner" style={{ margin: "8px 8px 0" }}>Approximate location — the address was placed at the centre of {quality === "area" ? `${b.address.area}` : b.address.emirate}. Confirm the exact spot with the patient (ask them to share their location on WhatsApp) and set it here.</div>}
            {quality === "street" && <div className="muted small" style={{ margin: "8px 8px 0" }}>Found on the map from the typed address — check it if the building looks wrong.</div>}
            <div style={{ padding: "10px 8px 2px" }}>
              <div className="row between" style={{ gap: 8 }}><span /><FixLocation addressId={b.addressId} lat={b.address.lat} lng={b.address.lng} approximate={approx} /></div>
              <b>{b.address.label}</b> · {b.address.line1}, {b.address.area}, {b.address.emirate}
              {b.address.notes && <div className="small" style={{ marginTop: 4 }}><b>Directions:</b> {b.address.notes}</div>}
              <div className="muted small mono" style={{ marginTop: 4 }}>{b.address.lat.toFixed(6)}, {b.address.lng.toFixed(6)}</div>
            </div>
          </div>

          <div className="card">
            <h3>Visit notes <small>synced from the clinician app</small></h3>
            {!v ? <div className="muted">Nothing recorded yet.</div> : (
              <>
                <div className="vitals">
                  <div><span>Blood pressure</span><b>{v.bpSystolic ? `${v.bpSystolic}/${v.bpDiastolic}` : "—"}</b></div>
                  <div><span>Temperature</span><b style={{ color: v.tempC && Number(v.tempC) >= 38 ? "var(--amber)" : undefined }}>{v.tempC ? `${Number(v.tempC)}°C` : "—"}</b></div>
                  <div><span>SpO₂</span><b>{v.spo2 ? `${v.spo2}%` : "—"}</b></div>
                  <div><span>Pulse</span><b>{v.pulse ?? "—"}</b></div>
                </div>
                <dl className="dl" style={{ marginTop: 14 }}>
                  {v.complaint && (<><dt>Complaint</dt><dd>{v.complaint}</dd></>)}
                  {v.examination && (<><dt>Examination</dt><dd>{v.examination}</dd></>)}
                  <dt>Diagnosis</dt><dd>{v.diagnosis ?? "—"}{v.icd10 ? <span className="muted"> · {v.icd10}</span> : null}</dd>
                  {v.plan && (<><dt>Plan</dt><dd>{v.plan}</dd></>)}
                </dl>
              </>
            )}
          </div>

          <div className="card">
            <h3>Prescriptions <small>dose · times · duration</small></h3>
            {!b.prescriptions.length && <div className="muted">No prescription yet.</div>}
            {b.prescriptions.map((rx) => (
              <div key={rx.id} style={{ marginBottom: 12 }}>
                <div className="row between"><b>{rx.code}</b><span className="muted small">{rx.prescriber.name} · {dateTime(rx.issuedAt)}</span></div>
                <table className="t" style={{ marginTop: 6 }}>
                  <thead><tr><th>Medicine</th><th>Dose</th><th>When</th><th>Duration</th><th className="num">Doses</th></tr></thead>
                  <tbody>
                    {rx.items.map((i) => (
                      <tr key={i.id}>
                        <td><b>{i.drugName}</b> {i.strength}<div className="muted small">{i.form} · {i.route}{i.dispensedQty ? <> · <span className="tag green" style={{ fontSize: 11 }}>given from stock · {i.dispensedQty}</span></> : null}</div></td>
                        <td>{i.dose}<div className="muted small">{i.frequencyLabel}{i.withFood && food[i.withFood] ? ` · ${food[i.withFood]}` : ""}</div></td>
                        <td>{i.asNeeded ? <span className="muted">As needed{i.intervalHours ? ` · every ${i.intervalHours} h` : ""}</span> : <span className="times">{i.times.map((t) => <span key={t} className="tag gold">{t}</span>)}{i.weekdays.length ? <span className="muted small">{i.weekdays.map((d) => WEEKDAYS[d]).join(", ")}</span> : null}</span>}</td>
                        <td>{i.durationDays} days<div className="muted small">from {new Date(i.startDate).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</div></td>
                        <td className="num">{i.asNeeded ? "—" : doseSchedule(i).length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Lab tests <small>billed separately</small></h3>
            {!b.labOrders.length && <div className="muted">No lab tests ordered.</div>}
            {b.labOrders.map((o) => (
              <div key={o.id} style={{ marginBottom: 14 }}>
                <div className="row between">
                  <div className="row"><b>{o.code}</b><span className="tag">{o.status.toLowerCase().replace("_", " ")}</span>{o.reportNo && <span className="muted small">Report {o.reportNo}</span>}</div>
                  <Link className="btn sm ghost" href={`/admin/labs/${o.id}`}>{["COLLECTED", "IN_LAB"].includes(o.status) ? "Enter results" : "Open"}</Link>
                </div>
                <table className="t" style={{ marginTop: 6 }}>
                  <thead><tr><th>Test</th><th>Result</th><th>Reference</th><th>Flag</th><th className="num">Price</th></tr></thead>
                  <tbody>
                    {o.items.map((it) =>
                      it.results.length === 0 ? (
                        <tr key={it.id}><td><b>{it.test.code}</b> · {it.test.name}</td><td className="muted" colSpan={3}>Awaiting result · {it.test.sampleType}</td><td className="num">{aed(it.priceAed.toString())}</td></tr>
                      ) : (
                        it.results.map((r, k) => (
                          <tr key={r.id}>
                            <td>{k === 0 ? <b>{it.test.code}</b> : null} <span className={k ? "" : "muted"}>{r.name}</span></td>
                            <td><b className="mono">{r.valueNum != null ? Number(r.valueNum) : r.valueText}</b> <span className="muted small">{r.unit}</span></td>
                            <td className="small">{ref({ refLow: r.refLow, refHigh: r.refHigh, refText: r.refText, unit: r.unit })}</td>
                            <td><span className={`tag ${FLAG[r.flag].tone}`}>{FLAG[r.flag].label}</span></td>
                            <td className="num">{k === 0 ? aed(it.priceAed.toString()) : ""}</td>
                          </tr>
                        ))
                      ),
                    )}
                  </tbody>
                </table>
                {o.reviewNote && <div className="req" style={{ marginTop: 8, background: "var(--gold-soft)", borderColor: "var(--gold)" }}><b>Doctor&apos;s review · {o.reviewedBy?.name}</b><div>{o.reviewNote}</div></div>}
              </div>
            ))}
          </div>

          <div className="card">
            <h3>Supplies used <small>from the clinician&apos;s bag or the store · cost booked</small></h3>
            {!supplyMoves.length && <div className="muted">None recorded.</div>}
            {supplyMoves.length > 0 && (
              <table className="t">
                <thead><tr><th>Item</th><th>Batch · expiry</th><th>From</th><th className="num">Qty</th><th className="num">Cost</th></tr></thead>
                <tbody>{supplyMoves.map((m) => <tr key={m.id}><td>{m.product.name}</td><td className="small mono">{m.batchNo || "—"} · {m.expiry ? m.expiry.toISOString().slice(0, 10) : "—"}</td><td className="small">{m.from?.name}</td><td className="num">{m.qty} {m.product.unit}</td><td className="num">{aed(m.qty * Number(m.unitCost))}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        </div>

        <div className="col" style={{ gap: 18 }}>
          <div className="card">
            <h3>Patient</h3>
            <dl className="dl">
              <dt>Name</dt><dd>{b.patient.name}</dd>
              <dt>Age · sex</dt><dd>{age(b.patient.dob) ?? "—"} · {b.patient.gender ?? "—"}</dd>
              <dt>Relation</dt><dd>{b.patient.relation} of {b.bookedBy.name}</dd>
              <dt>Booked by</dt><dd>{b.bookedBy.name} · {b.bookedBy.phone}</dd>
              <dt>App</dt><dd>{hasApp ? <>Uses the app{owner.username ? <> · <span className="mono">@{owner.username}</span></> : null}{owner.lastLoginAt ? "" : <span className="muted small"> · not signed in yet</span>}</> : <span className="muted">No app — follows the visit by link</span>} <AppAccess userId={b.bookedById} has={hasApp} phone={owner.phone} /></dd>
              <dt>Visit link</dt><dd><VisitLink url={link} phone={owner.phone} message={`Royal Doctor · ${b.service.name} · ${b.code}${b.scheduledFor ? ` · ${dateTime(b.scheduledFor)}` : ""}. Follow your visit here:`} /></dd>
              <dt>Address</dt><dd>{b.address.label} · {b.address.line1}, {b.address.area}</dd>
              {b.patient.emergencyName && (<><dt>Emergency</dt><dd>{b.patient.emergencyName} · {b.patient.emergencyPhone ?? "—"}</dd></>)}
              {b.patient.insurer && (<><dt>Insurance</dt><dd>{b.patient.insurer} · {b.patient.insuranceNo ?? "—"}</dd></>)}
              {b.patient.conditions && (<><dt>Conditions</dt><dd>{b.patient.conditions}</dd></>)}
              {b.patient.allergies && (<><dt>Allergies</dt><dd style={{ color: "var(--red)" }}>{b.patient.allergies}</dd></>)}
              {b.symptoms && (<><dt>Symptoms</dt><dd>{b.symptoms}</dd></>)}
              <dt>Clinician</dt><dd>{b.clinician ? `${b.clinician.user.name} · ${b.clinician.licenseNo}` : <AssignButton bookingId={b.id} />}</dd>
            </dl>
          </div>

          <div className="card">
            <h3>Bills <small>visit and lab are separate</small></h3>
            <div className="col">
              {b.invoices.map((inv) => (
                <div key={inv.id} className="req" style={{ background: inv.status === "PAID" ? "var(--green-soft)" : inv.status === "VOID" ? "var(--soft)" : "var(--amber-soft)", borderColor: "transparent" }}>
                  <div className="row between"><b>{inv.kind === "LAB" ? "Lab bill" : "Visit bill"} · {inv.number}</b><span className={`tag ${inv.status === "PAID" ? "green" : inv.status === "VOID" ? "gray" : "amber"}`}>{inv.status === "PAID" ? `Paid · ${inv.payments.find((p) => p.status === "SUCCEEDED")?.method.replace("_", " ").toLowerCase() ?? ""}` : inv.status.toLowerCase()}</span></div>
                  <div className="small" style={{ marginTop: 6 }}>{inv.items.map((i) => `${inv.kind === "LAB" ? i.code : i.description} ${aed(i.total.toString())}`).join(" + ")}</div>
                  {inv.claims.map((c) => <div key={c.id} className="small muted">Claim · {c.insurer} · {c.status.toLowerCase()}{c.approvedAmount ? ` · covers ${aed(c.approvedAmount.toString())}` : ""}</div>)}
                  {inv.refunds.map((r) => <div key={r.id} className="small" style={{ color: "var(--red)" }}>Refund {aed(r.amount.toString())} · {r.status.toLowerCase()}</div>)}
                  <div className="row between" style={{ marginTop: 6 }}>
                    <b className="h" style={{ fontSize: 18 }}>{aed(inv.total.toString())}{money(inv).balance > 0 && money(inv).balance !== Number(inv.total) && inv.status !== "VOID" ? <span className="small" style={{ color: "var(--amber)" }}> · due {aed(money(inv).balance)}</span> : null}</b>
                    <span className="row" style={{ gap: 6 }}>
                      <a className="btn sm ghost" href={`/api/v1/invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
                      {money(inv).refundable > 0 && <RefundButton invoiceId={inv.id} max={money(inv).refundable} />}
                    </span>
                  </div>
                  {inv.status === "ISSUED" && !inv.claims.some((c) => c.status === "SUBMITTED") && <div style={{ marginTop: 6 }}><MarkPaid invoiceId={inv.id} /></div>}
                </div>
              ))}
              {!b.invoices.length && <div className="muted">Price on request — no bill yet.</div>}
            </div>
          </div>

          {b.rating && (
            <div className="card"><h3>Rating</h3><div className="h" style={{ fontSize: 24, color: "var(--gold)" }}>{"★".repeat(b.rating.stars)}<span style={{ color: "var(--line)" }}>{"★".repeat(5 - b.rating.stars)}</span></div>{b.rating.comment && <p style={{ margin: "6px 0 0" }}>“{b.rating.comment}”</p>}</div>
          )}

          <div className="card">
            <h3>Timeline <small>live</small></h3>
            <div className="tl">
              {b.events.map((e) => (
                <div className="ev" key={e.id}><div>{e.message}</div><div className="when">{time(e.createdAt)}{e.actor ? ` · ${e.actor.name}` : ""}</div></div>
              ))}
            </div>
          </div>

          <div className="card">
            <h3>Audit trail <small>views and changes</small></h3>
            <table className="t">
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}><td className="small">{dateTime(l.createdAt)}</td><td className="small">{l.actor?.name ?? "system"}</td><td><span className="tag gray">{l.action}</span> <span className="muted small">{l.entity}</span></td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}
