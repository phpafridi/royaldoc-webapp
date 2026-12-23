/** Settings → Colours: saved colours reach every page; bad values are refused; only admins can change them. Run: npm run test:theme */
import { BASE, ok, staffLogin, type Session } from "./e2e-flow";

async function put(s: Session, changes: Record<string, string | null>) {
  const res = await fetch(`${BASE}/api/v1/admin/settings`, { method: "PUT", headers: { "content-type": "application/json", origin: BASE, cookie: s.cookie ?? "", "x-csrf-token": s.csrf ?? "" }, body: JSON.stringify({ changes }) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const page = async (path: string, s?: Session) => (await fetch(`${BASE}${path}`, { headers: s?.cookie ? { cookie: s.cookie } : {} })).text();
const themeOf = (html: string) => html.match(/<style id="rd-theme">([^<]*)<\/style>/)?.[1] ?? "";

const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const finance = await staffLogin("finance@theroyaldoctor.com", "Finance");

let css = themeOf(await page("/admin/login"));
ok(css.includes("--navy:#1b2245") && css.includes("--side-bg:#141a38"), "Default theme is printed into the sign-in page");
const r = await put(admin, { "ui.theme": JSON.stringify({ preset: "teal", colors: { "side-bg": "#8B0000", madeUp: "#123456" } }) });
ok(r.status === 200, "Admin saves Medical teal with their own sidebar colour");
css = themeOf(await page("/admin/login"));
ok(css.includes("--navy:#0f4c5c") && css.includes("--side-bg:#8b0000"), "The preset and the custom colour are on the sign-in page");
ok(!css.includes("madeUp"), "Unknown colour names are dropped");
const dash = themeOf(await page("/admin", admin));
ok(dash.includes("--side-bg:#8b0000"), "…and on every command-center page");
ok(JSON.parse(r.json.settings.find((x: any) => x.key === "ui.theme").value).colors["side-bg"] === "#8b0000", "Saved value reads back from Settings");

for (const bad of ["red", "#12345", "#000000;}body{display:none", "url(javascript:alert(1))", "#gggggg"]) {
  const b = await put(admin, { "ui.theme": JSON.stringify({ preset: "royal", colors: { navy: bad } }) });
  ok(b.status === 400, `Refused: ${JSON.stringify(bad)}`);
}
ok((await put(admin, { "ui.theme": "not json" })).status === 400, "Refused: a theme that isn't valid");
ok(!themeOf(await page("/admin/login")).includes("display:none"), "Nothing but colours ever reaches the page");
ok((await put(finance, { "ui.theme": JSON.stringify({ preset: "dark", colors: {} }) })).status === 403, "Non-admin staff can't change colours");

ok((await put(admin, { "ui.theme": null })).status === 200, "Reset to original");
ok(themeOf(await page("/admin/login")).includes("--navy:#1b2245"), "…the original Royal Doctor colours are back");
console.log("\nAll colour checks passed ✓");
process.exit(0);
