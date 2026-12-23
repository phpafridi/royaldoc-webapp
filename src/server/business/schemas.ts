import { z } from "zod";

const id = z.string().min(1);
const date = z.iso.date("Use a date like 2026-12-31");
const opt = (max = 200) => z.string().trim().max(max).optional().transform((v) => v || undefined);
const money = (label: string) => z.number({ error: `${label} must be a number` }).min(0, `${label} can't be negative`).max(10_000_000);
const vatRate = z.number().refine((v) => v === 0 || v === 0.05, "VAT is 5% (standard) or 0% (zero-rated / exempt)");
const method = z.enum(["BANK_TRANSFER", "CARD", "CASH", "CHEQUE"]);
const phone = z.string().trim().max(20).regex(/^[+\d\s()-]*$/, "Phone can only have digits, spaces and +").optional().transform((v) => v || undefined);
const email = z.email("Enter a valid email").optional().or(z.literal("").transform(() => undefined));

export const customer = z.object({
  kind: z.enum(["PERSON", "COMPANY"]).default("COMPANY"),
  name: z.string().trim().min(2, "Name is too short").max(120),
  contactName: opt(80), phone, email, trn: opt(20), address: opt(300), notes: opt(1000),
  userId: z.string().nullish(),
  active: z.boolean().optional(),
});

export const lead = z.object({
  title: z.string().trim().min(3, "Describe what they need").max(140),
  name: z.string().trim().min(2, "Contact name is too short").max(80),
  company: opt(120), phone, email,
  source: z.enum(["Website", "Phone", "WhatsApp", "Referral", "Walk-in", "Hotel", "Corporate", "Insurance", "Social media", "Other"]).default("Phone"),
  interest: opt(120),
  value: money("Expected value").nullish(),
  ownerId: z.string().nullish(),
  nextAction: opt(140),
  nextActionAt: z.iso.datetime({ offset: true }).nullish(),
  notes: opt(2000),
}).refine((l) => l.phone || l.email, { message: "Add a phone number or an email so the team can reach them", path: ["phone"] });

export const leadStage = z.object({ stage: z.enum(["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"]), lostReason: opt(300) });
export const leadActivity = z.object({
  kind: z.enum(["note", "call", "whatsapp", "email", "meeting"]),
  body: z.string().trim().min(1, "Write a short comment").max(2000),
  outcome: z.enum(["answered", "no_answer", "busy", "wrong_number", "call_back", "interested", "not_interested"]).optional(),
  nextActionAt: z.string().datetime({ offset: true }).nullable().optional(),
  nextAction: opt(120),
});
/** The public enquiry form (ads, website). */
export const publicBooking = z.object({
  name: z.string().trim().min(2, "Please enter your full name").max(80),
  phone: z.string().trim().min(7, "Please enter your mobile number").max(20).regex(/^[+\d][\d\s()-]{6,19}$/, "Please enter a valid mobile number"),
  email: z.union([z.literal(""), z.email("Please enter a valid email").max(120)]).optional(),
  forWhom: z.enum(["me", "other"]).default("me"),
  patientName: opt(80), relation: z.enum(["Mother", "Father", "Child", "Spouse", "Sibling", "Grandparent", "Other"]).optional(),
  serviceSlug: z.string().trim().min(1, "Please choose a service").max(80),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Please choose a date"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Please choose a time"),
  symptoms: opt(1000),
  address: z.object({
    line1: z.string().trim().min(3, "Please enter your building / villa and flat number").max(160),
    area: z.string().trim().min(2, "Please enter your area, e.g. Al Barsha 1").max(80),
    emirate: z.string().trim().max(40),
    lat: z.number().min(-90).max(90).nullish(), lng: z.number().min(-180).max(180).nullish(),
    notes: opt(300),
  }),
  payWith: z.enum(["CASH", "INSURANCE"]).default("CASH"),
  consent: z.literal(true, "Please accept the privacy notice to book"),
  lang: z.enum(["en", "ar"]).optional(),
  website: z.string().max(0).optional(), // honeypot
});

export const enquiry = z.object({
  name: z.string().trim().min(2, "Please enter your name").max(80),
  phone: z.string().trim().min(7, "Please enter your mobile number").max(20).regex(/^[+\d][\d\s()-]{6,19}$/, "Please enter a valid mobile number"),
  email: z.union([z.literal(""), z.email().max(120)]).optional(),
  interest: opt(80),
  area: opt(80),
  message: opt(800),
  bestTime: opt(40),
  lang: z.enum(["en", "ar"]).optional(),
  utm: z.object({ source: opt(60), medium: opt(60), campaign: opt(120), content: opt(120), term: opt(120), fbclid: opt(300) }).partial().optional(),
  website: z.string().max(0).optional(), // honeypot: real people leave it empty
});

const line = z.object({
  productId: z.string().nullish(),
  serviceSlug: z.string().nullish(),
  description: z.string().trim().min(1, "Each line needs a description").max(300),
  qty: z.number().positive("Quantity must be more than 0").max(100000),
  unitPrice: money("Price"),
  discountPct: z.number().min(0).max(100, "Discount can't be over 100%").default(0),
  vatRate,
});

export const quote = z.object({ customerId: id, leadId: z.string().nullish(), validUntil: date, notes: opt(2000), terms: opt(2000), lines: z.array(line).min(1, "Add at least one line").max(100) });
export const quoteStatus = z.object({ status: z.enum(["SENT", "ACCEPTED", "DECLINED", "CANCELLED"]) });

export const salesInvoice = z.object({ customerId: id, issueDate: date, dueDate: date, notes: opt(2000), lines: z.array(line).min(1, "Add at least one line").max(100) });
export const payment = z.object({ amount: z.number().positive("Amount must be more than 0"), method, date, reference: opt(80) });
export const voidReason = z.object({ reason: z.string().trim().min(3, "Say why it's cancelled").max(300) });

export const product = z.object({
  sku: z.string().trim().min(2, "SKU is too short").max(40).regex(/^[A-Za-z0-9._-]+$/, "SKU: letters, numbers, dot, dash, underscore"),
  name: z.string().trim().min(2).max(140),
  kind: z.enum(["MEDICINE", "CONSUMABLE", "EQUIPMENT"]),
  unit: z.string().trim().min(1).max(20),
  reorderLevel: z.number().int().min(0).max(100000).default(0),
  costPrice: money("Cost").optional(),
  salePrice: money("Sale price").nullish(),
  vatRate,
  trackExpiry: z.boolean().default(true),
  active: z.boolean().optional(),
  notes: opt(1000),
});
export const transfer = z.object({ productId: id, qty: z.number().int().positive("Quantity must be at least 1"), fromId: id, toId: id, note: opt(200) });
export const adjust = z.object({ productId: id, locationId: id, countedQty: z.number().int().min(0, "Counted quantity can't be negative"), batchNo: opt(40), expiry: date.nullish(), unitCost: money("Cost").optional(), note: z.string().trim().min(3, "Say why (e.g. monthly count, damaged)").max(200) });
export const useSupply = z.object({ productId: id, qty: z.number().int().positive("Quantity must be at least 1").max(500) });

export const vendor = z.object({ name: z.string().trim().min(2).max(120), contactName: opt(80), phone, email, trn: opt(20), address: opt(300), paymentTerms: z.number().int().min(0).max(365).default(30), notes: opt(1000), active: z.boolean().optional() });
export const po = z.object({
  vendorId: id, expectedDate: date.nullish(), notes: opt(1000),
  lines: z.array(z.object({ productId: z.string().nullish(), description: z.string().trim().min(1).max(300), qty: z.number().int().positive("Quantity must be at least 1").max(1_000_000), unitCost: money("Cost"), vatRate })).min(1, "Add at least one item").max(200),
});
export const receive = z.object({
  billNo: opt(60), date: date.optional(),
  lines: z.array(z.object({ lineId: id, qty: z.number().int().min(0), batchNo: opt(40), expiry: date.nullish() })).min(1),
});

export const expense = z.object({
  date, accountId: id, description: z.string().trim().min(2, "What was it for?").max(200), payee: opt(120),
  amount: z.number().positive("Amount must be more than 0").max(10_000_000), vat: money("VAT").default(0),
  paidFrom: z.enum(["BANK", "CASH", "EMPLOYEE"]), employeeName: opt(80),
  receipt: z.object({ data: z.string().max(7_500_000, "Receipt is too large (5 MB max)"), type: z.string() }).nullish(),
});
export const reimburse = z.object({ method });

export const account = z.object({ code: z.string().trim().regex(/^\d{3,6}$/, "Account code: 3–6 digits"), name: z.string().trim().min(2).max(120), type: z.enum(["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"]), description: opt(300), active: z.boolean().optional() });
export const journal = z.object({
  date, memo: z.string().trim().min(3, "Describe the entry").max(300),
  lines: z.array(z.object({ accountId: id, debit: money("Debit").default(0), credit: money("Credit").default(0), label: opt(140), partner: opt(120), partyType: z.enum(["VENDOR", "CUSTOMER", "EMPLOYEE", "INSURER"]).nullish(), partyId: z.string().trim().max(120).nullish() }).refine((l) => !(l.debit > 0 && l.credit > 0), "A line is either a debit or a credit, not both")).min(2, "A journal entry needs at least two lines").max(100),
});
export const lockDate = z.object({ date: date.nullable() });

export const event = z.object({
  title: z.string().trim().min(2).max(140), kind: z.enum(["MEETING", "TRAINING", "LEAVE", "REMINDER", "OTHER"]),
  date, endDate: date.optional(), start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM").optional(), end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM").optional(),
  allDay: z.boolean().default(false), location: opt(200), notes: opt(2000), attendeeIds: z.array(z.string()).max(100).default([]),
});

export const leadBooking = z.object({
  account: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existing"), userId: id }),
    z.object({ mode: z.literal("new"), name: z.string().trim().min(2, "Full name of the account holder").max(80), phone: z.string().trim().min(7, "Mobile number (the clinician calls before arriving)").max(20), email: z.string().trim().max(120).nullish(), appAccess: z.boolean().default(false) }),
  ]),
  patient: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existing"), patientId: id }),
    z.object({ mode: z.literal("new"), name: z.string().trim().min(2, "Patient's full name").max(80), relation: z.enum(["Self", "Mother", "Father", "Child", "Spouse", "Sibling", "Grandparent", "Other"]), gender: z.enum(["F", "M"]).nullish(), dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish() }),
  ]),
  address: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existing"), addressId: id }),
    z.object({ mode: z.literal("new"), label: z.string().trim().max(30).default("Home"), line1: z.string().trim().min(3, "Building / villa and flat number").max(160), area: z.string().trim().min(2, "Area, e.g. Jumeirah 1").max(80), emirate: z.string().trim().max(40), lat: z.number().nullish(), lng: z.number().nullish(), notes: z.string().trim().max(300).nullish() }),
  ]),
  serviceSlug: id, date, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  symptoms: opt(1000), payWith: z.enum(["CASH", "INSURANCE", "LATER"]).default("CASH"), markWon: z.boolean().default(true),
  channel: z.enum(["phone", "whatsapp", "walk-in", "website", "email"]).optional(),
});

export const appointment = z.object({
  patientId: id, serviceSlug: id, addressId: id,
  date, time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM"),
  symptoms: opt(1000), payWith: z.enum(["CASH", "INSURANCE", "LATER"]).default("LATER"),
});
