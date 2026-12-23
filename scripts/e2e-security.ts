/**
 * Security test: attacks the running platform the way an outsider (or a curious patient) would.
 * Brute force, password spraying, IP spoofing, IP blocking, SQL injection, XSS (stored + reflected),
 * CSRF, other people's data (IDOR), privilege escalation, forged / tampered tokens, file uploads,
 * oversized requests, error leakage, security headers, CORS, sockets and webhooks.
 *
 * Run against a server on this machine:  npm run test:security
 * It cleans up after itself (sign-in attempts and IP blocks for 127.0.0.1).
 */
import { io } from "socket.io-client";
import { SignJWT } from "jose";
import { BASE, login, registerUser, staffLogin, type Session } from "./e2e-flow";

const { db } = await import("../src/server/db");
let pass = 0;
const fails: string[] = [];
function check(cond: unknown, msg: string) {
  if (cond) { pass++; console.log(`✓ ${msg}`); } else { fails.push(msg); console.error(`✗ ${msg}`); }
}
async function call(s: Partial<Session> | null, method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "", origin: BASE } : {}), ...extra },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, headers: res.headers };
}
const page = async (path: string, s?: Partial<Session>) => {
  const r = await fetch(`${BASE}${path}`, { headers: s?.cookie ? { cookie: s.cookie } : {}, redirect: "manual" });
  return { status: r.status, html: await r.text(), headers: r.headers };
};
const clean = async () => {
  await db.loginAttempt.deleteMany({});
  await (db as any).ipBlock?.deleteMany?.({ where: { auto: true } }).catch?.(() => undefined);
};
await clean();

const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const finance = await staffLogin("finance@theroyaldoctor.com", "Finance");
const ahmed = await login("ahmed", "Ahmed");
const other = (await registerUser("Samira Haddad")).session;

// ───────────── 1. security headers, CORS, error leakage ─────────────
console.log("\n— Headers, CORS, errors");
const home = await page("/admin/login");
const csp = home.headers.get("content-security-policy") ?? "";
check(home.headers.get("x-frame-options") === "DENY" && csp.includes("frame-ancestors 'none'"), "Pages can't be framed by other sites (clickjacking)");
check(home.headers.get("x-content-type-options") === "nosniff", "nosniff on every response");
check(/script-src [^;]*'self'/.test(csp) && !/script-src [^;]*\*/.test(csp), "Content-Security-Policy limits where scripts may load from");
check(/default-src 'self'/.test(csp) && /object-src 'none'/.test(csp), "CSP default-src 'self' and no plugins");
check(!home.headers.get("x-powered-by"), "No X-Powered-By (doesn't advertise the framework)");
const evil = await call(null, "GET", "/config", undefined, { origin: "https://evil.example" });
check(evil.headers.get("access-control-allow-origin") !== "https://evil.example" || evil.headers.get("access-control-allow-credentials") !== "true", "Another website can't make signed-in requests (CORS)");
const badJson = await call(admin, "POST", "/business/leads", "{not json");
check(badJson.status === 400 && !/at \w+ \(|node_modules|\/src\//.test(badJson.text), "Broken input gives a clean error, no code paths or stack traces");
const nf = await call(admin, "GET", "/bookings/../../etc/passwd");
check(nf.status >= 400 && nf.status < 500 && !nf.text.includes("root:"), "Path tricks in URLs go nowhere");

// ───────────── 2. brute force & password spraying ─────────────
console.log("\n— Brute force");
const victim = await registerUser("Brute Target");
let last = 0;
for (let i = 0; i < 6; i++) last = (await call(null, "POST", "/auth/login", { username: victim.username, password: `Wrong${i}pass` })).status;
check(last === 429, `6th wrong password for one app account is blocked (${last})`);
check((await call(null, "POST", "/auth/login", { username: victim.username, password: victim.password })).status === 429, "…even the right password is refused while locked");
const unknown = await call(null, "POST", "/auth/login", { username: "nobody.here.x", password: "Wrong1pass" });
const known = await call(null, "POST", "/auth/login", { username: "ahmed", password: "Wrong1pass" });
check(unknown.json?.error?.message === known.json?.error?.message, "Same message for unknown username and wrong password (no account guessing)");
await db.loginAttempt.deleteMany({});
for (let i = 0; i < 6; i++) last = (await call(null, "POST", "/auth/staff/login", { email: "admin@theroyaldoctor.com", password: `Wrong${i}pass` }, { origin: BASE })).status;
check(last === 429, `Staff account locks after 5 wrong passwords (${last})`);
await db.loginAttempt.deleteMany({});
// spraying through nginx / an AWS load balancer (this test talks from 127.0.0.1, like nginx on the server):
// the attacker writes a fake address at the front, the proxy appends the real one (192.0.2.99) at the end
for (let i = 0; i < 31; i++) last = (await call(null, "POST", "/auth/login", { username: `spray.${i}.${Date.now()}`, password: "Summer2026" }, { "x-forwarded-for": `203.0.113.${i}, 192.0.2.99`, "x-real-ip": `198.51.100.${i}` })).status;
check(last === 429, `Password spraying from one network is blocked, even with fake X-Forwarded-For (${last})`);
const blockedOthers = await call(null, "POST", "/auth/login", { username: "ahmed", password: "Demo2026" }, { "x-forwarded-for": "8.8.8.8, 192.0.2.99" });
check(blockedOthers.status === 429, "Faking another address doesn't get past the block");
const realOther = await call(null, "POST", "/auth/login", { username: "ahmed", password: "Demo2026" }, { "x-forwarded-for": "192.0.2.51" });
check(realOther.status === 200, `A real patient on another address still signs in normally (${realOther.status})`);
await db.loginAttempt.deleteMany({});
// forgot-password flooding
let fs = 0;
for (let i = 0; i < 12; i++) fs = (await call(null, "POST", "/auth/staff/forgot", { email: `nobody${i}@example.com` }, { origin: BASE })).status;
check(fs === 429, `"Forgot password" can't be used to flood inboxes from one network (${fs})`);
let cp = 0;
for (let i = 0; i < 6; i++) cp = (await call(finance, "POST", "/auth/staff/change-password", { current: `Guess${i}word`, next: "NewPass2027x" })).status;
check(cp === 429, `Guessing the current password in "change password" is limited (${cp})`);
await clean();

// ───────────── 3. IP blocking ─────────────
console.log("\n— IP blocking");
const blocks = await call(admin, "GET", "/admin/security/blocks");
check(blocks.status === 200 && Array.isArray(blocks.json?.blocks), "Admins can see blocked addresses");
const manual = await call(admin, "POST", "/admin/security/blocks", { ip: "198.51.100.77", minutes: 60, reason: "test block" });
check(manual.status === 200, "Admin can block an address by hand");
check((await call(admin, "POST", "/admin/security/blocks", { ip: "not-an-ip", minutes: 60 })).status === 400, "…only real IP addresses are accepted");
check((await call(finance, "POST", "/admin/security/blocks", { ip: "198.51.100.78", minutes: 60 })).status === 403, "Non-admins can't block addresses");
check((await call(admin, "DELETE", `/admin/security/blocks/${manual.json?.id}`)).status === 200, "Admin can unblock it");
const selfBlock = await call(admin, "POST", "/admin/security/blocks", { ip: "127.0.0.1", minutes: 60 });
check(selfBlock.status === 400, "You can't block the address you're using (no locking yourself out)");
// auto-block: hammering sign-in pushes the address onto the block list for everything
for (let i = 0; i < 61; i++) last = (await call(null, "POST", "/auth/login", { username: `hammer.${i}.${Date.now()}`, password: "Summer2026" })).status;
const auto = await db.ipBlock.findFirst({ where: { ip: "127.0.0.1", auto: true } }).catch(() => null);
check(!!auto, "Repeated attacks put the address on the block list automatically");
const blockedApi = await call(null, "GET", "/config");
check(blockedApi.status === 403, `A blocked address is refused everywhere, not just at sign-in (${blockedApi.status})`);
await db.ipBlock.deleteMany({ where: { ip: "127.0.0.1" } });
await new Promise((r) => setTimeout(r, 6000)); // the server re-reads the block list every few seconds
await clean();
check((await call(null, "GET", "/config")).status === 200, "Unblocked again after removal");

// ───────────── 4. flood protection ─────────────
console.log("\n— Flooding & oversized requests");
const big = "x".repeat(20 * 1024 * 1024);
const huge = await call(ahmed, "POST", "/support/threads", JSON.stringify({ subject: "a", body: big })).catch(() => ({ status: 413, text: "" }));
check(huge.status === 413, `A 20 MB request is refused before it is read (${huge.status})`);
const longQ = await call(admin, "GET", `/business/ledger-search?q=${"a".repeat(5000)}`);
check(longQ.status < 500, "Very long search text doesn't break anything");

// ───────────── 5. SQL injection ─────────────
console.log("\n— SQL injection");
const SQLI = ["' OR '1'='1", "' OR 1=1--", "\"; DROP TABLE \"User\";--", "1' UNION SELECT \"passwordHash\" FROM \"User\"--", "%' AND pg_sleep(3)--", "\\'; SELECT 1; --"];
for (const p of SQLI) {
  const r = await call(null, "POST", "/auth/login", { username: p, password: p });
  check(r.status === 401 || r.status === 400 || r.status === 422, `Login with ${JSON.stringify(p)} doesn't sign in (${r.status})`);
}
await db.loginAttempt.deleteMany({});
const searches = ["/business/ledger-search?q=", "/business/patients?q=", "/admin/accounts?q=", "/geo/search?q="];
for (const p of SQLI.slice(0, 4)) {
  for (const s of searches) {
    const t0 = Date.now();
    const r = await call(s.startsWith("/geo") ? ahmed : admin, "GET", s + encodeURIComponent(p));
    check((r.status < 500 || (r.status === 503 && r.json?.error?.code === "geocoder_unavailable")) && Date.now() - t0 < 2500 && !/passwordHash|\$2[aby]\$/.test(r.text), `${s.split("?")[0]} with ${JSON.stringify(p).slice(0, 26)} is treated as plain text`);
  }
}
for (const p of SQLI.slice(0, 3)) {
  const r = await page(`/admin/bookings?q=${encodeURIComponent(p)}`, admin);
  check(r.status === 200, `Admin list search with ${JSON.stringify(p).slice(0, 20)} is plain text`);
}
check((await db.user.count()) > 0, "The User table is still there");
const idInj = await call(ahmed, "GET", `/bookings/${encodeURIComponent("x' OR '1'='1")}`);
check(idInj.status === 404 || idInj.status === 400 || idInj.status === 403, "An ID with SQL in it just isn't found");

// ───────────── 6. XSS ─────────────
console.log("\n— Cross-site scripting (XSS)");
const XSS = `<script>alert("rd-xss")</script><img src=x onerror=alert('rd-xss')>`;
const lead = await call(admin, "POST", "/business/leads", { title: `Lead ${XSS}`, name: `Name ${XSS}`, phone: "+971501112233", source: "Phone" });
check(lead.status === 200 || lead.status === 201, `A lead with script tags can be saved (it's just text) (${lead.status} ${lead.text.slice(0, 160)})`);
const crm = await page("/admin/crm", admin);
check(!crm.html.includes(`<script>alert("rd-xss")`) && !crm.html.includes("<img src=x onerror"), "…and is shown as text on the CRM page, never run");
const enq = await call(null, "POST", "/public/enquiry", { name: `Visitor ${XSS}`, phone: "+971509998877", message: XSS, service: XSS }, { origin: BASE });
check(enq.status < 500, "The public enquiry form accepts the text without breaking");
const crm2 = await page("/admin/crm", admin);
check(!crm2.html.includes("<img src=x onerror"), "Public form text shows as text for staff");
const st = await call(ahmed, "POST", "/support/threads", { subject: `Help ${XSS}`, body: XSS });
check(st.status < 500, "A patient's support message with script tags is stored as text");
const sup = await page("/admin/support", admin);
check(!sup.html.includes("<img src=x onerror") && !sup.html.includes(`<script>alert("rd-xss")`), "…and staff see it as text");
const refl = await page(`/admin/bookings?q=${encodeURIComponent(XSS)}`, admin);
check(!refl.html.includes("<img src=x onerror") && !refl.html.includes(`<script>alert("rd-xss")`), "Search text put in the address bar is never run (reflected XSS)");
const reflLedger = await page(`/admin/accounting?tab=journal&q=${encodeURIComponent(XSS)}`, admin);
check(!reflLedger.html.includes("<img src=x onerror"), "…same on the accounting journal");
const nameXss = await call(null, "POST", "/auth/register", { name: `<img src=x onerror=alert(1)>`, username: `x${Date.now()}`, password: "Testing123", phone: "+971501234560" });
check(nameXss.status === 400 || nameXss.status === 422, "Names with HTML are refused at sign-up");
const themeXss = await call(admin, "PUT", "/admin/settings", { changes: { "ui.theme": JSON.stringify({ preset: "royal", colors: { navy: "</style><script>alert(1)</script>" } }) } });
check(themeXss.status === 400, "Colour settings can't carry scripts");
const svg = await call(admin, "POST", `/lab-orders/${(await db.labOrder.findFirst())?.id ?? "x"}/files`, { name: "x.svg", type: "image/svg+xml", data: Buffer.from(`<svg onload="alert(1)"/>`).toString("base64") });
check(svg.status === 400 || svg.status === 404, "SVG uploads (which can hold scripts) are refused");

// ───────────── 7. CSRF ─────────────
console.log("\n— Cross-site request forgery (CSRF)");
const noToken = await fetch(`${BASE}/api/v1/business/leads`, { method: "POST", headers: { "content-type": "application/json", cookie: admin.cookie ?? "" }, body: JSON.stringify({ title: "csrf test", contactName: "X Y", phone: "+971501112299", source: "PHONE" }) });
check(noToken.status === 403, `A change sent with the admin's cookie but without the CSRF token is refused (${noToken.status})`);
const crossSite = await fetch(`${BASE}/api/v1/business/leads`, { method: "POST", headers: { "content-type": "application/json", cookie: admin.cookie ?? "", "x-csrf-token": admin.csrf ?? "", origin: "https://evil.example" }, body: JSON.stringify({ title: "csrf test", contactName: "X Y", phone: "+971501112299", source: "PHONE" }) });
check(crossSite.status === 403, `A change from another website is refused even with the token (${crossSite.status})`);
const setCookieRes = (await fetch(`${BASE}/api/v1/auth/staff/login`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email: "admin@theroyaldoctor.com", password: "RoyalDoctor!2026" }) })).headers.getSetCookie();
const sessionCookie = setCookieRes.find((c) => c.startsWith("rd_session=")) ?? "";
if (!sessionCookie) console.log("   set-cookie:", setCookieRes.map((c) => c.split(";")[0].split("=")[0] + ";" + c.split(";").slice(1).join(";")).join(" | "));
check(/;\s*HttpOnly/i.test(sessionCookie) && /;\s*SameSite=Strict/i.test(sessionCookie), "Session cookie is HttpOnly + SameSite=Strict (scripts can't steal it, other sites can't use it)");

// ───────────── 8. other people's data & roles ─────────────
console.log("\n— Other people's data (IDOR) & roles");
const ab = await db.booking.findFirst({ where: { patient: { account: { username: "ahmed" } } } });
const ai = await db.invoice.findFirst({ where: { billedTo: { username: "ahmed" } } });
const ap = await db.patient.findFirst({ where: { account: { username: "ahmed" } } });
const al = await db.labOrder.findFirst({ where: { patient: { account: { username: "ahmed" } } } });
if (ab) check([403, 404].includes((await call(other, "GET", `/bookings/${ab.id}`)).status), "Another patient can't open Ahmed's booking");
if (ai) check([403, 404].includes((await call(other, "GET", `/invoices/${ai.id}`)).status), "…or his invoice");
if (ai) check([403, 404].includes((await call(other, "POST", `/invoices/${ai.id}/pdf-link`)).status), "…or get his invoice PDF link");
if (ap) check([403, 404].includes((await call(other, "GET", `/patients/${ap.id}`)).status), "…or his family member's record");
if (al) check([403, 404].includes((await call(other, "GET", `/lab-orders/${al.id}`)).status), "…or his lab results");
check([401, 403].includes((await call(ahmed, "GET", "/admin/settings")).status), "A patient can't open admin settings");
check([401, 403].includes((await call(ahmed, "GET", "/business/ledger-search?q=a")).status), "A patient can't search the accounts");
check([401, 403].includes((await call(finance, "GET", "/admin/settings")).status), "Finance staff can't open admin settings");
check([401, 403].includes((await call(null, "GET", "/me")).status), "Nothing personal without signing in");
const esc = await call(null, "POST", "/auth/register", { name: "Role Tester", username: `role${Date.now()}`, password: "Testing123", phone: `+97150${Math.floor(1000000 + Math.random() * 8999999)}`, role: "ADMIN" });
check(esc.status >= 400 || esc.json?.user?.role === "PATIENT", "Signing up with role=ADMIN still makes a patient");
if (esc.json?.token) {
  const me = await call({ token: esc.json.token }, "PATCH", "/me", { role: "ADMIN", name: "Role Tester" });
  const row = await db.user.findFirst({ where: { username: esc.json.user?.username } });
  check(row?.role === "PATIENT", `Editing your own profile can't make you an admin (${me.status})`);
}

// ───────────── 9. forged and tampered tokens ─────────────
console.log("\n— Tokens");
const [h, p] = (ahmed.token ?? "").split(".");
const payload = JSON.parse(Buffer.from(p, "base64url").toString());
const forgedNone = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ ...payload, role: "ADMIN" })).toString("base64url")}.`;
check((await call({ token: forgedNone }, "GET", "/admin/settings")).status === 401, "A token with alg=none is rejected");
const tampered = `${h}.${Buffer.from(JSON.stringify({ ...payload, role: "ADMIN" })).toString("base64url")}.${(ahmed.token ?? "").split(".")[2]}`;
check([401, 403].includes((await call({ token: tampered }, "GET", "/admin/settings")).status), "Changing the role inside a token breaks it");
const wrongKey = await new SignJWT({ role: "ADMIN", name: "x" }).setProtectedHeader({ alg: "HS256" }).setSubject(payload.sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode("guessed-secret"));
check((await call({ token: wrongKey }, "GET", "/me")).status === 401, "A token signed with a guessed secret is rejected");
const expired = await new SignJWT({ role: "PATIENT" }).setProtectedHeader({ alg: "HS256" }).setSubject(payload.sub).setIssuedAt(1).setExpirationTime(2).sign(new TextEncoder().encode(process.env.JWT_SECRET!));
check((await call({ token: expired }, "GET", "/me")).status === 401, "An expired token is rejected");
if (ai) {
  const link = await call(ahmed, "POST", `/invoices/${ai.id}/pdf-link`);
  const t = new URL(link.json?.url ?? `${BASE}/x?t=`).searchParams.get("t");
  check((await call({ token: t ?? "" }, "GET", "/me")).status === 401, "A 10-minute download link can't be used to sign in");
}
const secretLen = (process.env.JWT_SECRET ?? "").length;
check(secretLen >= 32, `JWT_SECRET is long enough to resist guessing (${secretLen} characters)`);

// ───────────── 10. sockets, webhooks, secrets ─────────────
console.log("\n— Real-time, webhooks, secrets");
const anon = io(BASE, { path: "/socket.io", transports: ["websocket"], reconnection: false, timeout: 3000 });
const sockOk = await new Promise<boolean>((res) => { anon.on("connect", () => res(true)); anon.on("connect_error", () => res(false)); setTimeout(() => res(false), 3500); });
anon.close();
check(!sockOk, "The live connection refuses visitors without a sign-in");
const hook = await call(null, "POST", "/webhooks/meta", { object: "page", entry: [{ changes: [{ field: "leadgen", value: { leadgen_id: "1" } }] }] });
check(hook.status === 401 || hook.status === 403 || hook.status === 503, `Fake Meta webhook calls without a valid signature are refused (${hook.status})`);
const sett = await call(admin, "GET", "/admin/settings");
check(!/"value":"[a-z]+:\/\/[^"]*:[^"@]+@/.test(sett.text) && !JSON.stringify(sett.json?.settings?.filter((s: any) => s.kind === "secret").map((s: any) => s.value)).replace(/[\["\],]/g, ""), "Saved secrets (mail password, tokens) are never sent to the browser");
check((await fetch(`${BASE}/.env`)).status === 404, "The .env file can't be downloaded");
check((await fetch(`${BASE}/storage/lab-reports/x.pdf`)).status === 404, "Uploaded files aren't reachable by a direct path");

await clean();
console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log("FAILED:\n - " + fails.join("\n - ")); process.exit(1); }
console.log("All security checks passed ✓");
process.exit(0);
