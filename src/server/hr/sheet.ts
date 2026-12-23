/**
 * Reads attendance exports from biometric machines into rows of cells, finds the columns,
 * and turns rows into punches (employee + Dubai date/time).
 *
 * Supported: .xlsx · .csv · .txt / .dat (ZKTeco attlog, tab or comma separated) ·
 * ".xls" files that are really HTML or text (what many attendance programs export).
 * A true old-format binary .xls must be re-saved as .xlsx in Excel.
 */
import ExcelJS from "exceljs";
import { badRequest } from "../errors";

export type Cell = string | number | Date | null;
export type Grid = { sheet: string; rows: Cell[][] }[];

/** Workbook → Buffer. Written this way so it type-checks with every exceljs / @types/node version. */
export async function xlsxBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
  const out = await (wb.xlsx as unknown as { writeBuffer(): Promise<ArrayBuffer> }).writeBuffer();
  return Buffer.from(out);
}

// ───────────── reading ─────────────

function splitText(text: string): Cell[][] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.trim());
  const sample = lines.slice(0, 20).join("\n");
  const delim = [["\t", (sample.match(/\t/g) ?? []).length], [",", (sample.match(/,/g) ?? []).length], [";", (sample.match(/;/g) ?? []).length]].sort((a, b) => Number(b[1]) - Number(a[1]))[0];
  if (!Number(delim[1])) return lines.map((l) => l.trim().split(/\s{2,}|\s(?=\d{4}-\d{2}-\d{2})/).map((c) => c.trim()));
  const d = String(delim[0]);
  return lines.map((l) => {
    if (d !== ",") return l.split(d).map((c) => c.trim());
    // CSV with quotes
    const out: string[] = [];
    let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (q) { if (ch === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ",") { out.push(cur.trim()); cur = ""; } else cur += ch;
    }
    out.push(cur.trim());
    return out;
  });
}

function htmlTable(html: string): Cell[][] {
  const strip = (s: string) => s.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
  return [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) => [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => strip(c[1])));
}

export async function readGrid(buf: Buffer, fileName: string): Promise<Grid> {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  if (buf.length > 15 * 1024 * 1024) throw badRequest("File is too large (15 MB max)");
  const head = buf.subarray(0, 8);
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
    throw badRequest("This is an old-format Excel file (.xls). Open it in Excel and use File → Save As → “Excel Workbook (.xlsx)”, then upload that.");
  }
  if (head[0] === 0x50 && head[1] === 0x4b) {
    const wb = new ExcelJS.Workbook();
    try {
      await (wb.xlsx as unknown as { load(data: unknown): Promise<unknown> }).load(buf);
    } catch {
      throw badRequest("Couldn't open this Excel file — is it password-protected or damaged?");
    }
    return wb.worksheets.map((ws) => {
      const rows: Cell[][] = [];
      ws.eachRow({ includeEmpty: false }, (row) => {
        const vals = (row.values as unknown[]).slice(1).map((v): Cell => {
          if (v === null || v === undefined) return null;
          if (v instanceof Date || typeof v === "number" || typeof v === "string") return v;
          const o = v as { text?: string; result?: unknown; richText?: { text: string }[] };
          if (o.richText) return o.richText.map((r) => r.text).join("");
          if (o.result !== undefined) return o.result as Cell;
          if (o.text !== undefined) return o.text;
          return String(v);
        });
        rows.push(vals);
      });
      return { sheet: ws.name, rows };
    }).filter((s) => s.rows.length);
  }
  const text = buf.toString(buf.subarray(0, 2).equals(Buffer.from([0xff, 0xfe])) ? "utf16le" : "utf8");
  if (/<table/i.test(text)) return [{ sheet: "Sheet1", rows: htmlTable(text) }];
  if (!["csv", "txt", "dat", "xls", "tsv", "log"].includes(ext)) throw badRequest("Upload the export as .xlsx, .csv, .txt or .dat");
  return [{ sheet: fileName, rows: splitText(text) }];
}

// ───────────── column detection ─────────────

export type Layout = {
  sheet?: string;
  headerRow: number; // -1 = no header
  id: number | null;
  name: number | null;
  datetime: number | null;
  date: number | null;
  time: number | null; // a single time per row, or several times in one cell
  in: number | null;
  out: number | null;
  dayFirst: boolean;
};

const H = {
  id: /^(ac[-\s.]?no\.?|no\.?|emp(loyee)?[\s.-]*(no|id|code)\.?|user[\s.-]*id|person(nel)?[\s.-]*(no|id)|badge|enroll(ment)?[\s.-]*(no|id)|card[\s.-]*no|staff[\s.-]*(no|id)|id|pin|رقم.*)$/i,
  name: /^(name|emp(loyee)?[\s.-]*name|full[\s.-]*name|staff[\s.-]*name|first[\s.-]*name|الاسم)$/i,
  datetime: /^(date[\s/&-]*time|time[\s.-]*stamp|punch[\s.-]*time|check[\s.-]*time|att(endance)?[\s.-]*time|record[\s.-]*time|log[\s.-]*time|verify[\s.-]*time)$/i,
  date: /^(date|day|att(endance)?[\s.-]*date|work[\s.-]*date|التاريخ)$/i,
  time: /^(time|times|punches|record|clock[\s.-]*times?|att[\s.-]*time|الوقت)$/i,
  in: /^(clock[\s.-]*in|check[\s.-]*in|in[\s.-]*time|time[\s.-]*in|first[\s.-]*(in|punch)|in|sign[\s.-]*in|دخول)$/i,
  out: /^(clock[\s.-]*out|check[\s.-]*out|out[\s.-]*time|time[\s.-]*out|last[\s.-]*(out|punch)|out|sign[\s.-]*out|خروج)$/i,
};

const s = (c: Cell) => (c instanceof Date ? c.toISOString() : c === null ? "" : String(c)).trim();

/** Best guess of which column is which. Works with or without a header row. */
export function detect(grid: Grid, dayFirst = true): Layout & { sheet: string } {
  for (const sh of grid) {
    for (let r = 0; r < Math.min(30, sh.rows.length); r++) {
      const cells = sh.rows[r].map(s);
      const find = (re: RegExp) => { const i = cells.findIndex((c) => re.test(c)); return i < 0 ? null : i; };
      const L = { id: find(H.id), name: find(H.name), datetime: find(H.datetime), date: find(H.date), time: find(H.time), in: find(H.in), out: find(H.out) };
      // A column called "Time" / "Check time" often holds the full date and time — look at the values.
      if (L.datetime === null && L.date === null) {
        const body = sh.rows.slice(r + 1, r + 12);
        const full = (c: number | null) => c !== null && body.some((row) => { const v = row[c]; return (v instanceof Date && v.getUTCFullYear() > 1900) || (typeof v === "number" && v > 20000) || /\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/.test(s(v ?? null)); });
        for (const k of ["time", "in", "out"] as const) if (full(L[k])) { L.datetime = L[k]; L[k] = null; break; }
      }
      const hasWhen = L.datetime !== null || (L.date !== null && (L.time !== null || L.in !== null || L.out !== null));
      if ((L.id !== null || L.name !== null) && hasWhen) return { sheet: sh.sheet, headerRow: r, dayFirst, ...L };
    }
  }
  // No header (e.g. attlog.dat: "  1\t2026-12-01 08:55:12\t1\t0…"): first column ID, then a date-time column.
  const sh = grid[0];
  const row = sh?.rows.find((x) => x.length >= 2);
  if (row) {
    const dt = row.findIndex((c, i) => i > 0 && (c instanceof Date || /\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}[ T]\d{1,2}:\d{2}/.test(s(c))));
    if (dt > 0) return { sheet: sh.sheet, headerRow: -1, id: 0, name: null, datetime: dt, date: null, time: null, in: null, out: null, dayFirst };
  }
  return { sheet: sh?.sheet ?? "", headerRow: 0, id: null, name: null, datetime: null, date: null, time: null, in: null, out: null, dayFirst };
}

// ───────────── values → Dubai date/time ─────────────

/** Excel stores dates as days since 1899-12-30 (local clock, no zone). */
const fromSerial = (n: number) => {
  const ms = Math.round((n - 25569) * 86400000);
  const d = new Date(ms);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() };
};

type Parts = { y?: number; m?: number; d?: number; h?: number; min?: number };

/** Dates from exceljs come as UTC values holding the clock time written in the sheet. */
function parseCell(c: Cell, dayFirst: boolean): Parts | null {
  if (c === null || c === "") return null;
  if (c instanceof Date) {
    const y = c.getUTCFullYear();
    const time = { h: c.getUTCHours(), min: c.getUTCMinutes() };
    if (y < 1901) return time; // a time-only cell (Excel day 0)
    return { y, m: c.getUTCMonth() + 1, d: c.getUTCDate(), ...time };
  }
  if (typeof c === "number") {
    if (c > 0 && c < 1) { const m = Math.round(c * 1440); return { h: Math.floor(m / 60), min: m % 60 }; }
    if (c > 20000 && c < 80000) { const p = fromSerial(c); return c % 1 ? p : { y: p.y, m: p.m, d: p.d }; }
    return null;
  }
  const t = c.trim();
  const out: Parts = {};
  let m = t.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (m) Object.assign(out, { y: +m[1], m: +m[2], d: +m[3] });
  else if ((m = t.match(/(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) {
    let a = +m[1], b = +m[2];
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    if (a > 12) dayFirst = true; else if (b > 12) dayFirst = false;
    if (!dayFirst) [a, b] = [b, a];
    Object.assign(out, { y, m: b, d: a });
  } else if ((m = t.match(/(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{2,4})/))) {
    const mon = "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(m[2].toLowerCase()) / 3 + 1;
    if (mon > 0) Object.assign(out, { y: +m[3] < 100 ? 2000 + +m[3] : +m[3], m: mon, d: +m[1] });
  }
  const tm = t.replace(/\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}/, "").match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/);
  if (tm) {
    let h = +tm[1];
    if (tm[3]) { const pm = /p/i.test(tm[3]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    Object.assign(out, { h, min: +tm[2] });
  }
  return Object.keys(out).length ? out : null;
}

/** All times in a cell like "08:55 13:01 18:07" or "08:55\n18:07". */
function timesIn(c: Cell): { h: number; min: number }[] {
  if (c instanceof Date || typeof c === "number") { const p = parseCell(c, true); return p?.h !== undefined ? [{ h: p.h, min: p.min! }] : []; }
  return [...String(c ?? "").matchAll(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AaPp][Mm])?/g)].map((m) => {
    let h = +m[1];
    if (m[3]) { const pm = /p/i.test(m[3]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    return { h, min: +m[2] };
  });
}

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (p: Parts) => `${p.y}-${pad(p.m!)}-${pad(p.d!)}`;
/** Dubai wall clock → instant (UTC+4, no daylight saving). */
export const dubai = (date: string, h: number, min: number) => new Date(`${date}T${pad(h)}:${pad(min)}:00+04:00`);

export type RawPunch = { deviceId: string; name: string; date: string; at: Date };

/** Rows → punches using the layout. Rows that can't be read are counted, not fatal. */
export function toPunches(grid: Grid, L: Layout): { punches: RawPunch[]; rows: number; bad: number; sampleBad: string[] } {
  const sh = grid.find((g) => g.sheet === L.sheet) ?? grid[0];
  const punches: RawPunch[] = [];
  let rows = 0, bad = 0;
  const sampleBad: string[] = [];
  let lastId = "", lastName = "";
  for (const row of sh.rows.slice(L.headerRow + 1)) {
    if (!row.some((c) => s(c))) continue;
    rows++;
    // Some reports only print the employee on their first row
    const deviceId = L.id !== null ? s(row[L.id]).replace(/\.0$/, "") || lastId : "";
    const name = L.name !== null ? s(row[L.name]) || lastName : "";
    lastId = deviceId; lastName = name;
    if (!deviceId && !name) { bad++; continue; }
    const add = (date: string | undefined, t: { h: number; min: number } | undefined) => {
      if (!date || !t || t.h > 23 || t.min > 59) return false;
      punches.push({ deviceId, name, date, at: dubai(date, t.h, t.min) });
      return true;
    };
    let ok = false;
    if (L.datetime !== null) {
      const p = parseCell(row[L.datetime], L.dayFirst);
      if (p?.y && p.h !== undefined) ok = add(ymd(p), { h: p.h, min: p.min! });
      else if (p?.y && L.time !== null) ok = timesIn(row[L.time]).map((t) => add(ymd(p), t)).some(Boolean);
    } else if (L.date !== null) {
      const p = parseCell(row[L.date], L.dayFirst);
      const date = p?.y ? ymd(p) : undefined;
      for (const col of [L.time, L.in, L.out]) if (col !== null) for (const t of timesIn(row[col])) ok = add(date, t) || ok;
      if (date && !ok && [L.time, L.in, L.out].some((c) => c !== null)) ok = true; // a day with no punches (absent) is a valid row
    }
    if (!ok) { bad++; if (sampleBad.length < 3) sampleBad.push(row.map(s).filter(Boolean).join(" | ").slice(0, 120)); }
  }
  return { punches, rows, bad, sampleBad };
}

/** First rows as text for the column-matching screen. */
export function preview(grid: Grid, L: Layout, n = 8) {
  const sh = grid.find((g) => g.sheet === L.sheet) ?? grid[0];
  const header = L.headerRow >= 0 ? sh.rows[L.headerRow].map(s) : [];
  const width = Math.max(header.length, ...sh.rows.slice(L.headerRow + 1, L.headerRow + 1 + n).map((r) => r.length));
  const fmt = (c: Cell) => (c instanceof Date ? (c.getUTCFullYear() < 1901 ? c.toISOString().slice(11, 16) : c.toISOString().replace("T", " ").slice(0, 16).replace(" 00:00", "")) : s(c));
  return {
    sheets: grid.map((g) => g.sheet),
    columns: Array.from({ length: width }, (_, i) => header[i] || `Column ${i + 1}`),
    rows: sh.rows.slice(L.headerRow + 1, L.headerRow + 1 + n).map((r) => Array.from({ length: width }, (_, i) => fmt(r[i] ?? null))),
    totalRows: sh.rows.length - (L.headerRow + 1),
  };
}
