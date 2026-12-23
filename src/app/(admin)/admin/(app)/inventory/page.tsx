import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { recentMoves, stockSummary } from "@/server/business/stock";
import { aed, dateTime, day } from "../../_lib/format";
import { ActionButton } from "../../_components/biz";
import { ProductForm, StockTools } from "./Client";

const KIND: Record<string, string> = { MEDICINE: "Medicine", CONSUMABLE: "Consumable", EQUIPMENT: "Equipment" };
const REASON: Record<string, string> = { RECEIPT: "Received", TRANSFER: "Moved", USE: "Used on visit", RETURN: "Returned", SALE: "Sold", ADJUST: "Count", EXPIRED: "Expired" };

const plural = (u: string, n: number) => (n === 1 ? u : /(s|x|ch|sh)$/i.test(u) ? `${u}es` : `${u}s`);

export default async function Inventory({ searchParams }: { searchParams: Promise<{ view?: string; kind?: string; q?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const [s, locations, moves] = await Promise.all([stockSummary(), db.stockLocation.findMany({ where: { active: true }, include: { batches: { where: { qty: { gt: 0 } } } }, orderBy: [{ kind: "desc" }, { name: "asc" }] }), sp.view === "moves" ? recentMoves(200) : Promise.resolve([])]);
  let products = s.products;
  if (sp.kind) products = products.filter((p) => p.kind === sp.kind);
  if (sp.view === "low") products = products.filter((p) => p.low);
  if (sp.view === "expiry") products = products.filter((p) => p.expiringSoon || p.expired);
  if (sp.q) products = products.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(sp.q!.toLowerCase()));
  const expired = s.products.reduce((n, p) => n + p.expired, 0);
  const q = (p: Record<string, string | undefined>) => `?${new URLSearchParams(Object.entries({ ...sp, ...p }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <>
      <div className="top"><div><h1>Inventory</h1><p>Medicines, consumables and equipment · main store and each clinician&apos;s bag · batches and expiry dates</p></div><Link className="btn gold" href="/admin/purchase/new">Order stock</Link></div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Stock value (at cost)</div><div className="v">{aed(s.products.reduce((n, p) => n + p.value, 0))}</div><div className="s">{s.products.filter((p) => p.onHand > 0).length} items in stock</div></div>
        <div className={`card kpi ${s.products.some((p) => p.low) ? "gold" : ""}`}><div className="l">Below reorder level</div><div className="v">{s.products.filter((p) => p.low).length}</div><div className="s"><Link href={q({ view: "low" })}>see list →</Link></div></div>
        <div className="card kpi"><div className="l">Expiring within 60 days</div><div className="v">{s.products.reduce((n, p) => n + p.expiringSoon, 0)}</div><div className="s">units in stock that expire in the next 60 days · <Link href={q({ view: "expiry" })}>see list →</Link></div></div>
        <div className="card kpi"><div className="l">Expired (not usable)</div><div className="v" style={{ color: expired ? "var(--red)" : undefined }}>{expired}</div><div className="s">{expired ? <ActionButton label="Write off & dispose" path="/business/stock/write-off" className="btn sm danger" confirmText="Remove all expired batches from stock and book the loss?" /> : "units"}</div></div>
      </div>
      <div className="col" style={{ gap: 12, marginBottom: 16 }}>
        <ProductForm />
        <StockTools products={s.products.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, unit: p.unit }))} locations={locations.map((l) => ({ id: l.id, name: l.name }))} warehouseId={s.warehouseId} />
      </div>
      <div className="row wrap" style={{ marginBottom: 12, gap: 10 }}>
        <div className="tabs"><Link href={q({ view: undefined })} className={!sp.view ? "on" : ""}>All items</Link><Link href={q({ view: "low" })} className={sp.view === "low" ? "on" : ""}>Low stock</Link><Link href={q({ view: "expiry" })} className={sp.view === "expiry" ? "on" : ""}>Expiry</Link><Link href={q({ view: "bags" })} className={sp.view === "bags" ? "on" : ""}>Clinician bags</Link><Link href={q({ view: "moves" })} className={sp.view === "moves" ? "on" : ""}>Movements</Link></div>
        <div className="tabs"><Link href={q({ kind: undefined })} className={!sp.kind ? "on" : ""}>Any type</Link>{Object.entries(KIND).map(([k, l]) => <Link key={k} href={q({ kind: k })} className={sp.kind === k ? "on" : ""}>{l}</Link>)}</div>
        <form className="row"><input className="input" name="q" defaultValue={sp.q} placeholder="Search name or SKU" />{sp.view && <input type="hidden" name="view" value={sp.view} />}</form>
      </div>
      {sp.view === "bags" ? (
        <div className="grid g3">
          {locations.map((l) => {
            const items = s.products.map((p) => ({ p, qty: l.batches.filter((b) => b.productId === p.id && (!b.expiry || b.expiry >= new Date())).reduce((n, b) => n + b.qty, 0) })).filter((x) => x.qty > 0);
            return (
              <div className="card" key={l.id}><h3>{l.name}<small>{l.kind === "WAREHOUSE" ? "store" : "bag"}</small></h3>
                {items.map(({ p, qty }) => <div key={p.id} className="row between small" style={{ padding: "4px 0", borderBottom: "1px solid var(--line)" }}><span>{p.name}</span><b className="mono">{qty} {p.unit}</b></div>)}
                {!items.length && <div className="muted small">Empty</div>}
              </div>
            );
          })}
        </div>
      ) : sp.view === "moves" ? (
        <div className="card" style={{ padding: 8 }}>
          <table className="t">
            <thead><tr><th>When</th><th>Item</th><th>What</th><th>From → to</th><th>Batch · expiry</th><th className="num">Qty</th><th className="num">Value</th><th>By</th></tr></thead>
            <tbody>{moves.map((m) => <tr key={m.id}><td className="small">{dateTime(m.at)}</td><td>{m.product.name}</td><td><span className="tag gray">{REASON[m.reason]}</span>{m.booking && <div className="small"><Link href={`/admin/bookings/${m.booking.id}`}>{m.booking.code}</Link></div>}{m.purchaseOrder && <div className="small"><Link href={`/admin/purchase/${m.purchaseOrder.id}`}>{m.purchaseOrder.number}</Link></div>}</td><td className="small">{m.from?.name ?? "—"} → {m.to?.name ?? (m.reason === "USE" ? "patient" : m.reason === "SALE" ? "customer" : "—")}</td><td className="small mono">{m.batchNo || "—"} · {day(m.expiry)}</td><td className="num">{m.qty}</td><td className="num">{aed(m.qty * Number(m.unitCost))}</td><td className="small">{m.by?.name ?? "—"}</td></tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="card" style={{ padding: 8 }}>
          <table className="t">
            <thead><tr><th>Item</th><th>Type</th><th className="num">In store</th><th className="num">In bags</th><th className="num">Total</th><th>Next expiry</th><th className="num">Value</th><th /></tr></thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id} style={{ opacity: p.active ? 1 : 0.5 }}>
                  <td><Link href={`/admin/inventory/${p.id}`}><b>{p.name}</b></Link><div className="muted small mono">{p.sku} · per {p.unit}</div></td>
                  <td><span className="tag gray">{KIND[p.kind]}</span></td>
                  <td className="num">{p.inStore}</td>
                  <td className="num">{p.inBags}</td>
                  <td className="num"><b>{p.onHand}</b>{p.low && <div><span className="tag red">reorder (≤{p.reorderLevel})</span></div>}</td>
                  <td className="small">{p.nextExpiry ? day(p.nextExpiry) : "—"}{p.nextExpiry && p.expiringSoon > 0 && (() => {
                    const left = Math.ceil((p.nextExpiry.getTime() - Date.now()) / 86400000);
                    return <div><span className={`tag ${left <= 30 ? "red" : "amber"}`} title={`${p.expiringSoon} ${p.unit}(s) expire within the next 60 days`}>{left <= 0 ? "expires today" : `${left} day${left === 1 ? "" : "s"} left`} · {p.expiringSoon} {plural(p.unit, p.expiringSoon)}</span></div>;
                  })()}{p.expired > 0 && <div><span className="tag red">{p.expired} {plural(p.unit, p.expired)} expired</span></div>}</td>
                  <td className="num">{aed(p.value)}</td>
                  <td>{p.low && <Link className="btn sm ghost" href={`/admin/purchase/new?product=${p.id}`}>Order</Link>}</td>
                </tr>
              ))}
              {!products.length && <tr><td colSpan={8} className="empty">Nothing here.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
