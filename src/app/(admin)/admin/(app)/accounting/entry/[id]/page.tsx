import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { entryDetail } from "@/server/business/accounting";
import { aed, dateTime, day } from "../../../../_lib/format";
import { EntryActions } from "../../EntryEditor";
import { PARTY, partyOptions } from "@/server/business/ledgers";

const SOURCE: Record<string, string> = { manual: "Manual entry", correction: "Correction", "correction-reversal": "Cancellation (correction)", invoice: "Patient invoice", payment: "Patient payment", claim: "Insurance claim", refund: "Refund", sales: "Customer invoice", customer_payment: "Customer payment", receipt: "Purchase delivery", vendor_payment: "Vendor payment", stock: "Stock", expense: "Expense", payroll: "Payroll" };

async function documentLink(source: string | null, sourceId: string | null) {
  if (!sourceId) return null;
  const go = (href: string, label: string) => ({ href, label });
  switch (source) {
    case "sales": return go(`/admin/sales-invoices/${sourceId}`, "Open the customer invoice");
    case "receipt": return go(`/admin/purchase/${sourceId}`, "Open the purchase order");
    case "payroll": return go(`/admin/payroll/${sourceId}`, "Open the payroll");
    case "expense": return go("/admin/expenses", "Open expenses");
    case "invoice": { const i = await db.invoice.findUnique({ where: { id: sourceId }, select: { bookingId: true } }); return i?.bookingId ? go(`/admin/bookings/${i.bookingId}`, "Open the visit") : go("/admin/invoices", "Open invoices"); }
    case "payment": case "refund": return go("/admin/invoices", "Open invoices");
    case "claim": return go("/admin/finance", "Open claims");
    case "customer_payment": { const p = await db.customerPayment.findUnique({ where: { id: sourceId }, select: { invoiceId: true } }); return p ? go(`/admin/sales-invoices/${p.invoiceId}`, "Open the customer invoice") : null; }
    case "vendor_payment": { const p = await db.vendorPayment.findUnique({ where: { id: sourceId }, select: { poId: true } }); return p ? go(`/admin/purchase/${p.poId}`, "Open the purchase order") : null; }
    case "stock": { const b = await db.booking.findUnique({ where: { id: sourceId }, select: { id: true } }); return b ? go(`/admin/bookings/${b.id}`, "Open the visit") : go(`/admin/inventory/${sourceId}`, "Open the item"); }
    default: return null;
  }
}

export default async function Entry({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const d = await entryDetail(id).catch(() => null);
  if (!d) notFound();
  const e = d.entry;
  const accounts = await db.account.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, type: true } });
  const parties = await partyOptions();
  const doc = await documentLink(e.source, e.source === "correction" || e.source === "correction-reversal" ? null : e.sourceId);
  const total = e.lines.reduce((s, l) => s + Number(l.debit), 0);
  const iso = new Date(e.date.getTime() + 4 * 3600000).toISOString().slice(0, 10);
  return (
    <>
      <div className="top">
        <div><div className="muted small"><Link href="/admin/accounting">Accounting</Link> / <Link href="/admin/accounting?tab=journal">Journal</Link> /</div><h1>{e.number}</h1><p>{e.memo} · {day(e.date)} · {SOURCE[e.source ?? ""] ?? e.source} · {aed(total)}</p></div>
        <div className="row"><Link className="btn ghost" href="/admin/accounting/entry/new">New entry</Link></div>
      </div>
      {d.undone && <div className="warn-banner" style={{ marginBottom: 14 }}>This entry has been {d.replacement ? "corrected" : "reversed"} — see <Link href={`/admin/accounting?tab=journal&q=${d.undone.number}`}>{d.undone.number}</Link>{d.replacement && <> and the corrected version <Link href={`/admin/accounting/entry/${d.replacement.id}`}>{d.replacement.number}</Link></>}.</div>}
      {d.correctionOf && <div className="ok-banner" style={{ marginBottom: 14 }}>Corrected version of <Link href={`/admin/accounting/entry/${d.correctionOf.id}`}>{d.correctionOf.number}</Link>.</div>}
      <div className="split">
        <div className="card" style={{ padding: 8 }}>
          <table className="t">
            <thead><tr><th>Account</th><th>Note</th><th>Party</th><th className="num">Debit</th><th className="num">Credit</th></tr></thead>
            <tbody>
              {e.lines.map((l) => <tr key={l.id}><td><Link href={`/admin/accounting/ledger/${l.accountId}`}>{l.account.code} · {l.account.name}</Link></td><td className="small">{l.label ?? ""}</td><td className="small">{l.partyType && l.partyId ? <Link href={`/admin/accounting/party/${PARTY[l.partyType].slug}/${encodeURIComponent(l.partyId)}`}>{l.partner ?? l.partyId} →</Link> : l.partner ?? ""}</td><td className="num">{Number(l.debit) ? Number(l.debit).toFixed(2) : ""}</td><td className="num">{Number(l.credit) ? Number(l.credit).toFixed(2) : ""}</td></tr>)}
              <tr><td colSpan={3}><b>Total</b></td><td className="num"><b>{total.toFixed(2)}</b></td><td className="num"><b>{e.lines.reduce((s, l) => s + Number(l.credit), 0).toFixed(2)}</b></td></tr>
            </tbody>
          </table>
        </div>
        <div className="card">
          <h3>About this entry</h3>
          <dl className="dl">
            <dt>Made by</dt><dd>{e.by?.name ?? "Automatically"}</dd>
            <dt>Recorded</dt><dd>{dateTime(e.createdAt)}</dd>
            <dt>Comes from</dt><dd>{SOURCE[e.source ?? ""] ?? e.source}{doc && <> · <Link href={doc.href}>{doc.label}</Link></>}</dd>
          </dl>
          {d.canCorrect && <p className="muted small">Made automatically. If an account or amount is wrong, correct it here — the original stays on record and is cancelled out. To change the document itself (an invoice, a payment), do it on that page instead.</p>}
          {d.canEdit && <p className="muted small">A manual entry: you can edit it directly (the previous version is kept in the audit log) or reverse it.</p>}
        </div>
      </div>
      <div style={{ marginTop: 18 }}>
        <EntryActions accounts={accounts} parties={parties} entryId={e.id} canEdit={d.canEdit} canCorrect={d.canCorrect} initial={{ date: iso, memo: e.memo, lines: e.lines.map((l) => ({ accountId: l.accountId, debit: Number(l.debit) ? String(Number(l.debit)) : "", credit: Number(l.credit) ? String(Number(l.credit)) : "", label: l.label ?? "", partner: l.partner ?? "", partyType: l.partyType, partyId: l.partyId })) }} />
      </div>
    </>
  );
}
