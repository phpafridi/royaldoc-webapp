"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { emptyLine, F, LineEditor, todayDubai, useAction, type Line, type Option } from "../../_components/biz";

export function PoEditor({ vendors, options, init }: { vendors: { id: string; name: string }[]; options: Option[]; init: { id?: string; vendorId?: string; expectedDate?: string; notes?: string; lines?: Line[] } }) {
  const [vendorId, setVendorId] = useState(init.vendorId ?? "");
  const [expectedDate, setExpected] = useState(init.expectedDate ?? "");
  const [notes, setNotes] = useState(init.notes ?? "");
  const [lines, setLines] = useState<Line[]>(init.lines?.length ? init.lines : [{ ...emptyLine(), qty: 10 }]);
  const { busy, err, run, router } = useAction();
  return (
    <div className="card">
      <div className="fgrid" style={{ marginBottom: 16 }}>
        <F label="Vendor" className="w2"><select className="input" value={vendorId} onChange={(e) => setVendorId(e.target.value)}><option value="">Choose a vendor…</option>{vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></F>
        <F label="Deliver by"><input className="input" type="date" value={expectedDate} onChange={(e) => setExpected(e.target.value)} /></F>
      </div>
      <LineEditor lines={lines} setLines={setLines} options={options} priceLabel="Unit cost" discount={false} intQty />
      <F label="Notes for the vendor" className="w4"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></F>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" disabled={busy} onClick={() => run(() => api<{ id: string }>(init.id ? "PUT" : "POST", init.id ? `/business/pos/${init.id}` : "/business/pos", { vendorId, expectedDate: expectedDate || null, notes, lines: lines.map((l) => ({ productId: l.productId, description: l.description, qty: l.qty, unitCost: l.unitPrice, vatRate: l.vatRate })) }), (r) => router.push(`/admin/purchase/${r.id}`))}>{init.id ? "Save changes" : "Save draft order"}</button>
        {err && <span className="err">{err}</span>}
      </div>
    </div>
  );
}

type V = { id?: string; name: string; contactName: string; phone: string; email: string; trn: string; address: string; paymentTerms: number; notes: string };
export function VendorForm({ edit }: { edit?: V }) {
  const [f, setF] = useState<V>(edit ?? { name: "", contactName: "", phone: "", email: "", trn: "", address: "", paymentTerms: 30, notes: "" });
  const [open, setOpen] = useState(false);
  const { busy, err, run } = useAction();
  const set = (p: Partial<V>) => setF({ ...f, ...p });
  const body = (
    <>
      <div className="fgrid">
        <F label="Vendor name" className="w2"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} /></F>
        <F label="Contact person"><input className="input" value={f.contactName} onChange={(e) => set({ contactName: e.target.value })} /></F>
        <F label="Payment terms (days)"><input className="input mono" type="number" min={0} value={f.paymentTerms} onChange={(e) => set({ paymentTerms: Number(e.target.value) })} /></F>
        <F label="Phone"><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></F>
        <F label="Email"><input className="input" value={f.email} onChange={(e) => set({ email: e.target.value })} /></F>
        <F label="TRN (15 digits)" className="w2"><input className="input mono" value={f.trn} onChange={(e) => set({ trn: e.target.value })} /></F>
        <F label="Address" className="w2"><input className="input" value={f.address} onChange={(e) => set({ address: e.target.value })} /></F>
        <F label="Notes" className="w2"><input className="input" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></F>
      </div>
      <div className="row" style={{ marginTop: 12 }}><button className="btn" disabled={busy} onClick={() => run(() => api(edit ? "PUT" : "POST", edit ? `/business/vendors/${edit.id}` : "/business/vendors", { ...f, id: undefined }), () => location.reload())}>{edit ? "Save" : "Add vendor"}</button>{err && <span className="err">{err}</span>}</div>
    </>
  );
  if (!edit) return <details className="panel"><summary>New vendor</summary><div className="in">{body}</div></details>;
  return open ? <div style={{ minWidth: 600 }}>{body}</div> : <button className="btn sm ghost" onClick={() => setOpen(true)}>Edit</button>;
}

type RL = { id: string; description: string; left: number; trackExpiry: boolean; stock: boolean };
export function ReceiveForm({ id, lines }: { id: string; lines: RL[] }) {
  const [rows, setRows] = useState(lines.map((l) => ({ lineId: l.id, qty: l.left, batchNo: "", expiry: "" })));
  const [billNo, setBillNo] = useState("");
  const [date, setDate] = useState(todayDubai());
  const { busy, err, run } = useAction();
  const set = (i: number, p: Partial<(typeof rows)[number]>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return (
    <div className="col">
      <table className="lines">
        <thead><tr><th>Item</th><th className="num" style={{ width: 90 }}>Received</th><th style={{ width: 140 }}>Batch / lot no.</th><th style={{ width: 160 }}>Expiry date</th></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={l.id}>
              <td style={{ paddingTop: 14 }}>{l.description}<div className="muted small">{l.left} still to come{l.stock ? "" : " · not a stock item (expensed)"}</div></td>
              <td><input className="input mono" style={{ textAlign: "right" }} type="number" min={0} max={l.left} value={rows[i].qty} onChange={(e) => set(i, { qty: Number(e.target.value) })} /></td>
              <td>{l.stock && <input className="input" value={rows[i].batchNo} onChange={(e) => set(i, { batchNo: e.target.value })} placeholder="From the pack" />}</td>
              <td>{l.stock && l.trackExpiry && <input className="input" type="date" value={rows[i].expiry} onChange={(e) => set(i, { expiry: e.target.value })} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="fgrid" style={{ gridTemplateColumns: "1fr 1fr 2fr" }}>
        <F label="Vendor invoice no."><input className="input" value={billNo} onChange={(e) => setBillNo(e.target.value)} /></F>
        <F label="Received on"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></F>
      </div>
      <div className="row"><button className="btn gold" disabled={busy} onClick={() => run(() => api("POST", `/business/pos/${id}/receive`, { billNo, date, lines: rows.map((r) => ({ ...r, expiry: r.expiry || null })) }))}>Receive into the store</button>{err && <span className="err">{err}</span>}</div>
    </div>
  );
}
