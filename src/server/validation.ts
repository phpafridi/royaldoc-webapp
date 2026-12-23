import { z } from "zod";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const id = z.string().min(1);

export const register = z.object({
  name: z.string().min(2).max(80),
  username: z.string().min(3).max(30),
  password: z.string().min(1).max(128),
  phone: z.string().max(20).nullish(),
  email: z.email().nullish().or(z.literal("")),
});
export const login = z.object({ username: z.string().min(1).max(60), password: z.string().min(1).max(128) });
export const appPassword = z.object({ current: z.string().min(1), next: z.string().min(1) });
export const staffLogin = z.object({ email: z.email(), password: z.string().min(1) });

export const updateMe = z.object({ name: z.string().min(1).max(80).optional(), email: z.email().optional() });

export const patientInput = z.object({
  name: z.string().min(1).max(80),
  relation: z.string().max(30).default("Family"),
  phone: z.string().optional(),
  dob: z.iso.date().optional(),
  gender: z.enum(["F", "M"]).optional(),
  allergies: z.string().max(500).optional(),
  conditions: z.string().max(1000).optional(),
  insurer: z.string().max(80).optional(),
  insuranceNo: z.string().max(80).optional(),
});

/** UAE only: the map pin must be inside the Emirates (roughly 22.5–26.5 N, 51–56.5 E). */
const uaeLat = z.number().min(22.5, "Map location: the pin must be in the UAE").max(26.5, "Map location: the pin must be in the UAE");
const uaeLng = z.number().min(51, "Map location: the pin must be in the UAE").max(56.5, "Map location: the pin must be in the UAE");
export const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"] as const;
export const addressInput = z.object({
  label: z.string().trim().min(1).max(40),
  line1: z.string().trim().min(3, "Building / villa and street: at least 3 characters, e.g. Villa 12, Street 4").max(200),
  area: z.string().trim().min(2, "Area: e.g. Al Barsha 2").max(80),
  emirate: z.enum(EMIRATES).default("Dubai"),
  lat: uaeLat,
  lng: uaeLng,
  notes: z.string().trim().max(300).optional(),
});
export const addressPatch = addressInput.partial();
export const bookingAddress = z.object({ addressId: z.string().min(1) });

/** First-time profile (after registration): about you + emergency contact + insurance + health + home address. */
export const profileSetup = z.object({
  name: z.string().trim().min(2).max(80),
  dob: z.iso.date(),
  gender: z.enum(["F", "M"]),
  email: z.email().nullish().or(z.literal("")),
  emergencyName: z.string().trim().max(80).nullish(),
  emergencyPhone: z.string().trim().max(20).nullish(),
  insurer: z.string().trim().max(80).nullish(),
  insuranceNo: z.string().trim().max(80).nullish(),
  conditions: z.string().trim().max(1000).nullish(),
  allergies: z.string().trim().max(500).nullish(),
  address: addressInput,
});

export const paymentMethod = z.enum(["APPLE_PAY", "CARD", "INSURANCE", "CASH"]);

export const createBooking = z.object({
  patientId: id,
  serviceSlug: z.string().min(1),
  addressId: id.optional(),
  address: addressInput.optional(),
  scheduledFor: z.iso.datetime({ offset: true }).nullish(),
  symptoms: z.string().max(1000).optional(),
  payment: z.object({ method: paymentMethod, token: z.string().optional() }).optional(),
});

export const statusAction = z.object({ action: z.enum(["accept", "decline", "en_route", "arrived", "start", "complete"]) });
export const assign = z.object({ clinicianId: id });
export const cancel = z.object({ reason: z.string().max(300).default("") });

const n = (min: number, max: number) => z.number().min(min).max(max).nullish();
export const visitNote = z.object({
  bpSystolic: n(40, 300),
  bpDiastolic: n(20, 200),
  pulse: n(20, 250),
  tempC: n(30, 45),
  spo2: n(50, 100),
  respRate: n(4, 80),
  glucose: n(1, 60),
  complaint: z.string().max(2000).nullish(),
  examination: z.string().max(4000).nullish(),
  diagnosis: z.string().max(500).nullish(),
  icd10: z.string().max(20).nullish(),
  plan: z.string().max(4000).nullish(),
});

export const rxItem = z.object({
  drugName: z.string().min(1).max(120),
  strength: z.string().max(40).optional(),
  form: z.string().max(30).optional(),
  dose: z.string().min(1).max(60),
  route: z.string().max(30).optional(),
  frequencyLabel: z.string().min(1).max(60),
  times: z.array(time).max(12).default([]),
  weekdays: z.array(z.number().int().min(0).max(6)).max(7).optional(),
  intervalHours: z.number().int().min(1).max(72).optional(),
  asNeeded: z.boolean().optional(),
  withFood: z.enum(["before", "after", "with", "any"]).optional(),
  durationDays: z.number().int().min(1).max(365),
  startDate: z.iso.date().optional(),
  instructions: z.string().max(300).optional(),
  productId: id.optional(),
  dispenseQty: z.number().int().min(1).max(1000).optional(),
});
export const prescription = z.object({ notes: z.string().max(1000).optional(), items: z.array(rxItem).min(1).max(20) });
export const prescriptionStandalone = prescription.extend({ patientId: id });

export const reminders = z.object({
  items: z.array(z.object({ itemId: id, enabled: z.boolean() })).min(1),
  sound: z.boolean().default(true),
});
export const dose = z.object({ itemId: id, scheduledAt: z.iso.datetime({ offset: true }), status: z.enum(["TAKEN", "SKIPPED", "SNOOZED", "MISSED"]) });

export const labTests = z.object({ tests: z.array(z.string().min(1)).min(1).max(40), collected: z.boolean().default(true) });

const resultValue = z.object({
  componentId: z.string().optional(),
  name: z.string().max(80).optional(),
  valueNum: z.number().nullish(),
  valueText: z.string().max(200).nullish(),
  unit: z.string().max(30).optional(),
  refLow: z.number().nullish(),
  refHigh: z.number().nullish(),
  refText: z.string().max(60).optional(),
  flag: z.enum(["NORMAL", "LOW", "HIGH", "CRITICAL_LOW", "CRITICAL_HIGH", "POSITIVE", "NEGATIVE", "ABNORMAL"]).optional(),
  comment: z.string().max(300).optional(),
});
export const labResults = z.object({
  reportNo: z.string().max(40).optional(),
  labPartner: z.string().max(80).optional(),
  final: z.boolean().default(false),
  items: z.array(z.object({ testCode: z.string(), values: z.array(resultValue).min(1) })).min(1),
});
export const labReview = z.object({ note: z.string().min(1).max(2000) });

export const pay = z.object({ method: paymentMethod, token: z.string().optional() });
export const markPaid = z.object({ method: paymentMethod });
export const rating = z.object({ stars: z.number().int().min(1).max(5), comment: z.string().max(1000).optional() });
export const location = z.object({ lat: z.number(), lng: z.number(), heading: z.number().nullish(), speed: z.number().nullish() });
/** Going on duty needs the clinician's current position (sent together, or shared in the last 10 minutes). */
export const duty = z.object({ onDuty: z.boolean(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() });
export const device = z.object({ pushToken: z.string().min(10), platform: z.enum(["ios", "android", "web"]) });

export const createClinician = z.object({
  name: z.string().min(1),
  phone: z.string().min(6),
  username: z.string().min(3).max(30),
  password: z.string().min(1).max(128),
  type: z.enum(["DOCTOR", "NURSE", "PHYSIO", "LAB_TECH"]),
  licenseNo: z.string().min(3),
  specialty: z.string().optional(),
});
export const servicePatch = z.object({ priceAed: z.number().min(0).nullable().optional(), active: z.boolean().optional(), name: z.string().optional() });
export const labTestPatch = z.object({ priceAed: z.number().min(0).optional(), active: z.boolean().optional(), turnaroundHours: z.number().int().min(1).optional() });

// ── Accounts, finance, support, schedule ──
export const updateMe2 = z.object({ name: z.string().min(1).max(80).optional(), email: z.email().nullable().optional(), locale: z.enum(["en", "ar"]).optional() });
export const consent = z.object({ version: z.string() });
export const deleteMe = z.object({ confirm: z.literal("DELETE") });
export const claim = z.object({ insurer: z.string().max(80).optional(), memberNo: z.string().max(60).optional() });
export const claimDecision = z.object({ status: z.enum(["APPROVED", "PARTIAL", "REJECTED"]), approvedAmount: z.number().positive().optional(), reference: z.string().max(60).optional(), note: z.string().max(300).optional() });
export const refund = z.object({ amount: z.number().positive(), reason: z.string().min(2).max(300) });
export const refundReject = z.object({ note: z.string().min(2).max(300) });
export const staffCreate = z.object({ name: z.string().min(2).max(80), email: z.email(), role: z.enum(["ADMIN", "DISPATCHER", "FINANCE", "LAB"]) });
export const staffPatch = z.object({ name: z.string().min(2).max(80).optional(), role: z.enum(["ADMIN", "DISPATCHER", "FINANCE", "LAB"]).optional(), active: z.boolean().optional() });
export const forgot = z.object({ email: z.email() });
export const reset = z.object({ token: z.string().min(20), password: z.string().min(1) });
export const changePassword = z.object({ current: z.string().min(1), next: z.string().min(1) });
export const clinicianPatch = z.object({ active: z.boolean() });
export const threadStart = z.object({ subject: z.string().max(120).default("Question"), body: z.string().min(1).max(2000), bookingId: z.string().optional() });
export const message = z.object({ body: z.string().min(1).max(2000) });
export const shift = z.object({ clinicianId: z.string(), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }), note: z.string().max(120).optional(), repeatDays: z.number().int().min(0).max(27).optional() });
export const clientError = z.object({ message: z.string().max(1000), stack: z.string().max(8000).optional(), context: z.record(z.string(), z.unknown()).optional(), platform: z.string().max(20).optional(), appVersion: z.string().max(20).optional(), source: z.enum(["mobile", "admin"]).default("mobile") });

// ── Settings & catalogue editing ──
export const settingsSave = z.object({ changes: z.record(z.string(), z.string().max(6000).nullable()) });
export const testEmail = z.object({ to: z.email() });
const clinicianType = z.enum(["DOCTOR", "NURSE", "PHYSIO", "LAB_TECH"]);
export const serviceInput = z.object({
  name: z.string().min(2).max(80),
  nameAr: z.string().max(80).nullish(),
  description: z.string().max(300).nullish(),
  descriptionAr: z.string().max(300).nullish(),
  category: z.string().min(2).max(40),
  priceAed: z.number().min(0).max(100000).nullable(),
  durationMin: z.number().int().min(10).max(720),
  clinicianType,
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(999).optional(),
});
export const componentInput = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(80),
  unit: z.string().max(30).nullish(),
  refLow: z.number().nullish(),
  refHigh: z.number().nullish(),
  refText: z.string().max(60).nullish(),
  qualitative: z.boolean().default(false),
});
export const labTestInput = z.object({
  code: z.string().min(2).max(16).regex(/^[A-Za-z0-9_-]+$/, "Letters, numbers, - and _ only"),
  name: z.string().min(2).max(100),
  nameAr: z.string().max(100).nullish(),
  description: z.string().max(300).nullish(),
  sampleType: z.string().min(2).max(40),
  priceAed: z.number().min(0).max(100000),
  turnaroundHours: z.number().int().min(1).max(720),
  active: z.boolean().default(true),
  components: z.array(componentInput).min(1).max(40),
});

/** Pause a person's support chat: hours 1–720, null = until turned back on, 0 = resume now. */
export const chatPause = z.object({ hours: z.number().int().min(0).max(720).nullable(), note: z.string().max(200).nullish() });

/** Profile picture as base64 (≈4 MB of text for a 3 MB picture). */
export const avatar = z.object({ image: z.string().min(100).max(4_500_000) });
