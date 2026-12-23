import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day, dateTime } from "../../../_lib/format";
import { DocEditor } from "../../../_components/DocEditor";
import { ActionButton } from "../../../_components/biz";
import { lineOptions } from "../../../_lib/biz-server";
import { QT_TONE } from "../../../_lib/tones";

export default async function Quote({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const q = await db.quotation.findUnique({ where: { id }, include: { customer: true, lead: true, invoice: true, createdBy: { select: { name: true } }, lines: { orderBy: { sort: "asc" } } } });
  if (!q) notFound();
  const editable = q.status === "DRAFT" || q.status === "SENT";
  const [customers, options] = editable ? await Promise.all([db.customer.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }), lineOptions()]) : [[], []];
  const date = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/quotations">Quotations</Link> /</div><h1>{q.number} <span className={`tag ${QT_TONE[q.status]}`} style={{ verticalAlign: "middle" }}>{q.status.toLowerCase()}</span></h1><p>{q.customer.name} · {aed(q.total.toString())} · valid until {day(q.validUntil)} · by {q.createdBy?.name ?? "—"}{q.lead && <> · lead <Link href={`/admin/crm/${q.lead.id}`}>{q.lead.title}</Link></>}</p></div>
        <div className="row wrap" style={{ justifyContent: "flex-end" }}>
          <a className="btn ghost" href={`/api/v1/business/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
          {q.status === "DRAFT" && <ActionButton label="Mark as sent" method="PUT" path={`/business/quotes/${q.id}/status`} body={{ status: "SENT" }} className="btn ghost" />}
          {editable && <ActionButton label="Customer accepted" method="PUT" path={`/business/quotes/${q.id}/status`} body={{ status: "ACCEPTED" }} className="btn ghost" />}
          {editable && <ActionButton label="Declined" method="PUT" path={`/business/quotes/${q.id}/status`} body={{ status: "DECLINED" }} className="btn danger" confirmText="Mark this quotation as declined? The lead will be marked lost." />}
          {["DRAFT", "SENT", "ACCEPTED"].includes(q.status) && !q.invoice && <ActionButton label="Create invoice" path={`/business/quotes/${q.id}/invoice`} className="btn gold" goTo="/admin/sales-invoices/" />}
          {q.invoice && <Link className="btn" href={`/admin/sales-invoices/${q.invoice.id}`}>Invoice {q.invoice.number}</Link>}
        </div>
      </div>
      {editable ? (
        <DocEditor kind="quote" customers={customers} options={options} init={{ id: q.id, customerId: q.customerId, leadId: q.leadId, date1: date(q.validUntil), notes: q.notes ?? "", terms: q.terms ?? "", lines: q.lines.map((l) => ({ productId: l.productId, serviceSlug: l.serviceSlug, description: l.description, qty: Number(l.qty), unitPrice: Number(l.unitPrice), discountPct: Number(l.discountPct), vatRate: Number(l.vatRate) })) }} />
      ) : (
        <div className="card">
          <table className="t">
            <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Disc.</th><th className="num">VAT</th><th className="num">Amount</th></tr></thead>
            <tbody>{q.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num">{Number(l.qty)}</td><td className="num">{Number(l.unitPrice).toFixed(2)}</td><td className="num">{Number(l.discountPct) ? `${Number(l.discountPct)}%` : ""}</td><td className="num">{Math.round(Number(l.vatRate) * 100)}%</td><td className="num">{Number(l.net).toFixed(2)}</td></tr>)}</tbody>
          </table>
          <div className="totals"><span className="muted">Subtotal</span><span>{aed(q.subtotal.toString())}</span><span className="muted">VAT</span><span>{aed(q.vat.toString())}</span><span className="big">Total</span><span className="big">{aed(q.total.toString())}</span></div>
          {q.decidedAt && <p className="muted small">Decided {dateTime(q.decidedAt)}</p>}
        </div>
      )}
      {editable && <div className="row" style={{ marginTop: 14 }}><ActionButton label="Cancel quotation" method="PUT" path={`/business/quotes/${q.id}/status`} body={{ status: "CANCELLED" }} className="btn sm danger" confirmText="Cancel this quotation?" /></div>}
    </>
  );
}
