/**
 * Employees and attendance.
 * Punches come from the biometric machine's export; each day is worked out from them:
 * first in, last out, late, early leaving, absent, overtime (normal / night 10 pm–4 am / rest day & holiday).
 * HR corrections (leave, missed punch) override the machine for that day.
 */
import type { DayStatus } from "@/generated/prisma/enums.ts";
import { db } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { S } from "../settings";
import { detect, preview, readGrid, toPunches, type Layout } from "./sheet";

const pad = (n: number) => String(n).padStart(2, "0");
export const dubaiDate = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);
const minsOf = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const hhmm = (min: number) => `${pad(Math.floor(((min % 1440) + 1440) % 1440 / 60))}:${pad(((min % 60) + 60) % 60)}`;
const dubaiMin = (at: Date, day: string) => Math.round((at.getTime() - new Date(`${day}T00:00:00+04:00`).getTime()) / 60000);
export const daysOfMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
};
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();

// ───────────── employees ─────────────

export type EmployeeIn = {
  code: string; deviceId?: string | null; name: string; userId?: string | null; designation?: string; department?: string; nationality?: string; emiratesId?: string; laborCardNo?: string;
  joinDate: string; leftDate?: string | null; phone?: string; email?: string; payMethod: "BANK" | "CASH"; bankName?: string; iban?: string; routingCode?: string;
  basic: number; housing: number; transport: number; otherAllowance: number; shiftStart: string; shiftEnd: string; breakMin: number; weeklyOff: number[];
  noDeductions: boolean; noOvertime: boolean; active?: boolean; notes?: string;
};

export async function saveEmployee(u: AuthUser, input: EmployeeIn & { id?: string }, ip?: string | null) {
  const iban = input.iban?.replace(/\s/g, "").toUpperCase() || null;
  if (input.payMethod === "BANK" && !iban) throw badRequest("Salary by bank: enter the IBAN (AE + 21 digits)");
  if (iban && !/^AE\d{21}$/.test(iban)) throw badRequest("IBAN must be AE followed by 21 digits, e.g. AE07 0331 2345 6789 0123 456");
  if (input.laborCardNo && !/^\d{14}$/.test(input.laborCardNo)) throw badRequest("Labour card person ID (MOHRE) is 14 digits");
  if (input.routingCode && !/^\d{9}$/.test(input.routingCode)) throw badRequest("Bank routing code is 9 digits");
  if (minsOf(input.shiftEnd) === minsOf(input.shiftStart)) throw badRequest("Shift start and end can't be the same");
  if (input.leftDate && input.leftDate < input.joinDate) throw badRequest("Leaving date can't be before the joining date");
  const deviceId = input.deviceId?.trim() || null;
  for (const [field, value] of [["code", input.code.trim()], ["deviceId", deviceId]] as const) {
    if (!value) continue;
    const clash = await db.employee.findFirst({ where: { [field]: value, NOT: input.id ? { id: input.id } : undefined } });
    if (clash) throw conflict(`${field === "code" ? "Employee no." : "Biometric ID"} ${value} is already used by ${clash.name}`);
  }
  const data = {
    ...input, id: undefined, code: input.code.trim(), deviceId, iban, userId: input.userId || null,
    joinDate: new Date(`${input.joinDate}T00:00:00+04:00`), leftDate: input.leftDate ? new Date(`${input.leftDate}T00:00:00+04:00`) : null,
    weeklyOff: [...new Set(input.weeklyOff)].sort(),
  };
  const row = input.id ? await db.employee.update({ where: { id: input.id }, data }) : await db.employee.create({ data });
  await audit(u.id, input.id ? "update" : "create", "Employee", row.id, { code: row.code }, ip);
  return row;
}

// ───────────── import ─────────────

const layoutSaved = (): Partial<Layout> | null => {
  try { return S().hr.importLayout ? JSON.parse(S().hr.importLayout) : null; } catch { return null; }
};

/** Step 1: read the file and show what we found (columns guessed, or the remembered layout). */
export async function previewImport(file: { name: string; data: string }, override?: Partial<Layout>) {
  const grid = await readGrid(Buffer.from(file.data, "base64"), file.name);
  if (!grid.length) throw badRequest("The file is empty");
  const guess = detect(grid);
  const saved = layoutSaved();
  const layout: Layout & { sheet: string } = { ...guess, ...(saved && !override ? savedIfFits(saved, grid) : {}), ...(override ?? {}) } as Layout & { sheet: string };
  const p = preview(grid, layout);
  const result = toPunches(grid, layout);
  const employees = await db.employee.findMany({ select: { id: true, name: true, deviceId: true, joinDate: true, leftDate: true } });
  // Same rule as the import itself: the biometric ID first, then the name.
  const people = new Map<string, { id: string | null; name: string; emp: (typeof employees)[number] | null; how: "id" | "name" | null; dates: string[] }>();
  for (const x of result.punches) {
    const key = `${x.deviceId ?? ""}|${(x.name ?? "").toLowerCase()}`;
    let r = people.get(key);
    if (!r) {
      const byId = x.deviceId ? employees.find((e) => e.deviceId === x.deviceId) : undefined;
      const byName = !byId && x.name ? employees.find((e) => e.name.toLowerCase() === x.name.toLowerCase()) : undefined;
      r = { id: x.deviceId || null, name: x.name, emp: byId ?? byName ?? null, how: byId ? "id" : byName ? "name" : null, dates: [] };
      people.set(key, r);
    }
    r.dates.push(x.date);
  }
  const list = [...people.values()];
  const dates = result.punches.map((x) => x.date).sort();
  return {
    layout, ...p,
    found: {
      punches: result.punches.length, rows: result.rows, unreadable: result.bad, sampleBad: result.sampleBad, people: list.length,
      matched: list.filter((r) => r.emp).length,
      unmatched: list.filter((r) => !r.emp).map((r) => (r.id ? `${r.id}${r.name ? ` (${r.name})` : ""}` : r.name)).slice(0, 50),
      // Matched by name only: their biometric ID on file differs from the machine's (names can clash — better to fix the ID)
      byName: list.filter((r) => r.how === "name" && r.id).map((r) => ({ name: r.emp!.name, machineId: r.id!, onFile: r.emp!.deviceId })).slice(0, 50),
      // Punches outside the employment dates are kept but don't count
      outside: list.filter((r) => r.emp).map((r) => {
        const join = dubaiDate(r.emp!.joinDate), left = r.emp!.leftDate ? dubaiDate(r.emp!.leftDate) : null;
        const before = r.dates.filter((d) => d < join).length, after = left ? r.dates.filter((d) => d > left).length : 0;
        return { name: r.emp!.name, join, left, before, after };
      }).filter((r) => r.before || r.after).slice(0, 50),
      from: dates[0] ?? null, to: dates[dates.length - 1] ?? null,
    },
  };
}

/** Reuse the remembered layout only for the same export template (same header row text). */
function savedIfFits(saved: Partial<Layout> & { headers?: string[] }, grid: Awaited<ReturnType<typeof readGrid>>) {
  const sh = grid.find((g) => g.sheet === saved.sheet) ?? grid[0];
  if (saved.headerRow === undefined) return {};
  if (saved.headerRow < 0) return detect(grid).headerRow < 0 ? { ...saved, sheet: sh.sheet } : {};
  const row = (sh.rows[saved.headerRow] ?? []).map((c) => String(c ?? "").trim());
  return saved.headers && saved.headers.length && saved.headers.every((h, i) => (row[i] ?? "") === h) ? { ...saved, sheet: sh.sheet } : {};
}

/** Step 2: store punches. Re-importing the same file is safe — duplicates are skipped. */
export async function commitImport(u: AuthUser, file: { name: string; data: string }, layout: Layout & { sheet?: string }, remember: boolean, ip?: string | null) {
  const grid = await readGrid(Buffer.from(file.data, "base64"), file.name);
  const { punches, rows } = toPunches(grid, layout);
  if (!punches.length) throw badRequest("No punches could be read with these columns — check the ID and date/time columns");
  const employees = await db.employee.findMany({ select: { id: true, name: true, deviceId: true } });
  const byKey = new Map<string, string>();
  for (const e of employees) { if (e.deviceId) byKey.set(`id:${e.deviceId}`, e.id); byKey.set(`name:${e.name.toLowerCase()}`, e.id); }
  const unmatched = new Set<string>();
  const data: { employeeId: string; at: Date }[] = [];
  for (const p of punches) {
    const emp = (p.deviceId && byKey.get(`id:${p.deviceId}`)) || (p.name && byKey.get(`name:${p.name.toLowerCase()}`));
    if (!emp) { unmatched.add(p.deviceId ? `${p.deviceId}${p.name ? ` (${p.name})` : ""}` : p.name); continue; }
    data.push({ employeeId: emp, at: p.at });
  }
  const dates = punches.map((p) => p.date).sort();
  const imp = await db.attendanceImport.create({ data: { fileName: file.name.slice(0, 200), rows, punches: 0, skipped: 0, unmatched: [...unmatched].slice(0, 200), fromDate: dates.length ? new Date(`${dates[0]}T00:00:00+04:00`) : null, toDate: dates.length ? new Date(`${dates[dates.length - 1]}T00:00:00+04:00`) : null, byId: u.id } });
  let created = 0;
  for (let i = 0; i < data.length; i += 1000) {
    const r = await db.attendancePunch.createMany({ data: data.slice(i, i + 1000).map((d) => ({ ...d, importId: imp.id })), skipDuplicates: true });
    created += r.count;
  }
  const result = await db.attendanceImport.update({ where: { id: imp.id }, data: { punches: created, skipped: data.length - created } });
  if (remember) {
    const sh = grid.find((g) => g.sheet === layout.sheet) ?? grid[0];
    const headers = layout.headerRow >= 0 ? (sh.rows[layout.headerRow] ?? []).map((c) => String(c ?? "").trim()) : [];
    const value = JSON.stringify({ headers, sheet: layout.sheet, headerRow: layout.headerRow, id: layout.id, name: layout.name, datetime: layout.datetime, date: layout.date, time: layout.time, in: layout.in, out: layout.out, dayFirst: layout.dayFirst });
    await db.setting.upsert({ where: { key: "hr.importLayout" }, create: { key: "hr.importLayout", value, updatedById: u.id }, update: { value, updatedById: u.id } });
    const { ensureSettings } = await import("../settings");
    await ensureSettings(true);
  }
  await audit(u.id, "import", "Attendance", imp.id, { file: file.name, punches: created }, ip);
  return result;
}

// ───────────── corrections & holidays ─────────────

export async function adjustDay(u: AuthUser, input: { employeeId: string; date: string; status?: DayStatus | null; inTime?: string | null; outTime?: string | null; note: string }, ip?: string | null) {
  const emp = await db.employee.findUnique({ where: { id: input.employeeId } });
  if (!emp) throw notFound("Employee");
  if (!input.status && !input.inTime && !input.outTime) {
    await db.attendanceAdjust.deleteMany({ where: { employeeId: input.employeeId, date: input.date } });
    await audit(u.id, "clear_adjust", "Employee", emp.id, { date: input.date }, ip);
    return null;
  }
  if (input.inTime && input.outTime && input.status && !["PRESENT"].includes(input.status)) throw badRequest("Times are only for a day worked — choose “Present”");
  const data = { status: input.status ?? null, inTime: input.inTime || null, outTime: input.outTime || null, note: input.note, byId: u.id, at: new Date() };
  const row = await db.attendanceAdjust.upsert({ where: { employeeId_date: { employeeId: input.employeeId, date: input.date } }, create: { employeeId: input.employeeId, date: input.date, ...data }, update: data });
  await audit(u.id, "adjust", "Employee", emp.id, { date: input.date, status: input.status, in: input.inTime, out: input.outTime }, ip);
  return row;
}

export async function saveHoliday(u: AuthUser, input: { date: string; name: string }, ip?: string | null) {
  const row = await db.publicHoliday.upsert({ where: { date: input.date }, create: input, update: { name: input.name } });
  await audit(u.id, "holiday", "PublicHoliday", row.id, input, ip);
  return row;
}
export async function deleteHoliday(u: AuthUser, id: string, ip?: string | null) {
  await db.publicHoliday.delete({ where: { id } }).catch(() => { throw notFound("Holiday"); });
  await audit(u.id, "delete", "PublicHoliday", id, {}, ip);
}

// ───────────── the daily calculation ─────────────

export type Day = {
  date: string; weekday: number; status: DayStatus | "UPCOMING" | "NOT_EMPLOYED"; scheduled: boolean;
  in: string | null; out: string | null; punches: string[]; workedMin: number;
  lateMin: number; earlyMin: number; otNormalMin: number; otNightMin: number; otRestMin: number;
  missingPunch: boolean; adjusted: string | null; holiday: string | null;
};

type Emp = { id: string; shiftStart: string; shiftEnd: string; breakMin: number; weeklyOff: number[]; joinDate: Date; leftDate: Date | null };

/** Overlap in minutes of [a1,a2] with the 10 pm–4 am window(s) of the day (minutes from the day's midnight). */
const nightOverlap = (a1: number, a2: number) => {
  let n = 0;
  for (const [w1, w2] of [[-120, 240], [1320, 1680], [2760, 3120]]) n += Math.max(0, Math.min(a2, w2) - Math.max(a1, w1));
  return n;
};

export function computeDays(emp: Emp, days: string[], punches: Date[], adjusts: { date: string; status: DayStatus | null; inTime: string | null; outTime: string | null; note: string }[], holidays: Map<string, string>): Day[] {
  const { graceMin, otMinimumMin } = S().hr;
  const start = minsOf(emp.shiftStart);
  let end = minsOf(emp.shiftEnd);
  const night = end <= start;
  if (night) end += 1440;
  const scheduledWork = end - start - emp.breakMin;
  const today = dubaiDate(new Date());
  const join = dubaiDate(emp.joinDate), left = emp.leftDate ? dubaiDate(emp.leftDate) : null;
  // A punch belongs to the shift day: for night shifts, early-morning punches belong to the day before.
  const byDay = new Map<string, number[]>();
  for (const p of punches) {
    let day = dubaiDate(p);
    let m = dubaiMin(p, day);
    const cutoff = night ? (end - 1440) + 240 : 240; // until 4 h after a night shift ends / 4 am
    if (m < cutoff && (night || m < 240)) {
      const prev = dubaiDate(new Date(new Date(`${day}T12:00:00+04:00`).getTime() - 86400000));
      // only move it if the previous day had an evening start (night shift) or the person was still working
      if (night || (byDay.get(prev)?.length ?? 0) % 2 === 1) { day = prev; m += 1440; }
    }
    byDay.set(day, [...(byDay.get(day) ?? []), m]);
  }
  return days.map((date): Day => {
    const wd = weekday(date);
    const holiday = holidays.get(date) ?? null;
    const base: Day = { date, weekday: wd, status: "ABSENT", scheduled: false, in: null, out: null, punches: [], workedMin: 0, lateMin: 0, earlyMin: 0, otNormalMin: 0, otNightMin: 0, otRestMin: 0, missingPunch: false, adjusted: null, holiday };
    if (date < join || (left && date > left)) return { ...base, status: "NOT_EMPLOYED" };
    const rest = emp.weeklyOff.includes(wd) || !!holiday;
    base.scheduled = !rest;
    const adj = adjusts.find((a) => a.date === date);
    let ms = (byDay.get(date) ?? []).sort((a, b) => a - b);
    // drop double taps within 2 minutes
    ms = ms.filter((m, i) => i === 0 || m - ms[i - 1] > 2);
    base.punches = ms.map(hhmm);
    if (adj) {
      base.adjusted = adj.note;
      if (adj.inTime || adj.outTime) {
        const i = adj.inTime ? minsOf(adj.inTime) : ms[0];
        let o = adj.outTime ? minsOf(adj.outTime) : ms[ms.length - 1];
        if (o !== undefined && i !== undefined && o < i) o += 1440;
        ms = [i, o].filter((x): x is number => x !== undefined);
      }
      if (adj.status && adj.status !== "PRESENT") return { ...base, status: adj.status, in: ms.length ? hhmm(ms[0]) : null, out: ms.length > 1 ? hhmm(ms[ms.length - 1]) : null };
    }
    if (!ms.length) {
      if (date >= today) return { ...base, status: "UPCOMING" }; // today isn't judged until it's over
      return { ...base, status: rest ? (holiday ? "HOLIDAY" : "OFF") : "ABSENT" };
    }
    const inM = ms[0], outM = ms.length > 1 ? ms[ms.length - 1] : null;
    const day: Day = { ...base, status: "PRESENT", in: hhmm(inM), out: outM !== null ? hhmm(outM) : null, missingPunch: outM === null };
    if (outM === null) {
      day.lateMin = base.scheduled && inM - start > graceMin ? inM - start : 0;
      return day;
    }
    const span = outM - inM;
    day.workedMin = Math.max(0, span - (span > 300 ? emp.breakMin : 0));
    if (rest) {
      if (day.workedMin >= otMinimumMin) day.otRestMin = day.workedMin; // all of it at 150 %
      return day;
    }
    day.lateMin = inM - start > graceMin ? inM - start : 0;
    day.earlyMin = outM < end ? end - outM : 0;
    // Overtime = time after the shift ends (arriving early doesn't count), from the minimum set in Settings.
    void scheduledWork;
    const extra = Math.max(0, outM - Math.max(end, inM));
    if (extra >= otMinimumMin) {
      const nightPart = Math.min(extra, nightOverlap(Math.max(end, inM), outM));
      day.otNightMin = nightPart;
      day.otNormalMin = extra - nightPart;
    }
    return day;
  });
}

/** One employee's month: days + totals. */
export async function monthFor(employeeId: string, month: string) {
  const emp = await db.employee.findUnique({ where: { id: employeeId } });
  if (!emp) throw notFound("Employee");
  return monthOf(emp, month);
}

export async function monthOf(emp: Emp, month: string) {
  const days = daysOfMonth(month);
  const from = new Date(`${days[0]}T00:00:00+04:00`), to = new Date(new Date(`${days[days.length - 1]}T00:00:00+04:00`).getTime() + 86400000 + 12 * 3600000);
  const [punches, adjusts, holidays] = await Promise.all([
    db.attendancePunch.findMany({ where: { employeeId: emp.id, at: { gte: new Date(from.getTime() - 12 * 3600000), lt: to } }, select: { at: true }, orderBy: { at: "asc" } }),
    db.attendanceAdjust.findMany({ where: { employeeId: emp.id, date: { gte: days[0], lte: days[days.length - 1] } } }),
    db.publicHoliday.findMany({ where: { date: { gte: days[0], lte: days[days.length - 1] } } }),
  ]);
  const list = computeDays(emp, days, punches.map((p) => p.at), adjusts, new Map(holidays.map((h) => [h.date, h.name])));
  const sum = (k: keyof Day) => list.reduce((s, d) => s + (Number(d[k]) || 0), 0);
  const count = (st: string) => list.filter((d) => d.status === st).length;
  return {
    days: list,
    totals: {
      workDays: list.filter((d) => d.scheduled && d.status !== "NOT_EMPLOYED").length,
      present: count("PRESENT"), absent: count("ABSENT"), paidLeave: count("PAID_LEAVE") + count("SICK_LEAVE"), unpaidLeave: count("UNPAID_LEAVE"),
      lateMin: sum("lateMin"), earlyMin: sum("earlyMin"), otNormalMin: sum("otNormalMin"), otNightMin: sum("otNightMin"), otRestMin: sum("otRestMin"),
      workedMin: sum("workedMin"), missingPunches: list.filter((d) => d.missingPunch).length,
    },
  };
}
