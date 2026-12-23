"use client";

import { useEffect, useState } from "react";
import { api } from "../../_lib/api";
import { useAction } from "../../_components/biz";

export type AdjustProps = {
  id: string; name: string; month: string;
  fixed: number; daily: number; unpaid: number;
  calc: { absentDays: number; absenceDeduction: number; lateDeduction: number; overtimePay: number; advancePlan: number };
  now: { absentDays: number; absenceDeduction: number; lateDeduction: number; overtimePay: number; otApproved: boolean; bonus: number; otherDeduction: number; advanceDeduction: number; note: string };
  manual: { absentDays?: number; absenceDeduction?: number; lateDeduction?: number; overtimePay?: number; reason?: string | null };
  owed: number; lateMin: number; otText: string;
};

const n2 = (x: number) => x.toFixed(2);
const parse = (s: string) => (s.trim() === "" ? null : Number(s));

/** Change any line of one payslip by hand, with the calculated value shown next to it and the take-home worked out live. */
export function AdjustSlip(p: AdjustProps) {
  const [open, setOpen] = useState(false);
  const has = Object.keys(p.manual).some((k) => k !== "reason");
  return (
    <>
      <button className={`btn sm ${has ? "" : "ghost"}`} onClick={() => setOpen(true)}>{has ? "✎ Adjusted" : "Adjust"}</button>
      {open && <Editor {...p} close={() => setOpen(false)} />}
    </>
  );
}

// outside Editor, so typing doesn't remount the inputs
function Row({ label, hint, children, changed }: { label: string; hint: string; children: React.ReactNode; changed?: boolean }) {
  return (
    <div className="adj-row">
      <div><div className="adj-l">{label}{changed && <span className="tag amber" style={{ marginLeft: 6 }}>by hand</span>}</div><div className="muted small">{hint}</div></div>
      <div>{children}</div>
    </div>
  );
}

function Editor(p: AdjustProps & { close: () => void }) {
  const s = (v: number | undefined) => (v === undefined ? "" : String(v));
  const [days, setDays] = useState(s(p.manual.absentDays));
  const [abs, setAbs] = useState(s(p.manual.absenceDeduction));
  const [late, setLate] = useState(s(p.manual.lateDeduction));
  const [payOt, setPayOt] = useState(p.now.otApproved);
  const [ot, setOt] = useState(s(p.manual.overtimePay));
  const [bonus, setBonus] = useState(p.now.bonus ? String(p.now.bonus) : "");
  const [other, setOther] = useState(p.now.otherDeduction ? String(p.now.otherDeduction) : "");
  const [adv, setAdv] = useState(String(p.now.advanceDeduction));
  const [note, setNote] = useState(p.now.note);
  const [reason, setReason] = useState(p.manual.reason ?? "");
  const { busy, err, run, router } = useAction();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && p.close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [p]);

  // live figures, worked out the same way as the server
  const dNum = parse(days);
  const absence = parse(abs) ?? (dNum !== null ? Math.round((dNum + p.unpaid) * p.daily * 100) / 100 : p.calc.absenceDeduction);
  const lateD = parse(late) ?? p.calc.lateDeduction;
  const otPay = parse(ot) ?? (payOt ? p.calc.overtimePay : 0);
  const b = Number(bonus || 0), o = Number(other || 0), a = Number(adv || 0);
  const net = Math.round((p.fixed + otPay + b - absence - lateD - o - a) * 100) / 100;
  const dirty = (cur: string, calc: number) => cur.trim() !== "" && Number(cur) !== calc;

  const save = () =>
    run(
      () =>
        api("PATCH", `/hr/payslips/${p.id}`, {
          absentDays: dNum, absenceDeduction: parse(abs), lateDeduction: parse(late),
          otApproved: payOt || parse(ot) !== null, overtimePay: parse(ot),
          bonus: b, otherDeduction: o,
          ...(a !== p.now.advanceDeduction ? { advanceDeduction: a } : {}),
          note: note || null, reason: reason || null,
        }),
      () => { p.close(); router.refresh(); },
    );
  const reset = () => run(() => api("PATCH", `/hr/payslips/${p.id}`, { reset: true }), () => { p.close(); router.refresh(); });

  return (
    <div className="adj-back" onMouseDown={(e) => e.target === e.currentTarget && p.close()}>
      <div className="adj-box card" role="dialog" aria-label={`Adjust ${p.name}'s pay`}>
        <div className="row between" style={{ marginBottom: 4 }}>
          <h3 style={{ margin: 0 }}>Adjust {p.name}&apos;s pay · {p.month}</h3>
          <button className="btn sm ghost" onClick={p.close} aria-label="Close">✕</button>
        </div>
        <p className="muted small" style={{ marginTop: 0 }}>Leave a box empty to use the calculated amount (shown in grey). What you type is kept even if you press Recalculate.</p>

        <div className="adj-sec">Taken off</div>
        <Row label="Absent days" hint={`From attendance: ${p.calc.absentDays} · 1 day = AED ${n2(p.daily)}`} changed={dirty(days, p.calc.absentDays)}>
          <input className="input mono" inputMode="numeric" placeholder={String(p.calc.absentDays)} value={days} onChange={(e) => setDays(e.target.value.replace(/[^\d]/g, ""))} />
        </Row>
        <Row label="Absence deduction" hint={`Calculated: AED ${n2(p.calc.absenceDeduction)}${p.unpaid ? ` (incl. ${p.unpaid} unpaid leave day${p.unpaid === 1 ? "" : "s"})` : ""}`} changed={dirty(abs, p.calc.absenceDeduction)}>
          <input className="input mono" inputMode="decimal" placeholder={n2(dNum !== null ? (dNum + p.unpaid) * p.daily : p.calc.absenceDeduction)} value={abs} onChange={(e) => setAbs(e.target.value)} />
        </Row>
        <Row label="Late / left early" hint={`${p.lateMin} min · calculated AED ${n2(p.calc.lateDeduction)}`} changed={dirty(late, p.calc.lateDeduction)}>
          <input className="input mono" inputMode="decimal" placeholder={n2(p.calc.lateDeduction)} value={late} onChange={(e) => setLate(e.target.value)} />
        </Row>
        <Row label="Other deduction" hint="Fines, damages, loans…">
          <input className="input mono" inputMode="decimal" placeholder="0.00" value={other} onChange={(e) => setOther(e.target.value)} />
        </Row>
        {(p.owed > 0 || p.now.advanceDeduction > 0) && (
          <Row label="Advance repayment" hint={`Owes AED ${n2(p.owed)} · ${p.calc.advancePlan > 0 ? `planned this month: AED ${n2(Math.min(p.calc.advancePlan, p.owed))}` : "no repayment planned this month"}`} changed={a !== Math.min(p.calc.advancePlan, p.owed)}>
            <input className="input mono" inputMode="decimal" value={adv} onChange={(e) => setAdv(e.target.value)} />
          </Row>
        )}

        <div className="adj-sec">Added</div>
        <Row label="Overtime" hint={p.calc.overtimePay ? `${p.otText} · calculated AED ${n2(p.calc.overtimePay)}` : "No overtime from attendance"} changed={dirty(ot, p.calc.overtimePay)}>
          <div className="row" style={{ gap: 8 }}>
            <label className="row small" style={{ gap: 4, whiteSpace: "nowrap" }}><input type="checkbox" checked={payOt || parse(ot) !== null} onChange={(e) => { setPayOt(e.target.checked); if (!e.target.checked) setOt(""); }} /> Pay</label>
            <input className="input mono" inputMode="decimal" placeholder={n2(p.calc.overtimePay)} value={ot} onChange={(e) => { setOt(e.target.value); if (e.target.value) setPayOt(true); }} />
          </div>
        </Row>
        <Row label="Bonus" hint="Extra pay this month">
          <input className="input mono" inputMode="decimal" placeholder="0.00" value={bonus} onChange={(e) => setBonus(e.target.value)} />
        </Row>

        <div className="adj-sum">
          <div><span>Salary</span><span className="mono">{n2(p.fixed)}</span></div>
          {otPay > 0 && <div><span>+ Overtime</span><span className="mono">{n2(otPay)}</span></div>}
          {b > 0 && <div><span>+ Bonus</span><span className="mono">{n2(b)}</span></div>}
          {absence > 0 && <div><span>− Absence</span><span className="mono">{n2(absence)}</span></div>}
          {lateD > 0 && <div><span>− Late / early</span><span className="mono">{n2(lateD)}</span></div>}
          {o > 0 && <div><span>− Other deduction</span><span className="mono">{n2(o)}</span></div>}
          {a > 0 && <div><span>− Advance repayment</span><span className="mono">{n2(a)}</span></div>}
          <div className="adj-net"><span>Take-home pay</span><span className="mono" style={{ color: net < 0 ? "var(--red)" : undefined }}>AED {n2(net)}</span></div>
        </div>

        <div className="fgrid" style={{ marginTop: 10 }}>
          <div className="field w2"><label>Note on payslip (the employee sees this)</label><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2 days sick leave paid" /></div>
          <div className="field w2"><label>Reason for the change (only staff see this)</label><input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="e.g. biometric missed his punches on 4 and 5 Nov" /></div>
        </div>
        <div className="row between" style={{ marginTop: 12 }}>
          <button className="btn ghost" disabled={busy} onClick={() => { if (window.confirm("Put every line back to the calculated amount? Bonus, other deduction and note stay.")) void reset(); }}>Undo hand changes</button>
          <div className="row" style={{ gap: 8 }}>
            {err && <span className="err">{err}</span>}
            <button className="btn ghost" onClick={p.close}>Cancel</button>
            <button className="btn gold" disabled={busy || net < 0} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
