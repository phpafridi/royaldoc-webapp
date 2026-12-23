"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { F, todayDubai, useAction } from "../../_components/biz";

export function ExpenseForm({ accounts }: { accounts: { id: string; code: string; name: string }[] }) {
  const [f, setF] = useState({ date: todayDubai(), accountId: "", description: "", payee: "", amount: "", vat: "", paidFrom: "BANK", employeeName: "" });
  const [incl, setIncl] = useState(false);
  const [file, setFile] = useState<{ data: string; type: string; name: string } | null>(null);
  const { busy, err, setErr, run } = useAction();
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  const amount = Number(f.amount || 0);
  // "Total includes VAT": split a receipt total into amount + 5% VAT
  const net = incl ? Math.round((amount / 1.05) * 100) / 100 : amount;
  const vat = incl ? Math.round((amount - net) * 100) / 100 : Number(f.vat || 0);
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fl = e.target.files?.[0];
    if (!fl) return setFile(null);
    if (fl.size > 5 * 1024 * 1024) return setErr("Receipt is too large (5 MB max)");
    const r = new FileReader();
    r.onload = () => setFile({ data: String(r.result).split(",")[1], type: fl.type, name: fl.name });
    r.readAsDataURL(fl);
  };
  return (
    <details className="panel" open>
      <summary>Record an expense</summary>
      <div className="in col">
        <div className="fgrid">
          <F label="Date"><input className="input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></F>
          <F label="Category" className="w2"><select className="input" value={f.accountId} onChange={(e) => set({ accountId: e.target.value })}><option value="">Choose…</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</select></F>
          <F label="Supplier / payee"><input className="input" value={f.payee} onChange={(e) => set({ payee: e.target.value })} placeholder="ENOC, DEWA, du…" /></F>
          <F label="What was it for?" className="w2"><input className="input" value={f.description} onChange={(e) => set({ description: e.target.value })} /></F>
          <F label={incl ? "Total on receipt (incl. VAT)" : "Amount before VAT (AED)"}><input className="input mono" type="number" step="0.01" min={0} value={f.amount} onChange={(e) => set({ amount: e.target.value })} /></F>
          <F label="VAT (AED)">{incl ? <input className="input mono" value={vat.toFixed(2)} disabled /> : <input className="input mono" type="number" step="0.01" min={0} value={f.vat} onChange={(e) => set({ vat: e.target.value })} placeholder="0 if no VAT invoice" />}</F>
          <label className="row small w2"><input type="checkbox" checked={incl} onChange={(e) => setIncl(e.target.checked)} /> The amount includes 5% VAT (work it out for me)</label>
          <F label="Paid from"><select className="input" value={f.paidFrom} onChange={(e) => set({ paidFrom: e.target.value })}><option value="BANK">Company bank / card</option><option value="CASH">Petty cash</option><option value="EMPLOYEE">An employee paid (reimburse later)</option></select></F>
          {f.paidFrom === "EMPLOYEE" && <F label="Who paid?"><input className="input" value={f.employeeName} onChange={(e) => set({ employeeName: e.target.value })} /></F>}
          <F label="Receipt (photo or PDF)" className="w2"><input className="input" type="file" accept="image/jpeg,image/png,application/pdf" onChange={pick} /></F>
        </div>
        <p className="muted small" style={{ margin: 0 }}>Only claim VAT shown on a proper tax invoice from a VAT-registered supplier. Total: <b>AED {(net + vat).toFixed(2)}</b></p>
        <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => api("POST", "/business/expenses", { date: f.date, accountId: f.accountId, description: f.description, payee: f.payee, amount: net, vat, paidFrom: f.paidFrom, employeeName: f.employeeName, receipt: file ? { data: file.data, type: file.type } : null }), () => location.reload())}>Save expense</button>{err && <span className="err">{err}</span>}</div>
      </div>
    </details>
  );
}
