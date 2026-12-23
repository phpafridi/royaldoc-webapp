import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveBadge, LiveRefresh } from "../../_components/Live";
import { ClaimPaid, DecideClaim, RefundDecision } from "./Actions";
import { aed, dateTime } from "../../_lib/format";

const CLAIM_TONE: Record<string, string> = { SUBMITTED: "gold", APPROVED: "green", PARTIAL: "amber", REJECTED: "red", PAID: "gray" };

export default async function Finance() {
  await requireStaff(["ADMIN", "FINANCE"]);
  const [claims, refunds] = await Promise.all([
    db.insuranceClaim.findMany({ include: { invoice: { include: { patient: true, booking: true } }, decidedBy: true }, orderBy: { submittedAt: "desc" }, take: 100 }),
    db.refund.findMany({ include: { invoice: { include: { patient: true, booking: true } }, createdBy: true }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  const receivable = claims.filter((c) => ["APPROVED", "PARTIAL"].includes(c.status)).reduce((s, c) => s + Number(c.approvedAmount ?? 0), 0);
  return (
    <>
      <div className="top"><div><h1>Claims &amp; refunds</h1><p>Insurance decisions, insurer payments and refunds to patients</p></div><LiveBadge /></div>
      <LiveRefresh events={["invoice:updated"]} />
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Claims to decide</div><div className="v">{claims.filter((c) => c.status === "SUBMITTED").length}</div></div>
        <div className="card kpi"><div className="l">Due from insurers</div><div className="v">{aed(receivable)}</div></div>
        <div className="card kpi"><div className="l">Refunds to send</div><div className="v">{refunds.filter((r) => r.status === "PENDING").length}</div></div>
        <div className="card kpi"><div className="l">Refunded (all time)</div><div className="v">{aed(refunds.filter((r) => r.status === "COMPLETED").reduce((s, r) => s + Number(r.amount), 0))}</div></div>
      </div>

      <div className="card" style={{ padding: 8 }}>
        <h3 style={{ padding: "8px 10px 0" }}>Insurance claims</h3>
        <table className="t">
          <thead><tr><th>Invoice</th><th>Patient</th><th>Insurer · member</th><th>Sent</th><th className="num">Claimed</th><th className="num">Approved</th><th>Status</th><th /></tr></thead>
          <tbody>
            {claims.map((c) => (
              <tr key={c.id}>
                <td><b>{c.invoice.number}</b><div className="muted small">{c.invoice.booking ? <Link href={`/admin/bookings/${c.invoice.booking.id}`}>{c.invoice.booking.code}</Link> : ""}</div></td>
                <td>{c.invoice.patient.name}</td>
                <td>{c.insurer}<div className="muted small mono">{c.memberNo}</div></td>
                <td className="small">{dateTime(c.submittedAt)}</td>
                <td className="num">{aed(c.claimedAmount.toString())}</td>
                <td className="num">{c.approvedAmount ? aed(c.approvedAmount.toString()) : "—"}</td>
                <td><span className={`tag ${CLAIM_TONE[c.status]}`}>{c.status.toLowerCase()}</span>{c.decidedBy && <div className="muted small">{c.decidedBy.name}{c.reference ? ` · ${c.reference}` : ""}</div>}{c.note && <div className="muted small">{c.note}</div>}</td>
                <td><div className="col" style={{ gap: 6, alignItems: "flex-start" }}>
                  <a className="btn sm ghost" href={`/api/v1/claims/${c.id}/pdf`} target="_blank" rel="noreferrer">Claim PDF</a>
                  {c.status === "SUBMITTED" ? <DecideClaim id={c.id} claimed={Number(c.claimedAmount)} /> : ["APPROVED", "PARTIAL"].includes(c.status) ? <ClaimPaid id={c.id} /> : null}
                </div></td>
              </tr>
            ))}
            {!claims.length && <tr><td colSpan={8} className="empty">No claims yet.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ padding: 8, marginTop: 18 }}>
        <h3 style={{ padding: "8px 10px 0" }}>Refunds</h3>
        <table className="t">
          <thead><tr><th>Invoice</th><th>Patient</th><th>Reason</th><th>Opened</th><th className="num">Amount</th><th>Status</th><th /></tr></thead>
          <tbody>
            {refunds.map((r) => (
              <tr key={r.id}>
                <td><b>{r.invoice.number}</b><div className="muted small">{r.invoice.booking?.code}</div></td>
                <td>{r.invoice.patient.name}</td>
                <td className="small">{r.reason}<div className="muted">{r.createdBy?.name}</div></td>
                <td className="small">{dateTime(r.createdAt)}</td>
                <td className="num strong">{aed(r.amount.toString())}</td>
                <td><span className={`tag ${r.status === "COMPLETED" ? "green" : r.status === "PENDING" ? "amber" : "gray"}`}>{r.status.toLowerCase()}</span>{r.completedAt && <div className="muted small">{dateTime(r.completedAt)}</div>}</td>
                <td>{r.status === "PENDING" && <RefundDecision id={r.id} />}</td>
              </tr>
            ))}
            {!refunds.length && <tr><td colSpan={7} className="empty">No refunds.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
