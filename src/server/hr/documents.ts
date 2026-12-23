/** Payslip PDF and the payroll / attendance Excel exports. */
import path from "node:path";
import { existsSync } from "node:fs";
import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";
import { db } from "../db";
import { S } from "../settings";
import { notFound } from "../errors";
import { num } from "../business/accounting";
import { daysOfMonth, monthOf } from "./attendance";
import { advanceState } from "./advances";
import { xlsxBuffer } from "./sheet";

const NAVY = "#1B2245", GOLD = "#9A7B3A", MUTED = "#6B7085", LINE = "#E6E8EF";
const money = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hm = (min: number) => `${Math.floor(min / 60)}h ${String(min % 60).padStart(2, "0")}m`;
const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export async function payslipPdf(id: string) {
  const p = await db.payslip.findUnique({ where: { id }, include: { employee: true, run: true } });
  if (!p) throw notFound("Payslip");
  const company = S().company;
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Payslip ${p.run.month} · ${p.employee.name}`, Author: company.name } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));
  const W = doc.page.width - 96;
  const logo = path.join(process.cwd(), "public/brand/logo.png");
  if (existsSync(logo)) doc.image(logo, 48, 40, { width: 180 });
  doc.font("Helvetica-Bold").fontSize(20).fillColor(NAVY).text("PAYSLIP", 48, 46, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(10).fillColor(MUTED).text(monthName(p.run.month) + (p.run.status === "DRAFT" ? " · DRAFT" : ""), 48, 70, { width: W, align: "right" });
  doc.moveTo(48, 104).lineTo(48 + W, 104).strokeColor(GOLD).lineWidth(1.5).stroke();

  const e = p.employee;
  const info: [string, string][] = [["Employee", e.name], ["Employee no.", e.code], ["Designation", e.designation ?? "—"], ["Department", e.department ?? "—"], ["Joined", e.joinDate.toISOString().slice(0, 10)], ["Paid by", e.payMethod === "BANK" ? `Bank (WPS) · ${e.iban ? "…" + e.iban.slice(-4) : ""}` : "Cash"]];
  info.forEach(([k, v], i) => {
    const x = i % 2 ? 48 + W / 2 : 48, y = 118 + Math.floor(i / 2) * 18;
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(k, x, y, { width: 90 });
    doc.font("Helvetica-Bold").fontSize(9.5).fillColor(NAVY).text(v, x + 90, y, { width: W / 2 - 100 });
  });

  let y = 186;
  const col = (title: string, rows: [string, number][], x: number) => {
    let yy = y;
    doc.roundedRect(x, yy, W / 2 - 8, 22, 6).fillColor("#F3F4F8").fill();
    doc.font("Helvetica-Bold").fontSize(9).fillColor(NAVY).text(title, x + 10, yy + 7);
    yy += 28;
    for (const [l, v] of rows) {
      doc.font("Helvetica").fontSize(9.5).fillColor("#1A1D2B").text(l, x + 10, yy, { width: W / 2 - 120 }).text(money(v), x + W / 2 - 110, yy, { width: 92, align: "right" });
      yy += 16;
    }
    return yy;
  };
  const otLabel = [p.otNormalMin && `${hm(p.otNormalMin)} × 125%`, p.otNightMin && `${hm(p.otNightMin)} night × 150%`, p.otRestMin && `${hm(p.otRestMin)} rest/holiday × 150%`].filter(Boolean).join(", ");
  const earnings: [string, number][] = [["Basic salary", num(p.basic)], ["Housing allowance", num(p.housing)], ["Transport allowance", num(p.transport)], ["Other allowance", num(p.otherAllowance)], ...(num(p.overtimePay) ? [[`Overtime (${otLabel})`, num(p.overtimePay)] as [string, number]] : []), ...(num(p.bonus) ? [["Bonus", num(p.bonus)] as [string, number]] : [])].filter(([, v]) => v !== 0) as [string, number][];
  const deductions: [string, number][] = [[`Absence (${p.absentDays} day${p.absentDays === 1 ? "" : "s"}${p.unpaidLeaveDays ? ` + ${p.unpaidLeaveDays} unpaid leave` : ""})`, num(p.absenceDeduction)], [`Late / early (${p.lateMin + p.earlyMin} min)`, num(p.lateDeduction)], ...(num(p.advanceDeduction) ? [["Salary advance recovered", num(p.advanceDeduction)] as [string, number]] : []), ["Other deductions", num(p.otherDeduction)]];
  const y1 = col("EARNINGS", earnings, 48), y2 = col("DEDUCTIONS", deductions, 48 + W / 2 + 8);
  y = Math.max(y1, y2) + 6;
  doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).lineWidth(1).stroke();
  y += 8;
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text("Total earnings", 58, y).text(money(num(p.gross)), 48 + W / 2 - 110, y, { width: 92, align: "right" });
  doc.text("Total deductions", 48 + W / 2 + 18, y).text(money(num(p.absenceDeduction) + num(p.lateDeduction) + num(p.otherDeduction) + num(p.advanceDeduction)), 48 + W - 110, y, { width: 92, align: "right" });
  y += 30;
  doc.roundedRect(48, y, W, 44, 10).fillColor(NAVY).fill();
  doc.font("Helvetica").fontSize(10).fillColor("#C9CDE4").text("NET PAY", 66, y + 10);
  doc.font("Helvetica-Bold").fontSize(18).fillColor("#FFFFFF").text(`AED ${money(num(p.net))}`, 48, y + 12, { width: W - 18, align: "right" });
  y += 56;
  const adv = (await advanceState([p.employeeId])).get(p.employeeId);
  if (adv && (adv.given > 0 || num(p.advanceDeduction) > 0)) {
    const leftAfter = Math.max(0, adv.left - (p.run.status === "DRAFT" ? num(p.advanceDeduction) : 0));
    doc.roundedRect(48, y, W, 26, 8).fillColor("#FBF6EC").fill();
    doc.font("Helvetica").fontSize(9.5).fillColor("#6B5320").text(`Salary advance: AED ${money(adv.given)} given · AED ${money(num(p.advanceDeduction))} deducted this month · AED ${money(leftAfter)} still to repay`, 60, y + 8, { width: W - 24 });
    y += 36;
  } else y += 8;

  doc.font("Helvetica-Bold").fontSize(9).fillColor(MUTED).text("ATTENDANCE", 48, y);
  y += 14;
  const att: [string, string][] = [["Working days", String(p.workDays)], ["Present", String(p.presentDays)], ["Absent", String(p.absentDays)], ["Paid leave", String(p.paidLeaveDays)], ["Unpaid leave", String(p.unpaidLeaveDays)], ["Late", `${p.lateMin} min`], ["Left early", `${p.earlyMin} min`], ["Overtime", hm(p.otNormalMin + p.otNightMin + p.otRestMin) + (p.otApproved || !num(p.overtimeCalc) ? "" : " (not approved)")]];
  att.forEach(([k, v], i) => {
    const x = 48 + (i % 4) * (W / 4), yy = y + Math.floor(i / 4) * 30;
    doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(k, x, yy);
    doc.font("Helvetica-Bold").fontSize(11).fillColor(NAVY).text(v, x, yy + 11);
  });
  y += 70;
  if (p.note) doc.font("Helvetica").fontSize(9).fillColor("#3A3F55").text(`Note: ${p.note}`, 48, y, { width: W });
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(`${company.name} · ${company.phone} · ${company.email}\nComputer-generated payslip. Daily rate = monthly salary ÷ 30. Overtime per UAE Labour Law (Federal Decree-Law 33/2021, Art. 19).`, 48, doc.page.height - 74, { width: W, align: "center" });
  doc.end();
  return { name: `Payslip-${p.run.month}-${e.code}.pdf`, data: await done };
}

export async function payrollXlsx(runId: string) {
  const r = await db.payrollRun.findUnique({ where: { id: runId }, include: { payslips: { include: { employee: true }, orderBy: { employee: { name: "asc" } } } } });
  if (!r) throw notFound("Payroll");
  const wb = new ExcelJS.Workbook();
  wb.creator = S().company.name;
  const ws = wb.addWorksheet(`Payroll ${r.month}`, { views: [{ state: "frozen", ySplit: 1, xSplit: 2 }] });
  ws.columns = [
    { header: "Emp no.", key: "code", width: 10 }, { header: "Name", key: "name", width: 26 }, { header: "Department", key: "dept", width: 16 },
    { header: "Basic", key: "basic", width: 11 }, { header: "Housing", key: "housing", width: 11 }, { header: "Transport", key: "transport", width: 11 }, { header: "Other", key: "other", width: 10 },
    { header: "Work days", key: "wd", width: 10 }, { header: "Present", key: "pr", width: 9 }, { header: "Absent", key: "ab", width: 9 }, { header: "Unpaid leave", key: "ul", width: 12 },
    { header: "Late+early (min)", key: "late", width: 15 }, { header: "OT hours", key: "oth", width: 10 }, { header: "OT calculated", key: "otc", width: 13 }, { header: "OT approved", key: "ota", width: 12 }, { header: "OT paid", key: "otp", width: 11 },
    { header: "Bonus", key: "bonus", width: 10 }, { header: "Absence ded.", key: "abd", width: 12 }, { header: "Late ded.", key: "ld", width: 10 }, { header: "Advance ded.", key: "adv", width: 12 }, { header: "Other ded.", key: "od", width: 10 },
    { header: "Gross", key: "gross", width: 12 }, { header: "Net pay", key: "net", width: 12 }, { header: "Paid by", key: "pm", width: 9 }, { header: "IBAN", key: "iban", width: 27 }, { header: "Note", key: "note", width: 30 },
  ];
  for (const p of r.payslips) ws.addRow({
    code: p.employee.code, name: p.employee.name, dept: p.employee.department, basic: num(p.basic), housing: num(p.housing), transport: num(p.transport), other: num(p.otherAllowance),
    wd: p.workDays, pr: p.presentDays, ab: p.absentDays, ul: p.unpaidLeaveDays, late: p.lateMin + p.earlyMin, oth: Math.round(((p.otNormalMin + p.otNightMin + p.otRestMin) / 60) * 100) / 100,
    otc: num(p.overtimeCalc), ota: p.otApproved ? "Yes" : "No", otp: num(p.overtimePay), bonus: num(p.bonus), abd: num(p.absenceDeduction), ld: num(p.lateDeduction), adv: num(p.advanceDeduction), od: num(p.otherDeduction),
    gross: num(p.gross), net: num(p.net), pm: p.employee.payMethod === "BANK" ? "WPS" : "Cash", iban: p.employee.iban, note: p.note,
  });
  const total = ws.addRow({ name: "TOTAL", gross: num(r.gross), net: num(r.net), otp: num(r.overtime) });
  total.font = { bold: true };
  ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1B2245" } };
  for (const k of ["basic", "housing", "transport", "other", "otc", "otp", "bonus", "abd", "ld", "adv", "od", "gross", "net"]) ws.getColumn(k).numFmt = "#,##0.00";
  // Attendance sheet: one row per employee, one column per day
  const days = daysOfMonth(r.month);
  const as = wb.addWorksheet("Attendance", { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  as.addRow(["Emp no.", "Name", ...days.map((d) => d.slice(8))]).font = { bold: true };
  const CODE: Record<string, string> = { PRESENT: "P", ABSENT: "A", PAID_LEAVE: "L", SICK_LEAVE: "S", UNPAID_LEAVE: "U", OFF: "-", HOLIDAY: "H", UPCOMING: "", NOT_EMPLOYED: "" };
  for (const p of r.payslips) {
    const det = p.details as { days?: { s: string; i: string | null; o: string | null; l: number; ot: number }[] };
    as.addRow([p.employee.code, p.employee.name, ...(det.days ?? []).map((d) => (d.s === "PRESENT" ? `${d.i ?? ""}-${d.o ?? "?"}${d.l ? " L" : ""}${d.ot ? " OT" : ""}` : CODE[d.s] ?? d.s))]);
  }
  as.getColumn(2).width = 24;
  for (let i = 3; i <= days.length + 2; i++) as.getColumn(i).width = 12;
  as.addRow([]);
  as.addRow(["", "P present · A absent · L paid leave · S sick · U unpaid leave · H holiday · - rest day · OT overtime · L late"]);
  return { name: `Payroll-${r.month}.xlsx`, data: await xlsxBuffer(wb) };
}

/** Attendance of everyone for a month (before payroll), for checking in Excel. */
export async function attendanceXlsx(month: string) {
  const emps = await db.employee.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const days = daysOfMonth(month);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`Attendance ${month}`, { views: [{ state: "frozen", xSplit: 2, ySplit: 1 }] });
  ws.addRow(["Emp no.", "Name", ...days.map((d) => d.slice(8)), "Present", "Absent", "Late min", "OT h"]).font = { bold: true };
  for (const e of emps) {
    const m = await monthOf(e, month);
    ws.addRow([e.code, e.name, ...m.days.map((d) => (d.status === "PRESENT" ? `${d.in ?? ""}-${d.out ?? "?"}` : { ABSENT: "A", PAID_LEAVE: "L", SICK_LEAVE: "S", UNPAID_LEAVE: "U", OFF: "-", HOLIDAY: "H" }[d.status as string] ?? "")), m.totals.present, m.totals.absent, m.totals.lateMin + m.totals.earlyMin, Math.round(((m.totals.otNormalMin + m.totals.otNightMin + m.totals.otRestMin) / 60) * 10) / 10]);
  }
  ws.getColumn(2).width = 24;
  return { name: `Attendance-${month}.xlsx`, data: await xlsxBuffer(wb) };
}

/**
 * Sample attendance files in the three layouts the import reads, filled with your employees'
 * biometric IDs (or example IDs) for the last working days — to try the import or show IT what to export.
 */
export async function attendanceSample(kind: "punches.xlsx" | "daily.csv" | "attlog.dat") {
  const emps = (await db.employee.findMany({ where: { active: true, deviceId: { not: null } }, orderBy: { name: "asc" }, take: 4 }))
    .map((e) => ({ id: e.deviceId!, name: e.name, start: e.shiftStart, end: e.shiftEnd }));
  const people = emps.length ? emps : [{ id: "1001", name: "Sample Nurse", start: "09:00", end: "18:00" }, { id: "1002", name: "Sample Driver", start: "08:00", end: "17:00" }];
  const days: string[] = [];
  for (let i = 1; days.length < 3 && i < 14; i++) {
    const d = new Date(Date.now() + 4 * 3600000 - i * 86400000);
    if (d.getUTCDay() !== 0) days.unshift(d.toISOString().slice(0, 10));
  }
  const shift = (t: string, m: number) => { let x = +t.slice(0, 2) * 60 + +t.slice(3) + m; x = ((x % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
  const rows = people.flatMap((p, pi) => days.map((d, di) => ({ ...p, d, in: shift(p.start, ((pi + di) % 3) * 4 - 6), out: shift(p.end, ((pi * 2 + di) % 4) * 6) })));
  const dmy = (d: string) => d.split("-").reverse().join("/");
  if (kind === "daily.csv") {
    const csv = ["Emp ID,Employee Name,Date,Clock In,Clock Out", ...rows.map((r) => `${r.id},${r.name},${dmy(r.d)},${r.in},${r.out}`)].join("\r\n");
    return { name: "sample-attendance-daily.csv", type: "text/csv; charset=utf-8", data: Buffer.from("\ufeff" + csv) };
  }
  if (kind === "attlog.dat") {
    const dat = rows.flatMap((r) => [`${r.id.padStart(9)}\t${r.d} ${r.in}:00\t1\t0\t1\t0`, `${r.id.padStart(9)}\t${r.d} ${r.out}:00\t1\t1\t1\t0`]).join("\r\n");
    return { name: "sample_attlog.dat", type: "text/plain; charset=utf-8", data: Buffer.from(dat) };
  }
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Att.log report");
  ws.addRow(["Department", "Name", "AC-No.", "Time", "State"]).font = { bold: true };
  for (const r of rows) {
    ws.addRow(["", r.name, r.id, `${dmy(r.d)} ${r.in}`, "C/In"]);
    ws.addRow(["", r.name, r.id, `${dmy(r.d)} ${r.out}`, "C/Out"]);
  }
  ws.columns.forEach((c, i) => (c.width = [14, 24, 10, 20, 8][i]));
  return { name: "sample-attendance-punches.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: await xlsxBuffer(wb) };
}
