"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { F, useAction } from "../../_components/biz";

export function EventForm({ date, staff }: { date: string; staff: { id: string; name: string; role: string }[] }) {
  const [f, setF] = useState({ title: "", kind: "MEETING", date, endDate: date, start: "10:00", end: "11:00", allDay: false, location: "", notes: "", attendeeIds: [] as string[] });
  const { busy, err, run } = useAction();
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  return (
    <details className="panel">
      <summary>New event</summary>
      <div className="in col">
        <F label="Title"><input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Clinical meeting, BLS training, annual leave…" /></F>
        <div className="fgrid" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)" }}>
          <F label="Type"><select className="input" value={f.kind} onChange={(e) => set({ kind: e.target.value, allDay: e.target.value === "LEAVE" ? true : f.allDay })}><option value="MEETING">Meeting</option><option value="TRAINING">Training</option><option value="LEAVE">Leave / day off</option><option value="REMINDER">Reminder</option><option value="OTHER">Other</option></select></F>
          <label className="row small" style={{ alignSelf: "end", height: 40 }}><input type="checkbox" checked={f.allDay} onChange={(e) => set({ allDay: e.target.checked })} /> All day</label>
          <F label="From"><input className="input" type="date" value={f.date} onChange={(e) => set({ date: e.target.value, endDate: e.target.value > f.endDate ? e.target.value : f.endDate })} /></F>
          <F label="To"><input className="input" type="date" value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} /></F>
          {!f.allDay && <F label="Starts"><input className="input" type="time" step={900} value={f.start} onChange={(e) => set({ start: e.target.value })} /></F>}
          {!f.allDay && <F label="Ends"><input className="input" type="time" step={900} value={f.end} onChange={(e) => set({ end: e.target.value })} /></F>}
        </div>
        <F label="Location"><input className="input" value={f.location} onChange={(e) => set({ location: e.target.value })} /></F>
        <F label="Who's involved">
          <div className="row wrap" style={{ gap: 6 }}>{staff.map((s) => { const on = f.attendeeIds.includes(s.id); return <button key={s.id} className={`btn sm ${on ? "" : "ghost"}`} onClick={() => set({ attendeeIds: on ? f.attendeeIds.filter((x) => x !== s.id) : [...f.attendeeIds, s.id] })}>{s.name}</button>; })}</div>
        </F>
        <F label="Notes"><textarea className="input" style={{ minHeight: 60 }} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></F>
        <div className="row"><button className="btn" disabled={busy} onClick={() => run(() => api("POST", "/business/events", f), () => location.reload())}>Add to calendar</button>{err && <span className="err">{err}</span>}</div>
      </div>
    </details>
  );
}
