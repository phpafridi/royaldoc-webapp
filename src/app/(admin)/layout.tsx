import "@fontsource/outfit/500.css";
import "@fontsource/outfit/600.css";
import "@fontsource/outfit/700.css";
import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "./admin.css";
import { ensureSettings, S } from "@/server/settings";
import { themeCss } from "@/lib/adminTheme";

export const metadata = { title: "Royal Doctor · Management", robots: { index: false } };

// The colours come from Settings → Colours, so every page is rendered with the current theme.
export const dynamic = "force-dynamic";

/** Root layout of the management app (separate from the website's layout). */
export default async function AdminRoot({ children }: { children: React.ReactNode }) {
  await ensureSettings();
  const t = S().theme;
  return (
    <html lang="en" data-theme={t.preset}>
      {/* Only validated #rrggbb values reach this style (see themeCss / settings validation). */}
      <head><style id="rd-theme" dangerouslySetInnerHTML={{ __html: themeCss(t.colors) }} /><meta name="theme-color" content={t.colors["side-bg"]} /></head>
      <body>{children}</body>
    </html>
  );
}
