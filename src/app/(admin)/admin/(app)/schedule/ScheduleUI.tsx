"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";

/** Dates/times are entered in Dubai time (UTC+4) and sent as ISO instants. */
const dubai = (date: string, time: string) => new Date(`${date}T${time}:00+04:00`);

export function AddShift({ clinicians, defaultDate }: { clinicians: { id: string; name: string }[]; defaultDate: string }) {
  const router = useRouter();
  const [f, setF] = useState({ clinicianId: clinicians[0]?.id ?? "", date: defaultDate, start: "08:00", end: "20:00", repeat: "0" });
  const [msg, setMsg] = useState("");
  return (
    <form
      className="card"
      style={{ marginTop: 18 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg("");
        const s = dubai(f.date, f.start);
        let en = dubai(f.date, f.end);
        if (en <= s) en = new Date(en.getTime() + 86400000); // overnight shift
        try {
          const r = await api<unknown[]>("POST", "/admin/shifts", { clinicianId: f.clinicianId, startsAt: s.toISOString(), endsAt: en.toISOString(), repeatDays: Number(f.repeat) });
          setMsg(`Added ${r.length} shift${r.length === 1 ? "" : "s"}.`);
          router.refresh();
        } catch (x) {
          setMsg((x as Error).message);
        }
      }}
    >
      <h3>Add shift</h3>
      <div className="grid" style={{ gridTemplateColumns: "1.4fr 1fr .8fr .8fr 1fr auto", alignItems: "end" }}>
        <div className="field"><label>Clinician</label><select className="input" value={f.clinicianId} onChange={(e) => setF({ ...f, clinicianId: e.target.value })}>{clinicians.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
        <div className="field"><label>Date</label><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
        <div className="field"><label>From</label><input className="input" type="time" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></div>
        <div className="field"><label>To</label><input className="input" type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></div>
        <div className="field"><label>Repeat</label><select className="input" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })}><option value="0">Just this day</option><option value="6">Every day for a week</option><option value="13">Every day for 2 weeks</option><option value="27">Every day for 4 weeks</option></select></div>
        <button className="btn">Add</button>
      </div>
      {msg && <p className={msg.startsWith("Added") ? "small" : "err"} style={{ marginBottom: 0 }}>{msg}</p>}
    </form>
  );
}

export function RemoveShift({ id }: { id: string }) {
  const router = useRouter();
  return (
    <button title="Remove shift" style={{ border: 0, background: "transparent", cursor: "pointer", color: "var(--mut)", padding: 0, marginLeft: 4 }} onClick={async () => { await api("DELETE", `/admin/shifts/${id}`); router.refresh(); }}>×</button>
  );
}
