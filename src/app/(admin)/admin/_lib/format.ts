const TZ = "Asia/Dubai";

export const aed = (n: number | string | null | undefined) =>
  n === null || n === undefined ? "Price on request" : `AED ${Number(n).toLocaleString("en-AE", { maximumFractionDigits: 2 })}`;

export const dateTime = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleString("en-GB", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";

export const time = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }) : "—";

export const day = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-GB", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }) : "—";

export const age = (dob: Date | string | null | undefined) => {
  if (!dob) return null;
  const b = new Date(dob);
  const now = new Date();
  return now.getFullYear() - b.getFullYear() - (now < new Date(now.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
};

export const initials = (name: string) =>
  name.replace(/^(Dr\.|Nurse)\s+/i, "").split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();

export const STATUS: Record<string, { label: string; tone: string }> = {
  REQUESTED: { label: "New request", tone: "gold" },
  ASSIGNED: { label: "Assigned", tone: "" },
  ACCEPTED: { label: "Accepted", tone: "" },
  EN_ROUTE: { label: "On the way", tone: "amber" },
  ARRIVED: { label: "Arrived", tone: "green" },
  IN_PROGRESS: { label: "In visit", tone: "green" },
  COMPLETED: { label: "Completed", tone: "gray" },
  CANCELLED: { label: "Cancelled", tone: "red" },
};

export const FLAG: Record<string, { label: string; tone: string }> = {
  NORMAL: { label: "Normal", tone: "green" },
  LOW: { label: "Low", tone: "amber" },
  HIGH: { label: "High", tone: "amber" },
  CRITICAL_LOW: { label: "Critical low", tone: "red" },
  CRITICAL_HIGH: { label: "Critical high", tone: "red" },
  POSITIVE: { label: "Positive", tone: "red" },
  NEGATIVE: { label: "Negative", tone: "green" },
  ABNORMAL: { label: "Abnormal", tone: "amber" },
};

export const ref = (r: { refLow?: unknown; refHigh?: unknown; refText?: string | null; unit?: string | null }) => {
  const lo = r.refLow == null ? null : Number(r.refLow);
  const hi = r.refHigh == null ? null : Number(r.refHigh);
  if (r.refText) return `${r.refText}${r.unit ? " " + r.unit : ""}`;
  if (lo != null && hi != null) return `${lo}–${hi}${r.unit ? " " + r.unit : ""}`;
  if (hi != null) return `< ${hi}${r.unit ? " " + r.unit : ""}`;
  if (lo != null) return `> ${lo}${r.unit ? " " + r.unit : ""}`;
  return "—";
};

/** Same rule as the server: below range = LOW, above = HIGH. */
export function previewFlag(v: number | null, lo: number | null, hi: number | null) {
  if (v === null || Number.isNaN(v)) return null;
  if (lo !== null && v < lo) return "LOW";
  if (hi !== null && v > hi) return "HIGH";
  return "NORMAL";
}

export const food: Record<string, string> = { before: "before meals", after: "after meals", with: "with food", any: "" };
export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** 25 → "25 min", 284 → "4 h 44 min", 120 → "2 h". */
export const duration = (min: number | null | undefined) => {
  if (min == null || !Number.isFinite(min)) return "—";
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
};
