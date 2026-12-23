import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day, dateTime } from "../../../_lib/format";
import { DocEditor } from "../../../_components/DocEditor";
import { ActionButton } from "../../../_components/biz";
import { lineOptions } from "../../../_lib/biz-server";
import { METHOD, SI_TONE } from "../../../_lib/tones";
import { PaymentForm, VoidForm } from "./Client";

export default async function SalesInvoice({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const inv = await db.salesInvoice.findUnique({ where: { id }, include: { customer: true, quotation: true, createdBy: { select: { name: true } }, lines: { orderBy: { sort: "asc" } }, payments: { include: { by: { select: { name: true } } }, orderBy: { date: "asc" } } } });
  if (!inv) notFound();
  const draft = inv.status === "DRAFT";
  const [customers, options] = draft ? await Promise.all([db.customer.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }), lineOptions()]) : [[], []];
  const date = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);
  const balance = Number(inv.total) - Number(inv.paid);
  const entries = await db.journalEntry.findMany({ where: { OR: [{ sourceId: inv.id }, { sourceId: { in: inv.payments.map((p) => p.id) } }] }, orderBy: { createdAt: "asc" } });
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/sales-invoices">Customer invoices</Link> /</div><h1>{inv.number} <span className={`tag ${SI_TONE[inv.status]}`} style={{ verticalAlign: "middle" }}>{inv.status === "OPEN" ? "unpaid" : inv.status === "VOID" ? "cancelled" : inv.status.toLowerCase()}</span></h1><p>{inv.customer.name} · issued {day(inv.issueDate)} · due {day(inv.dueDate)}{inv.quotation && <> · from <Link href={`/admin/quotations/${inv.quotation.id}`}>{inv.quotation.number}</Link></>}</p></div>
        <div className="row wrap" style={{ justifyContent: "flex-end" }}>
          <a className="btn ghost" href={`/api/v1/business/sales-invoices/${inv.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
          {draft && <ActionButton label="Issue invoice" path={`/business/sales-invoices/${inv.id}/issue`} className="btn gold" confirmText="Issue this invoice? Its number becomes final, it goes into the books, and stock items leave the store." />}
        </div>
      </div>
      {draft ? (
        <DocEditor kind="invoice" customers={customers} options={options} init={{ id: inv.id, customerId: inv.customerId, date1: date(inv.issueDate), date2: date(inv.dueDate), notes: inv.notes ?? "", lines: inv.lines.map((l) => ({ productId: l.productId, serviceSlug: l.serviceSlug, description: l.description, qty: Number(l.qty), unitPrice: Number(l.unitPrice), discountPct: Number(l.discountPct), vatRate: Number(l.vatRate) })) }} />
      ) : (
        <div className="split">
          <div className="card">
            <table className="t">
              <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Disc.</th><th className="num">VAT</th><th className="num">Amount</th></tr></thead>
              <tbody>{inv.lines.map((l) => <tr key={l.id}><td>{l.description}</td><td className="num">{Number(l.qty)}</td><td className="num">{Number(l.unitPrice).toFixed(2)}</td><td className="num">{Number(l.discountPct) ? `${Number(l.discountPct)}%` : ""}</td><td className="num">{Math.round(Number(l.vatRate) * 100)}%</td><td className="num">{Number(l.net).toFixed(2)}</td></tr>)}</tbody>
            </table>
            <div className="totals">
              <span className="muted">Subtotal</span><span>{aed(inv.subtotal.toString())}</span><span className="muted">VAT</span><span>{aed(inv.vat.toString())}</span><span className="big">Total</span><span className="big">{aed(inv.total.toString())}</span>
              {inv.status !== "VOID" && <><span className="muted">Paid</span><span>{aed(inv.paid.toString())}</span><span className="strong">Balance due</span><span className="strong" style={{ color: balance > 0 ? "var(--amber)" : "var(--green)" }}>{aed(balance)}</span></>}
            </div>
            {inv.notes && <p className="muted" style={{ whiteSpace: "pre-wrap" }}>{inv.notes}</p>}
          </div>
          <div className="col" style={{ gap: 18 }}>
            {inv.status === "OPEN" && <div className="card"><h3>Record a payment</h3><PaymentForm id={inv.id} balance={balance} /></div>}
            <div className="card">
              <h3>Payments</h3>
              {inv.payments.map((p) => <div key={p.id} className="row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}><span>{day(p.date)} · {METHOD[p.method]}{p.reference ? ` · ${p.reference}` : ""}<div className="muted small">by {p.by?.name ?? "—"}</div></span><b className="mono">{aed(p.amount.toString())}</b></div>)}
              {!inv.payments.length && <div className="muted">No payments yet.</div>}
            </div>
            <div className="card">
              <h3>In the books</h3>
              {entries.map((e) => <div key={e.id} className="small" style={{ padding: "4px 0" }}><Link href={`/admin/accounting?tab=journal&q=${e.number}`}><b>{e.number}</b></Link> · {e.memo} <span className="muted">{dateTime(e.createdAt)}</span></div>)}
            </div>
            {inv.status === "OPEN" && Number(inv.paid) === 0 && <VoidForm id={inv.id} />}
          </div>
        </div>
      )}
    </>
  );
}
