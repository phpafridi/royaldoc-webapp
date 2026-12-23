import { z } from "zod";

const date = z.iso.date("Use a date like 2026-12-31");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour), e.g. 09:00");
const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const money = (label: string) => z.number({ error: `${label} must be a number` }).min(0, `${label} can't be negative`).max(1_000_000);
const col = z.number().int().min(0).max(200).nullable();

export const employee = z.object({
  code: z.string().trim().min(1, "Employee no. is needed").max(20),
  deviceId: z.string().trim().max(30).nullish(),
  name: z.string().trim().min(2, "Name is too short").max(120),
  userId: z.string().nullish(),
  designation: opt(80), department: opt(80), nationality: opt(60), emiratesId: opt(20), laborCardNo: opt(20),
  joinDate: date, leftDate: date.nullish(),
  phone: opt(20), email: z.email("Enter a valid email").optional().or(z.literal("").transform(() => undefined)),
  payMethod: z.enum(["BANK", "CASH"]).default("BANK"), bankName: opt(80), iban: opt(40), routingCode: opt(12),
  basic: money("Basic salary").refine((v) => v > 0, "Basic salary is needed"), housing: money("Housing").default(0), transport: money("Transport").default(0), otherAllowance: money("Other allowance").default(0),
  shiftStart: time.default("09:00"), shiftEnd: time.default("18:00"), breakMin: z.number().int().min(0).max(240).default(60),
  weeklyOff: z.array(z.number().int().min(0).max(6)).max(3).default([0]),
  noDeductions: z.boolean().default(false), noOvertime: z.boolean().default(false), active: z.boolean().optional(), notes: opt(1000),
});

const file = z.object({ name: z.string().min(1).max(200), data: z.string().min(1).max(21_000_000, "File is too large (15 MB max)") });
const layout = z.object({ sheet: z.string().optional(), headerRow: z.number().int().min(-1).max(1000), id: col, name: col, datetime: col, date: col, time: col, in: col, out: col, dayFirst: z.boolean() });
export const importPreview = z.object({ file, layout: layout.partial().optional() });
export const importCommit = z.object({ file, layout, remember: z.boolean().default(true) });

export const adjust = z.object({
  employeeId: z.string().min(1), date,
  status: z.enum(["PRESENT", "ABSENT", "PAID_LEAVE", "SICK_LEAVE", "UNPAID_LEAVE", "OFF", "HOLIDAY"]).nullish(),
  inTime: time.nullish().or(z.literal("").transform(() => null)), outTime: time.nullish().or(z.literal("").transform(() => null)),
  note: z.string().trim().max(200).default(""),
}).refine((a) => !(a.status || a.inTime || a.outTime) || a.note.length >= 3, { message: "Add a short reason (e.g. forgot to punch out, annual leave)", path: ["note"] });

export const holiday = z.object({ date, name: z.string().trim().min(2).max(80) });
export const run = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Month must look like 2026-12") });
export const payslip = z.object({
  otApproved: z.boolean().optional(),
  bonus: money("Bonus").optional(), otherDeduction: money("Other deduction").optional(), advanceDeduction: money("Advance repayment").optional(),
  note: z.string().trim().max(300).nullish(),
  // typed in by hand (null = back to the calculated value)
  absentDays: z.number().int("Absent days must be a whole number").min(0).max(31).nullable().optional(),
  absenceDeduction: money("Absence deduction").nullable().optional(),
  lateDeduction: money("Late / early deduction").nullable().optional(),
  overtimePay: money("Overtime").nullable().optional(),
  reason: z.string().trim().max(200).nullish(),
  reset: z.boolean().optional(),
});

export const advance = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date"),
  amount: money("Amount"),
  monthly: money("Monthly deduction"),
  startMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick the first month to deduct"),
  method: z.enum(["CASH", "BANK"]),
  reference: z.string().trim().max(80).nullish(),
  reason: z.string().trim().max(200).nullish(),
});
