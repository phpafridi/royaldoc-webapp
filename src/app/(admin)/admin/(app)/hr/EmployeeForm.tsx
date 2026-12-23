"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { F, todayDubai, useAction } from "../../_components/biz";

export type Emp = {
  id?: string; code: string; deviceId: string; name: string; userId: string; designation: string; department: string; nationality: string; emiratesId: string; laborCardNo: string;
  joinDate: string; leftDate: string; phone: string; email: string; payMethod: "BANK" | "CASH"; bankName: string; iban: string; routingCode: string;
  basic: number; housing: number; transport: number; otherAllowance: number; shiftStart: string; shiftEnd: string; breakMin: number; weeklyOff: number[];
  noDeductions: boolean; noOvertime: boolean; active: boolean; notes: string;
};
export const blankEmp = (): Emp => ({ code: "", deviceId: "", name: "", userId: "", designation: "", department: "", nationality: "", emiratesId: "", laborCardNo: "", joinDate: todayDubai(), leftDate: "", phone: "", email: "", payMethod: "BANK", bankName: "", iban: "", routingCode: "", basic: 0, housing: 0, transport: 0, otherAllowance: 0, shiftStart: "09:00", shiftEnd: "18:00", breakMin: 60, weeklyOff: [0], noDeductions: false, noOvertime: false, active: true, notes: "" });
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function EmployeeForm({ edit, accounts }: { edit?: Emp; accounts: { id: string; name: string; role: string }[] }) {
  const [f, setF] = useState<Emp>(edit ?? blankEmp());
  const { busy, err, run } = useAction();
  const set = (p: Partial<Emp>) => setF({ ...f, ...p });
  const n = (v: string) => (v === "" ? 0 : Number(v));
  const body = (
    <div className="col" style={{ gap: 16 }}>
      <div>
        <h4 style={{ margin: "0 0 8px", color: "var(--navy)" }}>Person</h4>
        <div className="fgrid">
          <F label="Full name" className="w2"><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} /></F>
          <F label="Employee no."><input className="input mono" value={f.code} onChange={(e) => set({ code: e.target.value })} placeholder="E-014" /></F>
          <F label="ID on the biometric machine"><input className="input mono" value={f.deviceId} onChange={(e) => set({ deviceId: e.target.value })} placeholder="AC-No. / User ID" /></F>
          <F label="Designation"><input className="input" value={f.designation} onChange={(e) => set({ designation: e.target.value })} placeholder="Registered Nurse" /></F>
          <F label="Department"><input className="input" value={f.department} onChange={(e) => set({ department: e.target.value })} placeholder="Nursing" /></F>
          <F label="Joined"><input className="input" type="date" value={f.joinDate} onChange={(e) => set({ joinDate: e.target.value })} /></F>
          <F label="Left (if leaving)"><input className="input" type="date" value={f.leftDate} onChange={(e) => set({ leftDate: e.target.value })} /></F>
          <F label="Phone"><input className="input" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></F>
          <F label="Email"><input className="input" value={f.email} onChange={(e) => set({ email: e.target.value })} /></F>
          <F label="Nationality"><input className="input" value={f.nationality} onChange={(e) => set({ nationality: e.target.value })} /></F>
          <F label="Emirates ID"><input className="input mono" value={f.emiratesId} onChange={(e) => set({ emiratesId: e.target.value })} placeholder="784-…" /></F>
          <F label="Linked platform account" className="w2"><select className="input" value={f.userId} onChange={(e) => set({ userId: e.target.value })}><option value="">None</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name} · {a.role.toLowerCase()}</option>)}</select></F>
        </div>
      </div>
      <div>
        <h4 style={{ margin: "0 0 8px", color: "var(--navy)" }}>Salary (monthly, AED)</h4>
        <div className="fgrid">
          <F label="Basic"><input className="input mono" type="number" min={0} value={f.basic || ""} onChange={(e) => set({ basic: n(e.target.value) })} /></F>
          <F label="Housing"><input className="input mono" type="number" min={0} value={f.housing || ""} onChange={(e) => set({ housing: n(e.target.value) })} /></F>
          <F label="Transport"><input className="input mono" type="number" min={0} value={f.transport || ""} onChange={(e) => set({ transport: n(e.target.value) })} /></F>
          <F label="Other allowance"><input className="input mono" type="number" min={0} value={f.otherAllowance || ""} onChange={(e) => set({ otherAllowance: n(e.target.value) })} /></F>
          <F label="Paid by"><select className="input" value={f.payMethod} onChange={(e) => set({ payMethod: e.target.value as Emp["payMethod"] })}><option value="BANK">Bank (WPS)</option><option value="CASH">Cash</option></select></F>
          {f.payMethod === "BANK" && <>
            <F label="IBAN"><input className="input mono" value={f.iban} onChange={(e) => set({ iban: e.target.value })} placeholder="AE07 0331 2345 6789 0123 456" /></F>
            <F label="Bank"><input className="input" value={f.bankName} onChange={(e) => set({ bankName: e.target.value })} /></F>
            <F label="Bank routing code (9 digits)"><input className="input mono" value={f.routingCode} onChange={(e) => set({ routingCode: e.target.value })} /></F>
            <F label="Labour card person ID (14 digits)" className="w2"><input className="input mono" value={f.laborCardNo} onChange={(e) => set({ laborCardNo: e.target.value })} /></F>
          </>}
          <div className="w2 muted small" style={{ alignSelf: "end" }}>Monthly total: <b>AED {(f.basic + f.housing + f.transport + f.otherAllowance).toLocaleString()}</b> · daily rate AED {((f.basic + f.housing + f.transport + f.otherAllowance) / 30).toFixed(2)}</div>
        </div>
      </div>
      <div>
        <h4 style={{ margin: "0 0 8px", color: "var(--navy)" }}>Working time</h4>
        <div className="fgrid">
          <F label="Shift starts"><input className="input" type="time" value={f.shiftStart} onChange={(e) => set({ shiftStart: e.target.value })} /></F>
          <F label="Shift ends"><input className="input" type="time" value={f.shiftEnd} onChange={(e) => set({ shiftEnd: e.target.value })} /></F>
          <F label="Break (minutes, unpaid)"><input className="input mono" type="number" min={0} value={f.breakMin} onChange={(e) => set({ breakMin: n(e.target.value) })} /></F>
          <F label="Weekly day(s) off"><div className="row" style={{ gap: 4, flexWrap: "wrap" }}>{DAYS.map((d, i) => { const on = f.weeklyOff.includes(i); return <button key={d} type="button" className={`btn sm ${on ? "" : "ghost"}`} style={{ padding: "0 8px" }} onClick={() => set({ weeklyOff: on ? f.weeklyOff.filter((x) => x !== i) : [...f.weeklyOff, i] })}>{d}</button>; })}</div></F>
          <label className="row small w2"><input type="checkbox" checked={f.noDeductions} onChange={(e) => set({ noDeductions: e.target.checked })} /> Never deduct for lateness or absence (e.g. managers)</label>
          <label className="row small w2"><input type="checkbox" checked={f.noOvertime} onChange={(e) => set({ noOvertime: e.target.checked })} /> No overtime pay (e.g. senior staff)</label>
          {edit && <label className="row small"><input type="checkbox" checked={f.active} onChange={(e) => set({ active: e.target.checked })} /> Active</label>}
        </div>
      </div>
      <F label="Notes"><textarea className="input" value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></F>
      <div className="row">
        <button className="btn" disabled={busy} onClick={() => run(() => api(edit ? "PUT" : "POST", edit ? `/hr/employees/${edit.id}` : "/hr/employees", { ...f, id: undefined, leftDate: f.leftDate || null, deviceId: f.deviceId || null, userId: f.userId || null }), () => location.reload())}>{edit ? "Save employee" : "Add employee"}</button>
        {err && <span className="err">{err}</span>}
      </div>
    </div>
  );
  return edit ? <details className="panel"><summary>Edit details &amp; salary</summary><div className="in">{body}</div></details> : <details className="panel"><summary>New employee</summary><div className="in">{body}</div></details>;
}
