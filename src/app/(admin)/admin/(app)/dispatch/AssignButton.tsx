"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";
import { duration } from "../../_lib/format";
import { previewRoute } from "../../_lib/routePreview";

type Candidate = { id: string; name: string; type: string; onDuty: boolean; available: boolean; matchesService: boolean; distanceKm: number | null; etaMinutes: number | null; ratingAvg: number; activeJobs: { code: string }[] };

/** Shows clinicians ranked by service match, availability and distance; one click assigns. Hover one to see their line to the patient on the map. */
export function AssignButton({ bookingId }: { bookingId: string }) {
  const router = useRouter();
  const [list, setList] = useState<Candidate[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  async function open() {
    setErr("");
    try {
      setList(await api<Candidate[]>("GET", `/bookings/${bookingId}/candidates`));
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  async function assign(id: string) {
    setBusy(id);
    try {
      await api("POST", `/bookings/${bookingId}/assign`, { clinicianId: id });
      setList(null);
      previewRoute(null);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => () => previewRoute(null), []);
  const away = (c: Candidate) => (c.distanceKm != null ? `${c.distanceKm} km · ${duration(c.etaMinutes)}` : "no location yet");
  const hover = (c: Candidate | null) => previewRoute(c && c.distanceKm != null ? { clinicianId: c.id, bookingId, label: away(c) } : null);

  if (!list) return (<><button className="btn sm gold" onClick={open}>Assign</button>{err && <div className="err">{err}</div>}</>);
  return (
    <div style={{ width: "100%", marginTop: 10 }}>
      <div className="col" style={{ gap: 6 }}>
        {!list.length && <div className="muted small">No active clinician of the type this service needs. Add one under Clinicians, or change the service&apos;s clinician type.</div>}
        {list.slice(0, 8).map((c) => (
          <div key={c.id} className="row between cand" tabIndex={0} onMouseEnter={() => hover(c)} onMouseLeave={() => hover(null)} onFocus={() => hover(c)} onBlur={() => hover(null)}
            style={{ padding: "8px 10px", border: "1px solid var(--line)", borderRadius: 12, opacity: c.onDuty ? 1 : 0.55 }}>
            <div>
              <b>{c.name}</b>
              <div className="muted small">
                {away(c)} · {c.type === "PHYSIO" ? "therapist" : c.type.toLowerCase().replace("_", " ")}
                {c.activeJobs.length ? ` · busy ${c.activeJobs[0].code}` : c.onDuty ? " · available" : " · off duty"}
              </div>
            </div>
            <button className="btn sm" disabled={!!busy || !c.onDuty} onClick={() => assign(c.id)}>{busy === c.id ? "…" : "Assign"}</button>
          </div>
        ))}
      </div>
      <div className="row between" style={{ marginTop: 8 }}>
        {err ? <span className="err">{err}</span> : <span />}
        <button className="btn sm ghost" onClick={() => { setList(null); previewRoute(null); }}>Close</button>
      </div>
    </div>
  );
}
