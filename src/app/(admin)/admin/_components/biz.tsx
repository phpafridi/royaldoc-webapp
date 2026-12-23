"use client";

/** Shared client pieces for the business modules: actions with error display, the line editor, money. */
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../_lib/api";

export const aed2 = (n: number | string) => `AED ${Number(n).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const todayDubai = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
export const plusDays = (d: number) => new Date(Date.now() + 4 * 3600000 + d * 86400000).toISOString().slice(0, 10);

export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async <T,>(fn: () => Promise<T>, after?: (r: T) => void) => {
    setBusy(true);
    setErr("");
    try {
      const r = await fn();
      if (after) after(r);
      else router.refresh();
      return r;
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, err, setErr, run, router };
}

/** A button that calls the API (optionally after a confirm) and refreshes the page. */
export function ActionButton({ label, method = "POST", path, body, confirmText, className = "btn sm ghost", goTo }: { label: string; method?: string; path: string; body?: unknown; confirmText?: string; className?: string; /** open this page + the new record's id afterwards */ goTo?: string }) {
  const { busy, err, run, router } = useAction();
  return (
    <span className="col" style={{ gap: 4, display: "inline-flex" }}>
      <button className={className} disabled={busy} onClick={() => { if (confirmText && !window.confirm(confirmText)) return; void run(() => api<{ id?: string }>(method, path, body), goTo ? (r) => router.push(`${goTo}${r.id ?? ""}`) : undefined); }}>{busy ? "…" : label}</button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}

export type Option = { id: string; label: string; sub?: string; price?: number | null; vatRate?: number; kind: "product" | "service" };
export type Line = { productId?: string | null; serviceSlug?: string | null; description: string; qty: number; unitPrice: number; discountPct: number; vatRate: number };

/** Editable document lines with live totals. Picking an item fills description, price and VAT. */
export function LineEditor({ lines, setLines, options, priceLabel = "Unit price", discount = true, intQty = false }: { lines: Line[]; setLines: (l: Line[]) => void; options: Option[]; priceLabel?: string; discount?: boolean; intQty?: boolean }) {
  const set = (i: number, patch: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const pick = (i: number, value: string) => {
    if (!value) return set(i, { productId: null, serviceSlug: null });
    const o = options.find((x) => `${x.kind}:${x.id}` === value);
    if (!o) return;
    set(i, { productId: o.kind === "product" ? o.id : null, serviceSlug: o.kind === "service" ? o.id : null, description: o.label, unitPrice: o.price ?? lines[i].unitPrice, vatRate: o.vatRate ?? lines[i].vatRate });
  };
  const t = useMemo(() => {
    const rows = lines.map((l) => {
      const net = Math.round(l.qty * l.unitPrice * (1 - (discount ? l.discountPct : 0) / 100) * 100) / 100;
      return { net, vat: Math.round(net * l.vatRate * 100) / 100 };
    });
    const sub = rows.reduce((s, r) => s + r.net, 0), vat = rows.reduce((s, r) => s + r.vat, 0);
    return { rows, sub, vat, total: sub + vat };
  }, [lines, discount]);
  return (
    <div>
      <table className="lines">
        <thead><tr><th style={{ width: "24%" }}>Item</th><th>Description</th><th className="num" style={{ width: 80 }}>Qty</th><th className="num" style={{ width: 110 }}>{priceLabel}</th>{discount && <th className="num" style={{ width: 80 }}>Disc. %</th>}<th style={{ width: 92 }}>VAT</th><th className="num" style={{ width: 110 }}>Amount</th><th style={{ width: 34 }} /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td>
                <select className="input" value={l.productId ? `product:${l.productId}` : l.serviceSlug ? `service:${l.serviceSlug}` : ""} onChange={(e) => pick(i, e.target.value)}>
                  <option value="">Free text</option>
                  {options.some((o) => o.kind === "service") && <optgroup label="Services">{options.filter((o) => o.kind === "service").map((o) => <option key={o.id} value={`service:${o.id}`}>{o.label}</option>)}</optgroup>}
                  <optgroup label="Stock items">{options.filter((o) => o.kind === "product").map((o) => <option key={o.id} value={`product:${o.id}`}>{o.label}{o.sub ? ` · ${o.sub}` : ""}</option>)}</optgroup>
                </select>
              </td>
              <td><input className="input" value={l.description} onChange={(e) => set(i, { description: e.target.value })} placeholder="What is it?" /></td>
              <td><input className="input mono" style={{ textAlign: "right" }} type="number" min={intQty ? 1 : 0.01} step={intQty ? 1 : 0.01} value={l.qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} /></td>
              <td><input className="input mono" style={{ textAlign: "right" }} type="number" min={0} step={0.01} value={l.unitPrice} onChange={(e) => set(i, { unitPrice: Number(e.target.value) })} /></td>
              {discount && <td><input className="input mono" style={{ textAlign: "right" }} type="number" min={0} max={100} value={l.discountPct} onChange={(e) => set(i, { discountPct: Number(e.target.value) })} /></td>}
              <td><select className="input" value={String(l.vatRate)} onChange={(e) => set(i, { vatRate: Number(e.target.value) })}><option value="0.05">5%</option><option value="0">0%</option></select></td>
              <td className="num" style={{ paddingTop: 14 }}>{t.rows[i].net.toFixed(2)}</td>
              <td><button className="btn sm ghost" title="Remove line" onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length === 1}>×</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <button className="btn sm ghost" style={{ marginTop: 10 }} onClick={() => setLines([...lines, { description: "", qty: 1, unitPrice: 0, discountPct: 0, vatRate: 0.05 }])}>+ Add line</button>
        <div className="totals">
          <span className="muted">Subtotal (excl. VAT)</span><span className="mono">{aed2(t.sub)}</span>
          <span className="muted">VAT</span><span className="mono">{aed2(t.vat)}</span>
          <span className="big">Total</span><span className="big mono">{aed2(t.total)}</span>
        </div>
      </div>
    </div>
  );
}

export const emptyLine = (): Line => ({ description: "", qty: 1, unitPrice: 0, discountPct: 0, vatRate: 0.05 });

/** Small labelled field. */
export function F({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return <div className={`field ${className ?? ""}`}><label>{label}</label>{children}</div>;
}
