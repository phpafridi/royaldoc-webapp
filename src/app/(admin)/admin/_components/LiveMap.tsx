"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";
import type * as Leaflet from "leaflet";
import { useLive } from "./Live";
import { ROUTE_PREVIEW, type RoutePreview } from "../_lib/routePreview";
import { duration } from "../_lib/format";

/** A theme colour (Settings → Colours), read at draw time so the map follows the chosen theme. */
const cssVar = (name: string, fallback: string) => (typeof window === "undefined" ? fallback : getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback);

export type MapClinician = { id: string; name: string; lat: number | null; lng: number | null; onDuty: boolean; busy?: string | null };
export type MapBooking = { id: string; code: string; lat: number; lng: number; label: string; clinicianId?: string | null };

const initials = (n: string) => n.replace(/^(Dr\.|Nurse)\s+/i, "").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

/**
 * Live map (Leaflet + OpenStreetMap tiles). Clinician pins move as `clinician:location` events arrive.
 * For production traffic use a commercial tile provider (MapTiler / Mapbox) per OSM's tile policy.
 */
/**
 * Free street map tiles that need no key: OpenStreetMap first, the OSM "Humanitarian" style as backup if those
 * tiles fail to load. (CARTO is no longer used: it now shows "API key required" images without a key.)
 * A provider address saved in Settings › Maps (MapTiler, Mapbox…) is used before these.
 */
const FREE_TILES = [
  { url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", attribution: "&copy; OpenStreetMap contributors" },
  { url: "https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", attribution: "&copy; OpenStreetMap contributors, tiles by HOT" },
];
/** The tiles address saved in Settings › Maps (with your key) comes first. */
let configTiles: Promise<string | null> | null = null;
const savedTiles = () => (configTiles ??= fetch("/api/v1/config").then((r) => r.json()).then((c) => (c?.mapTiles as string | null) ?? null).catch(() => null));
export async function addTiles(L: typeof import("leaflet"), map: import("leaflet").Map) {
  const own = (await savedTiles()) ?? process.env.NEXT_PUBLIC_MAP_TILES ?? null;
  const sources = [...(own ? [{ url: own, attribution: "&copy; OpenStreetMap contributors" }] : []), ...FREE_TILES];
  addTileSource(L, map, sources, 0);
}
function addTileSource(L: typeof import("leaflet"), map: import("leaflet").Map, sources: { url: string; attribution: string }[], i: number) {
  const src = sources[i];
  if (!src) return;
  let loaded = 0;
  let failed = 0;
  const layer = L.tileLayer(src.url, { maxZoom: 19, subdomains: "abc", attribution: src.attribution, referrerPolicy: "strict-origin-when-cross-origin" } as import("leaflet").TileLayerOptions);
  layer.on("tileload", () => loaded++);
  layer.on("tileerror", () => {
    if (++failed >= 4 && loaded === 0 && map.hasLayer(layer)) {
      console.warn(`[map] tiles from ${src.url.replace(/key=[^&]+/, "key=…")} failed — trying the next source`);
      map.removeLayer(layer);
      addTileSource(L, map, sources, i + 1);
    }
  });
  layer.addTo(map);
}

export default function LiveMap({ clinicians, bookings, small }: { clinicians: MapClinician[]; bookings: MapBooking[]; small?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const LRef = useRef<typeof Leaflet | null>(null);
  const pins = useRef(new Map<string, Leaflet.Marker>());
  const lines = useRef(new Map<string, Leaflet.Polyline>());
  const { socket } = useLive();

  const docIcon = (L: typeof Leaflet, c: MapClinician) =>
    L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17], html: `<div class="pin ${c.onDuty ? "doc" : "off"}" title="${c.name}">${initials(c.name)}</div>` });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !el.current || mapRef.current) return;
      LRef.current = L;
      const map = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([25.15, 55.24], 11);
      void addTiles(L, map);
      mapRef.current = map;
      draw();
    })();
    return () => {
      cancelled = true;
      mapRef.current?.remove();
      mapRef.current = null;
      pins.current.clear();
      lines.current.clear();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function draw() {
    const L = LRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    const pts: [number, number][] = [];
    for (const b of bookings) {
      const key = `b:${b.id}`;
      if (!pins.current.has(key)) {
        const m = L.marker([b.lat, b.lng], {
          icon: L.divIcon({ className: "", iconSize: [34, 34], iconAnchor: [17, 17], html: `<div class="pin home" title="${b.code}">⌂</div>` }),
        }).bindTooltip(`${b.code} · ${b.label}`).addTo(map);
        pins.current.set(key, m);
      }
      pts.push([b.lat, b.lng]);
    }
    for (const c of clinicians) {
      if (c.lat == null || c.lng == null) continue;
      const key = `c:${c.id}`;
      const existing = pins.current.get(key);
      if (existing) existing.setLatLng([c.lat, c.lng]).setIcon(docIcon(L, c));
      else pins.current.set(key, L.marker([c.lat, c.lng], { icon: docIcon(L, c), zIndexOffset: 500 }).bindTooltip(`${c.name}${c.busy ? " · " + c.busy : c.onDuty ? " · available" : " · off duty"}`).addTo(map));
      pts.push([c.lat, c.lng]);
    }
    if (pts.length) map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: small ? 14 : 13 });
  }

  useEffect(draw); // re-sync when server data refreshes

  // Hovering a clinician in the Assign list: line to the patient with distance and time; zoom to fit both.
  const preview = useRef<{ line: Leaflet.Polyline; label: Leaflet.Marker; view: { c: Leaflet.LatLng; z: number } } | null>(null);
  useEffect(() => {
    const clear = () => {
      const map = mapRef.current;
      if (!preview.current || !map) return;
      map.removeLayer(preview.current.line);
      map.removeLayer(preview.current.label);
      map.flyTo(preview.current.view.c, preview.current.view.z, { duration: 0.4 });
      preview.current = null;
    };
    const on = (e: Event) => {
      const d = (e as CustomEvent<RoutePreview>).detail;
      const L = LRef.current;
      const map = mapRef.current;
      if (!L || !map) return;
      const view = preview.current?.view ?? { c: map.getCenter(), z: map.getZoom() };
      if (preview.current) {
        map.removeLayer(preview.current.line);
        map.removeLayer(preview.current.label);
        preview.current = null;
      }
      if (!d) return void map.flyTo(view.c, view.z, { duration: 0.4 });
      const a = pins.current.get(`c:${d.clinicianId}`)?.getLatLng();
      const b = pins.current.get(`b:${d.bookingId}`)?.getLatLng();
      if (!a || !b) return;
      const line = L.polyline([a, b], { color: cssVar("--map-route", "#1B2245"), weight: 4, opacity: 0.85 }).addTo(map);
      const mid = L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2);
      const label = L.marker(mid, { interactive: false, zIndexOffset: 1000, icon: L.divIcon({ className: "", iconSize: [0, 0], html: `<div class="route-label">${d.label}</div>` }) }).addTo(map);
      preview.current = { line, label, view };
      map.flyToBounds(L.latLngBounds([a, b]).pad(0.35), { maxZoom: 15, duration: 0.5 });
    };
    window.addEventListener(ROUTE_PREVIEW, on);
    return () => {
      window.removeEventListener(ROUTE_PREVIEW, on);
      clear();
    };
  }, []);

  useEffect(() => {
    if (!socket) return;
    const onLoc = (p: { clinicianId: string; lat: number; lng: number; bookingId: string | null; etaMinutes: number | null }) => {
      const L = LRef.current;
      const map = mapRef.current;
      const m = pins.current.get(`c:${p.clinicianId}`);
      if (!L || !map || !m) return;
      m.setLatLng([p.lat, p.lng]);
      if (p.bookingId) {
        const b = bookings.find((x) => x.id === p.bookingId);
        if (b) {
          const line = lines.current.get(p.bookingId);
          if (line) line.setLatLngs([[p.lat, p.lng], [b.lat, b.lng]]);
          else lines.current.set(p.bookingId, L.polyline([[p.lat, p.lng], [b.lat, b.lng]], { color: cssVar("--map-live", "#C9A45C"), weight: 4, dashArray: "8 8" }).addTo(map));
          m.setTooltipContent(`ETA ${duration(p.etaMinutes)}`);
        }
      }
    };
    socket.on("clinician:location", onLoc);
    return () => {
      socket.off("clinician:location", onLoc);
    };
  }, [socket, bookings]);

  return <div ref={el} className={`map ${small ? "sm" : ""}`} />;
}
