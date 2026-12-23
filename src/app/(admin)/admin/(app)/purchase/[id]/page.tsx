import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day, dateTime } from "../../../_lib/format";
import { ActionButton } from "../../../_components/biz";
import { lineOptions } from "../../../_lib/biz-server";
import { METHOD, PO_TONE } from "../../../_lib/tones";
import { PoEditor, ReceiveForm } from "../Client";
import { PaymentForm } from "../../sales-invoices/[id]/Client";

export default async function Po({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { vendor: true, createdBy: { select: { name: true } }, lines: { include: { product: true }, orderBy: { sort: "asc" } }, payments: { orderBy: { date: "asc" } }, moves: { orderBy: { at: "asc" } } } });
  if (!po) notFound();
  const draft = po.status === "DRAFT";
  const [vendors, options] = draft ? await Promise.all([db.vendor.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }), lineOptions({ services: false, cost: true })]) : [[], []];
  const date = (d: Date | null) => (d ? new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10) : "");
  const owed = Number(po.billed) - Number(po.paid);
  const open = po.lines.filter((l) => l.received < l.qty);
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/purchase">Purchase</Link> /</div><h1>{po.number} <span className={`tag ${PO_TONE[po.status]}`} style={{ verticalAlign: "middle" }}>{po.status === "PARTIAL" ? "part received" : po.status.toLowerCase()}</span></h1><p>{po.vendor.name} · {aed(po.total.toString())} · by {po.createdBy?.name ?? "—"}{po.billNo ? ` · vendor bill ${po.billNo}` : ""}</p></div>
        <div className="row wrap" style={{ justifyContent: "flex-end" }}>
          <a className="btn ghost" href={`/api/v1/business/pos/${po.id}/pdf`} target="_blank" rel="noreferrer">PDF</a>
          {draft && <ActionButton label="Confirm order" path={`/business/pos/${po.id}/confirm`} className="btn gold" />}
          {["DRAFT", "ORDERED"].includes(po.status) && po.lines.every((l) => l.received === 0) && <ActionButton label="Cancel order" path={`/business/pos/${po.id}/cancel`} className="btn danger" confirmText="Cancel this purchase order?" />}
        </div>
      </div>
      {draft ? (
        <PoEditor vendors={vendors} options={options} init={{ id: po.id, vendorId: po.vendorId, expectedDate: date(po.expectedDate), notes: po.notes ?? "", lines: po.lines.map((l) => ({ productId: l.productId, description: l.description, qty: l.qty, unitPrice: Number(l.unitCost), discountPct: 0, vatRate: Number(l.vatRate) })) }} />
      ) : (
        <div className="split">
          <div className="col" style={{ gap: 18 }}>
            <div className="card">
              <table className="t">
                <thead><tr><th>Item</th><th className="num">Ordered</th><th className="num">Received</th><th className="num">Unit cost</th><th className="num">VAT</th><th className="num">Amount</th></tr></thead>
                <tbody>{po.lines.map((l) => <tr key={l.id}><td>{l.description}{l.product && <div className="muted small">{l.product.sku}</div>}</td><td className="num">{l.qty}</td><td className="num" style={{ color: l.received < l.qty ? "var(--amber)" : "var(--green)" }}>{l.received}</td><td className="num">{Number(l.unitCost).toFixed(2)}</td><td className="num">{Math.round(Number(l.vatRate) * 100)}%</td><td className="num">{Number(l.net).toFixed(2)}</td></tr>)}</tbody>
              </table>
              <div className="totals"><span className="muted">Subtotal</span><span>{aed(po.subtotal.toString())}</span><span className="muted">VAT</span><span>{aed(po.vat.toString())}</span><span className="big">Total</span><span className="big">{aed(po.total.toString())}</span></div>
            </div>
            {open.length > 0 && ["ORDERED", "PARTIAL"].includes(po.status) && (
              <div className="card"><h3>Receive a delivery <small>enter what arrived — part deliveries are fine</small></h3><ReceiveForm id={po.id} lines={open.map((l) => ({ id: l.id, description: l.description, left: l.qty - l.received, trackExpiry: !!l.product?.trackExpiry, stock: !!l.productId }))} /></div>
            )}
            {po.moves.length > 0 && (
              <div className="card"><h3>Received into the store</h3>
                <table className="t"><thead><tr><th>When</th><th>Item</th><th>Batch</th><th>Expiry</th><th className="num">Qty</th></tr></thead>
                  <tbody>{po.moves.map((m) => <tr key={m.id}><td className="small">{dateTime(m.at)}</td><td>{po.lines.find((l) => l.productId === m.productId)?.description}</td><td className="mono small">{m.batchNo || "—"}</td><td className="small">{day(m.expiry)}</td><td className="num">{m.qty}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </div>
          <div className="col" style={{ gap: 18 }}>
            <div className="card">
              <h3>Vendor bill</h3>
              <dl className="dl"><dt>Goods received</dt><dd>{aed(po.billed.toString())}</dd><dt>Paid</dt><dd>{aed(po.paid.toString())}</dd><dt>Owed</dt><dd style={{ color: owed > 0 ? "var(--amber)" : "var(--green)" }}>{aed(owed)}</dd><dt>Terms</dt><dd>{po.vendor.paymentTerms} days</dd></dl>
            </div>
            {owed > 0.001 && <div className="card"><h3>Pay the vendor</h3><PaymentForm id={po.id} balance={owed} path={`/business/pos/${po.id}/pay`} /></div>}
            <div className="card"><h3>Payments</h3>
              {po.payments.map((p) => <div key={p.id} className="row between" style={{ padding: "6px 0", borderBottom: "1px solid var(--line)" }}><span>{day(p.date)} · {METHOD[p.method]}{p.reference ? ` · ${p.reference}` : ""}</span><b className="mono">{aed(p.amount.toString())}</b></div>)}
              {!po.payments.length && <div className="muted">None yet.</div>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
