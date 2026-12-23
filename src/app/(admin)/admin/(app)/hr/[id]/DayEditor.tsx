"use client";

import { useState } from "react";
import { api } from "../../../_lib/api";
import { F, useAction } from "../../../_components/biz";

const STATUSES: [string, string][] = [["", "As the machine says"], ["PRESENT", "Present (set times)"], ["PAID_LEAVE", "Annual / paid leave"], ["SICK_LEAVE", "Sick leave (paid)"], ["UNPAID_LEAVE", "Unpaid leave"], ["ABSENT", "Absent"], ["OFF", "Day off"], ["HOLIDAY", "Holiday"]];

export function DayEditor({ employeeId, date, current }: { employeeId: string; date: string; current: { status: string; in: string | null; out: string | null; note: string | null; adjusted: boolean } }) {
  const [status, setStatus] = useState(current.adjusted ? (current.status === "PRESENT" ? "PRESENT" : current.status) : "");
  const [inT, setIn] = useState(current.in ?? "");
  const [outT, setOut] = useState(current.out ?? "");
  const [note, setNote] = useState(current.note ?? "");
  const { busy, err, run } = useAction();
  const save = (clear = false) => run(() => api("PUT", "/hr/attendance/adjust", clear ? { employeeId, date, status: null, inTime: null, outTime: null, note: "" } : { employeeId, date, status: status || (inT || outT ? "PRESENT" : null), inTime: status === "PRESENT" || !status ? inT || null : null, outTime: status === "PRESENT" || !status ? outT || null : null, note }), () => location.reload());
  return (
    <div className="col" style={{ gap: 10 }}>
      <F label="Status"><select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>{STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></F>
      {(status === "PRESENT" || status === "") && <div className="fgrid" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}><F label="In"><input className="input" type="time" value={inT} onChange={(e) => setIn(e.target.value)} /></F><F label="Out"><input className="input" type="time" value={outT} onChange={(e) => setOut(e.target.value)} /></F></div>}
      <F label="Reason"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Forgot to punch out, annual leave…" /></F>
      <div className="row"><button className="btn sm" disabled={busy} onClick={() => save()}>Save correction</button>{current.adjusted && <button className="btn sm ghost" disabled={busy} onClick={() => save(true)}>Undo correction</button>}</div>
      {err && <span className="err">{err}</span>}
    </div>
  );
}
