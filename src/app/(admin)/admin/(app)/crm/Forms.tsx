"use client";

import { useEffect, useState } from "react";
import { api } from "../../_lib/api";
import { useAction } from "../../_components/biz";

const SOURCES = ["Phone", "WhatsApp", "Website", "Referral", "Hotel", "Corporate", "Insurance", "Walk-in", "Social media", "Other"];
export type LeadForm = { title: string; name: string; company: string; phone: string; email: string; source: string; interest: string; value: string; ownerId: string; nextAction: string; nextActionAt: string; notes: string };
const blank: LeadForm = { title: "", name: "", company: "", phone: "", email: "", source: "Phone", interest: "", value: "", ownerId: "", nextAction: "Call back", nextActionAt: "", notes: "" };

/** Lead form: grouped, two roomy columns. Used in the New lead panel and when editing a lead. */
export function LeadFields({ f, set, staff }: { f: LeadForm; set: (p: Partial<LeadForm>) => void; staff: { id: string; name: string }[] }) {
  return (
    <div className="lf">
      <section>
        <h4>The enquiry</h4>
        <label className="lf-f full"><span>What do they need? <i>*</i></span><input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Post-surgery nursing for 2 weeks" /></label>
        <label className="lf-f"><span>Service of interest</span><input className="input" value={f.interest} onChange={(e) => set({ interest: e.target.value })} placeholder="e.g. Nurse on Call" /></label>
        <label className="lf-f"><span>Expected value</span><div className="lf-money"><em>AED</em><input className="input mono" type="number" min={0} value={f.value} onChange={(e) => set({ value: e.target.value })} placeholder="0" /></div></label>
      </section>
      <section>
        <h4>Contact</h4>
        <label className="lf-f"><span>Contact person <i>*</i></span><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} placeholder="Full name" /></label>
        <label className="lf-f"><span>Company / hotel <small>optional</small></span><input className="input" value={f.company} onChange={(e) => set({ company: e.target.value })} placeholder="Leave empty for a family" /></label>
        <label className="lf-f"><span>Phone</span><input className="input" type="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="+971 50 123 4567" /></label>
        <label className="lf-f"><span>Email</span><input className="input" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} placeholder="name@example.com" /></label>
      </section>
      <section>
        <h4>Where did it come from?</h4>
        <div className="lf-chips full" role="radiogroup" aria-label="Source">
          {SOURCES.map((s) => <button type="button" key={s} role="radio" aria-checked={f.source === s} className={f.source === s ? "on" : ""} onClick={() => set({ source: s })}>{s}</button>)}
        </div>
      </section>
      <section>
        <h4>Next step</h4>
        <label className="lf-f"><span>What to do</span><input className="input" value={f.nextAction} onChange={(e) => set({ nextAction: e.target.value })} placeholder="Call back" /></label>
        <label className="lf-f"><span>When</span><input className="input" type="datetime-local" value={f.nextActionAt} onChange={(e) => set({ nextActionAt: e.target.value })} /></label>
        <label className="lf-f"><span>Owner</span><select className="input" value={f.ownerId} onChange={(e) => set({ ownerId: e.target.value })}><option value="">Me</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </section>
      <section>
        <h4>Notes</h4>
        <label className="lf-f full"><span className="sr">Notes</span><textarea className="input" rows={3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} placeholder="Anything useful: condition, preferred times, who decides…" /></label>
      </section>
    </div>
  );
}

export const leadPayload = (f: LeadForm) => ({
  title: f.title, name: f.name, company: f.company, phone: f.phone, email: f.email, source: f.source, interest: f.interest,
  value: f.value ? Number(f.value) : null, ownerId: f.ownerId || null, nextAction: f.nextAction,
  nextActionAt: f.nextActionAt ? new Date(`${f.nextActionAt}:00+04:00`).toISOString() : null, notes: f.notes,
});

/** "+ New lead" button → side panel with the form. */
export function NewLead({ staff }: { staff: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<LeadForm>(blank);
  const { busy, err, run } = useAction();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const ready = f.title.trim().length >= 3 && f.name.trim().length >= 2 && (f.phone.trim() || f.email.trim());
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>+ New lead</button>
      {open && (
        <div className="sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <aside className="sheet" role="dialog" aria-modal="true" aria-label="New lead">
            <header>
              <div><h2>New lead</h2><p>Add an enquiry by phone, WhatsApp, a hotel or a walk-in. It starts in New.</p></div>
              <button className="iconx" aria-label="Close" onClick={() => setOpen(false)}>✕</button>
            </header>
            <div className="sheet-body"><LeadFields f={f} set={(p) => setF({ ...f, ...p })} staff={staff} /></div>
            <footer>
              {err ? <span className="err" style={{ flex: 1 }}>{err}</span> : <span className="muted small" style={{ flex: 1 }}>{ready ? "Ready to add" : "Needs: what they need, a name, and a phone or email"}</span>}
              <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
              <button className="btn gold" disabled={busy || !ready} onClick={() => run(() => api("POST", "/business/leads", leadPayload(f)), () => { setF(blank); location.reload(); })}>Add to pipeline</button>
            </footer>
          </aside>
        </div>
      )}
    </>
  );
}

export function StageSelect({ id, stage }: { id: string; stage: string }) {
  const { busy, err, run } = useAction();
  return (
    <span title={err}>
      <select className="input" style={{ height: 28, fontSize: 12, padding: "0 6px", borderColor: err ? "var(--red)" : undefined }} disabled={busy} value={stage} onChange={(e) => {
        const to = e.target.value;
        const lostReason = to === "LOST" ? window.prompt("Why was it lost? (price, chose another provider, no longer needed…)") ?? "" : undefined;
        if (to === "LOST" && !lostReason) return;
        void run(() => api("PUT", `/business/leads/${id}/stage`, { stage: to, lostReason }));
      }}>
        {["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"].map((s) => <option key={s} value={s}>{s[0] + s.slice(1).toLowerCase()}</option>)}
      </select>
    </span>
  );
}
