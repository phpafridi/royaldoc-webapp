import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { ensureSettings, S } from "@/server/settings";
import { Refresh } from "./Refresh";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your visit · The Royal Doctor", robots: { index: false, follow: false }, referrer: "no-referrer" };

const STEPS = ["REQUESTED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "COMPLETED"] as const;
const L = {
  en: { title: "Your home visit", REQUESTED: "Booked", ASSIGNED: "Clinician assigned", ACCEPTED: "Clinician confirmed", EN_ROUTE: "On the way", ARRIVED: "Arrived", IN_PROGRESS: "Visit in progress", COMPLETED: "Visit completed", CANCELLED: "Cancelled",
    wait: "Our team is assigning a clinician — they'll call you before arriving.", eta: (m: number) => `About ${m} min away`, with: "Your clinician", when: "When", where: "Where", for: "Patient", bill: "Bill", paid: "paid", due: "to pay", insurer: "billed to insurance", call: "Call us", wa: "WhatsApp us", ref: "Booking", asap: "As soon as possible", lang: "العربية", note: "This page updates by itself. Keep the link private — anyone with it can see this visit.", approx: "We placed your home by area — the clinician will call to confirm the exact spot.", thanks: "Thank you — get well soon." },
  ar: { title: "زيارتك المنزلية", REQUESTED: "تم الحجز", ASSIGNED: "تم تعيين الطبيب", ACCEPTED: "أكّد الطبيب", EN_ROUTE: "في الطريق", ARRIVED: "وصل", IN_PROGRESS: "الزيارة جارية", COMPLETED: "اكتملت الزيارة", CANCELLED: "أُلغيت",
    wait: "يقوم فريقنا بتعيين طبيب — سيتصل بك قبل الوصول.", eta: (m: number) => `على بُعد ${m} دقيقة تقريبًا`, with: "الطبيب / الممرض", when: "الموعد", where: "العنوان", for: "المريض", bill: "الفاتورة", paid: "مدفوعة", due: "للدفع", insurer: "على التأمين", call: "اتصل بنا", wa: "واتساب", ref: "رقم الحجز", asap: "في أقرب وقت", lang: "English", note: "تتحدث هذه الصفحة تلقائيًا. لا تشارك الرابط — يمكن لأي شخص لديه الرابط رؤية هذه الزيارة.", approx: "حددنا موقع منزلك حسب المنطقة — سيتصل الطبيب لتأكيد الموقع الدقيق.", thanks: "شكرًا لك — نتمنى لك الشفاء العاجل." },
};

/** Private "follow your visit" page for patients without the app — opened from the link we send or show after booking. */
export default async function VisitPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) notFound();
  await ensureSettings();
  const b = await db.booking.findUnique({
    where: { publicToken: token },
    include: { service: true, patient: true, address: true, bookedBy: { select: { locale: true } }, clinician: { include: { user: { select: { name: true } } } }, invoices: { where: { kind: "VISIT" }, select: { total: true, status: true, dueMethod: true } } },
  });
  if (!b) notFound();
  const lang = sp.lang === "ar" || sp.lang === "en" ? sp.lang : b.bookedBy.locale === "ar" ? "ar" : "en";
  const t = L[lang];
  const s = S();
  const navy = "#141B3D", gold = "#C49A45";
  const status = b.status === "ASSIGNED" ? "ACCEPTED" : b.status === "IN_PROGRESS" ? "ARRIVED" : b.status;
  const at = STEPS.indexOf(status as (typeof STEPS)[number]);
  const when = b.scheduledFor ? b.scheduledFor.toLocaleString(lang === "ar" ? "ar-AE" : "en-GB", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" }) : t.asap;
  const inv = b.invoices[0];
  const firstName = (n: string) => n.split(" ")[0];
  const live = !["COMPLETED", "CANCELLED"].includes(b.status);
  const row = (k: string, v: React.ReactNode) => <div style={{ display: "flex", justifyContent: "space-between", gap: 14, padding: "10px 0", borderTop: "1px solid #EEF0F4" }}><span style={{ color: "#6B7090" }}>{k}</span><span style={{ fontWeight: 600, textAlign: "end" }}>{v}</span></div>;
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} style={{ fontFamily: lang === "ar" ? "'IBM Plex Sans Arabic', system-ui, sans-serif" : "Inter, -apple-system, system-ui, sans-serif", background: "linear-gradient(160deg,#1B2557 0%,#0E1330 55%)", minHeight: "100vh", color: navy }}>
      {live && <Refresh every={b.status === "EN_ROUTE" ? 20 : 45} />}
      <div style={{ maxWidth: 560, margin: "0 auto", padding: "20px 16px 40px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <img src="/brand/logo-full-white.svg" alt="The Royal Doctor" style={{ height: 56 }} />
          <a href={`?lang=${lang === "ar" ? "en" : "ar"}`} style={{ color: "#fff", textDecoration: "none", border: "1px solid rgba(255,255,255,.35)", borderRadius: 20, padding: "6px 14px", fontWeight: 600, fontSize: 14 }}>{t.lang}</a>
        </div>
        <section style={{ background: "#fff", borderRadius: 24, padding: 20, boxShadow: "0 24px 60px rgba(0,0,0,.35)" }}>
          <div style={{ color: "#8A8FA6", fontSize: 13 }}>{t.ref} {b.code}</div>
          <h1 style={{ fontSize: 26, margin: "4px 0 2px" }}>{t[b.status]}</h1>
          <div style={{ fontSize: 16, color: "#4A5070" }}>{lang === "ar" ? b.service.nameAr ?? b.service.name : b.service.name}</div>
          {b.status === "EN_ROUTE" && b.etaMinutes ? <div style={{ marginTop: 10, background: "#FBF6EC", border: `1px solid ${gold}`, borderRadius: 14, padding: "10px 14px", fontWeight: 700, fontSize: 18 }}>🚗 {t.eta(b.etaMinutes)}</div> : null}
          {b.status === "REQUESTED" && <p style={{ color: "#4A5070", lineHeight: 1.5, margin: "10px 0 0" }}>{t.wait}</p>}
          {b.status === "COMPLETED" && <p style={{ color: "#1E8E5A", fontWeight: 600, margin: "10px 0 0" }}>{t.thanks}</p>}
          {b.status !== "CANCELLED" && (
            <div style={{ display: "flex", margin: "18px 0 6px" }}>
              {STEPS.map((st, i) => (
                <div key={st} style={{ flex: 1, textAlign: "center" }}>
                  <div style={{ height: 6, borderRadius: 3, margin: "0 2px", background: i <= at ? gold : "#E3E5EC" }} />
                  <div style={{ fontSize: 11.5, marginTop: 6, color: i <= at ? navy : "#9AA0B4", fontWeight: i === at ? 700 : 500 }}>{t[st]}</div>
                </div>
              ))}
            </div>
          )}
          <div style={{ marginTop: 12 }}>
            {row(t.when, when)}
            {row(t.for, firstName(b.patient.name))}
            {row(t.where, `${b.address.area}, ${b.address.emirate}`)}
            {b.clinician && row(t.with, b.clinician.user.name)}
            {inv && row(t.bill, <>AED {Number(inv.total).toFixed(2)} · {inv.status === "PAID" ? t.paid : inv.dueMethod === "INSURANCE" ? t.insurer : t.due}</>)}
          </div>
          {(b.address.locationQuality === "area" || b.address.locationQuality === "emirate") && live && <p style={{ color: "#9A6B12", background: "#FFF6E3", borderRadius: 12, padding: "8px 12px", fontSize: 14, marginTop: 12 }}>{t.approx}</p>}
          <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>
            {s.company.phone ? <a href={`tel:${s.company.phone}`} style={{ flex: 1, textAlign: "center", background: navy, color: "#fff", borderRadius: 14, padding: "12px 14px", fontWeight: 700, textDecoration: "none" }}>{t.call}</a> : null}
            {s.company.whatsapp ? <a href={`https://wa.me/${s.company.whatsapp}?text=${encodeURIComponent(`${b.code}`)}`} style={{ flex: 1, textAlign: "center", background: "#1FA855", color: "#fff", borderRadius: 14, padding: "12px 14px", fontWeight: 700, textDecoration: "none" }}>{t.wa}</a> : null}
          </div>
        </section>
        <p style={{ color: "rgba(255,255,255,.6)", fontSize: 12.5, textAlign: "center", marginTop: 14, lineHeight: 1.5 }}>{t.note}</p>
      </div>
    </main>
  );
}
