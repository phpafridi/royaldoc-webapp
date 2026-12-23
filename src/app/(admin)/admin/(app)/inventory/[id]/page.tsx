import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, dateTime, day } from "../../../_lib/format";
import { ProductForm } from "../Client";

const REASON: Record<string, string> = { RECEIPT: "Received", TRANSFER: "Moved", USE: "Used on visit", RETURN: "Returned", SALE: "Sold", ADJUST: "Count", EXPIRED: "Expired" };

export default async function Product({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const p = await db.product.findUnique({ where: { id }, include: { batches: { where: { qty: { gt: 0 } }, include: { location: true }, orderBy: [{ expiry: { sort: "asc", nulls: "last" } }] }, moves: { include: { from: true, to: true, by: { select: { name: true } }, booking: { select: { id: true, code: true } } }, orderBy: { at: "desc" }, take: 100 } } });
  if (!p) notFound();
  const now = new Date();
  return (
    <>
      <div className="top"><div><div className="muted small"><Link href="/admin/inventory">Inventory</Link> /</div><h1>{p.name}</h1><p className="mono">{p.sku} · last cost {aed(p.costPrice.toString())} per {p.unit}</p></div><Link className="btn gold" href={`/admin/purchase/new?product=${p.id}`}>Order more</Link></div>
      <div className="split">
        <div className="col" style={{ gap: 18 }}>
          <div className="card"><h3>Batches on hand</h3>
            <table className="t"><thead><tr><th>Where</th><th>Batch</th><th>Expiry</th><th className="num">Qty</th><th className="num">Unit cost</th></tr></thead>
              <tbody>{p.batches.map((b) => <tr key={b.id}><td>{b.location.name}</td><td className="mono small">{b.batchNo || "—"}</td><td style={{ color: b.expiry && b.expiry < now ? "var(--red)" : undefined }}>{day(b.expiry)}{b.expiry && b.expiry < now ? " · expired" : ""}</td><td className="num">{b.qty}</td><td className="num">{Number(b.unitCost).toFixed(2)}</td></tr>)}
                {!p.batches.length && <tr><td colSpan={5} className="empty">Out of stock.</td></tr>}</tbody>
            </table>
          </div>
          <div className="card"><h3>Movements</h3>
            <table className="t"><thead><tr><th>When</th><th>What</th><th>From → to</th><th className="num">Qty</th><th>By</th></tr></thead>
              <tbody>{p.moves.map((m) => <tr key={m.id}><td className="small">{dateTime(m.at)}</td><td>{REASON[m.reason]}{m.booking && <> · <Link href={`/admin/bookings/${m.booking.id}`}>{m.booking.code}</Link></>}{m.note && <div className="muted small">{m.note}</div>}</td><td className="small">{m.from?.name ?? "—"} → {m.to?.name ?? "—"}</td><td className="num">{m.qty}</td><td className="small">{m.by?.name ?? "—"}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
        <ProductForm edit={{ id: p.id, sku: p.sku, name: p.name, kind: p.kind, unit: p.unit, reorderLevel: p.reorderLevel, costPrice: Number(p.costPrice), salePrice: p.salePrice === null ? "" : String(p.salePrice), vatRate: Number(p.vatRate), trackExpiry: p.trackExpiry, active: p.active, notes: p.notes ?? "" }} />
      </div>
    </>
  );
}
