import type { Metadata } from "next";
import Link from "next/link";
import { PRIVACY } from "./content";

export const metadata: Metadata = { title: "Privacy notice · The Royal Doctor", description: "How The Royal Doctor collects, uses and protects your personal and health information." };

/** Public privacy notice (/privacy, Arabic: /privacy?lang=ar). Linked from the app's sign-up and consent screens. */
export default async function PrivacyPage({ searchParams }: { searchParams: Promise<{ lang?: string }> }) {
  const lang = (await searchParams).lang === "ar" ? "ar" : "en";
  const n = PRIVACY[lang];
  const navy = "#141B3D", gold = "#C49A45", muted = "#5B6078";
  return (
    <main dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} style={{ fontFamily: lang === "ar" ? "'IBM Plex Sans Arabic', system-ui, sans-serif" : "Inter, -apple-system, system-ui, sans-serif", background: "#F2F2F7", minHeight: "100vh", color: navy, padding: "32px 16px 64px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginBottom: 24 }}>
          <img src="/brand/logo-full.png" alt="The Royal Doctor" style={{ height: 44 }} />
          <Link href={lang === "ar" ? "/privacy" : "/privacy?lang=ar"} style={{ color: navy, fontWeight: 600, textDecoration: "none", border: "1px solid #DADCE5", borderRadius: 20, padding: "6px 14px", background: "#fff" }}>{lang === "ar" ? "English" : "العربية"}</Link>
        </div>
        <h1 style={{ fontSize: 36, lineHeight: 1.15, margin: "0 0 6px", letterSpacing: lang === "ar" ? 0 : -0.8 }}>{n.title}</h1>
        <p style={{ color: muted, margin: "0 0 18px", fontSize: 14 }}>{n.updated}</p>
        <p style={{ fontSize: 17, lineHeight: 1.6, margin: "0 0 28px" }}>{n.intro}</p>
        {n.blocks.map((b) => (
          <section key={b.h} style={{ background: "#fff", borderRadius: 22, padding: "20px 22px", marginBottom: 14, boxShadow: "0 8px 22px rgba(20,27,61,.06)" }}>
            <h2 style={{ fontSize: 21, margin: "0 0 12px" }}>{b.h}</h2>
            {b.list ? (
              <dl style={{ margin: 0 }}>
                {b.list.map(([k, v]) => (
                  <div key={k} style={{ padding: "10px 0", borderTop: "1px solid #EEF0F4" }}>
                    <dt style={{ fontWeight: 700, marginBottom: 3 }}>{k}</dt>
                    <dd style={{ margin: 0, color: "#3A3F55", lineHeight: 1.6 }}>{v}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {b.p?.map((x) => <p key={x} style={{ margin: "10px 0 0", color: "#3A3F55", lineHeight: 1.6 }}>{x}</p>)}
          </section>
        ))}
        <p style={{ marginTop: 24, padding: "14px 18px", borderRadius: 16, background: "#FBF4E4", borderInlineStart: `4px solid ${gold}`, lineHeight: 1.6 }}>{n.contact}</p>
      </div>
    </main>
  );
}
