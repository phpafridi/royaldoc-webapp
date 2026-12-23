"use client";

import { useState } from "react";
import { api } from "../../../_lib/api";
import { F, todayDubai, useAction } from "../../../_components/biz";

export function PaymentForm({ id, balance, path }: { id: string; balance: number; path?: string }) {
  const [amount, setAmount] = useState(balance.toFixed(2));
  const [method, setMethod] = useState("BANK_TRANSFER");
  const [date, setDate] = useState(todayDubai());
  const [reference, setReference] = useState("");
  const { busy, err, run } = useAction();
  return (
    <div className="col">
      <div className="fgrid" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
        <F label="Amount (AED)"><input className="input mono" type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} /></F>
        <F label="Method"><select className="input" value={method} onChange={(e) => setMethod(e.target.value)}><option value="BANK_TRANSFER">Bank transfer</option><option value="CARD">Card</option><option value="CASH">Cash</option><option value="CHEQUE">Cheque</option></select></F>
        <F label="Date"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></F>
        <F label="Reference"><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transfer / cheque no." /></F>
      </div>
      <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => api("POST", path ?? `/business/sales-invoices/${id}/payments`, { amount: Number(amount), method, date, reference }))}>Record payment</button>{err && <span className="err">{err}</span>}</div>
    </div>
  );
}

export function VoidForm({ id }: { id: string }) {
  const [reason, setReason] = useState("");
  const { busy, err, run } = useAction();
  return (
    <details className="panel">
      <summary>Cancel invoice</summary>
      <div className="in col">
        <p className="muted small" style={{ margin: 0 }}>The entry is reversed in the books and any stock items go back to the store. The number stays used (shown as cancelled).</p>
        <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why? e.g. wrong customer" />
        <div className="row"><button className="btn danger" disabled={busy} onClick={() => run(() => api("POST", `/business/sales-invoices/${id}/void`, { reason }))}>Cancel invoice</button>{err && <span className="err">{err}</span>}</div>
      </div>
    </details>
  );
}
