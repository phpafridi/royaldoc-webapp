import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client.ts";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveBadge, LiveRefresh } from "../../_components/Live";
import { MarkPaid } from "./MarkPaid";
import { RefundButton } from "../finance/Actions";
import { money } from "@/server/services/billing";
import { aed, dateTime } from "../../_lib/format";

export default async function Invoices({ searchParams }: { searchParams: Promise<{ kind?: string; status?: string }> }) {
  await requireStaff(["ADMIN", "FINANCE"]);
  const sp = await searchParams;
  const where: Prisma.InvoiceWhereInput = {};
  if (sp.kind === "VISIT" || sp.kind === "LAB") where.kind = sp.kind;
  if (sp.status === "ISSUED" || sp.status === "PAID") where.status = sp.status;
  const [rows, sums] = await Promise.all([
    db.invoice.findMany({ where, include: { patient: true, billedTo: true, booking: true, payments: true, items: true, refunds: true, claims: true }, orderBy: { issuedAt: "desc" }, take: 200 }),
    db.invoice.groupBy({ by: ["kind", "status"], _sum: { total: true }, _count: true }),
  ]);
  const sum = (kind: string, status: string) => Number(sums.find((s) => s.kind === kind && s.status === status)?._sum.total ?? 0);
  const link = (k?: string, s?: string) => `/admin/invoices?${new URLSearchParams({ ...(k ? { kind: k } : {}), ...(s ? { status: s } : {}) })}`;
  return (
    <>
      <div className="top"><div><h1>Invoices</h1><p>Visit and lab bills are always separate</p></div><LiveBadge /></div>
      <LiveRefresh events={["invoice:updated"]} />
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Visit · paid</div><div className="v">{aed(sum("VISIT", "PAID"))}</div></div>
        <div className="card kpi"><div className="l">Lab · paid</div><div className="v">{aed(sum("LAB", "PAID"))}</div></div>
        <div className="card kpi"><div className="l">Visit · outstanding</div><div className="v">{aed(sum("VISIT", "ISSUED"))}</div></div>
        <div className="card kpi"><div className="l">Lab · outstanding</div><div className="v">{aed(sum("LAB", "ISSUED"))}</div></div>
      </div>
      <div className="row" style={{ marginBottom: 14, gap: 12 }}>
        <div className="tabs">
          <Link href={link(undefined, sp.status)} className={!sp.kind ? "on" : ""}>All</Link>
          <Link href={link("VISIT", sp.status)} className={sp.kind === "VISIT" ? "on" : ""}>Visit</Link>
          <Link href={link("LAB", sp.status)} className={sp.kind === "LAB" ? "on" : ""}>Lab</Link>
        </div>
        <div className="tabs">
          <Link href={link(sp.kind)} className={!sp.status ? "on" : ""}>Any status</Link>
          <Link href={link(sp.kind, "ISSUED")} className={sp.status === "ISSUED" ? "on" : ""}>Unpaid</Link>
          <Link href={link(sp.kind, "PAID")} className={sp.status === "PAID" ? "on" : ""}>Paid</Link>
        </div>
      </div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Invoice</th><th>Type</th><th>Issued</th><th>Patient · billed to</th><th>Items</th><th>Status</th><th className="num">Total</th><th /></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td><b>{i.number}</b><div className="muted small">{i.booking ? <Link href={`/admin/bookings/${i.booking.id}`}>{i.booking.code}</Link> : ""}</div></td>
                <td><span className={`tag ${i.kind === "LAB" ? "gold" : ""}`}>{i.kind === "LAB" ? "Lab tests" : "Visit"}</span></td>
                <td className="small">{dateTime(i.issuedAt)}</td>
                <td>{i.patient.name}<div className="muted small">{i.billedTo.name}</div></td>
                <td className="small">{i.items.map((x) => (i.kind === "LAB" ? x.code : x.description)).join(", ")}</td>
                <td>
                  <span className={`tag ${i.status === "PAID" ? "green" : i.status === "VOID" || i.status === "REFUNDED" ? "gray" : "amber"}`}>{i.status === "PAID" ? `Paid · ${i.payments.find((p) => p.status === "SUCCEEDED")?.method.replace("_", " ").toLowerCase()}` : i.claims.some((c) => c.status === "SUBMITTED") ? "Insurance claim" : i.status.toLowerCase()}</span>
                  {i.status === "ISSUED" && i.dueMethod === "CASH" && <div className="small" style={{ color: "var(--amber)" }}>cash at the visit</div>}
                  {money(i).covered > 0 && <div className="muted small">insurance {aed(money(i).covered)}</div>}
                  {money(i).refunded > 0 && <div className="small" style={{ color: "var(--red)" }}>refunded {aed(money(i).refunded)}</div>}
                </td>
                <td className="num strong">{aed(i.total.toString())}{money(i).balance > 0 && i.status !== "VOID" && money(i).balance !== Number(i.total) ? <div className="small" style={{ color: "var(--amber)" }}>due {aed(money(i).balance)}</div> : null}</td>
                <td className="num"><div className="col" style={{ gap: 6, alignItems: "flex-end" }}>
                  <a className="btn sm ghost" href={`/api/v1/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
                  {i.claims.map((c) => <a key={c.id} className="btn sm ghost" href={`/api/v1/claims/${c.id}/pdf`} target="_blank" rel="noreferrer">Claim PDF</a>)}
                  {i.status === "ISSUED" && !i.claims.some((c) => c.status === "SUBMITTED") && <MarkPaid invoiceId={i.id} />}
                  {money(i).refundable > 0 && <RefundButton invoiceId={i.id} max={money(i).refundable} />}
                </div></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={8} className="empty">No invoices.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
