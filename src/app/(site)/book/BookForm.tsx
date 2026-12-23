"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";

const PublicPin = dynamic(() => import("./PublicPin"), { ssr: false, loading: () => <div style={{ height: 260, borderRadius: 14, background: "#F1F2F6" }} /> });

type Svc = { slug: string; en: string; ar: string; price: number | null };
type Done = { code: string; visitUrl: string; token: string; when: string; service: string; price: number | null; approximate: boolean };

const EMIRATES: [string, string, [number, number]][] = [
  ["Dubai", "دبي", [25.2048, 55.2708]], ["Abu Dhabi", "أبوظبي", [24.4539, 54.3773]], ["Sharjah", "الشارقة", [25.3463, 55.4209]], ["Ajman", "عجمان", [25.4052, 55.5136]],
  ["Umm Al Quwain", "أم القيوين", [25.5647, 55.5552]], ["Ras Al Khaimah", "رأس الخيمة", [25.8007, 55.9762]], ["Fujairah", "الفجيرة", [25.1288, 56.3265]],
];
const REL: [string, string][] = [["Mother", "الأم"], ["Father", "الأب"], ["Child", "الابن / الابنة"], ["Spouse", "الزوج / الزوجة"], ["Sibling", "الأخ / الأخت"], ["Grandparent", "الجد / الجدة"], ["Other", "آخر"]];

const T = {
  en: {
    lang: "العربية", badge: "No app needed", h: "Book a home visit online", sub: "Choose a service and a free time, tell us where you are, and a DHA-licensed doctor or nurse comes to you.",
    s1: "1. What do you need?", s2: "2. When?", s3: "3. Where?", s4: "4. Your details",
    noTimes: "No free times that day — please pick another day, or call us.", loading: "Checking free times…",
    emirate: "Emirate", area: "Area", areaPh: "e.g. Al Barsha 1", line1: "Building / villa and flat", line1Ph: "e.g. Villa 14, Street 23", notes: "Directions (optional)", notesPh: "e.g. gate 3, near the mosque",
    pinQ: "Exact location (optional, helps the clinician)", useLoc: "📍 Use my current location", pinMap: "Pin it on the map", pinOk: "Pin set — drag it onto your building if needed.", locFail: "Couldn't get your location — type the address or pin it on the map.",
    noPin: "No problem — we'll find your address on the map and the clinician will call before arriving.",
    forWhom: "The visit is for", me: "Me", other: "Someone else", pname: "Patient's full name", rel: "Relation to you",
    name: "Your full name", phone: "Mobile number", email: "Email (optional, for the receipt)", symptoms: "What's the problem? (optional)", pay: "Payment", cash: "Cash or card at the visit", insurance: "My insurance",
    consent: "I agree to the privacy notice — my details are used only for my care.", privacy: "Read it", book: "Book visit", booking: "Booking…",
    okH: "Your visit is booked", okP: "We've sent it to our team. The clinician will call you before arriving.", follow: "Follow your visit", keep: "Save this link — it shows when the clinician is on the way. No app needed.",
    copy: "Copy link", copied: "Copied ✓", wa: "Send the link to my WhatsApp", call: "Call us", more: "Book another visit", approx: "We placed you by area — the clinician will confirm the exact spot by phone.",
    ref: "Booking", price: (p: number) => `AED ${p}`, quote: "price on request", days: ["Today", "Tomorrow"],
  },
  ar: {
    lang: "English", badge: "بدون تطبيق", h: "احجز زيارة منزلية عبر الإنترنت", sub: "اختر الخدمة والوقت المتاح وأخبرنا بمكانك، ويأتيك طبيب أو ممرض مرخّص من هيئة الصحة بدبي.",
    s1: "١. ماذا تحتاج؟", s2: "٢. متى؟", s3: "٣. أين؟", s4: "٤. بياناتك",
    noTimes: "لا توجد أوقات متاحة في هذا اليوم — اختر يومًا آخر أو اتصل بنا.", loading: "جارٍ التحقق من الأوقات…",
    emirate: "الإمارة", area: "المنطقة", areaPh: "مثال: البرشاء 1", line1: "المبنى / الفيلا ورقم الشقة", line1Ph: "مثال: فيلا 14، شارع 23", notes: "إرشادات الوصول (اختياري)", notesPh: "مثال: البوابة 3، بجانب المسجد",
    pinQ: "الموقع الدقيق (اختياري، يساعد الطبيب)", useLoc: "📍 استخدم موقعي الحالي", pinMap: "حدّده على الخريطة", pinOk: "تم تحديد الموقع — اسحب الدبوس إلى مبناك إن لزم.", locFail: "تعذّر تحديد موقعك — اكتب العنوان أو حدّده على الخريطة.",
    noPin: "لا مشكلة — سنحدد عنوانك على الخريطة وسيتصل بك الطبيب قبل الوصول.",
    forWhom: "الزيارة لـ", me: "لي", other: "شخص آخر", pname: "اسم المريض الكامل", rel: "صلة القرابة",
    name: "اسمك الكامل", phone: "رقم الجوال", email: "البريد الإلكتروني (اختياري، للإيصال)", symptoms: "ما المشكلة؟ (اختياري)", pay: "الدفع", cash: "نقدًا أو بالبطاقة عند الزيارة", insurance: "تأميني الصحي",
    consent: "أوافق على إشعار الخصوصية — تُستخدم بياناتي لرعايتي فقط.", privacy: "اقرأه", book: "احجز الزيارة", booking: "جارٍ الحجز…",
    okH: "تم حجز زيارتك", okP: "أرسلنا الحجز إلى فريقنا. سيتصل بك الطبيب قبل الوصول.", follow: "تابع زيارتك", keep: "احفظ هذا الرابط — يوضح متى يكون الطبيب في الطريق. بدون تطبيق.",
    copy: "نسخ الرابط", copied: "تم النسخ ✓", wa: "أرسل الرابط إلى واتساب", call: "اتصل بنا", more: "احجز زيارة أخرى", approx: "حددنا موقعك حسب المنطقة — سيؤكد الطبيب الموقع الدقيق هاتفيًا.",
    ref: "رقم الحجز", price: (p: number) => `${p} درهم`, quote: "السعر عند الطلب", days: ["اليوم", "غدًا"],
  },
};

const ymd = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);
const dubaiTime = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dubai" });

export function BookForm({ lang, preset, services, pay, phone, whatsapp }: { lang: "en" | "ar"; preset: string; services: Svc[]; pay: { cash: boolean; insurance: boolean }; phone: string | null; whatsapp: string | null }) {
  const t = T[lang];
  const navy = "#141B3D", gold = "#C49A45";
  const input: React.CSSProperties = { width: "100%", height: 50, borderRadius: 14, border: "1px solid #DADCE5", padding: "0 14px", fontSize: 16, fontFamily: "inherit", background: "#fff", color: navy, boxSizing: "border-box" };
  const label: React.CSSProperties = { display: "block", fontSize: 14, fontWeight: 600, margin: "0 0 6px" };
  const h2: React.CSSProperties = { fontSize: 18, margin: "6px 0 10px" };
  const chip = (on: boolean): React.CSSProperties => ({ height: 42, padding: "0 14px", borderRadius: 999, border: `1px solid ${on ? navy : "#DADCE5"}`, background: on ? navy : "#fff", color: on ? "#fff" : navy, fontWeight: 600, fontSize: 14, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" });

  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => { const d = new Date(Date.now() + i * 86400000); return { v: ymd(d), d }; }), []);
  const [svc, setSvc] = useState(services.find((s) => s.slug === preset)?.slug ?? services[0]?.slug ?? "");
  const [date, setDate] = useState(days[0].v);
  const [times, setTimes] = useState<string[] | null>(null);
  const [time, setTime] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", forWhom: "me" as "me" | "other", patientName: "", relation: "Mother", symptoms: "", payWith: pay.cash ? "CASH" : "INSURANCE", consent: false, website: "" });
  const [ad, setAd] = useState({ emirate: "Dubai", area: "", line1: "", notes: "" });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [locMsg, setLocMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<Done | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTimes(null); setTime("");
    if (!svc) return;
    let live = true;
    void fetch(`/api/v1/public/availability?service=${encodeURIComponent(svc)}&date=${date}`).then((r) => r.json()).then((j) => { if (live) setTimes((j.times ?? []).map(dubaiTime)); }).catch(() => live && setTimes([]));
    return () => { live = false; };
  }, [svc, date]);

  const locate = () => {
    setLocMsg("");
    if (!navigator.geolocation) return setLocMsg(t.locFail);
    navigator.geolocation.getCurrentPosition((p) => { setPin({ lat: p.coords.latitude, lng: p.coords.longitude }); setShowMap(true); }, () => setLocMsg(t.locFail), { enableHighAccuracy: true, timeout: 12000 });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!time) return setErr(lang === "ar" ? "اختر وقتًا من الأوقات المتاحة" : "Please choose one of the free times");
    if (!f.consent) return setErr(lang === "ar" ? "يرجى الموافقة على إشعار الخصوصية" : "Please accept the privacy notice to book");
    setBusy(true);
    try {
      const res = await fetch("/api/v1/public/book", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: f.name, phone: f.phone, email: f.email, forWhom: f.forWhom, patientName: f.forWhom === "other" ? f.patientName : undefined, relation: f.forWhom === "other" ? f.relation : undefined,
          serviceSlug: svc, date, time, symptoms: f.symptoms || undefined, payWith: f.payWith, consent: f.consent, lang, website: f.website,
          address: { emirate: ad.emirate, area: ad.area, line1: ad.line1, notes: ad.notes || undefined, lat: pin?.lat ?? null, lng: pin?.lng ?? null },
        }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok) throw new Error(j?.error?.message ?? (lang === "ar" ? "تعذّر الحجز — حاول مرة أخرى أو اتصل بنا" : "Couldn't book — please try again or call us"));
      setDone(j);
      try { localStorage.setItem("rd_last_visit", j.visitUrl); } catch { /* private mode */ }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (x) { setErr((x as Error).message); }
    setBusy(false);
  };

  const otherLang = `/book?lang=${lang === "ar" ? "en" : "ar"}${svc ? `&service=${svc}` : ""}`;
  const dayLabel = (d: Date, i: number) => i < 2 ? t.days[i] : d.toLocaleDateString(lang === "ar" ? "ar-AE" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Dubai" });
  const centre = EMIRATES.find((x) => x[0] === ad.emirate)?.[2] ?? EMIRATES[0][2];
  const waDigits = f.phone.replace(/\D/g, "").replace(/^0/, "971");

  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} style={{ fontFamily: lang === "ar" ? "'IBM Plex Sans Arabic', system-ui, sans-serif" : "Inter, -apple-system, system-ui, sans-serif", background: "linear-gradient(160deg,#1B2557 0%,#0E1330 55%)", minHeight: "100vh", color: navy }}>
      <div style={{ maxWidth: 760, margin: "0 auto", padding: "22px 16px 48px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <img src="/brand/logo-full-white.svg" alt="The Royal Doctor" style={{ height: 64 }} />
          <a href={otherLang} style={{ color: "#fff", textDecoration: "none", border: "1px solid rgba(255,255,255,.35)", borderRadius: 20, padding: "6px 14px", fontWeight: 600, fontSize: 14 }}>{t.lang}</a>
        </div>
        {!done && <div style={{ color: "#fff", marginBottom: 18 }}>
          <span style={{ display: "inline-block", background: "rgba(196,154,69,.18)", color: "#E9CF95", border: "1px solid rgba(196,154,69,.45)", borderRadius: 999, padding: "6px 12px", fontSize: 13, fontWeight: 600 }}>{t.badge}</span>
          <h1 style={{ fontSize: "clamp(28px,5vw,42px)", lineHeight: 1.1, margin: "12px 0 8px" }}>{t.h}</h1>
          <p style={{ fontSize: 17, lineHeight: 1.5, color: "rgba(255,255,255,.82)", margin: 0 }}>{t.sub}</p>
        </div>}
        <section style={{ background: "#fff", borderRadius: 26, padding: "22px 20px", boxShadow: "0 24px 60px rgba(0,0,0,.35)" }}>
          {done ? (
            <div style={{ textAlign: "center", padding: "18px 4px" }}>
              <div style={{ width: 64, height: 64, borderRadius: 32, background: "#E8F6EE", color: "#1E8E5A", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 32, fontWeight: 800 }}>✓</div>
              <h2 style={{ margin: "14px 0 6px", fontSize: 28 }}>{t.okH}</h2>
              <p style={{ fontSize: 18, fontWeight: 700, margin: "0 0 4px" }}>{done.service}</p>
              <p style={{ fontSize: 16, margin: "0 0 4px" }}>{done.when}</p>
              <p style={{ color: "#8A8FA6", fontSize: 14, margin: "0 0 12px" }}>{t.ref}: <b>{done.code}</b>{done.price !== null ? ` · ${t.price(done.price)}` : ""}</p>
              <p style={{ color: "#4A5070", fontSize: 15, lineHeight: 1.55 }}>{t.okP}</p>
              {done.approximate && <p style={{ color: "#9A6B12", background: "#FFF6E3", borderRadius: 12, padding: "8px 12px", fontSize: 14 }}>{t.approx}</p>}
              <div style={{ border: `1px dashed ${gold}`, borderRadius: 16, padding: 14, margin: "14px 0" }}>
                <a href={`/v/${done.token}`} style={{ display: "inline-block", background: navy, color: "#fff", borderRadius: 14, padding: "12px 20px", fontWeight: 700, textDecoration: "none", fontSize: 16 }}>{t.follow} →</a>
                <p style={{ fontSize: 13.5, color: "#4A5070", margin: "10px 0 8px" }}>{t.keep}</p>
                <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                  <button type="button" onClick={() => { void navigator.clipboard?.writeText(done.visitUrl).then(() => setCopied(true)).catch(() => null); }} style={chip(false)}>{copied ? t.copied : t.copy}</button>
                  {waDigits.length >= 11 && <a href={`https://wa.me/${waDigits}?text=${encodeURIComponent(`Royal Doctor ${done.code} · ${done.service} · ${done.when}\n${done.visitUrl}`)}`} target="_blank" rel="noreferrer" style={{ ...chip(false), display: "inline-flex", alignItems: "center", textDecoration: "none", color: "#1E8E5A", borderColor: "#1FA855" }}>{t.wa}</a>}
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
                {phone ? <a href={`tel:${phone}`} style={{ ...chip(false), display: "inline-flex", alignItems: "center", textDecoration: "none" }}>{t.call}</a> : null}
                <a href={`/book${lang === "ar" ? "?lang=ar" : ""}`} style={{ ...chip(false), display: "inline-flex", alignItems: "center", textDecoration: "none" }}>{t.more}</a>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} style={{ display: "grid", gap: 14 }}>
              <h2 style={h2}>{t.s1}</h2>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 8 }}>
                {services.map((s) => (
                  <button type="button" key={s.slug} onClick={() => setSvc(s.slug)} style={{ textAlign: "start", padding: "12px 14px", borderRadius: 14, border: `2px solid ${svc === s.slug ? gold : "#E3E5EC"}`, background: svc === s.slug ? "#FBF6EC" : "#fff", cursor: "pointer", fontFamily: "inherit", color: navy }}>
                    <div style={{ fontWeight: 700, fontSize: 15 }}>{lang === "ar" ? s.ar : s.en}</div>
                    <div style={{ fontSize: 13, color: "#6B7090", marginTop: 2 }}>{s.price !== null ? t.price(s.price) : t.quote}</div>
                  </button>
                ))}
              </div>

              <h2 style={h2}>{t.s2}</h2>
              <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
                {days.map((d, i) => <button type="button" key={d.v} onClick={() => setDate(d.v)} style={chip(date === d.v)}>{dayLabel(d.d, i)}</button>)}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", minHeight: 42 }}>
                {times === null ? <span style={{ color: "#6B7090" }}>{t.loading}</span> : times.length ? times.map((x) => <button type="button" key={x} onClick={() => setTime(x)} style={chip(time === x)} dir="ltr">{x}</button>) : <span style={{ color: "#9A6B12" }}>{t.noTimes}</span>}
              </div>

              <h2 style={h2}>{t.s3}</h2>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div><label style={label} htmlFor="b-emirate">{t.emirate}</label><select id="b-emirate" style={input} value={ad.emirate} onChange={(e) => setAd({ ...ad, emirate: e.target.value })}>{EMIRATES.map((x) => <option key={x[0]} value={x[0]}>{lang === "ar" ? x[1] : x[0]}</option>)}</select></div>
                <div><label style={label} htmlFor="b-area">{t.area}</label><input id="b-area" required minLength={2} style={input} placeholder={t.areaPh} value={ad.area} onChange={(e) => setAd({ ...ad, area: e.target.value })} /></div>
              </div>
              <div><label style={label} htmlFor="b-line1">{t.line1}</label><input id="b-line1" required minLength={3} autoComplete="address-line1" style={input} placeholder={t.line1Ph} value={ad.line1} onChange={(e) => setAd({ ...ad, line1: e.target.value })} /></div>
              <div><label style={label} htmlFor="b-notes">{t.notes}</label><input id="b-notes" style={input} placeholder={t.notesPh} value={ad.notes} onChange={(e) => setAd({ ...ad, notes: e.target.value })} /></div>
              <div style={{ background: "#F6F7FA", borderRadius: 16, padding: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 8 }}>{t.pinQ}</div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button type="button" onClick={locate} style={chip(false)}>{t.useLoc}</button>
                  {!showMap && <button type="button" onClick={() => setShowMap(true)} style={chip(false)}>{t.pinMap}</button>}
                </div>
                {locMsg && <div style={{ color: "#9A6B12", fontSize: 13.5, marginTop: 6 }}>{locMsg}</div>}
                {showMap && <div style={{ marginTop: 10 }}><PublicPin value={pin} centre={centre} onChange={(lat, lng) => setPin({ lat, lng })} /></div>}
                <div style={{ fontSize: 13, color: "#6B7090", marginTop: 6 }}>{pin ? t.pinOk : t.noPin}</div>
              </div>

              <h2 style={h2}>{t.s4}</h2>
              <div><span style={label}>{t.forWhom}</span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" onClick={() => setF({ ...f, forWhom: "me" })} style={chip(f.forWhom === "me")}>{t.me}</button>
                  <button type="button" onClick={() => setF({ ...f, forWhom: "other" })} style={chip(f.forWhom === "other")}>{t.other}</button>
                </div></div>
              {f.forWhom === "other" && <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div><label style={label} htmlFor="b-pname">{t.pname}</label><input id="b-pname" required minLength={2} style={input} value={f.patientName} onChange={(e) => setF({ ...f, patientName: e.target.value })} /></div>
                <div><label style={label} htmlFor="b-rel">{t.rel}</label><select id="b-rel" style={input} value={f.relation} onChange={(e) => setF({ ...f, relation: e.target.value })}>{REL.map((r) => <option key={r[0]} value={r[0]}>{lang === "ar" ? r[1] : r[0]}</option>)}</select></div>
              </div>}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div><label style={label} htmlFor="b-name">{t.name}</label><input id="b-name" required minLength={2} autoComplete="name" style={input} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                <div><label style={label} htmlFor="b-phone">{t.phone}</label><input id="b-phone" required type="tel" inputMode="tel" autoComplete="tel" placeholder="050 123 4567" dir="ltr" style={input} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
              </div>
              <div><label style={label} htmlFor="b-email">{t.email}</label><input id="b-email" type="email" autoComplete="email" dir="ltr" style={input} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
              <div><label style={label} htmlFor="b-sym">{t.symptoms}</label><textarea id="b-sym" rows={2} style={{ ...input, height: "auto", padding: 12 }} value={f.symptoms} onChange={(e) => setF({ ...f, symptoms: e.target.value })} /></div>
              {pay.cash && pay.insurance && <div><span style={label}>{t.pay}</span><div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" onClick={() => setF({ ...f, payWith: "CASH" })} style={chip(f.payWith === "CASH")}>{t.cash}</button>
                <button type="button" onClick={() => setF({ ...f, payWith: "INSURANCE" })} style={chip(f.payWith === "INSURANCE")}>{t.insurance}</button>
              </div></div>}
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.45 }}><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} style={{ width: 20, height: 20, marginTop: 1 }} /><span>{t.consent} <a href={lang === "ar" ? "/privacy?lang=ar" : "/privacy"} target="_blank" style={{ color: navy }}>{t.privacy} ↗</a></span></label>
              <input tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} style={{ position: "absolute", left: -9999, width: 1, height: 1, opacity: 0 }} name="website" />
              {err ? <div role="alert" style={{ color: "#C0392B", fontWeight: 600 }}>{err}</div> : null}
              <button disabled={busy} style={{ height: 56, borderRadius: 16, border: 0, background: `linear-gradient(135deg,#D8B56A,${gold})`, color: navy, fontWeight: 800, fontSize: 17, cursor: "pointer", fontFamily: "inherit" }}>{busy ? t.booking : `${t.book}${time ? ` · ${time}` : ""}`}</button>
              {(phone || whatsapp) && <p style={{ margin: 0, fontSize: 13, color: "#7A7F96", textAlign: "center" }}>{phone ? <a href={`tel:${phone}`} style={{ color: navy }}>{t.call}: {phone}</a> : null}{whatsapp ? <> · <a href={`https://wa.me/${whatsapp}`} style={{ color: "#1E8E5A" }}>WhatsApp</a></> : null}</p>}
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
