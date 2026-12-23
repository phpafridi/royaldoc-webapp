import type { Metadata } from "next";
import { db } from "@/server/db";
import { ensureSettings, S } from "@/server/settings";
import { BookForm } from "./BookForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Book a home visit online · The Royal Doctor",
  description: "Choose a service and a free time, tell us where you are — a DHA-licensed doctor or nurse comes to your home. No app needed.",
};

/**
 * Public booking page — link the website's "Book online" button here:  /book   (Arabic: /book?lang=ar, a service: /book?service=nurse-on-call)
 * The visit goes straight to Dispatch (marked "Website"); the patient gets a private link to follow it. No app or sign-in.
 */
export default async function BookPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  await ensureSettings();
  const services = await db.service.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const s = S();
  return (
    <BookForm
      lang={sp.lang === "ar" ? "ar" : "en"}
      preset={sp.service ?? ""}
      services={services.map((x) => ({ slug: x.slug, en: x.name, ar: x.nameAr ?? x.name, price: x.priceAed === null ? null : Number(x.priceAed) }))}
      pay={{ cash: s.payMethods.CASH, insurance: s.payMethods.INSURANCE }}
      phone={s.company.phone}
      whatsapp={s.company.whatsapp}
    />
  );
}
