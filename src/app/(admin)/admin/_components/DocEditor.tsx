"use client";

import { useState } from "react";
import { api } from "../_lib/api";
import { emptyLine, F, LineEditor, plusDays, todayDubai, useAction, type Line, type Option } from "./biz";

type Customer = { id: string; name: string };
type Init = { id?: string; customerId?: string; leadId?: string | null; date1?: string; date2?: string; notes?: string; terms?: string; lines?: Line[] };

/** Quotation or customer invoice form: customer, dates, lines, notes. */
export function DocEditor({ kind, customers, options, init }: { kind: "quote" | "invoice"; customers: Customer[]; options: Option[]; init: Init }) {
  const [customerId, setCustomerId] = useState(init.customerId ?? "");
  const [d1, setD1] = useState(init.date1 ?? (kind === "quote" ? plusDays(30) : todayDubai()));
  const [d2, setD2] = useState(init.date2 ?? plusDays(30));
  const [notes, setNotes] = useState(init.notes ?? "");
  const [terms, setTerms] = useState(init.terms ?? (kind === "quote" ? "Valid for 30 days. Prices in AED. 50% advance, balance on completion." : ""));
  const [lines, setLines] = useState<Line[]>(init.lines?.length ? init.lines : [emptyLine()]);
  const { busy, err, run, router } = useAction();
  const save = () => {
    const payload = kind === "quote"
      ? { customerId, leadId: init.leadId ?? null, validUntil: d1, notes, terms, lines }
      : { customerId, issueDate: d1, dueDate: d2, notes, lines };
    const base = kind === "quote" ? "/business/quotes" : "/business/sales-invoices";
    void run(() => api<{ id: string }>(init.id ? "PUT" : "POST", init.id ? `${base}/${init.id}` : base, payload), (r) => router.push(`/admin/${kind === "quote" ? "quotations" : "sales-invoices"}/${r.id}`));
  };
  return (
    <div className="card">
      <div className="fgrid" style={{ marginBottom: 16 }}>
        <F label="Customer" className="w2">
          <select className="input" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            <option value="">Choose a customer…</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </F>
        {kind === "quote" ? (
          <F label="Valid until"><input className="input" type="date" value={d1} onChange={(e) => setD1(e.target.value)} /></F>
        ) : (
          <>
            <F label="Invoice date"><input className="input" type="date" value={d1} onChange={(e) => setD1(e.target.value)} /></F>
            <F label="Due date"><input className="input" type="date" value={d2} onChange={(e) => setD2(e.target.value)} /></F>
          </>
        )}
      </div>
      <LineEditor lines={lines} setLines={setLines} options={options} />
      <div className="fgrid" style={{ marginTop: 16 }}>
        <F label="Notes for the customer" className="w2"><textarea className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></F>
        {kind === "quote" && <F label="Terms" className="w2"><textarea className="input" value={terms} onChange={(e) => setTerms(e.target.value)} /></F>}
      </div>
      <div className="row" style={{ marginTop: 14 }}>
        <button className="btn" disabled={busy} onClick={save}>{init.id ? "Save changes" : kind === "quote" ? "Create quotation" : "Save draft invoice"}</button>
        {!customers.length && <a className="muted" href="/admin/customers">Add a customer first ↗</a>}
        {err && <span className="err">{err}</span>}
      </div>
    </div>
  );
}
