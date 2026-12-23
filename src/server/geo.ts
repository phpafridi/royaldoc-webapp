import { S } from "./settings";
import { badRequest, ApiError } from "./errors";

/**
 * Place search and reverse lookup for the apps and the command center, through OpenStreetMap Nominatim
 * (free, no key) — or another Nominatim-compatible server from Settings › Maps. Going through the server keeps
 * one polite User-Agent, a small cache and Nominatim's 1-request-per-second rule.
 */
export type Place = { name: string; detail: string; kind: string; lat: number; lng: number; bbox: [number, number, number, number] | null };
export type PlaceLabel = { line1?: string; area?: string; city?: string; region?: string; country?: string; countryCode?: string; label: string };

const UA = "RoyalDoctor/1.0 (home healthcare platform; info@theroyaldoctor.com)";
const cache = new Map<string, { at: number; v: unknown }>();
const TTL = 24 * 3600_000;
let last = 0;
let chain: Promise<unknown> = Promise.resolve();

function base() {
  return S().geocodeUrl;
}

/** One request at a time, at most one a second (Nominatim's usage policy). */
function polite<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = last + 1050 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  chain = run.catch(() => undefined);
  return run;
}

async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.v as T;
  const v = await polite(fn);
  cache.set(key, { at: Date.now(), v });
  if (cache.size > 2000) cache.delete(cache.keys().next().value!);
  return v;
}

async function getJson(url: string) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(8000) }).catch(() => null);
  if (!res || !res.ok) throw new ApiError(503, "geocoder_unavailable", "Place search isn't reachable right now — move the map by hand.");
  return res.json();
}

type NomAddress = Record<string, string | undefined>;
type NomHit = { display_name: string; lat: string; lon: string; boundingbox?: string[]; addresstype?: string; type?: string; name?: string; address?: NomAddress };

const lang = (l?: string | null) => (l === "ar" ? "ar,en" : "en");

export async function searchPlaces(q: string, l?: string | null): Promise<Place[]> {
  const query = q.trim().slice(0, 120);
  if (query.length < 2) return [];
  if (/[<>{}]/.test(query)) throw badRequest("Invalid search");
  const url = `${base()}/search?format=jsonv2&addressdetails=1&limit=6&accept-language=${lang(l)}&q=${encodeURIComponent(query)}`;
  const hits = await cached(`s:${lang(l)}:${query.toLowerCase()}`, () => getJson(url) as Promise<NomHit[]>);
  return hits.map((h) => {
    const parts = h.display_name.split(",").map((s) => s.trim());
    const bb = h.boundingbox?.map(Number);
    return {
      name: h.name || parts[0],
      detail: parts.slice(1).join(", "),
      kind: h.addresstype || h.type || "place",
      lat: Number(h.lat),
      lng: Number(h.lon),
      bbox: bb && bb.length === 4 && bb.every(Number.isFinite) ? [bb[0], bb[1], bb[2], bb[3]] : null, // south, north, west, east
    };
  });
}

export async function reversePlace(lat: number, lng: number, l?: string | null): Promise<PlaceLabel> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw badRequest("Invalid position");
  const la = lat.toFixed(4), ln = lng.toFixed(4); // ~10 m: enough for a street, and cache-friendly
  const url = `${base()}/reverse?format=jsonv2&addressdetails=1&zoom=17&accept-language=${lang(l)}&lat=${la}&lon=${ln}`;
  const h = await cached(`r:${lang(l)}:${la},${ln}`, () => getJson(url) as Promise<NomHit & { error?: string }>);
  return labelFromAddress(h.address ?? {});
}

/** Pure: Nominatim address parts → a short "Area, City" label that never invents a city. */
export function labelFromAddress(a: NomAddress): PlaceLabel {
  const city = a.city || a.town || a.village || a.municipality || a.county || a.state_district;
  const area = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.district || a.hamlet;
  const region = a.state || a.region;
  const country = a.country;
  const street = [a.house_number, a.road].filter(Boolean).join(" ") || undefined;
  const uae = (a.country_code ?? "").toLowerCase() === "ae";
  // In the UAE "Al Barsha, Dubai"; elsewhere "Hayatabad, Peshawar, Pakistan".
  const label = (uae ? [area, city || region] : [area, city, country]).filter((x, i, arr) => x && arr.indexOf(x) === i).join(", ") || region || country || "";
  return { line1: street, area: area || undefined, city: city || undefined, region: region || undefined, country: country || undefined, countryCode: a.country_code?.toUpperCase(), label };
}

// ───────────── typed address → point on the map ─────────────

/** How exact an address's map point is: pin = dropped by hand, street = found from the typed address,
 *  area = centre of the area / district, emirate = centre of the emirate. Anything but pin/street is approximate. */
export type LocationQuality = "pin" | "street" | "area" | "emirate";

/** Approximate centres of common areas (used when the online lookup is unreachable or finds nothing). */
const AREAS: [string, number, number, string][] = [
  ["Dubai Marina", 25.0805, 55.1403, "Dubai"], ["JBR", 25.078, 55.1336, "Dubai"], ["Jumeirah Beach Residence", 25.078, 55.1336, "Dubai"],
  ["JLT", 25.0693, 55.1427, "Dubai"], ["Jumeirah Lake Towers", 25.0693, 55.1427, "Dubai"], ["Barsha 1", 25.1134, 55.1966, "Dubai"],
  ["Barsha 2", 25.1035, 55.2075, "Dubai"], ["Barsha 3", 25.0985, 55.1915, "Dubai"], ["Barsha South", 25.073, 55.218, "Dubai"], ["Barsha", 25.105, 55.2, "Dubai"],
  ["Barsha Heights", 25.096, 55.176, "Dubai"], ["Tecom", 25.096, 55.176, "Dubai"], ["Palm Jumeirah", 25.1124, 55.139, "Dubai"],
  ["Jumeirah 1", 25.2205, 55.26, "Dubai"], ["Jumeirah 2", 25.205, 55.242, "Dubai"], ["Jumeirah 3", 25.195, 55.232, "Dubai"], ["Jumeirah", 25.205, 55.245, "Dubai"],
  ["Umm Suqeim", 25.155, 55.21, "Dubai"], ["Sufouh", 25.115, 55.165, "Dubai"], ["Downtown Dubai", 25.1972, 55.2744, "Dubai"], ["Downtown", 25.1972, 55.2744, "Dubai"],
  ["Business Bay", 25.186, 55.265, "Dubai"], ["DIFC", 25.213, 55.282, "Dubai"], ["Satwa", 25.224, 55.273, "Dubai"], ["Karama", 25.244, 55.304, "Dubai"],
  ["Bur Dubai", 25.256, 55.295, "Dubai"], ["Mankhool", 25.249, 55.296, "Dubai"], ["Oud Metha", 25.234, 55.315, "Dubai"], ["Jaddaf", 25.22, 55.33, "Dubai"],
  ["Deira", 25.27, 55.32, "Dubai"], ["Rigga", 25.265, 55.322, "Dubai"], ["Muraqqabat", 25.264, 55.328, "Dubai"], ["Hor Al Anz", 25.278, 55.342, "Dubai"],
  ["Garhoud", 25.244, 55.351, "Dubai"], ["Festival City", 25.222, 55.353, "Dubai"], ["Qusais", 25.278, 55.379, "Dubai"], ["Nahda", 25.29, 55.372, "Dubai"],
  ["Twar", 25.265, 55.38, "Dubai"], ["Muhaisnah", 25.265, 55.41, "Dubai"], ["Mirdif", 25.22, 55.42, "Dubai"], ["Rashidiya", 25.228, 55.39, "Dubai"],
  ["Warqa", 25.193, 55.41, "Dubai"], ["Mizhar", 25.24, 55.44, "Dubai"], ["Khawaneej", 25.23, 55.48, "Dubai"], ["Silicon Oasis", 25.122, 55.383, "Dubai"],
  ["International City", 25.164, 55.41, "Dubai"], ["Nad Al Sheba", 25.165, 55.315, "Dubai"], ["Meydan", 25.16, 55.3, "Dubai"], ["Quoz", 25.14, 55.23, "Dubai"],
  ["Dubai Hills", 25.11, 55.245, "Dubai"], ["Arabian Ranches", 25.055, 55.27, "Dubai"], ["Motor City", 25.045, 55.238, "Dubai"], ["Sports City", 25.04, 55.22, "Dubai"],
  ["JVC", 25.059, 55.209, "Dubai"], ["Jumeirah Village Circle", 25.059, 55.209, "Dubai"], ["JVT", 25.049, 55.192, "Dubai"], ["Jumeirah Village Triangle", 25.049, 55.192, "Dubai"],
  ["Discovery Gardens", 25.038, 55.144, "Dubai"], ["The Springs", 25.059, 55.172, "Dubai"], ["The Meadows", 25.069, 55.16, "Dubai"], ["Emirates Hills", 25.07, 55.17, "Dubai"],
  ["The Greens", 25.095, 55.17, "Dubai"], ["Furjan", 25.027, 55.146, "Dubai"], ["Damac Hills", 25.023, 55.25, "Dubai"], ["Town Square", 24.998, 55.293, "Dubai"],
  ["Dubai South", 24.9, 55.17, "Dubai"], ["Jebel Ali", 25.01, 55.07, "Dubai"],
  ["Majaz", 25.326, 55.385, "Sharjah"], ["Khan", 25.324, 55.37, "Sharjah"], ["Taawun", 25.315, 55.38, "Sharjah"], ["Muwaileh", 25.29, 55.46, "Sharjah"], ["Nahda Sharjah", 25.305, 55.373, "Sharjah"],
  ["Reem Island", 24.498, 54.406, "Abu Dhabi"], ["Khalifa City", 24.42, 54.58, "Abu Dhabi"], ["Yas Island", 24.49, 54.6, "Abu Dhabi"], ["Saadiyat", 24.54, 54.43, "Abu Dhabi"],
  ["Raha", 24.45, 54.61, "Abu Dhabi"], ["Mohammed Bin Zayed City", 24.34, 54.54, "Abu Dhabi"], ["Khalidiyah", 24.47, 54.35, "Abu Dhabi"], ["Al Ain", 24.2075, 55.7447, "Abu Dhabi"],
];
const EMIRATE_CENTRE: Record<string, [number, number]> = {
  Dubai: [25.2048, 55.2708], "Abu Dhabi": [24.4539, 54.3773], Sharjah: [25.3463, 55.4209], Ajman: [25.4052, 55.5136],
  "Umm Al Quwain": [25.5647, 55.5552], "Ras Al Khaimah": [25.8007, 55.9762], Fujairah: [25.1288, 56.3265],
};
const norm = (s: string) => s.toLowerCase().replace(/\b(al|el)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const inUae = (lat: number, lng: number) => lat > 22.5 && lat < 26.5 && lng > 51 && lng < 56.6;

function knownArea(area: string, emirate: string) {
  const a = norm(area);
  if (!a) return null;
  const rows = AREAS.filter((r) => r[3] === emirate || !EMIRATE_CENTRE[emirate]);
  const exact = rows.find((r) => norm(r[0]) === a);
  if (exact) return exact;
  // "Al Barsha 1, near Mall of the Emirates" → Barsha 1; longest name wins
  return rows.filter((r) => ` ${a} `.includes(` ${norm(r[0])} `)).sort((x, y) => y[0].length - x[0].length)[0] ?? null;
}

/**
 * Turn a typed address into a point on the map: the street/building if the lookup finds it inside the right emirate,
 * otherwise the area's centre, otherwise the emirate's. Never throws — a booking is never refused for want of a pin.
 */
export async function geocodeAddress(line1: string, area: string, emirate: string): Promise<{ lat: number; lng: number; quality: LocationQuality }> {
  const centre = EMIRATE_CENTRE[emirate] ?? EMIRATE_CENTRE.Dubai;
  const near = (lat: number, lng: number) => inUae(lat, lng) && Math.hypot(lat - centre[0], lng - centre[1]) < 1.2; // within ~120 km of the emirate
  const tryFind = async (q: string) => {
    try {
      const hits = await searchPlaces(q);
      return hits.find((h) => near(h.lat, h.lng)) ?? null;
    } catch { return null; }
  };
  if (line1.trim().length >= 3) {
    const hit = await tryFind(`${line1}, ${area}, ${emirate}, United Arab Emirates`);
    if (hit) return { lat: hit.lat, lng: hit.lng, quality: "street" };
  }
  const known = knownArea(area, emirate);
  if (known) return { lat: known[1], lng: known[2], quality: "area" };
  if (area.trim().length >= 2) {
    const hit = await tryFind(`${area}, ${emirate}, United Arab Emirates`);
    if (hit) return { lat: hit.lat, lng: hit.lng, quality: "area" };
  }
  return { lat: centre[0], lng: centre[1], quality: "emirate" };
}
