/**
 * Third end-to-end run: admin Settings (business details, VAT, secrets) and the full
 * services & lab-tests editor. Run after `npm run dev` + seed:  npm run test:admin
 */
import { BASE, login, ok, passedCount, staffLogin } from "./e2e-flow";

type S = { token?: string; cookie?: string; csrf?: string } | null;
/** Like the shared api() helper, but returns the status instead of throwing, so refusals can be checked. */
async function api(s: S, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

console.log(`Royal Doctor admin test → ${BASE}\n`);
const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const finance = await staffLogin("finance@theroyaldoctor.com", "Finance");
const ahmed = await login("ahmed", "Ahmed");
const stamp = Date.now().toString(36).toUpperCase().slice(-5);

// ── Registration & sign-in (username + password) ──
const un = `amina.${stamp.toLowerCase()}`;
ok((await api(null, "POST", "/auth/otp/request", { phone: "+971500000001" })).status === 404, "Phone one-time codes are switched off");
const PH = () => `+97150${Math.floor(1000000 + Math.random() * 8999999)}`;
const weak = await api(null, "POST", "/auth/register", { name: "Amina K", username: un, password: "short1", phone: PH() });
ok(weak.status === 400, `Weak password refused: ${weak.json?.error?.message}`);
ok((await api(null, "POST", "/auth/register", { name: "Amina K", username: "a b", password: "Testing123", phone: PH() })).status === 400, "Invalid username refused");
const noPhone = await api(null, "POST", "/auth/register", { name: "Amina K", username: un, password: "Garden2026x" });
ok(noPhone.status === 400 && /Mobile number/.test(noPhone.json.error.message), `Mobile number is required: ${noPhone.json.error.message}`);
ok((await api(null, "POST", "/auth/register", { name: "Amina K", username: un, password: "Garden2026x", phone: "+923001234567" })).status === 400, "Non-UAE mobile refused");
ok((await api(null, "POST", "/auth/register", { name: "Amina K", username: un, password: "password123", phone: PH() })).status === 400, "Common password refused");
ok((await api(null, "POST", "/auth/register", { name: "Amina K", username: un, password: `${un}9`, phone: PH() })).status === 400, "Password containing the username refused");
ok((await api(null, "POST", "/auth/register", { name: "Amina 123", username: un, password: "Garden2026x", phone: PH() })).status === 400, "Name with numbers refused");
const reg = await api(null, "POST", "/auth/register", { name: "Amina K", username: un.toUpperCase(), password: "Garden2026x", phone: PH(), email: "" });
ok(reg.status === 200 && reg.json.token && reg.json.user.username === un && reg.json.user.role === "PATIENT" && reg.json.user.profileRequired === true, `Registered @${un} → signed in, first-time profile requested`);
const amina = { token: reg.json.token as string };
ok((await api(amina, "GET", "/patients")).json.some((p: any) => p.relation === "Self" && p.name === "Amina K"), "New account has its own patient record for bookings");
ok((await api(null, "POST", "/auth/register", { name: "Other", username: un, password: "Testing123", phone: PH() })).status === 409, "Username already taken is refused");
ok((await api(null, "POST", "/auth/register", { name: "Other", username: `x${stamp.toLowerCase()}`, password: "Testing123", phone: "+971500000001" })).status === 409, "A mobile number already registered is refused");
ok((await api(null, "POST", "/auth/login", { username: un, password: "wrong-pass1" })).status === 401, "Wrong password → 401");
ok((await api(null, "POST", "/auth/login", { username: ` ${un.toUpperCase()} `, password: "Garden2026x" })).status === 200, "Sign in works (username not case-sensitive)");
ok((await api(null, "POST", "/auth/login", { username: "admin@theroyaldoctor.com", password: process.env.SEED_STAFF_PASSWORD ?? "RoyalDoctor!2026" })).status === 401, "Staff can't sign in to the mobile app");
ok((await api(amina, "POST", "/me/password", { current: "nope", next: "Newpass2026" })).status === 401, "Change password needs the current one");
ok((await api(amina, "POST", "/me/password", { current: "Garden2026x", next: "Newpass2026" })).status === 200 && (await api(null, "POST", "/auth/login", { username: un, password: "Newpass2026" })).status === 200, "Changed password works");
const found = (await api(admin, "GET", `/admin/users?q=${un}`)).json;
ok(found.length === 1 && found[0].username === un && !("passwordHash" in found[0]), "Admin finds the account in App accounts (no password data sent)");
const rp = await api(admin, "POST", `/admin/users/${found[0].id}/password`);
ok(rp.status === 200 && (await api(null, "POST", "/auth/login", { username: un, password: rp.json.password })).status === 200, `Admin reset → temporary password ${rp.json.password} works`);
ok((await api(null, "POST", "/auth/login", { username: un, password: "Newpass2026" })).status === 401, "…and the old password stops working");
for (let i = 0; i < 5; i++) await api(null, "POST", "/auth/login", { username: un, password: "guess-" + i });
const locked = await api(null, "POST", "/auth/login", { username: un, password: rp.json.password });
ok(locked.status === 429, `5 wrong passwords lock the account even for the right password: ${locked.json?.error?.message}`);
const staffBad = [];
for (let i = 0; i < 5; i++) staffBad.push((await api(null, "POST", "/auth/staff/login", { email: "lab@theroyaldoctor.com", password: "nope-" + i })).status);
ok((await api(null, "POST", "/auth/staff/login", { email: "lab@theroyaldoctor.com", password: process.env.SEED_STAFF_PASSWORD ?? "RoyalDoctor!2026" })).status === 429, "Staff sign-in has the same lockout");
const foreign = await fetch(`${BASE}/api/v1/auth/login`, { method: "POST", headers: { "content-type": "application/json", origin: "https://evil.example" }, body: JSON.stringify({ username: "ahmed", password: "Demo2026" }) });
ok(foreign.status === 403, "Sign-in requests from other websites are refused");
const hdr = await fetch(`${BASE}/api/v1/config`);
ok(hdr.headers.get("x-frame-options") === "DENY" && hdr.headers.get("x-content-type-options") === "nosniff", "Security headers are set (no framing, no sniffing)");
const docUser = `dr.test${stamp.toLowerCase()}`;
const doc = await api(admin, "POST", "/admin/clinicians", { name: "Dr. Test", phone: `+97150${Math.floor(1000000 + Math.random() * 8999999)}`, type: "DOCTOR", licenseNo: `DHA-T-${stamp}`, username: docUser, password: "Clinic2026" });
const docLogin = await api(null, "POST", "/auth/login", { username: docUser, password: "Clinic2026" });
ok(doc.status === 200 && docLogin.status === 200 && docLogin.json.user.role === "CLINICIAN", `Admin-added clinician signs in as @${docUser}`);
await api(admin, "PATCH", `/admin/clinicians/${doc.json.id}`, { active: false });

// ── Settings ──
const s0 = (await api(admin, "GET", "/admin/settings")).json;
ok(s0.settings.length >= 15 && s0.system.length >= 4, `Settings page: ${s0.settings.length} editable settings + server info`);
ok((await api(finance, "GET", "/admin/settings")).status === 403, "Only admins can open Settings");
const KEYS = ["company.name", "support.phone", "billing.vatRate", "mail.smtpUrl"];
await api(admin, "PUT", "/admin/settings", { changes: Object.fromEntries(KEYS.map((k) => [k, null])) });
let r = await api(admin, "PUT", "/admin/settings", { changes: { "company.name": "Royal Doctor Test LLC", "support.phone": "+971500009999", "billing.vatRate": "10", "mail.smtpUrl": "smtp://user:supersecret@mail.example.com:587" } });
ok(r.status === 200, "Saved company name, support phone, VAT 10% and SMTP password");
const smtp = r.json.settings.find((x: any) => x.key === "mail.smtpUrl");
ok(smtp.isSet && !JSON.stringify(r.json).includes("supersecret"), "SMTP password is stored encrypted and never sent back to the browser");
const cfg = (await api(null, "GET", "/config")).json;
ok(cfg.company === "Royal Doctor Test LLC" && cfg.support.phone === "+971500009999", "The app sees the new company name and phone immediately (no restart)");
const bad = await api(admin, "PUT", "/admin/settings", { changes: { "billing.vatRate": "150", "support.email": "not-an-email" } });
ok(bad.status === 400, `Invalid values are refused: ${bad.json?.error?.message ?? bad.status}`);
ok((await api(admin, "PUT", "/admin/settings", { changes: { "nope.key": "x" } })).status === 400, "Unknown settings are refused");

// ── Services editor ──
const svc = (await api(admin, "POST", "/admin/services", { name: `Physio Session ${stamp}`, nameAr: "جلسة علاج طبيعي", description: "Home physiotherapy", descriptionAr: "علاج طبيعي في المنزل", category: "Therapy", priceAed: 250, durationMin: 50, clinicianType: "PHYSIO", active: true })).json;
ok(svc.id && svc.slug.startsWith("physio-session"), `Added a new service "${svc.name}" (${svc.slug})`);
let list = (await api(ahmed, "GET", "/services")).json as any[];
const pub = list.find((x) => x.id === svc.id);
ok(pub && pub.nameAr === "جلسة علاج طبيعي" && Number(pub.priceAed) === 250, "It appears in the patient app with its Arabic name and price");
await api(admin, "PATCH", `/admin/services/${svc.id}`, { priceAed: 275, durationMin: 60, name: `Physiotherapy ${stamp}` });
list = (await api(ahmed, "GET", "/services")).json as any[];
ok(list.find((x) => x.id === svc.id)?.name === `Physiotherapy ${stamp}` && Number(list.find((x) => x.id === svc.id).priceAed) === 275, "Edits (name, price, duration) show in the app");
await api(admin, "PATCH", `/admin/services/${svc.id}`, { active: false });
list = (await api(ahmed, "GET", "/services")).json as any[];
ok(!list.some((x) => x.id === svc.id), "Switched-off service is hidden from patients");
ok((await api(admin, "DELETE", `/admin/services/${svc.id}`)).status === 200, "An unused service can be deleted");
const used = (await api(admin, "GET", "/admin/services")).json.find((x: any) => x._count.bookings > 0);
const del = await api(admin, "DELETE", `/admin/services/${used.id}`);
ok(del.status === 409, `A service with bookings can't be deleted (switch it off instead)`);

// ── VAT setting applies to new bills ──
const fam = (await api(ahmed, "GET", "/patients")).json as any[];
const addr = (await api(ahmed, "GET", "/addresses")).json[0];
const bk = (await api(ahmed, "POST", "/bookings", { patientId: fam[0].id, serviceSlug: "nurse-on-call", addressId: addr.id, payment: { method: "CARD" } })).json;
const inv = bk.invoices?.[0];
ok(inv && Number(inv.total) === 218.9, `New bill uses the VAT rate from Settings: 199 + 10% VAT = ${inv ? Number(inv.total) : "?"} AED`);
await api(ahmed, "POST", `/bookings/${bk.id}/cancel`, { reason: "test" });

// ── Lab tests editor ──
const code = `T${stamp}`;
const lt = await api(admin, "POST", "/admin/lab-tests", {
  code, name: "Iron studies", nameAr: "دراسة الحديد", sampleType: "Blood", priceAed: 180, turnaroundHours: 24, active: true,
  components: [
    { name: "Serum iron", unit: "µg/dL", refLow: 60, refHigh: 170, qualitative: false },
    { name: "TIBC", unit: "µg/dL", refLow: 240, refHigh: 450, qualitative: false },
    { name: "Transferrin saturation", unit: "%", refLow: 20, refHigh: 50, qualitative: false },
  ],
});
ok(lt.status === 200 && lt.json.components.length === 3, `Added lab test ${code} with 3 values, units and normal ranges`);
const catalog = (await api(ahmed, "GET", "/lab-tests")).json as any[];
ok(catalog.some((x) => x.code === code && x.nameAr === "دراسة الحديد"), "Clinicians can now order it (in the test list, with Arabic name)");
ok((await api(admin, "POST", "/admin/lab-tests", { ...lt.json, components: [{ name: "x", qualitative: false }] })).status === 409, "Duplicate test codes are refused");
const badRange = await api(admin, "PATCH", `/admin/lab-tests/${lt.json.id}`, { ...lt.json, components: [{ name: "Serum iron", refLow: 200, refHigh: 100, qualitative: false }] });
ok(badRange.status === 400, "A normal range with low above high is refused");
const comps = lt.json.components;
const up = await api(admin, "PATCH", `/admin/lab-tests/${lt.json.id}`, {
  code, name: "Iron studies (full)", nameAr: "دراسة الحديد", sampleType: "Blood", priceAed: 195, turnaroundHours: 12, active: true,
  components: [
    { id: comps[2].id, name: "Transferrin saturation", unit: "%", refLow: 15, refHigh: 50, qualitative: false },
    { id: comps[0].id, name: "Serum iron", unit: "µg/dL", refLow: 65, refHigh: 175, qualitative: false },
    { name: "Ferritin", unit: "ng/mL", refLow: 15, refHigh: 150, qualitative: false },
  ],
});
const names = up.json.components.map((c: any) => c.name).join(", ");
ok(up.status === 200 && names === "Transferrin saturation, Serum iron, Ferritin" && Number(up.json.components[1].refLow) === 65, `Edited values: reordered, range changed, TIBC removed, Ferritin added → ${names}`);
ok(Number(up.json.priceAed) === 195 && up.json.turnaroundHours === 12, "Price and turnaround updated");
ok((await api(admin, "PATCH", `/admin/lab-tests/${lt.json.id}`, { active: false })).status === 200 && !(await api(ahmed, "GET", "/lab-tests")).json.some((x: any) => x.code === code), "Switched-off test can't be ordered");
ok((await api(admin, "DELETE", `/admin/lab-tests/${lt.json.id}`)).status === 200, "An unused test can be deleted");
const audit = (await api(admin, "GET", "/admin/audit")).json as any[];
ok(["Settings", "Service", "LabTest", "User"].every((e) => audit.some((a) => a.entity === e)), "Every change is in the audit log");

// restore settings
await api(admin, "PUT", "/admin/settings", { changes: Object.fromEntries(KEYS.map((k) => [k, null])) });
ok((await api(null, "GET", "/config")).json.company !== "Royal Doctor Test LLC", "Reset to default puts the .env value back");

console.log(`\n✓ ${passedCount()} admin checks passed`);
process.exit(0);
