/** Converts Prisma Decimals to numbers and Dates to ISO strings, recursively. */
export function toJson(v: unknown): unknown {
  if (v === null || v === undefined) return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as Record<string, unknown> & { toNumber?: () => number; constructor?: { name?: string } };
    if (typeof o.toNumber === "function" && (o.constructor?.name === "Decimal" || "d" in o)) return o.toNumber();
    if (Array.isArray(v)) return v.map(toJson);
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(o)) {
      if (k === "passwordHash" || k === "codeHash") continue;
      out[k] = toJson(val);
    }
    return out;
  }
  if (typeof v === "bigint") return Number(v);
  return v;
}

export const num = (d: unknown): number | null =>
  d === null || d === undefined ? null : typeof d === "number" ? d : Number(String(d));
