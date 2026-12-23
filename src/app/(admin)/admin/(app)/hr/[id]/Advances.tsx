"use client";

import { useState } from "react";
import { api } from "../../../_lib/api";
import { useAction } from "../../../_components/biz";

const iso = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
const nextMonth = (m: string) => { const [y, mo] = m.split("-").map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; };

/** Give a salary advance: paid now, deducted from payroll every month until repaid. */
export function GiveAdvance({ employeeId, monthlySalary, firstMonth }: { employeeId: string; monthlySalary: number; firstMonth: string }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ date: iso(), amount: "", monthly: "", months: "2", startMonth: firstMonth, method: "CASH" as "CASH" | "BANK", reference: "", reason: "" });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const { busy, err, run, router } = useAction();
  const amount = Number(f.amount || 0);
  const monthly = Number(f.monthly || 0);
  const months = monthly > 0 ? Math.ceil(amount / monthly) : 0;
  const lastMonth = (() => { let m = f.startMonth; for (let i = 1; i < months; i++) m = nextMonth(m); return m; })();
  const fmt = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  if (!open) return <button className="btn gold" onClick={() => setOpen(true)}>+ Give advance</button>;
  return (
    <div className="adv-form">
      <div className="fgrid">
        <div className="field"><label>Amount (AED)</label><input className="input mono" inputMode="decimal" value={f.amount} autoFocus onChange={(e) => { const a = e.target.value; const n = Number(f.months || 1); set({ amount: a, monthly: a && n ? String(Math.ceil((Number(a) / n) * 100) / 100) : "" }); }} /></div>
        <div className="field"><label>Repay over (months)</label><select className="input" value={f.months} onChange={(e) => { const n = Number(e.target.value); set({ months: e.target.value, monthly: amount ? String(Math.ceil((amount / n) * 100) / 100) : "" }); }}>{[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n} month{n > 1 ? "s" : ""}</option>)}</select></div>
        <div className="field"><label>Deduct each month (AED)</label><input className="input mono" inputMode="decimal" value={f.monthly} onChange={(e) => set({ monthly: e.target.value })} /></div>
        <div className="field"><label>First deduction in</label><input className="input" type="month" value={f.startMonth} onChange={(e) => set({ startMonth: e.target.value })} /></div>
        <div className="field"><label>Date given</label><input className="input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value })} /></div>
        <div className="field"><label>Paid from</label><select className="input" value={f.method} onChange={(e) => set({ method: e.target.value as "CASH" | "BANK" })}><option value="CASH">Cash</option><option value="BANK">Bank transfer</option></select></div>
        <div className="field"><label>Reference (optional)</label><input className="input" value={f.reference} placeholder="Voucher / transfer no." onChange={(e) => set({ reference: e.target.value })} /></div>
        <div className="field"><label>Reason (optional)</label><input className="input" value={f.reason} placeholder="e.g. family emergency" onChange={(e) => set({ reason: e.target.value })} /></div>
      </div>
      {amount > 0 && monthly > 0 && (
        <div className={`adv-plan ${monthly > monthlySalary * 0.5 ? "warn" : ""}`}>
          AED {amount.toFixed(2)} paid now · AED {monthly.toFixed(2)} deducted each month · {months} payroll{months > 1 ? "s" : ""}: {fmt(f.startMonth)}{months > 1 ? ` → ${fmt(lastMonth)}` : ""}
          {monthly > monthlySalary * 0.5 && <div>That's more than half of the monthly salary (AED {monthlySalary.toFixed(2)}). Consider spreading it over more months.</div>}
        </div>
      )}
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn gold" disabled={busy || !(amount > 0) || !(monthly > 0)} onClick={() => void run(() => api("POST", `/hr/employees/${employeeId}/advances`, { date: f.date, amount, monthly, startMonth: f.startMonth, method: f.method, reference: f.reference || null, reason: f.reason || null }), () => { setOpen(false); setF((x) => ({ ...x, amount: "", monthly: "", reference: "", reason: "" })); router.refresh(); })}>{busy ? "Saving…" : "Give advance"}</button>
        <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
        {err && <span className="err">{err}</span>}
      </div>
      <p className="muted small" style={{ marginBottom: 0 }}>Booked in Accounting (Salary advances / {f.method === "CASH" ? "Cash" : "Bank"}) and shown on their ledger. Payroll deducts it automatically; you can change a month's amount on the payslip.</p>
    </div>
  );
}
