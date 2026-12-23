"use client";

import { useEffect, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { api } from "../_lib/api";
import { addTiles } from "./LiveMap";

type Place = { name: string; detail: string; lat: number; lng: number };
export type PinPlace = { line1?: string; area?: string; city?: string; region?: string };

/** Search a place or click the map, then drag the pin onto the exact building. Dispatch and ETAs use this point. */
export default function PinPicker({ value, onChange }: { value: { lat: number; lng: number } | null; onChange: (lat: number, lng: number, place: PinPlace | null) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const pin = useRef<Leaflet.Marker | null>(null);
  const LRef = useRef<typeof Leaflet | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [msg, setMsg] = useState("");

  const place = async (lat: number, lng: number) => {
    let label: PinPlace | null = null;
    try { label = await api<PinPlace>("GET", `/geo/reverse?lat=${lat}&lng=${lng}`); } catch { /* street name is a bonus */ }
    cb.current(lat, lng, label);
  };
  const putPin = (lat: number, lng: number, zoom?: number) => {
    const L = LRef.current, m = map.current;
    if (!L || !m) return;
    if (!pin.current) {
      pin.current = L.marker([lat, lng], { draggable: true, icon: L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 30], html: '<div class="pin home">⌂</div>' }) }).addTo(m);
      pin.current.on("dragend", () => { const p = pin.current!.getLatLng(); void place(p.lat, p.lng); });
    } else pin.current.setLatLng([lat, lng]);
    if (zoom) m.setView([lat, lng], zoom);
    void place(lat, lng);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current || map.current) return;
      LRef.current = L;
      const m = L.map(el.current).setView(value ? [value.lat, value.lng] : [25.15, 55.24], value ? 17 : 11);
      void addTiles(L, m);
      map.current = m;
      m.on("click", (e: Leaflet.LeafletMouseEvent) => putPin(e.latlng.lat, e.latlng.lng));
      if (value) putPin(value.lat, value.lng);
    })();
    return () => { cancelled = true; map.current?.remove(); map.current = null; pin.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const search = async () => {
    if (q.trim().length < 2) return;
    setSearching(true); setMsg("");
    try {
      const r = await api<{ places: Place[] }>("GET", `/geo/search?q=${encodeURIComponent(q)}`);
      setFound(r.places);
      if (!r.places.length) setMsg("Nothing found — try the building or area name, or click the map.");
    } catch { setMsg("Place search isn't available right now — click the map to drop the pin."); }
    setSearching(false);
  };

  return (
    <div>
      <div className="row" style={{ gap: 8, position: "relative" }}>
        <input className="input" style={{ flex: 1 }} value={q} placeholder="Search building, street or area… e.g. Marina Gate 2" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void search(); } }} />
        <button type="button" className="btn ghost" disabled={searching} onClick={() => void search()}>{searching ? "…" : "Search"}</button>
        {found.length > 0 && (
          <div className="card pin-results">
            {found.map((p, i) => <button type="button" key={i} onClick={() => { setFound([]); setQ(p.name); putPin(p.lat, p.lng, 17); }}><b>{p.name}</b><span className="muted small">{p.detail}</span></button>)}
          </div>
        )}
      </div>
      {msg && <div className="muted small" style={{ marginTop: 4 }}>{msg}</div>}
      <div ref={el} className="pin-map" />
      <div className="muted small">{value ? <>📍 Pin at {value.lat.toFixed(5)}, {value.lng.toFixed(5)} — drag it onto the exact building if needed.</> : "Click the map (or search) to drop the pin at the patient's home."}</div>
    </div>
  );
}
