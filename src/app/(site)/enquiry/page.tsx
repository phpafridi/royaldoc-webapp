import type { Metadata } from "next";
import { db } from "@/server/db";
import { ensureSettings, S } from "@/server/settings";
import { EnquiryForm } from "./EnquiryForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Book a doctor or nurse at home · The Royal Doctor",
  description: "DHA-licensed doctors and nurses at your home, 24/7 across Dubai. Leave your number and we'll call you back.",
};

/**
 * Public enquiry page — use it as the destination of Meta / Google ads:
 *   /enquiry?utm_source=facebook&utm_campaign=winter-flu   (Arabic: add &lang=ar)
 * Every submission becomes a CRM lead with the ad's source and campaign.
 */
export default async function EnquiryPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  await ensureSettings();
  const services = await db.service.findMany({ where: { active: true }, select: { name: true, nameAr: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const s = S();
  return (
    <EnquiryForm
      lang={sp.lang === "ar" ? "ar" : "en"}
      preset={sp.service ?? ""}
      services={services.map((x) => ({ en: x.name, ar: x.nameAr ?? x.name }))}
      phone={s.company.phone}
      whatsapp={s.company.whatsapp}
    />
  );
}
