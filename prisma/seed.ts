/**
 * Seed: catalogue (services with website prices, lab tests with reference ranges),
 * staff accounts, clinicians and one demo family (Ahmed + his mother Fatima).
 * Lab test prices and demo people are SAMPLE data — replace before go-live.
 */
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type ClinicianType } from "../src/generated/prisma/client.ts";
import { CHART, STARTER_PRODUCTS } from "../src/server/business/chart.ts";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

const services: { slug: string; name: string; category: string; priceAed: number | null; clinicianType: ClinicianType; durationMin: number; description: string }[] = [
  { slug: "doctor-consultation", name: "Doctor Consultation", category: "Doctor", priceAed: 299, clinicianType: "DOCTOR", durationMin: 45, description: "A DHA-licensed doctor at your home, hotel or office." },
  { slug: "nurse-on-call", name: "Nurse on Call", category: "Nursing", priceAed: 199, clinicianType: "NURSE", durationMin: 60, description: "Injections, medication, post-op care and more." },
  { slug: "labs-at-home", name: "Labs at Home", category: "Labs", priceAed: 99, clinicianType: "NURSE", durationMin: 30, description: "Sample collection at home; tests are billed separately." },
  { slug: "iv-therapy", name: "IV Therapy", category: "Wellness", priceAed: 299, clinicianType: "NURSE", durationMin: 60, description: "Hydration and vitamin drips by a registered nurse." },
  { slug: "wellness", name: "Wellness", category: "Wellness", priceAed: 299, clinicianType: "NURSE", durationMin: 60, description: "Wellness packages at home." },
  { slug: "elderly-care", name: "Elderly Care", category: "Nursing", priceAed: 150, clinicianType: "NURSE", durationMin: 60, description: "Hourly care for elderly family members." },
  { slug: "wound-care", name: "Wound Care", category: "Nursing", priceAed: 199, clinicianType: "NURSE", durationMin: 45, description: "Dressing, cleaning and monitoring of wounds." },
  { slug: "respiratory-care", name: "Respiratory Care", category: "Therapy", priceAed: null, clinicianType: "PHYSIO", durationMin: 60, description: "Nebulisation and respiratory therapy — price on request." },
];

type C = { name: string; unit?: string; lo?: number; hi?: number; refText?: string; qualitative?: boolean };
const AR: Record<string, string> = {
  "Labs at Home": "التحاليل في المنزل",
  "Injections, medication, post-op care and more.": "الحقن والأدوية والرعاية بعد العمليات وغيرها.",
  "Doctor Consultation": "استشارة طبيب",
  "Nurse on Call": "ممرض عند الطلب",
  "Wellness packages at home.": "باقات العافية في المنزل.",
  "Wound Care": "العناية بالجروح",
  "Hydration and vitamin drips by a registered nurse.": "محاليل الترطيب والفيتامينات على يد ممرض مسجّل.",
  "Nebulisation and respiratory therapy — price on request.": "جلسات البخار والعلاج التنفسي — السعر عند الطلب.",
  "IV Therapy": "العلاج الوريدي",
  "A DHA-licensed doctor at your home, hotel or office.": "طبيب مرخّص من هيئة الصحة بدبي في منزلك أو فندقك أو مكتبك.",
  "Wellness": "العافية",
  "Dressing, cleaning and monitoring of wounds.": "تضميد الجروح وتنظيفها ومتابعتها.",
  "Hourly care for elderly family members.": "رعاية بالساعة لكبار السن في العائلة.",
  "Sample collection at home; tests are billed separately.": "سحب العينات من المنزل؛ تصدر التحاليل بفاتورة منفصلة.",
  "Elderly Care": "رعاية كبار السن",
  "Respiratory Care": "رعاية الجهاز التنفسي",
  "CBC · Complete blood count": "تعداد الدم الكامل",
  "CRP · C-reactive protein": "البروتين التفاعلي C",
  "Vitamin D (25-OH)": "فيتامين د (25-OH)",
  "Vitamin B12": "فيتامين ب12",
  "Throat swab culture": "مزرعة مسحة الحلق",
  "HbA1c": "السكر التراكمي HbA1c",
  "Fasting blood glucose": "سكر الدم الصائم",
  "Lipid profile": "الدهون الكاملة",
  "Liver function test": "وظائف الكبد",
  "Kidney function test": "وظائف الكلى",
  "TSH · Thyroid": "الغدة الدرقية TSH",
  "Ferritin": "مخزون الحديد (فيريتين)",
  "Urine routine": "تحليل البول الروتيني"
};

const labTests: { code: string; name: string; price: number; sample?: string; tat?: number; description?: string; components: C[] }[] = [
  { code: "CBC", name: "CBC · Complete blood count", price: 100, tat: 12, components: [
    { name: "Haemoglobin", unit: "g/dL", lo: 12.0, hi: 15.5 },
    { name: "WBC (white cells)", unit: "×10³/µL", lo: 4.0, hi: 11.0 },
    { name: "Neutrophils", unit: "%", lo: 40, hi: 75 },
    { name: "Lymphocytes", unit: "%", lo: 20, hi: 45 },
    { name: "Platelets", unit: "×10³/µL", lo: 150, hi: 400 },
    { name: "RBC (red cells)", unit: "×10⁶/µL", lo: 3.9, hi: 5.0 },
    { name: "Haematocrit", unit: "%", lo: 36, hi: 46 },
    { name: "MCV", unit: "fL", lo: 80, hi: 100 },
  ] },
  { code: "CRP", name: "CRP · C-reactive protein", price: 80, tat: 12, components: [{ name: "CRP", unit: "mg/L", hi: 5, refText: "< 5" }] },
  { code: "VITD", name: "Vitamin D (25-OH)", price: 150, tat: 24, components: [{ name: "25-OH Vitamin D", unit: "ng/mL", lo: 30, hi: 100 }] },
  { code: "B12", name: "Vitamin B12", price: 120, tat: 24, components: [{ name: "Vitamin B12", unit: "pg/mL", lo: 200, hi: 900 }] },
  { code: "THROAT", name: "Throat swab culture", price: 140, sample: "Throat swab", tat: 48, components: [
    { name: "Culture", refText: "No growth", qualitative: true },
    { name: "Organism", refText: "None", qualitative: true },
    { name: "Sensitivity", qualitative: true },
  ] },
  { code: "HBA1C", name: "HbA1c", price: 90, tat: 24, components: [{ name: "HbA1c", unit: "%", lo: 4.0, hi: 5.6 }] },
  { code: "FBS", name: "Fasting blood glucose", price: 40, tat: 6, components: [{ name: "Glucose (fasting)", unit: "mg/dL", lo: 70, hi: 99 }] },
  { code: "LIPID", name: "Lipid profile", price: 150, tat: 24, components: [
    { name: "Total cholesterol", unit: "mg/dL", hi: 200, refText: "< 200" },
    { name: "LDL", unit: "mg/dL", hi: 100, refText: "< 100" },
    { name: "HDL", unit: "mg/dL", lo: 50, refText: "> 50" },
    { name: "Triglycerides", unit: "mg/dL", hi: 150, refText: "< 150" },
  ] },
  { code: "LFT", name: "Liver function test", price: 160, tat: 24, components: [
    { name: "ALT", unit: "U/L", lo: 7, hi: 35 },
    { name: "AST", unit: "U/L", lo: 8, hi: 35 },
    { name: "ALP", unit: "U/L", lo: 35, hi: 105 },
    { name: "Total bilirubin", unit: "mg/dL", lo: 0.1, hi: 1.2 },
    { name: "Albumin", unit: "g/dL", lo: 3.5, hi: 5.0 },
  ] },
  { code: "KFT", name: "Kidney function test", price: 140, tat: 24, components: [
    { name: "Creatinine", unit: "mg/dL", lo: 0.5, hi: 1.1 },
    { name: "Urea", unit: "mg/dL", lo: 15, hi: 45 },
    { name: "eGFR", unit: "mL/min/1.73m²", lo: 60, refText: "> 60" },
    { name: "Sodium", unit: "mmol/L", lo: 135, hi: 145 },
    { name: "Potassium", unit: "mmol/L", lo: 3.5, hi: 5.1 },
  ] },
  { code: "TSH", name: "TSH · Thyroid", price: 110, tat: 24, components: [{ name: "TSH", unit: "mIU/L", lo: 0.4, hi: 4.0 }] },
  { code: "FERRITIN", name: "Ferritin", price: 110, tat: 24, components: [{ name: "Ferritin", unit: "ng/mL", lo: 15, hi: 150 }] },
  { code: "URINE", name: "Urine routine", price: 70, sample: "Urine", tat: 12, components: [
    { name: "Protein", refText: "Negative", qualitative: true },
    { name: "Glucose", refText: "Negative", qualitative: true },
    { name: "WBC", unit: "/HPF", lo: 0, hi: 5 },
    { name: "RBC", unit: "/HPF", lo: 0, hi: 2 },
  ] },
];

async function main() {
  for (const [i, s] of services.entries()) {
    // Create missing services only — never overwrite what admins changed in Services & tests.
    const found = await db.service.findUnique({ where: { slug: s.slug } });
    if (!found) await db.service.create({ data: { ...s, nameAr: AR[s.name], descriptionAr: AR[s.description], sortOrder: i } });
    else await db.service.update({ where: { id: found.id }, data: { nameAr: found.nameAr ?? AR[s.name], descriptionAr: found.descriptionAr ?? AR[s.description] } });
  }
  for (const t of labTests) {
    // Same for tests: add missing ones with their values; existing tests are left as admins edited them.
    const found = await db.labTest.findUnique({ where: { code: t.code } });
    if (found) {
      if (!found.nameAr && AR[t.name]) await db.labTest.update({ where: { id: found.id }, data: { nameAr: AR[t.name] } });
      continue;
    }
    await db.labTest.create({
      data: {
        code: t.code, name: t.name, nameAr: AR[t.name], priceAed: t.price, sampleType: t.sample ?? "Blood", turnaroundHours: t.tat ?? 24, description: t.description,
        components: { create: t.components.map((c, k) => ({ name: c.name, unit: c.unit, refLow: c.lo, refHigh: c.hi, refText: c.refText, qualitative: !!c.qualitative, sortOrder: k })) },
      },
    });
  }

  const pw = await bcrypt.hash(process.env.SEED_STAFF_PASSWORD ?? "RoyalDoctor!2026", 10);
  const staff = [
    { email: "admin@theroyaldoctor.com", name: "Admin", role: "ADMIN" as const },
    { email: "sana@theroyaldoctor.com", name: "Sana (dispatch)", role: "DISPATCHER" as const },
    { email: "finance@theroyaldoctor.com", name: "Finance", role: "FINANCE" as const },
    { email: "lab@theroyaldoctor.com", name: "Partner lab", role: "LAB" as const },
  ];
  for (const s of staff) await db.user.upsert({ where: { email: s.email }, create: { ...s, passwordHash: pw }, update: { role: s.role } });

  const clinicians: { name: string; username: string; phone: string; type: ClinicianType; licenseNo: string; specialty?: string; lat: number; lng: number; onDuty: boolean }[] = [
    { name: "Dr. Ayesha M.", username: "dr.ayesha", phone: "+971500000101", type: "DOCTOR", licenseNo: "DHA-P-0041021", specialty: "General Practice", lat: 25.2048, lng: 55.2708, onDuty: true },
    { name: "Dr. Omar K.", username: "dr.omar", phone: "+971500000102", type: "DOCTOR", licenseNo: "DHA-P-0039114", specialty: "Family Medicine", lat: 25.1124, lng: 55.139, onDuty: true },
    { name: "Nurse Maria L.", username: "nurse.maria", phone: "+971500000103", type: "NURSE", licenseNo: "DHA-N-0072230", lat: 25.0772, lng: 55.1356, onDuty: true },
    { name: "Nurse Rania H.", username: "nurse.rania", phone: "+971500000104", type: "NURSE", licenseNo: "DHA-N-0068801", lat: 25.2285, lng: 55.3273, onDuty: false },
    { name: "Hassan R. (Respiratory)", username: "hassan", phone: "+971500000105", type: "PHYSIO", licenseNo: "DHA-T-0011902", lat: 25.186, lng: 55.262, onDuty: true },
  ];
  // App accounts sign in with username + password (demo password below, or SEED_APP_PASSWORD).
  const appPw = await bcrypt.hash(process.env.SEED_APP_PASSWORD ?? "Demo2026", 10);
  for (const c of clinicians) {
    await db.user.updateMany({ where: { phone: c.phone, username: null }, data: { username: c.username, passwordHash: appPw } });
    await db.user.upsert({
      where: { phone: c.phone },
      create: { name: c.name, username: c.username, passwordHash: appPw, phone: c.phone, role: "CLINICIAN", clinician: { create: { type: c.type, licenseNo: c.licenseNo, specialty: c.specialty, lat: c.lat, lng: c.lng, onDuty: c.onDuty } } },
      update: {},
    });
  }

  // Demo family: Ahmed books for his mother Fatima, who has her own phone (her alarms ring there).
  await db.user.updateMany({ where: { phone: "+971500000001", username: null }, data: { username: "ahmed", passwordHash: appPw } });
  await db.user.updateMany({ where: { phone: "+971500000002", username: null }, data: { username: "fatima", passwordHash: appPw } });
  const ahmed = await db.user.upsert({ where: { phone: "+971500000001" }, create: { name: "Ahmed Al Mansoori", username: "ahmed", passwordHash: appPw, phone: "+971500000001" }, update: {} });
  const fatima = await db.user.upsert({ where: { phone: "+971500000002" }, create: { name: "Fatima Al Mansoori", username: "fatima", passwordHash: appPw, phone: "+971500000002" }, update: {} });
  if (!(await db.patient.findFirst({ where: { accountId: ahmed.id, relation: "Self" } }))) {
    await db.patient.create({ data: { accountId: ahmed.id, loginUserId: ahmed.id, name: ahmed.name, relation: "Self", phone: ahmed.phone, gender: "M", dob: new Date("1989-04-12") } });
  }
  if (!(await db.patient.findFirst({ where: { loginUserId: fatima.id } }))) {
    await db.patient.create({ data: { accountId: ahmed.id, loginUserId: fatima.id, name: "Fatima Al Mansoori", relation: "Mother", phone: fatima.phone, gender: "F", dob: new Date("1962-02-03"), conditions: "Hypertension" } });
  }
  if (!(await db.address.findFirst({ where: { userId: ahmed.id } }))) {
    await db.address.create({ data: { userId: ahmed.id, label: "Home", line1: "Villa 12, Street 4", area: "Al Barsha 2", emirate: "Dubai", lat: 25.0941, lng: 55.2003 } });
  }
  // Demo details used by the invoice email and insurance claim flows.
  await db.user.update({ where: { id: ahmed.id }, data: { email: ahmed.email ?? "ahmed.demo@example.com" } });
  await db.patient.updateMany({ where: { loginUserId: fatima.id }, data: { insurer: "Daman", insuranceNo: "DM-4471-2209" } });

  // Shifts for the next 7 days (Dubai time): day shift 08:00–20:00, Dr. Omar also covers nights.
  const dubaiMidnight = (d: number) => {
    const local = new Date(Date.now() + 4 * 3600000);
    local.setUTCHours(0, 0, 0, 0);
    return new Date(local.getTime() - 4 * 3600000 + d * 86400000);
  };
  const profiles = await db.clinicianProfile.findMany({ include: { user: true } });
  for (const c of profiles) {
    for (let d = 0; d < 7; d++) {
      const day = dubaiMidnight(d);
      const windows = c.user.name.startsWith("Dr. Omar") ? [[8, 20], [20, 32]] : c.user.name.startsWith("Nurse Rania") ? [[14, 26]] : [[8, 20]];
      for (const [a, b] of windows) {
        const startsAt = new Date(day.getTime() + a * 3600000), endsAt = new Date(day.getTime() + b * 3600000);
        const clash = await db.shift.findFirst({ where: { clinicianId: c.userId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } } });
        if (!clash) await db.shift.create({ data: { clinicianId: c.userId, startsAt, endsAt } });
      }
    }
  }

  // Business modules: chart of accounts, main store, a bag per clinician, starter items (no stock, no money).
  for (const a of CHART) {
    const have = await db.account.findFirst({ where: { OR: [{ code: a.code }, ...(a.key ? [{ key: a.key }] : [])] } });
    if (!have) await db.account.create({ data: a });
    else if (a.key && !have.key && have.code === a.code && !(await db.account.findUnique({ where: { key: a.key } }))) await db.account.update({ where: { id: have.id }, data: { key: a.key } });
  }
  if (!(await db.stockLocation.findFirst({ where: { kind: "WAREHOUSE" } }))) await db.stockLocation.create({ data: { name: "Main store", kind: "WAREHOUSE" } });
  for (const c of profiles) {
    if (!(await db.stockLocation.findUnique({ where: { clinicianId: c.userId } }))) await db.stockLocation.create({ data: { name: `${c.user.name} — bag`, kind: "BAG", clinicianId: c.userId } });
  }
  for (const p of STARTER_PRODUCTS) await db.product.upsert({ where: { sku: p.sku }, create: p, update: {} });

  console.log("Seeded: %d services, %d lab tests, %d staff, %d clinicians, demo family.", services.length, labTests.length, staff.length, clinicians.length);
  console.log(`App sign-in (password ${process.env.SEED_APP_PASSWORD ?? "Demo2026"}): ahmed, fatima (patients) · dr.ayesha, dr.omar, nurse.maria, nurse.rania, hassan (clinicians)`);
}

main().finally(() => db.$disconnect());
