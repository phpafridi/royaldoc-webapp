"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { F, useAction } from "../../_components/biz";

type C = { id?: string; kind: "PERSON" | "COMPANY"; name: string; contactName: string; phone: string; email: string; trn: string; address: string; notes: string; active?: boolean };
const blank: C = { kind: "COMPANY", name: "", contactName: "", phone: "", email: "", trn: "", address: "", notes: "" };

export function CustomerForm({ edit }: { edit?: C }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<C>(edit ?? blank);
  const { busy, err, run } = useAction();
  const set = (p: Partial<C>) => setF({ ...f, ...p });
  const body = (
    <>
      <div className="fgrid">
        <F label="Type"><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value as C["kind"] })}><option value="COMPANY">Company / hotel</option><option value="PERSON">Person</option></select></F>
        <F label="Name" className="w2"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} /></F>
        <F label="Contact person"><input className="input" value={f.contactName} onChange={(e) => set({ contactName: e.target.value })} /></F>
        <F label="Phone"><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></F>
        <F label="Email"><input className="input" value={f.email} onChange={(e) => set({ email: e.target.value })} /></F>
        <F label="TRN (15 digits, if VAT-registered)" className="w2"><input className="input mono" value={f.trn} onChange={(e) => set({ trn: e.target.value })} /></F>
        <F label="Address" className="w2"><input className="input" value={f.address} onChange={(e) => set({ address: e.target.value })} /></F>
        <F label="Notes" className="w2"><input className="input" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></F>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn" disabled={busy} onClick={() => run(() => api(edit ? "PUT" : "POST", edit ? `/business/customers/${edit.id}` : "/business/customers", { ...f, id: undefined }), () => location.reload())}>{edit ? "Save" : "Add customer"}</button>
        {edit && <label className="row small"><input type="checkbox" checked={f.active !== false} onChange={(e) => set({ active: e.target.checked })} /> Active</label>}
        {err && <span className="err">{err}</span>}
      </div>
    </>
  );
  if (!edit) return <details className="panel"><summary>New customer</summary><div className="in">{body}</div></details>;
  return open ? <div style={{ minWidth: 640 }}>{body}<button className="btn sm ghost" style={{ marginTop: 8 }} onClick={() => setOpen(false)}>Close</button></div> : <button className="btn sm ghost" onClick={() => setOpen(true)}>Edit</button>;
}
