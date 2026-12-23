"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { addTiles } from "../../(admin)/admin/_components/LiveMap";

/** Website booking: tap the map or drag the pin onto your home. */
export default function PublicPin({ value, onChange, centre }: { value: { lat: number; lng: number } | null; onChange: (lat: number, lng: number) => void; centre: [number, number] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const pin = useRef<Leaflet.Marker | null>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const cb = useRef(onChange);
  cb.current = onChange;

  const put = (lat: number, lng: number, move = false) => {
    if (!L.current || !map.current) return;
    if (!pin.current) {
      pin.current = L.current.marker([lat, lng], { draggable: true, icon: L.current.divIcon({ className: "", iconSize: [36, 36], iconAnchor: [18, 34], html: '<div style="width:36px;height:36px;border-radius:18px 18px 18px 2px;transform:rotate(-45deg);background:#C49A45;border:3px solid #141B3D;box-shadow:0 4px 12px rgba(0,0,0,.3)"></div>' }) }).addTo(map.current);
      pin.current.on("dragend", () => { const p = pin.current!.getLatLng(); cb.current(p.lat, p.lng); });
    } else pin.current.setLatLng([lat, lng]);
    if (move) map.current.setView([lat, lng], 17);
  };

  useEffect(() => {
    let off = false;
    (async () => {
      const Lf = (await import("leaflet")).default;
      if (off || !el.current || map.current) return;
      L.current = Lf;
      const m = Lf.map(el.current, { scrollWheelZoom: false }).setView(value ? [value.lat, value.lng] : centre, value ? 17 : 12);
      void addTiles(Lf, m);
      map.current = m;
      m.on("click", (e: Leaflet.LeafletMouseEvent) => { put(e.latlng.lat, e.latlng.lng); cb.current(e.latlng.lat, e.latlng.lng); });
      if (value) put(value.lat, value.lng);
    })();
    return () => { off = true; map.current?.remove(); map.current = null; pin.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // follow "use my location" and emirate changes
  useEffect(() => { if (value) put(value.lat, value.lng, true); }, [value?.lat, value?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!value && map.current) map.current.setView(centre, 12); }, [centre[0], centre[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={el} style={{ height: 260, borderRadius: 14, overflow: "hidden", border: "1px solid #DADCE5", zIndex: 0 }} />;
}
