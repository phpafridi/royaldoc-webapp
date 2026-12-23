"use client";

import { useState } from "react";
import { api } from "../../../_lib/api";
import { useAction } from "../../../_components/biz";
import { LeadFields, leadPayload, type LeadForm } from "../Forms";

const KINDS: [string, string][] = [["call", "☎ Call"], ["whatsapp", "✆ WhatsApp"], ["email", "✉ Email"], ["meeting", "◉ Meeting"], ["note", "✎ Note"]];
const OUTCOMES: Record<string, [string, string][]> = {
  call: [["answered", "Answered"], ["no_answer", "No answer"], ["busy", "Busy"], ["call_back", "Asked to call back"], ["interested", "Interested"], ["not_interested", "Not interested"], ["wrong_number", "Wrong number"]],
  whatsapp: [["answered", "Replied"], ["no_answer", "No reply yet"], ["interested", "Interested"], ["not_interested", "Not interested"]],
  email: [["answered", "Replied"], ["no_answer", "No reply yet"]],
  meeting: [["interested", "Went well"], ["not_interested", "Not interested"]],
  note: [],
};
/** Dubai date-time for <input type="datetime-local"> */
const local = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 16);
function at(days: number, hour: number) {
  const d = new Date(Date.now() + 4 * 3600000);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(hour, 0, 0, 0);
  return new Date(d.getTime() - 4 * 3600000);
}

/** Log a call / WhatsApp / meeting / note: what happened, a comment, and when to follow up next. */
export function LogActivity({ leadId, nextAction }: { leadId: string; nextAction?: string | null }) {
  const [kind, setKind] = useState("call");
  const [outcome, setOutcome] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [next, setNext] = useState(local(at(1, 10)));
  const [nextWhat, setNextWhat] = useState(nextAction || "Call back");
  const [noNext, setNoNext] = useState(false);
  const { busy, err, run } = useAction();
  const outs = OUTCOMES[kind] ?? [];
  const quick: [string, Date][] = [["In 2 hours", new Date(Date.now() + 2 * 3600000)], ["Tomorrow 10:00", at(1, 10)], ["In 3 days", at(3, 10)], ["Next week", at(7, 10)]];
  const save = () => run(
    () => api("POST", `/business/leads/${leadId}/activity`, {
      kind, outcome: outcome ?? undefined,
      body: body.trim() || (outcome ? (outs.find((o) => o[0] === outcome)?.[1] ?? outcome) : ""),
      nextActionAt: noNext ? null : new Date(`${next}:00+04:00`).toISOString(),
      nextAction: noNext ? undefined : nextWhat,
    }),
    () => { setBody(""); setOutcome(null); location.reload(); },
  );
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="act-kinds">
        {KINDS.map(([k, l]) => <button key={k} className={`btn sm ${kind === k ? "" : "ghost"}`} onClick={() => { setKind(k); setOutcome(null); setNextWhat(k === "meeting" ? "Send the quotation" : k === "whatsapp" ? "WhatsApp again" : "Call back"); }}>{l}</button>)}
      </div>
      {outs.length ? (
        <div className="act-out">{outs.map(([k, l]) => <button key={k} type="button" className={outcome === k ? "on" : ""} onClick={() => setOutcome(outcome === k ? null : k)}>{l}</button>)}</div>
      ) : null}
      <textarea className="input" style={{ minHeight: 74 }} value={body} onChange={(e) => setBody(e.target.value)} placeholder={kind === "call" ? "Comments — what did they say? Price, dates, who decides…" : "What was said or agreed?"} />
      <div>
        <div className="act-next">
          <label className="field" style={{ margin: 0 }}><span className="muted small">Next follow-up</span><input className="input" disabled={noNext} value={nextWhat} onChange={(e) => setNextWhat(e.target.value)} placeholder="Call back" /></label>
          <label className="field" style={{ margin: 0 }}><span className="muted small">When</span><input className="input" type="datetime-local" disabled={noNext} value={next} onChange={(e) => setNext(e.target.value)} /></label>
          <label className="row" style={{ gap: 6, height: 40 }}><input type="checkbox" checked={noNext} onChange={(e) => setNoNext(e.target.checked)} /> <span className="small">No follow-up</span></label>
        </div>
        {!noNext ? <div className="act-quick">{quick.map(([l, d]) => <button type="button" key={l} onClick={() => setNext(local(d))}>{l}</button>)}</div> : null}
      </div>
      <div className="row"><button className="btn" disabled={busy || (!body.trim() && !outcome)} onClick={save}>Save activity</button>{err && <span className="err">{err}</span>}</div>
    </div>
  );
}

export function EditLead({ id, initial, staff }: { id: string; initial: LeadForm; staff: { id: string; name: string }[] }) {
  const [f, setF] = useState(initial);
  const { busy, err, run } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <details className="panel">
      <summary>Edit lead</summary>
      <div className="in">
        <LeadFields f={f} set={(p) => { setF({ ...f, ...p }); setSaved(false); }} staff={staff} />
        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn" disabled={busy} onClick={() => run(() => api("PUT", `/business/leads/${id}`, leadPayload(f)), () => { setSaved(true); location.reload(); })}>Save</button>
          {saved && <span className="muted">Saved</span>}{err && <span className="err">{err}</span>}
        </div>
      </div>
    </details>
  );
}

export function QuoteFromLead({ leadId }: { leadId: string }) {
  const { busy, err, run, router } = useAction();
  return (
    <span className="col" style={{ gap: 4 }}>
      <button className="btn gold" disabled={busy} onClick={() => run(() => api<{ id: string }>("POST", `/business/leads/${leadId}/customer`), (c) => router.push(`/admin/quotations/new?customer=${c.id}&lead=${leadId}`))}>Create quotation</button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}
