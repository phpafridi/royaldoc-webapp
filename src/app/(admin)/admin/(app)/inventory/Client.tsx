"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { F, useAction } from "../../_components/biz";

type P = { id?: string; sku: string; name: string; kind: string; unit: string; reorderLevel: number; costPrice: number; salePrice: string; vatRate: number; trackExpiry: boolean; active: boolean; notes: string };
const blank: P = { sku: "", name: "", kind: "MEDICINE", unit: "vial", reorderLevel: 10, costPrice: 0, salePrice: "", vatRate: 0, trackExpiry: true, active: true, notes: "" };

export function ProductForm({ edit }: { edit?: P }) {
  const [f, setF] = useState<P>(edit ?? blank);
  const { busy, err, run } = useAction();
  const set = (p: Partial<P>) => setF({ ...f, ...p });
  const body = (
    <>
      <div className="fgrid">
        <F label="SKU / code"><input className="input mono" value={f.sku} onChange={(e) => set({ sku: e.target.value })} placeholder="MED-PCM-IV1G" /></F>
        <F label="Name" className="w2"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Paracetamol 1 g / 100 ml IV" /></F>
        <F label="Type"><select className="input" value={f.kind} onChange={(e) => { const kind = e.target.value; set({ kind, trackExpiry: kind !== "EQUIPMENT", vatRate: kind === "MEDICINE" ? 0 : 0.05 }); }}><option value="MEDICINE">Medicine</option><option value="CONSUMABLE">Consumable</option><option value="EQUIPMENT">Equipment</option></select></F>
        <F label="Unit"><select className="input" value={f.unit} onChange={(e) => set({ unit: e.target.value })}>{["piece", "vial", "ampoule", "bag", "box", "pack", "strip", "bottle", "tube", "pair"].map((u) => <option key={u}>{u}</option>)}</select></F>
        <F label="Reorder when below"><input className="input mono" type="number" min={0} value={f.reorderLevel} onChange={(e) => set({ reorderLevel: Number(e.target.value) })} /></F>
        <F label="Sale price (AED, optional)"><input className="input mono" type="number" min={0} step="0.01" value={f.salePrice} onChange={(e) => set({ salePrice: e.target.value })} /></F>
        <F label="VAT"><select className="input" value={String(f.vatRate)} onChange={(e) => set({ vatRate: Number(e.target.value) })}><option value="0">0% (zero-rated medicine / equipment)</option><option value="0.05">5% standard</option></select></F>
        <F label="Notes" className="w2"><input className="input" value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Storage: 2–8 °C, etc." /></F>
        <label className="row small" style={{ alignSelf: "end", height: 40 }}><input type="checkbox" checked={f.trackExpiry} onChange={(e) => set({ trackExpiry: e.target.checked })} /> Track expiry dates</label>
        {edit && <label className="row small" style={{ alignSelf: "end", height: 40 }}><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> Active</label>}
      </div>
      <div className="row" style={{ marginTop: 12 }}><button className="btn" disabled={busy} onClick={() => run(() => api(edit ? "PUT" : "POST", edit ? `/business/products/${edit.id}` : "/business/products", { sku: f.sku, name: f.name, kind: f.kind, unit: f.unit, reorderLevel: f.reorderLevel, salePrice: f.salePrice === "" ? null : Number(f.salePrice), vatRate: f.vatRate, trackExpiry: f.trackExpiry, active: f.active, notes: f.notes }), () => location.reload())}>{edit ? "Save item" : "Add item"}</button>{err && <span className="err">{err}</span>}</div>
    </>
  );
  return edit ? <div className="card"><h3>Item details</h3>{body}</div> : <details className="panel"><summary>New item</summary><div className="in">{body}</div></details>;
}

type Loc = { id: string; name: string };
type Prod = { id: string; name: string; unit: string };
export function StockTools({ products, locations, warehouseId }: { products: Prod[]; locations: Loc[]; warehouseId: string }) {
  const [tab, setTab] = useState<"transfer" | "count">("transfer");
  const [t, setT] = useState({ productId: "", qty: 10, fromId: warehouseId, toId: locations.find((l) => l.id !== warehouseId)?.id ?? "", note: "" });
  const [c, setC] = useState({ productId: "", locationId: warehouseId, countedQty: 0, batchNo: "", expiry: "", note: "Stock count" });
  const { busy, err, run } = useAction();
  return (
    <details className="panel">
      <summary>Move stock · stock count</summary>
      <div className="in col">
        <div className="tabs" style={{ alignSelf: "flex-start" }}><a className={tab === "transfer" ? "on" : ""} onClick={() => setTab("transfer")} style={{ cursor: "pointer" }}>Fill a clinician&apos;s bag</a><a className={tab === "count" ? "on" : ""} onClick={() => setTab("count")} style={{ cursor: "pointer" }}>Stock count / correction</a></div>
        {tab === "transfer" ? (
          <>
            <div className="fgrid">
              <F label="Item" className="w2"><select className="input" value={t.productId} onChange={(e) => setT({ ...t, productId: e.target.value })}><option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></F>
              <F label="Quantity"><input className="input mono" type="number" min={1} value={t.qty} onChange={(e) => setT({ ...t, qty: Number(e.target.value) })} /></F>
              <F label="Note"><input className="input" value={t.note} onChange={(e) => setT({ ...t, note: e.target.value })} /></F>
              <F label="From" className="w2"><select className="input" value={t.fromId} onChange={(e) => setT({ ...t, fromId: e.target.value })}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></F>
              <F label="To" className="w2"><select className="input" value={t.toId} onChange={(e) => setT({ ...t, toId: e.target.value })}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></F>
            </div>
            <p className="muted small" style={{ margin: 0 }}>The soonest-expiring batches go first. Expired stock is never moved or used.</p>
            <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => api("POST", "/business/stock/transfer", t))}>Move stock</button>{err && <span className="err">{err}</span>}</div>
          </>
        ) : (
          <>
            <div className="fgrid">
              <F label="Item" className="w2"><select className="input" value={c.productId} onChange={(e) => setC({ ...c, productId: e.target.value })}><option value="">Choose…</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></F>
              <F label="Where"><select className="input" value={c.locationId} onChange={(e) => setC({ ...c, locationId: e.target.value })}>{locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></F>
              <F label="Counted (usable)"><input className="input mono" type="number" min={0} value={c.countedQty} onChange={(e) => setC({ ...c, countedQty: Number(e.target.value) })} /></F>
              <F label="Batch (if adding)"><input className="input" value={c.batchNo} onChange={(e) => setC({ ...c, batchNo: e.target.value })} /></F>
              <F label="Expiry (if adding)"><input className="input" type="date" value={c.expiry} onChange={(e) => setC({ ...c, expiry: e.target.value })} /></F>
              <F label="Reason" className="w2"><input className="input" value={c.note} onChange={(e) => setC({ ...c, note: e.target.value })} /></F>
            </div>
            <p className="muted small" style={{ margin: 0 }}>The difference to the system quantity is booked to “Stock write-offs &amp; adjustments”.</p>
            <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => api("POST", "/business/stock/adjust", { ...c, expiry: c.expiry || null, batchNo: c.batchNo || undefined }))}>Save count</button>{err && <span className="err">{err}</span>}</div>
          </>
        )}
      </div>
    </details>
  );
}
