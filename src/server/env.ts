import "dotenv/config";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

// The signing key for every sign-in: too short and it could be guessed offline from one token.
{
  const s = process.env.JWT_SECRET ?? "";
  if (s && s.length < 32) {
    if (process.env.NODE_ENV === "production") throw new Error("JWT_SECRET must be at least 32 random characters (e.g. `openssl rand -base64 48`)");
    console.warn("[security] JWT_SECRET is shorter than 32 characters — fine for development, not for production");
  }
  if (process.env.NODE_ENV === "production" && (process.env.CORS_ORIGINS ?? "*").trim() === "*") {
    console.warn("[security] CORS_ORIGINS is * — set it to your website and app origins");
  }
}

export const env = {
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  isProd: process.env.NODE_ENV === "production",
  redisUrl: process.env.REDIS_URL,
  corsOrigins: (process.env.CORS_ORIGINS ?? "*").split(",").map((s) => s.trim()),
  vatRate: Number(process.env.VAT_RATE ?? "0"),
  bookingCodeStart: Number(process.env.BOOKING_CODE_START ?? "2041"),
  appUrl: (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  smtpUrl: process.env.SMTP_URL, // smtp://user:pass@host:587 — unset in development: emails go to .outbox/
  mailFrom: process.env.MAIL_FROM ?? "Royal Doctor <info@theroyaldoctor.com>",
  errorWebhook: process.env.ERROR_WEBHOOK_URL, // optional Slack/Teams incoming webhook for server errors
  company: {
    name: process.env.COMPANY_NAME ?? "The Royal Doctor Home Healthcare",
    address: process.env.COMPANY_ADDRESS ?? "Dubai, United Arab Emirates",
    trn: process.env.COMPANY_TRN ?? "", // VAT registration number (TRN) — required on tax invoices when VAT-registered
    license: process.env.COMPANY_LICENSE ?? "", // DHA facility licence no.
    phone: process.env.SUPPORT_PHONE ?? "+971565343400",
    whatsapp: process.env.SUPPORT_WHATSAPP ?? "971565343400",
    email: process.env.SUPPORT_EMAIL ?? "info@theroyaldoctor.com",
  },
};
