"use client";

import { useMemo, useState } from "react";
import { api } from "../../_lib/api";
import { aed2, F, todayDubai, useAction } from "../../_components/biz";

export type Acc = { id: string; code: string; name: string; type: string };
export type PartyOpt = { type: "VENDOR" | "CUSTOMER" | "EMPLOYEE" | "INSURER"; id: string; name: string; sub: string };
export type ELine = { accountId: string; debit: string; credit: string; label: string; partner: string; partyType?: PartyOpt["type"] | null; partyId?: string | null };
const blank = (): ELine => ({ accountId: "", debit: "", credit: "", label: "", partner: "", partyType: null, partyId: null });

/** Type a name → pick the supplier, customer, employee or insurer, so the line shows in their ledger. */
function PartyPicker({ parties, line, onPick }: { parties: PartyOpt[]; line: ELine; onPick: (p: Partial<ELine>) => void }) {
  const [open, setOpen] = useState(false);
  const q = line.partner.trim().toLowerCase();
  const hits = useMemo(() => (q.length < 1 ? parties.slice(0, 8) : parties.filter((p) => p.name.toLowerCase().includes(q) || p.sub.toLowerCase().includes(q)).slice(0, 8)), [parties, q]);
  return (
    <div className="pp">
      <input className="input" style={line.partyType ? { paddingRight: 96 } : undefined} value={line.partner} placeholder="Type a name (optional)" onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => onPick({ partner: e.target.value, partyType: null, partyId: null })} />
      {line.partyType && <span className="pp-tag" title="Linked: this line shows in their ledger">{line.partyType === "VENDOR" ? "supplier" : line.partyType.toLowerCase()} ✓</span>}
      {open && hits.length > 0 && (
        <div className="pp-list">
          {hits.map((p) => <button type="button" key={`${p.type}:${p.id}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick({ partner: p.name, partyType: p.type, partyId: p.id }); setOpen(false); }}><b>{p.name}</b><span>{p.sub}</span></button>)}
        </div>
      )}
    </div>
  );
}
const TYPES: [string, string][] = [["ASSET", "Assets"], ["LIABILITY", "Liabilities"], ["EQUITY", "Equity"], ["INCOME", "Income"], ["EXPENSE", "Expenses"]];

/** Ready-made two-line entries: [label, debit account code, credit account code, description]. */
export const TEMPLATES: [string, string, string, string][] = [
  ["Owner puts money into the business", "1010", "3000", "Owner capital introduced"],
  ["Opening bank balance", "1010", "3000", "Opening bank balance"],
  ["Move money from bank to petty cash", "1000", "1010", "Cash withdrawn for petty cash"],
  ["Deposit cash into the bank", "1010", "1000", "Cash deposited to bank"],
  ["Salary advance to an employee", "1400", "1010", "Salary advance"],
  ["Bank charges", "6080", "1010", "Bank charges"],
  ["Pay VAT to the FTA", "2100", "1010", "VAT paid to FTA"],
  ["Buy medical equipment (asset)", "1500", "1010", "Equipment purchase"],
  ["Owner takes money out", "3000", "1010", "Owner drawings"],
];

export function EntryEditor({ accounts, parties = [], mode, entryId, initial }: { accounts: Acc[]; parties?: PartyOpt[]; mode: "new" | "edit" | "correct"; entryId?: string; initial?: { date: string; memo: string; lines: ELine[] } }) {
  const [date, setDate] = useState(initial?.date ?? todayDubai());
  const [memo, setMemo] = useState(initial?.memo ?? "");
  const [lines, setLines] = useState<ELine[]>(initial?.lines?.length ? initial.lines : [blank(), blank()]);
  const { busy, err, run, router } = useAction();
  const set = (i: number, p: Partial<ELine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const byCode = (c: string) => accounts.find((a) => a.code === c)?.id ?? "";
  const useTemplate = (i: number) => {
    const t = TEMPLATES[i];
    if (!t) return;
    const amount = lines.find((l) => Number(l.debit || l.credit))?.debit || "";
    setMemo(t[3]);
    setLines([{ ...blank(), accountId: byCode(t[1]), debit: amount }, { ...blank(), accountId: byCode(t[2]), credit: amount }]);
  };
  const dr = lines.reduce((s, l) => s + Number(l.debit || 0), 0), cr = lines.reduce((s, l) => s + Number(l.credit || 0), 0);
  const diff = Math.round((dr - cr) * 100) / 100;
  const save = () => {
    const payload = { date, memo, lines: lines.filter((l) => l.accountId && (Number(l.debit) || Number(l.credit))).map((l) => ({ accountId: l.accountId, debit: Number(l.debit || 0), credit: Number(l.credit || 0), label: l.label, partner: l.partner, partyType: l.partyType ?? null, partyId: l.partyId ?? null })) };
    if (mode === "new") void run(() => api<{ id: string }>("POST", "/business/journal", payload), (r) => router.push(`/admin/accounting/entry/${r.id}`));
    else if (mode === "edit") void run(() => api("PUT", `/business/journal/${entryId}`, payload), () => router.push(`/admin/accounting/entry/${entryId}`));
    else void run(() => api<{ id: string }>("POST", `/business/journal/${entryId}/correct`, payload), (r) => router.push(`/admin/accounting/entry/${r.id}`));
  };
  return (
    <div className="card col" style={{ gap: 14 }}>
      {mode === "new" && (
        <F label="Start from a template (optional)">
          <select className="input" defaultValue="" onChange={(e) => useTemplate(Number(e.target.value))}>
            <option value="">Blank entry — choose accounts yourself</option>
            {TEMPLATES.map((t, i) => <option key={i} value={i}>{t[0]}</option>)}
          </select>
        </F>
      )}
      {mode === "correct" && <div className="warn-banner">The original entry will be cancelled by its mirror image, and the lines below posted as the corrected version — both on the date you choose. Change accounts or amounts as needed.</div>}
      <div className="fgrid">
        <F label="Date"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></F>
        <F label="Description" className="w2"><input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="What is this entry for?" /></F>
      </div>
      <table className="lines">
        <thead><tr><th style={{ width: "30%" }}>Account</th><th>Note</th><th style={{ width: "22%" }}>Supplier / customer / employee</th><th className="num" style={{ width: 130 }}>Debit</th><th className="num" style={{ width: 130 }}>Credit</th><th style={{ width: 34 }} /></tr></thead>
        <tbody>
          {lines.map((l, i) => (
            <tr key={i}>
              <td><select className="input" value={l.accountId} onChange={(e) => set(i, { accountId: e.target.value })}><option value="">Choose an account…</option>{TYPES.map(([t, label]) => <optgroup key={t} label={label}>{accounts.filter((a) => a.type === t).map((a) => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}</optgroup>)}</select></td>
              <td><input className="input" value={l.label} onChange={(e) => set(i, { label: e.target.value })} /></td>
              <td><PartyPicker parties={parties} line={l} onPick={(p) => set(i, p)} /></td>
              <td><input className="input mono" style={{ textAlign: "right" }} type="number" min={0} step="0.01" value={l.debit} onChange={(e) => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} /></td>
              <td><input className="input mono" style={{ textAlign: "right" }} type="number" min={0} step="0.01" value={l.credit} onChange={(e) => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} /></td>
              <td><button className="btn sm ghost" title="Remove line" disabled={lines.length <= 2} onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button></td>
            </tr>
          ))}
          <tr>
            <td><button className="btn sm ghost" onClick={() => setLines([...lines, blank()])}>+ Add line</button>{diff !== 0 && <button className="btn sm ghost" style={{ marginLeft: 6 }} onClick={() => { const i = lines.findIndex((l) => !l.debit && !l.credit); const fix = diff > 0 ? { credit: diff.toFixed(2), debit: "" } : { debit: (-diff).toFixed(2), credit: "" }; if (i >= 0) set(i, fix); else setLines([...lines, { ...blank(), ...fix }]); }}>Balance it</button>}</td>
            <td colSpan={2} className="muted" style={{ textAlign: "right", paddingTop: 14 }}>Totals</td>
            <td className="num" style={{ paddingTop: 14 }}><b>{dr.toFixed(2)}</b></td><td className="num" style={{ paddingTop: 14 }}><b>{cr.toFixed(2)}</b></td><td />
          </tr>
        </tbody>
      </table>
      <div className="row">
        <button className="btn gold" disabled={busy} onClick={save}>{mode === "new" ? "Post entry" : mode === "edit" ? "Save changes" : "Post correction"}</button>
        {diff !== 0 ? <span className="err">Out of balance by {aed2(Math.abs(diff))} — debits must equal credits</span> : dr > 0 ? <span className="muted">Balanced ✓</span> : null}
        {err && <span className="err">{err}</span>}
      </div>
      <p className="muted small" style={{ margin: 0 }}>Debit increases assets and expenses; credit increases income, liabilities and equity. Example: owner puts AED 50,000 in the bank → Debit “Bank”, Credit “Owner&apos;s capital”.</p>
    </div>
  );
}

/** Switches the entry page between viewing and editing / correcting. */
export function EntryActions({ accounts, parties, entryId, canEdit, canCorrect, initial }: { accounts: Acc[]; parties: PartyOpt[]; entryId: string; canEdit: boolean; canCorrect: boolean; initial: { date: string; memo: string; lines: ELine[] } }) {
  const [mode, setMode] = useState<"view" | "edit" | "correct">("view");
  const { busy, err, run } = useAction();
  if (mode !== "view") return (
    <div className="col" style={{ gap: 10 }}>
      <div className="row between"><h3 style={{ margin: 0 }}>{mode === "edit" ? "Edit entry" : "Correct entry"}</h3><button className="btn sm ghost" onClick={() => setMode("view")}>Cancel</button></div>
      <EntryEditor accounts={accounts} parties={parties} mode={mode} entryId={entryId} initial={mode === "correct" ? { ...initial, date: todayDubai(), memo: `Correction: ${initial.memo}` } : initial} />
    </div>
  );
  return (
    <div className="row">
      {canEdit && <button className="btn gold" onClick={() => setMode("edit")}>Edit entry</button>}
      {canCorrect && <button className="btn gold" onClick={() => setMode("correct")}>Correct this entry</button>}
      {canEdit && <button className="btn ghost" disabled={busy} onClick={() => { if (window.confirm("Post a reversal of this entry? It cancels it out; both stay on record.")) void run(() => api("POST", `/business/journal/${entryId}/reverse`)); }}>Reverse</button>}
      {err && <span className="err">{err}</span>}
    </div>
  );
}
