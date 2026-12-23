"use client";

import { useEffect, useMemo, useState } from "react";

type Svc = { en: string; ar: string };
const T = {
  en: {
    badge: "DHA-licensed · 24/7 across Dubai", h: "A doctor or nurse at your home", sub: "Leave your number — our care team will call you back to arrange the visit.",
    name: "Full name", phone: "Mobile number", email: "Email (optional)", service: "What do you need?", choose: "Choose a service", other: "Something else",
    area: "Area in Dubai", areaPh: "e.g. Dubai Marina", when: "Best time to call", times: ["Now", "Morning", "Afternoon", "Evening"], msg: "Anything we should know? (optional)",
    send: "Request a call back", sending: "Sending…", consent: "By sending, you agree that we may call or WhatsApp you about your enquiry. See our privacy notice.",
    okH: "Thank you!", okP: "We've received your request. A member of our care team will call you shortly.", ref: "Reference", wa: "WhatsApp us now", call: "Call us",
    points: ["Doctors and nurses at home within hours", "Lab tests, IV therapy and wound care", "Cash, card or insurance"], lang: "العربية",
  },
  ar: {
    badge: "مرخّصون من هيئة الصحة بدبي · على مدار الساعة", h: "طبيب أو ممرض في منزلك", sub: "اترك رقمك وسيتصل بك فريق الرعاية لترتيب الزيارة.",
    name: "الاسم الكامل", phone: "رقم الجوال", email: "البريد الإلكتروني (اختياري)", service: "ماذا تحتاج؟", choose: "اختر خدمة", other: "شيء آخر",
    area: "المنطقة في دبي", areaPh: "مثال: دبي مارينا", when: "أفضل وقت للاتصال", times: ["الآن", "صباحاً", "بعد الظهر", "مساءً"], msg: "هل هناك ما يجب أن نعرفه؟ (اختياري)",
    send: "اطلب اتصالاً", sending: "جارٍ الإرسال…", consent: "بالإرسال، توافق على أن نتصل بك أو نراسلك عبر واتساب بخصوص طلبك. راجع إشعار الخصوصية.",
    okH: "شكراً لك!", okP: "استلمنا طلبك. سيتصل بك أحد أعضاء فريق الرعاية قريباً.", ref: "المرجع", wa: "راسلنا على واتساب", call: "اتصل بنا",
    points: ["أطباء وممرضون في المنزل خلال ساعات", "تحاليل مخبرية وعلاج وريدي ورعاية الجروح", "نقداً أو بالبطاقة أو بالتأمين"], lang: "English",
  },
};

export function EnquiryForm({ lang, preset, services, phone, whatsapp }: { lang: "en" | "ar"; preset: string; services: Svc[]; phone: string; whatsapp: string }) {
  const t = T[lang];
  const [f, setF] = useState({ name: "", phone: "", email: "", interest: preset, area: "", bestTime: t.times[0], message: "", website: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [utm, setUtm] = useState<Record<string, string>>({});
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const u: Record<string, string> = {};
    for (const k of ["source", "medium", "campaign", "content", "term"]) { const v = q.get(`utm_${k}`); if (v) u[k] = v.slice(0, 120); }
    const fb = q.get("fbclid"); if (fb) u.fbclid = fb.slice(0, 300);
    setUtm(u);
  }, []);
  const otherLang = useMemo(() => {
    if (typeof window === "undefined") return lang === "ar" ? "/enquiry" : "/enquiry?lang=ar";
    const q = new URLSearchParams(window.location.search);
    if (lang === "ar") q.delete("lang"); else q.set("lang", "ar");
    const s = q.toString();
    return `/enquiry${s ? `?${s}` : ""}`;
  }, [lang]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr("");
    try {
      const res = await fetch("/api/v1/public/enquiry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...f, lang, utm }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error?.message ?? j?.message ?? "Something went wrong — please call us.");
      setDone(j.ref ?? "");
      (window as unknown as { fbq?: (...a: unknown[]) => void }).fbq?.("track", "Lead"); // if a Meta Pixel is on the page
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const navy = "#141B3D", gold = "#C49A45";
  const input: React.CSSProperties = { width: "100%", height: 50, borderRadius: 14, border: "1px solid #DADCE5", padding: "0 14px", fontSize: 16, fontFamily: "inherit", background: "#fff", color: navy, boxSizing: "border-box" };
  const label: React.CSSProperties = { display: "block", fontSize: 14, fontWeight: 600, margin: "0 0 6px" };
  const wa = whatsapp ? `https://wa.me/${whatsapp}` : null;

  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} style={{ fontFamily: lang === "ar" ? "'IBM Plex Sans Arabic', system-ui, sans-serif" : "Inter, -apple-system, system-ui, sans-serif", background: "linear-gradient(160deg,#1B2557 0%,#0E1330 55%)", minHeight: "100vh", color: navy }}>
      <div style={{ maxWidth: 1040, margin: "0 auto", padding: "22px 18px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 26 }}>
          <img src="/brand/logo-full-white.svg" alt="The Royal Doctor" style={{ height: 72 }} />
          <a href={otherLang} style={{ color: "#fff", textDecoration: "none", border: "1px solid rgba(255,255,255,.35)", borderRadius: 20, padding: "6px 14px", fontWeight: 600, fontSize: 14 }}>{t.lang}</a>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(300px,1fr))", gap: 28, alignItems: "start" }}>
          <section style={{ color: "#fff", paddingTop: 8 }}>
            <span style={{ display: "inline-block", background: "rgba(196,154,69,.18)", color: "#E9CF95", border: "1px solid rgba(196,154,69,.45)", borderRadius: 999, padding: "6px 12px", fontSize: 13, fontWeight: 600 }}>{t.badge}</span>
            <h1 style={{ fontSize: "clamp(32px,5vw,48px)", lineHeight: 1.08, margin: "16px 0 12px", letterSpacing: lang === "ar" ? 0 : -1 }}>{t.h}</h1>
            <p style={{ fontSize: 18, lineHeight: 1.55, color: "rgba(255,255,255,.82)", margin: "0 0 22px" }}>{t.sub}</p>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 10 }}>
              {t.points.map((p) => <li key={p} style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 16 }}><span style={{ width: 24, height: 24, borderRadius: 12, background: gold, color: navy, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 13 }}>✓</span>{p}</li>)}
            </ul>
          </section>
          <section style={{ background: "#fff", borderRadius: 26, padding: 24, boxShadow: "0 24px 60px rgba(0,0,0,.35)" }}>
            {done !== null ? (
              <div style={{ textAlign: "center", padding: "26px 6px" }}>
                <div style={{ width: 64, height: 64, borderRadius: 32, background: "#E8F6EE", color: "#1E8E5A", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 800 }}>✓</div>
                <h2 style={{ margin: "14px 0 8px", fontSize: 28 }}>{t.okH}</h2>
                <p style={{ color: "#4A5070", fontSize: 16, lineHeight: 1.55 }}>{t.okP}</p>
                {done ? <p style={{ color: "#8A8FA6", fontSize: 13 }}>{t.ref}: {done}</p> : null}
                <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 16, flexWrap: "wrap" }}>
                  {wa ? <a href={wa} style={{ background: "#1FA855", color: "#fff", borderRadius: 14, padding: "12px 18px", fontWeight: 700, textDecoration: "none" }}>{t.wa}</a> : null}
                  {phone ? <a href={`tel:${phone}`} style={{ background: navy, color: "#fff", borderRadius: 14, padding: "12px 18px", fontWeight: 700, textDecoration: "none" }}>{t.call}</a> : null}
                </div>
              </div>
            ) : (
              <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
                <div><label style={label} htmlFor="e-name">{t.name}</label><input id="e-name" required minLength={2} autoComplete="name" style={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                <div><label style={label} htmlFor="e-phone">{t.phone}</label><input id="e-phone" required type="tel" inputMode="tel" autoComplete="tel" placeholder="+971 50 123 4567" dir="ltr" style={input} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
                <div><label style={label} htmlFor="e-service">{t.service}</label>
                  <select id="e-service" style={input} value={f.interest} onChange={(e) => setF({ ...f, interest: e.target.value })}>
                    <option value="">{t.choose}</option>
                    {services.map((s) => <option key={s.en} value={s.en}>{lang === "ar" ? s.ar : s.en}</option>)}
                    <option value="Other">{t.other}</option>
                  </select></div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                  <div><label style={label} htmlFor="e-area">{t.area}</label><input id="e-area" style={input} placeholder={t.areaPh} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></div>
                  <div><label style={label} htmlFor="e-email">{t.email}</label><input id="e-email" type="email" autoComplete="email" dir="ltr" style={input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
                </div>
                <div><span style={label}>{t.when}</span>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {t.times.map((x) => <button type="button" key={x} onClick={() => setF({ ...f, bestTime: x })} style={{ height: 40, padding: "0 14px", borderRadius: 999, border: `1px solid ${f.bestTime === x ? navy : "#DADCE5"}`, background: f.bestTime === x ? navy : "#fff", color: f.bestTime === x ? "#fff" : navy, fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "inherit" }}>{x}</button>)}
                  </div></div>
                <div><label style={label} htmlFor="e-msg">{t.msg}</label><textarea id="e-msg" rows={3} style={{ ...input, height: "auto", padding: 12 }} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></div>
                <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} name="website" />
                {err ? <div role="alert" style={{ color: "#C0392B", fontWeight: 600 }}>{err}</div> : null}
                <button disabled={busy} style={{ height: 54, borderRadius: 16, border: 0, background: `linear-gradient(135deg,#D8B56A,${gold})`, color: navy, fontWeight: 800, fontSize: 17, cursor: "pointer", fontFamily: "inherit" }}>{busy ? t.sending : t.send}</button>
                <p style={{ margin: 0, fontSize: 12.5, color: "#7A7F96", lineHeight: 1.5 }}>{t.consent} <a href={lang === "ar" ? "/privacy?lang=ar" : "/privacy"} style={{ color: navy }}>↗</a></p>
              </form>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
