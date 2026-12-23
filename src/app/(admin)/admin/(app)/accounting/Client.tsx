"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";
import { useAction } from "../../_components/biz";

type Acc = { id: string; code: string; name: string };

export function AccountForm({ edit }: { edit?: { id: string; code: string; name: string; type: string; description: string; active: boolean; system: boolean } }) {
  const [f, setF] = useState(edit ?? { code: "", name: "", type: "EXPENSE", description: "", active: true, system: false });
  const [open, setOpen] = useState(false);
  const { busy, err, run } = useAction();
  const body = (
    <div className="row wrap" style={{ gap: 8 }}>
      <input className="input mono" style={{ width: 90 }} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="6120" />
      <input className="input" style={{ width: 260 }} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Account name" />
      <select className="input" value={f.type} disabled={f.system} onChange={(e) => setF({ ...f, type: e.target.value })}>{["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((t) => <option key={t} value={t}>{t[0] + t.slice(1).toLowerCase()}</option>)}</select>
      {edit && !f.system && <label className="row small"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Active</label>}
      <button className="btn sm" disabled={busy} onClick={() => run(() => api(edit ? "PUT" : "POST", edit ? `/business/accounts/${edit.id}` : "/business/accounts", { code: f.code, name: f.name, type: f.type, description: f.description, active: f.active }), () => location.reload())}>{edit ? "Save" : "Add account"}</button>
      {err && <span className="err">{err}</span>}
    </div>
  );
  if (!edit) return body;
  return open ? body : <button className="btn sm ghost" onClick={() => setOpen(true)}>Edit</button>;
}

export function LockDate({ current }: { current: string }) {
  const [d, setD] = useState(current);
  const { busy, err, run } = useAction();
  return (
    <div className="row">
      <input className="input" type="date" value={d} onChange={(e) => setD(e.target.value)} />
      <button className="btn" disabled={busy} onClick={() => run(() => api("PUT", "/business/lock-date", { date: d || null }))}>Save lock date</button>
      {current && <button className="btn ghost" disabled={busy} onClick={() => run(() => api("PUT", "/business/lock-date", { date: null }))}>Unlock</button>}
      {err && <span className="err">{err}</span>}
    </div>
  );
}

/** Download a table on the page as CSV (opens in Excel). */
export function CsvButton({ name, rows }: { name: string; rows: (string | number)[][] }) {
  return (
    <button className="btn sm ghost" onClick={() => {
      const csv = rows.map((r) => r.map((c) => (typeof c === "number" ? c.toFixed(2) : `"${String(c).replace(/"/g, '""')}"`)).join(",")).join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
      a.download = `${name}.csv`;
      a.click();
    }}>Download CSV</button>
  );
}

export function PrintButton({ label = "Print / save as PDF" }: { label?: string }) {
  return <button className="btn sm ghost noprint" onClick={() => window.print()}>{label}</button>;
}

type Hit = { kind: string; id: string; name: string; sub: string; href: string; balance: number; owes: string };
const KIND: Record<string, string> = { EMPLOYEE: "Employee", VENDOR: "Supplier", CUSTOMER: "Customer", INSURER: "Insurer", ACCOUNT: "Account" };
const fmt = (n: number) => Math.abs(n).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Type a name → suggestions for every ledger (people, companies and accounts) with what's owed. */
export function LedgerSearch({ autoFocus = false }: { autoFocus?: boolean }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [i, setI] = useState(0);
  const seq = useRef(0);
  useEffect(() => {
    const t = q.trim();
    if (!t) { setHits([]); return; }
    const n = ++seq.current;
    setBusy(true);
    const h = setTimeout(() => {
      api<Hit[]>("GET", `/business/ledger-search?q=${encodeURIComponent(t)}`)
        .then((r) => { if (n === seq.current) { setHits(r); setI(0); } })
        .catch(() => { if (n === seq.current) setHits([]); })
        .finally(() => { if (n === seq.current) setBusy(false); });
    }, 180);
    return () => clearTimeout(h);
  }, [q]);
  const go = (h?: Hit) => { if (h) { setOpen(false); router.push(h.href); } };
  return (
    <div className="lsearch">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
      <input className="input" value={q} autoFocus={autoFocus} placeholder="Find a ledger: type a supplier, customer, employee, insurer or account…" aria-label="Find a ledger"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
          else if (e.key === "Enter") { e.preventDefault(); go(hits[i]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && q.trim() && (
        <div className="lsearch-list" role="listbox">
          {hits.map((h, k) => (
            <button type="button" key={h.kind + h.id} role="option" aria-selected={k === i} className={k === i ? "on" : ""} onMouseEnter={() => setI(k)} onMouseDown={(e) => e.preventDefault()} onClick={() => go(h)}>
              <span className={`lk ${h.kind.toLowerCase()}`}>{KIND[h.kind]}</span>
              <span className="ln"><b>{h.name}</b><small>{h.sub}</small></span>
              <span className="lb">{h.kind === "ACCOUNT" ? <><small>Balance</small><b>{h.balance < 0 ? `(${fmt(h.balance)})` : fmt(h.balance)}</b></> : Math.abs(h.balance) < 0.005 ? <small>Settled</small> : <><small>{h.balance > 0 ? h.owes : h.owes === "We owe" ? "Owes us" : "We owe"}</small><b className={h.balance > 0 ? "" : "neg"}>AED {fmt(h.balance)}</b></>}</span>
            </button>
          ))}
          {!hits.length && <div className="lsearch-empty">{busy ? "Searching…" : `Nothing found for “${q}”. Try part of the name, a phone number or an account code.`}</div>}
        </div>
      )}
    </div>
  );
}
