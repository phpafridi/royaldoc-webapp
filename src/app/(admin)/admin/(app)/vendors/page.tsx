import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day } from "../../_lib/format";
import { VendorForm } from "../purchase/Client";

export default async function Vendors({ searchParams }: { searchParams: Promise<{ q?: string; all?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const vendors = await db.vendor.findMany({
    where: { ...(sp.all ? {} : { active: true }), ...(sp.q ? { OR: [{ name: { contains: sp.q, mode: "insensitive" } }, { contactName: { contains: sp.q, mode: "insensitive" } }, { phone: { contains: sp.q } }, { email: { contains: sp.q, mode: "insensitive" } }] } : {}) },
    include: { orders: { where: { status: { not: "CANCELLED" } }, select: { id: true, number: true, status: true, total: true, billed: true, paid: true, orderDate: true }, orderBy: { orderDate: "desc" } } },
    orderBy: [{ active: "desc" }, { name: "asc" }],
  });
  const owed = (v: (typeof vendors)[number]) => v.orders.reduce((s, o) => s + Number(o.billed) - Number(o.paid), 0);
  const yearStart = new Date(`${new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 4)}-01-01T00:00:00+04:00`);
  return (
    <>
      <div className="top"><div><h1>Vendors</h1><p>Your suppliers — pharmacies, medical distributors, service providers — with what you owe each of them</p></div><div className="row"><Link className="btn ghost" href="/admin/accounting?tab=ledgers&of=vendor">Supplier ledgers</Link><Link className="btn ghost" href="/admin/purchase">Purchase orders</Link><Link className="btn gold" href="/admin/purchase/new">New purchase order</Link></div></div>
      <div className="grid g3" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Active vendors</div><div className="v">{vendors.filter((v) => v.active).length}</div></div>
        <div className="card kpi gold"><div className="l">You owe vendors</div><div className="v">{aed(vendors.reduce((s, v) => s + owed(v), 0))}</div><div className="s">for goods received</div></div>
        <div className="card kpi"><div className="l">Bought this year</div><div className="v">{aed(vendors.reduce((s, v) => s + v.orders.filter((o) => o.orderDate >= yearStart).reduce((t, o) => t + Number(o.billed), 0), 0))}</div></div>
      </div>
      <VendorForm />
      <form className="row" style={{ margin: "16px 0 12px", gap: 10 }}>
        <input className="input" name="q" defaultValue={sp.q} placeholder="Search name, contact, phone, email" style={{ width: 300 }} />
        <label className="row small"><input type="checkbox" name="all" value="1" defaultChecked={!!sp.all} /> Include archived</label>
        <button className="btn ghost">Search</button>
      </form>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Vendor</th><th>Contact</th><th>TRN</th><th>Terms</th><th>Latest orders</th><th className="num">Owed</th><th /></tr></thead>
          <tbody>
            {vendors.map((v) => (
              <tr key={v.id} style={{ opacity: v.active ? 1 : 0.5 }}>
                <td><b>{v.name}</b>{v.address && <div className="muted small">{v.address}</div>}</td>
                <td className="small">{v.contactName && <div>{v.contactName}</div>}<div className="muted">{[v.phone, v.email].filter(Boolean).join(" · ")}</div></td>
                <td className="mono small">{v.trn ?? "—"}</td>
                <td>{v.paymentTerms} days</td>
                <td className="small">{v.orders.slice(0, 3).map((o) => <div key={o.id}><Link href={`/admin/purchase/${o.id}`}>{o.number}</Link> <span className="muted">{day(o.orderDate)} · {aed(Number(o.total))}</span></div>)}{!v.orders.length && <span className="muted">none yet</span>}</td>
                <td className="num" style={{ color: owed(v) > 0 ? "var(--amber)" : undefined }}><b>{aed(owed(v))}</b></td>
                <td><div className="row" style={{ gap: 6, justifyContent: "flex-end" }}><Link className="btn sm ghost" href={`/admin/accounting/party/vendor/${v.id}`}>Ledger</Link><VendorForm edit={{ id: v.id, name: v.name, contactName: v.contactName ?? "", phone: v.phone ?? "", email: v.email ?? "", trn: v.trn ?? "", address: v.address ?? "", paymentTerms: v.paymentTerms, notes: v.notes ?? "" }} /></div></td>
              </tr>
            ))}
            {!vendors.length && <tr><td colSpan={7} className="empty">No vendors yet — add your suppliers above.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
