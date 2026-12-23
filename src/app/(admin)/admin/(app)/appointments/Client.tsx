"use client";

import { useEffect, useState } from "react";
import { api } from "../../_lib/api";
import { F, plusDays, useAction } from "../../_components/biz";

type Acc = { id: string; name: string; phone: string | null; username: string | null; patients: { id: string; name: string; relation: string; insurer: string | null }[]; addresses: { id: string; label: string; line: string }[] };

export function NewAppointment({ services }: { services: { slug: string; name: string; price: string }[] }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Acc[]>([]);
  const [acc, setAcc] = useState<Acc | null>(null);
  const [f, setF] = useState({ patientId: "", addressId: "", serviceSlug: services[0]?.slug ?? "", date: plusDays(1), time: "10:00", symptoms: "", payWith: "CASH" });
  const { busy, err, run, router } = useAction();
  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => { void api<Acc[]>("GET", `/business/patients?q=${encodeURIComponent(q)}`).then(setFound).catch(() => setFound([])); }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const choose = (a: Acc) => { setAcc(a); setFound([]); setF({ ...f, patientId: a.patients[0]?.id ?? "", addressId: a.addresses[0]?.id ?? "" }); };
  return (
    <details className="panel" open>
      <summary>Book an appointment for a patient</summary>
      <div className="in col">
        {!acc ? (
          <div style={{ position: "relative", maxWidth: 520 }}>
            <F label="Find the patient's app account"><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile or username" /></F>
            {found.length > 0 && <div className="card" style={{ position: "absolute", zIndex: 5, left: 0, right: 0, padding: 6, marginTop: 4 }}>{found.map((a) => <button key={a.id} className="btn ghost" style={{ width: "100%", justifyContent: "flex-start", height: "auto", padding: "8px 12px", borderRadius: 10, marginBottom: 4, textAlign: "left" }} onClick={() => choose(a)}><span><b>{a.name}</b> <span className="muted small">{a.phone ?? ""} · @{a.username}</span><br /><span className="muted small">{a.patients.map((p) => p.name).join(", ")} · {a.addresses.length} address{a.addresses.length === 1 ? "" : "es"}</span></span></button>)}</div>}
            {q.trim().length >= 2 && !found.length && <p className="muted small">No app account with that name or mobile. For a new caller, add them as a lead in the CRM and press “Book visit” there: it creates the app account, their address and map pin, and books the visit in one step.</p>}
          </div>
        ) : (
          <>
            <div className="row"><b>{acc.name}</b><span className="muted">{acc.phone}</span><button className="btn sm ghost" onClick={() => setAcc(null)}>Change</button></div>
            {!acc.addresses.length && <div className="warn-banner">This account has no saved address yet — ask the patient to add their home in the app (with the map pin), then book.</div>}
            <div className="fgrid">
              <F label="Patient"><select className="input" value={f.patientId} onChange={(e) => setF({ ...f, patientId: e.target.value })}>{acc.patients.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.relation}){p.insurer ? ` · ${p.insurer}` : ""}</option>)}</select></F>
              <F label="Address" className="w2"><select className="input" value={f.addressId} onChange={(e) => setF({ ...f, addressId: e.target.value })}>{acc.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.line}</option>)}</select></F>
              <F label="Service"><select className="input" value={f.serviceSlug} onChange={(e) => setF({ ...f, serviceSlug: e.target.value })}>{services.map((s) => <option key={s.slug} value={s.slug}>{s.name} · {s.price}</option>)}</select></F>
              <F label="Date"><input className="input" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></F>
              <F label="Time (Dubai)"><input className="input" type="time" step={900} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} /></F>
              <F label="Payment"><select className="input" value={f.payWith} onChange={(e) => setF({ ...f, payWith: e.target.value })}><option value="CASH">Cash at the visit</option><option value="INSURANCE">Bill their insurance</option><option value="LATER">Patient pays in the app</option></select></F>
              <F label="Reason / symptoms" className="w4"><input className="input" value={f.symptoms} onChange={(e) => setF({ ...f, symptoms: e.target.value })} placeholder="Taken by phone…" /></F>
            </div>
            <div className="row"><button className="btn gold" disabled={busy || !acc.addresses.length} onClick={() => run(() => api<{ id: string }>("POST", "/business/appointments", f), (b) => router.push(`/admin/bookings/${b.id}`))}>Book appointment</button>{err && <span className="err">{err}</span>}</div>
            <p className="muted small" style={{ margin: 0 }}>The patient sees it in their app straight away. Assign a clinician from Dispatch or the booking page.</p>
          </>
        )}
      </div>
    </details>
  );
}
