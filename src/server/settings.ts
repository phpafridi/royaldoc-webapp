import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { db } from "./db";
import { env } from "./env";
import { badRequest } from "./errors";
import { isIP } from "node:net";
import { refreshBlocks } from "./firewall";
import { isHex, PRESETS, resolveTheme, TOKENS } from "@/lib/adminTheme";

/**
 * Business settings, edited by admins at /admin/settings and applied without a restart.
 * Each value falls back to its environment variable (then to a default) until an admin saves it.
 * Secrets (SMTP URL with password, Expo token, webhook) are stored AES-256-GCM encrypted and are
 * never sent back to the browser. Server-level values (database, JWT secret, port, CORS) stay in .env.
 */
type Kind = "text" | "email" | "phone" | "url" | "percent" | "bool" | "select" | "secret" | "number" | "theme";
export type SettingDef = {
  key: string;
  section: string;
  label: string;
  help?: string;
  kind: Kind;
  env?: string;
  fallback: string;
  options?: { value: string; label: string }[];
  placeholder?: string;
  min?: number;
  max?: number;
};

export const SETTINGS: SettingDef[] = [
  { key: "ui.theme", section: "Colours", label: "Command center colours", kind: "theme", fallback: "", help: "Every colour of the command center. Pick a preset, then change anything." },
  { key: "company.name", section: "Company & invoices", label: "Company name", kind: "text", env: "COMPANY_NAME", fallback: "The Royal Doctor Home Healthcare", help: "Shown on invoices and emails." },
  { key: "company.address", section: "Company & invoices", label: "Address", kind: "text", env: "COMPANY_ADDRESS", fallback: "Dubai, United Arab Emirates" },
  { key: "company.trn", section: "Company & invoices", label: "VAT registration number (TRN)", kind: "text", env: "COMPANY_TRN", fallback: "", help: "When set, PDFs are titled “TAX INVOICE” and show the TRN.", placeholder: "100xxxxxxxxxxx3" },
  { key: "company.license", section: "Company & invoices", label: "DHA facility licence no.", kind: "text", env: "COMPANY_LICENSE", fallback: "" },
  { key: "billing.vatRate", section: "Company & invoices", label: "VAT rate (%)", kind: "percent", env: "VAT_RATE", fallback: "0", help: "Applied to new invoices only. Confirm with your accountant which services are zero-rated." },
  { key: "support.phone", section: "Support contacts", label: "Phone", kind: "phone", env: "SUPPORT_PHONE", fallback: "+971565343400", help: "The app's “Call us” button and invoices." },
  { key: "support.whatsapp", section: "Support contacts", label: "WhatsApp number", kind: "phone", env: "SUPPORT_WHATSAPP", fallback: "971565343400", help: "Digits only, with country code." },
  { key: "support.email", section: "Support contacts", label: "Email", kind: "email", env: "SUPPORT_EMAIL", fallback: "info@theroyaldoctor.com" },
  { key: "app.url", section: "Website", label: "Public address of this platform", kind: "url", env: "APP_URL", fallback: "http://localhost:3000", help: "Used in PDF download links and password-reset emails, e.g. https://theroyaldoctor.com" },
  { key: "lab.partnerName", section: "Laboratory", label: "Partner lab name", kind: "text", env: "LAB_PARTNER_NAME", fallback: "Partner lab", help: "Printed on lab orders and results." },
  {
    key: "payments.provider", section: "Payments", label: "Payment mode", kind: "select", env: "PAYMENT_PROVIDER", fallback: "mock",
    options: [{ value: "mock", label: "Test mode — payments always succeed (no real money)" }, { value: "gateway", label: "Live gateway (needs the gateway connected in code)" }],
    help: "Keep test mode until your payment gateway (Network International, Checkout.com, Stripe…) is connected.",
  },
  { key: "payments.card", section: "Payment methods", label: "Card", kind: "bool", fallback: "true", help: "Patients pay by card in the app when they book." },
  { key: "payments.applePay", section: "Payment methods", label: "Apple Pay", kind: "bool", fallback: "true", help: "Shown on iPhones." },
  { key: "payments.cash", section: "Payment methods", label: "Cash at the visit", kind: "bool", fallback: "true", help: "The clinician collects cash and marks it received in their app." },
  { key: "payments.insurance", section: "Payment methods", label: "Insurance", kind: "bool", fallback: "true", help: "The bill goes to the patient's insurer; a claim PDF is made for the team and the patient." },
  {
    key: "maps.tilesUrl", section: "Maps", label: "Map provider (optional — leave empty)", kind: "url", env: "NEXT_PUBLIC_MAP_TILES", fallback: "",
    help: "No key needed: leave this empty and the maps use free OpenStreetMap streets. Only fill it in later if you buy a map plan for heavy use, e.g. https://api.maptiler.com/maps/streets-v2/256/{z}/{x}/{y}.png?key=YOUR_KEY",
    placeholder: "Empty = free maps (recommended)",
  },
  {
    key: "maps.routingUrl", section: "Maps", label: "Directions server (optional — leave empty)", kind: "url", fallback: "",
    help: "Used for the turn-by-turn directions inside the clinician app. Empty = the free public OSRM server (https://router.project-osrm.org, no key). For heavy use, run your own OSRM server and put its address here.",
    placeholder: "Empty = free OSRM directions (recommended)",
  },
  {
    key: "maps.geocodeUrl", section: "Maps", label: "Place search server (optional — leave empty)", kind: "url", fallback: "",
    help: "Used for the address search box in the app and for showing area names. Empty = free OpenStreetMap Nominatim (no key, light use). For heavy use, a paid Nominatim-compatible service (e.g. LocationIQ) can go here.",
    placeholder: "Empty = free OpenStreetMap search (recommended)",
  },
  { key: "crm.metaVerifyToken", section: "CRM & Meta ads", label: "Meta webhook verify token", kind: "text", fallback: "", help: "Any secret word you choose. Paste the same word into your Meta app's Webhooks page (Page › leadgen) with the callback URL shown under Settings › CRM & Meta ads." },
  { key: "crm.metaPageToken", section: "CRM & Meta ads", label: "Meta Page access token", kind: "secret", fallback: "", help: "A long-lived Page access token with leads_retrieval permission, so the platform can read each new lead from Meta." },
  { key: "crm.metaAppSecret", section: "CRM & Meta ads", label: "Meta app secret", kind: "secret", fallback: "", help: "From your Meta app's Settings › Basic. Used to check that lead notifications really come from Meta." },
  { key: "hr.graceMin", section: "HR & payroll", label: "Late grace (minutes)", kind: "number", min: 0, max: 120, fallback: "15", help: "Arriving within this many minutes after shift start isn't counted as late. Beyond it, all late minutes count." },
  {
    key: "hr.deductions", section: "HR & payroll", label: "Attendance deductions", kind: "select", fallback: "standard",
    options: [{ value: "standard", label: "UAE standard — deduct absent days, unpaid leave, late arrival and early leaving" }, { value: "absence", label: "Absence only — deduct absent days and unpaid leave" }, { value: "none", label: "No automatic deductions — HR adds them by hand" }],
    help: "Daily rate = monthly salary ÷ 30. Employees marked “no deductions” are never deducted.",
  },
  { key: "hr.overtimeApproval", section: "HR & payroll", label: "Overtime needs approval", kind: "bool", fallback: "true", help: "On: overtime is calculated but paid only after you approve it per employee in the payroll run." },
  {
    key: "hr.overtimeBasis", section: "HR & payroll", label: "Overtime hourly rate based on", kind: "select", fallback: "basic",
    options: [{ value: "basic", label: "Basic salary (common practice)" }, { value: "gross", label: "Full salary (basic + allowances)" }],
    help: "Hourly rate = salary ÷ 30 ÷ working hours per day. Paid at 125%; 150% for 10 pm–4 am and rest days / public holidays (UAE Labour Law, Art. 19).",
  },
  { key: "hr.otMinimumMin", section: "HR & payroll", label: "Count overtime from (minutes)", kind: "number", min: 0, max: 240, fallback: "30", help: "Extra time shorter than this on a day isn't counted as overtime." },
  { key: "hr.molEstablishmentId", section: "HR & payroll", label: "MOHRE establishment ID (WPS)", kind: "text", fallback: "", help: "13-digit employer ID for the WPS salary file (SIF).", placeholder: "0000000000000" },
  { key: "hr.wpsRoutingCode", section: "HR & payroll", label: "Your bank's routing code (WPS)", kind: "text", fallback: "", help: "9-digit routing code of the bank/exchange that sends your salaries.", placeholder: "000000000" },
  { key: "hr.importLayout", section: "HR & payroll", label: "Remembered attendance file layout", kind: "text", fallback: "", help: "Saved automatically after your first import — clear it to match the columns again." },
  { key: "mail.smtpUrl", section: "Email", label: "SMTP server", kind: "secret", env: "SMTP_URL", fallback: "", help: "e.g. smtp://USER:PASSWORD@email-smtp.me-central-1.amazonaws.com:587 — empty: emails are saved to the .outbox folder instead of being sent.", placeholder: "smtp://user:password@host:587" },
  { key: "mail.from", section: "Email", label: "Sender", kind: "text", env: "MAIL_FROM", fallback: "Royal Doctor <info@theroyaldoctor.com>" },
  { key: "push.enabled", section: "Push notifications", label: "Send push notifications to phones", kind: "bool", env: "EXPO_PUSH_ENABLED", fallback: "false", help: "Needs the app's EAS project id. In-app live updates work either way." },
  { key: "push.expoToken", section: "Push notifications", label: "Expo access token", kind: "secret", env: "EXPO_ACCESS_TOKEN", fallback: "", help: "Optional — only if “enhanced push security” is on in your Expo account." },
  { key: "security.autoBlock", section: "Security", label: "Block attacking addresses automatically", kind: "bool", fallback: "true", help: "Repeated failed sign-ins, request floods or scanning put the address on the block list (Security page). Recommended: on." },
  { key: "security.neverBlock", section: "Security", label: "Never block these addresses", kind: "text", fallback: "", help: "Your office's fixed IP addresses, comma separated. They are never blocked automatically or by mistake.", placeholder: "e.g. 94.200.10.20, 2001:db8::1" },
  { key: "monitor.webhook", section: "Monitoring", label: "Error alerts webhook", kind: "secret", env: "ERROR_WEBHOOK_URL", fallback: "", help: "Slack or Microsoft Teams incoming-webhook URL. Every error is also listed under App errors.", placeholder: "https://hooks.slack.com/services/…" },
];

// ───────────── encryption for secrets ─────────────
const key = createHash("sha256").update(`${env.jwtSecret}:settings`).digest();
function encrypt(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${data.toString("base64")}`;
}
function decrypt(stored: string): string | null {
  try {
    const [v, iv, tag, data] = stored.split(":");
    if (v !== "v1") return null;
    const d = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64"));
    d.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([d.update(Buffer.from(data, "base64")), d.final()]).toString("utf8");
  } catch {
    return null; // e.g. JWT_SECRET changed — the secret must be entered again
  }
}

// ───────────── cache (shared by every route bundle in this process) ─────────────
type Cache = { values: Map<string, string>; at: number; loading?: Promise<void> };
const g = globalThis as unknown as { __rdSettings?: Cache };
const cache: Cache = (g.__rdSettings ??= { values: new Map(), at: 0 });

async function load() {
  const rows = await db.setting.findMany();
  const values = new Map<string, string>();
  for (const r of rows) {
    const v = r.secret ? decrypt(r.value) : r.value;
    if (v !== null) values.set(r.key, v);
  }
  cache.values = values;
  cache.at = Date.now();
}

/** Refreshes the cache if it is older than 10 s. Called at the start of every API request. */
export async function ensureSettings(force = false) {
  if (!force && Date.now() - cache.at < 10_000) return;
  cache.loading ??= load().finally(() => (cache.loading = undefined));
  await cache.loading;
}

function raw(k: string): string {
  const def = SETTINGS.find((d) => d.key === k)!;
  if (cache.values.has(k)) return cache.values.get(k)!;
  const fromEnv = def.env ? process.env[def.env] : undefined;
  return fromEnv ?? def.fallback;
}

/** Current settings (synchronous; call `ensureSettings()` first in long-lived code paths). */
export function S() {
  const vat = Number(raw("billing.vatRate"));
  const vatRate = vat > 1 ? vat / 100 : vat; // stored as a fraction; tolerate "5" meaning 5 %
  return {
    company: {
      name: raw("company.name"),
      address: raw("company.address"),
      trn: raw("company.trn"),
      license: raw("company.license"),
      phone: raw("support.phone"),
      whatsapp: raw("support.whatsapp").replace(/\D/g, ""),
      email: raw("support.email"),
    },
    vatRate: Number.isFinite(vatRate) ? vatRate : 0,
    appUrl: raw("app.url").replace(/\/$/, ""),
    labPartner: raw("lab.partnerName"),
    paymentProvider: raw("payments.provider"),
    smtpUrl: raw("mail.smtpUrl"),
    mailFrom: raw("mail.from"),
    pushEnabled: raw("push.enabled") === "true",
    expoToken: raw("push.expoToken"),
    errorWebhook: raw("monitor.webhook"),
    payMethods: {
      CARD: raw("payments.card") === "true",
      APPLE_PAY: raw("payments.applePay") === "true",
      CASH: raw("payments.cash") === "true",
      INSURANCE: raw("payments.insurance") === "true",
    } as Record<"CARD" | "APPLE_PAY" | "CASH" | "INSURANCE", boolean>,
    mapTiles: raw("maps.tilesUrl"),
    geocodeUrl: (raw("maps.geocodeUrl") || "https://nominatim.openstreetmap.org").replace(/\/$/, ""),
    meta: { verifyToken: raw("crm.metaVerifyToken"), pageToken: raw("crm.metaPageToken"), appSecret: raw("crm.metaAppSecret") },
    theme: resolveTheme(raw("ui.theme")),
    routingUrl: (raw("maps.routingUrl") || "https://router.project-osrm.org").replace(/\/$/, ""),
    hr: {
      graceMin: Number(raw("hr.graceMin") || 15),
      deductions: (raw("hr.deductions") || "standard") as "standard" | "absence" | "none",
      overtimeApproval: raw("hr.overtimeApproval") !== "false",
      overtimeBasis: (raw("hr.overtimeBasis") || "basic") as "basic" | "gross",
      otMinimumMin: Number(raw("hr.otMinimumMin") || 30),
      molEstablishmentId: raw("hr.molEstablishmentId"),
      wpsRoutingCode: raw("hr.wpsRoutingCode"),
      importLayout: raw("hr.importLayout"),
    },
  };
}

// ───────────── admin read / write ─────────────

/** What the settings page shows. Secrets are never returned — only whether one is set and where from. */
export async function settingsForAdmin() {
  await ensureSettings(true);
  const rows = await db.setting.findMany({ include: { updatedBy: { select: { name: true } } } });
  return SETTINGS.map((d) => {
    const row = rows.find((r) => r.key === d.key);
    const value = raw(d.key);
    const source = row ? "saved" : d.env && process.env[d.env] !== undefined ? "env" : "default";
    return {
      ...d,
      value: d.kind === "secret" ? "" : d.kind === "percent" ? String(Math.round(Number(value) * (Number(value) > 1 ? 1 : 100) * 100) / 100) : value,
      isSet: value !== "",
      source,
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.updatedBy?.name ?? null,
    };
  });
}

function validate(d: SettingDef, input: string): string {
  const v = input.trim();
  switch (d.kind) {
    case "email":
      if (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) throw badRequest(`${d.label}: not a valid email`);
      return v;
    case "phone":
      if (v && !/^\+?[\d\s-]{7,20}$/.test(v)) throw badRequest(`${d.label}: not a valid phone number`);
      return v;
    case "url":
      if (v && !/^https?:\/\/[^\s]+$/.test(v)) throw badRequest(`${d.label}: must start with http:// or https://`);
      if (v && d.key === "maps.tilesUrl" && !(v.includes("{z}") && v.includes("{x}") && v.includes("{y}"))) {
        throw badRequest(`${d.label}: must contain {z}, {x} and {y}, e.g. https://api.maptiler.com/maps/streets-v2/{z}/{x}/{y}.png?key=YOUR_KEY`);
      }
      return v.replace(/\/$/, "");
    case "percent": {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0 || n > 100) throw badRequest(`${d.label}: enter a number from 0 to 100`);
      return String(n / 100);
    }
    case "number": {
      const n = Number(v);
      if (!/^\d+$/.test(v) || n < (d.min ?? 0) || n > (d.max ?? 1e9)) throw badRequest(`${d.label}: enter a whole number from ${d.min ?? 0} to ${d.max}`);
      return String(n);
    }
    case "theme": {
      // {"preset":"royal","colors":{"navy":"#1b2245",…}} — only known names and #rrggbb values are kept.
      let t: { preset?: unknown; colors?: Record<string, unknown> };
      try { t = JSON.parse(v); } catch { throw badRequest("Colours: not a valid theme"); }
      const preset = typeof t.preset === "string" && PRESETS.some((p) => p.id === t.preset) ? t.preset : "royal";
      const colors: Record<string, string> = {};
      for (const tok of TOKENS) {
        const c = t.colors?.[tok.key];
        if (c === undefined) continue;
        if (!isHex(c)) throw badRequest(`Colours: “${tok.label}” must be a colour like #1b2245`);
        colors[tok.key] = c.toLowerCase();
      }
      return JSON.stringify({ preset, colors });
    }
    case "text":
      if (d.key === "security.neverBlock" && v) {
        const bad = v.split(/[\s,]+/).filter(Boolean).filter((x) => !isIP(x.replace(/^::ffff:/, "")));
        if (bad.length) throw badRequest(`${d.label}: not an IP address: ${bad.slice(0, 3).join(", ")}`);
        return v.split(/[\s,]+/).filter(Boolean).join(", ");
      }
      return v;
    case "bool":
      if (v !== "true" && v !== "false") throw badRequest(`${d.label}: must be on or off`);
      return v;
    case "select":
      if (!d.options!.some((o) => o.value === v)) throw badRequest(`${d.label}: choose one of the options`);
      return v;
    case "secret":
      if (v.length > 2000) throw badRequest(`${d.label}: too long`);
      if (d.key === "mail.smtpUrl" && v && !/^smtps?:\/\//.test(v)) throw badRequest("SMTP server must start with smtp:// or smtps://");
      if (d.key === "monitor.webhook" && v && !/^https:\/\//.test(v)) throw badRequest("Webhook must start with https://");
      return v;
    default:
      if (d.key === "hr.molEstablishmentId" && v && !/^\d{13}$/.test(v)) throw badRequest(`${d.label}: 13 digits`);
      if (d.key === "hr.wpsRoutingCode" && v && !/^\d{9}$/.test(v)) throw badRequest(`${d.label}: 9 digits`);
      if (v.length > (d.key === "hr.importLayout" ? 2000 : 300)) throw badRequest(`${d.label}: too long`);
      return v;
  }
}

/**
 * Saves changed settings. `null` resets a setting to its .env value / default.
 * For secrets, omit the key to keep the current value.
 */
export async function saveSettings(userId: string, changes: Record<string, string | null>) {
  // At least one way to pay must stay switched on.
  const pay = ["payments.card", "payments.applePay", "payments.cash", "payments.insurance"];
  if (pay.some((k) => k in changes)) {
    const after = pay.map((k) => (k in changes ? (changes[k] ?? SETTINGS.find((d) => d.key === k)!.fallback) : raw(k)));
    if (after.every((v) => v !== "true")) throw badRequest("Payment methods: keep at least one switched on");
  }
  const changed: string[] = [];
  for (const [k, v] of Object.entries(changes)) {
    const d = SETTINGS.find((x) => x.key === k);
    if (!d) throw badRequest(`Unknown setting ${k}`);
    if (v === null) {
      await db.setting.deleteMany({ where: { key: k } });
    } else {
      const clean = validate(d, v);
      const stored = d.kind === "secret" && clean ? encrypt(clean) : clean;
      await db.setting.upsert({
        where: { key: k },
        create: { key: k, value: stored, secret: d.kind === "secret", updatedById: userId },
        update: { value: stored, secret: d.kind === "secret", updatedById: userId },
      });
    }
    changed.push(k);
  }
  await ensureSettings(true);
  if (changed.some((k) => k.startsWith("security."))) await refreshBlocks(true);
  return changed;
}

/** Read-only facts about the server shown on the settings page (these stay in .env). */
export function systemInfo() {
  const dbUrl = (() => {
    try {
      const u = new URL(env.databaseUrl);
      return `${u.hostname}:${u.port || 5432}${u.pathname}`;
    } catch {
      return "set";
    }
  })();
  return [
    { label: "Environment", value: env.isProd ? "production" : "development" },
    { label: "Database", value: dbUrl },
    { label: "Live updates (Socket.IO)", value: env.redisUrl ? "multi-server (Redis)" : "single server" },
    { label: "Allowed websites (CORS_ORIGINS)", value: env.corsOrigins.join(", ") },
    { label: "Clinic time zone", value: `UTC${Number(process.env.CLINIC_TZ_OFFSET_MIN ?? 240) >= 0 ? "+" : ""}${Number(process.env.CLINIC_TZ_OFFSET_MIN ?? 240) / 60}` },
  ];
}
