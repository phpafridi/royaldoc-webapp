import Link from "next/link";
import type { PoStatus } from "@/generated/prisma/enums.ts";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day } from "../../_lib/format";
import { PO_TONE } from "../../_lib/tones";

const TABS: [string, string][] = [["", "All"], ["DRAFT", "Draft"], ["ORDERED", "Ordered"], ["PARTIAL", "Part received"], ["RECEIVED", "Received"], ["CANCELLED", "Cancelled"]];

export default async function Purchase({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { status } = await searchParams;
  const [orders, all, vendors] = await Promise.all([
    db.purchaseOrder.findMany({ where: status ? { status: status as PoStatus } : {}, include: { vendor: true }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.purchaseOrder.findMany({ where: { status: { not: "CANCELLED" } }, select: { status: true, total: true, billed: true, paid: true } }),
    db.vendor.findMany({ select: { active: true } }),
  ]);
  const owed = all.reduce((s, o) => s + Number(o.billed) - Number(o.paid), 0);
  const waiting = all.filter((o) => o.status === "ORDERED" || o.status === "PARTIAL");
  return (
    <>
      <div className="top"><div><h1>Purchase</h1><p>Order medicines, consumables and equipment · receive with batch and expiry · pay vendors</p></div><div className="row"><Link className="btn ghost" href="/admin/vendors">Vendors</Link><Link className="btn gold" href="/admin/purchase/new">New purchase order</Link></div></div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Waiting for delivery</div><div className="v">{waiting.length}</div><div className="s">{aed(waiting.reduce((s, o) => s + Number(o.total) - Number(o.billed), 0))} still to come</div></div>
        <div className="card kpi"><div className="l">Owed to vendors</div><div className="v">{aed(owed)}</div><div className="s">for goods received</div></div>
        <div className="card kpi"><div className="l">Drafts</div><div className="v">{all.filter((o) => o.status === "DRAFT").length}</div></div>
        <div className="card kpi"><div className="l">Vendors</div><div className="v">{vendors.filter((v) => v.active).length}</div></div>
      </div>
      <div className="tabs" style={{ marginBottom: 14 }}>{TABS.map(([k, l]) => <Link key={k} href={k ? `?status=${k}` : "?"} className={(status ?? "") === k ? "on" : ""}>{l}</Link>)}</div>
      <div className="card" style={{ padding: 8, marginBottom: 18 }}>
        <table className="t">
          <thead><tr><th>Order</th><th>Vendor</th><th>Ordered</th><th>Deliver by</th><th className="num">Total</th><th className="num">Received</th><th className="num">To pay</th><th>Status</th></tr></thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/admin/purchase/${o.id}`}><b>{o.number}</b></Link>{o.billNo && <div className="muted small">bill {o.billNo}</div>}</td>
                <td>{o.vendor.name}</td>
                <td className="small">{day(o.orderDate)}</td>
                <td className="small">{day(o.expectedDate)}</td>
                <td className="num">{aed(o.total.toString())}</td>
                <td className="num">{aed(o.billed.toString())}</td>
                <td className="num" style={{ color: Number(o.billed) - Number(o.paid) > 0 ? "var(--amber)" : undefined }}>{aed(Number(o.billed) - Number(o.paid))}</td>
                <td><span className={`tag ${PO_TONE[o.status]}`}>{o.status === "PARTIAL" ? "part received" : o.status.toLowerCase()}</span></td>
              </tr>
            ))}
            {!orders.length && <tr><td colSpan={8} className="empty">No purchase orders{status ? " here" : " yet"}.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
