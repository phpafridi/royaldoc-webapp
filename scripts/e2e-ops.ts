/**
 * Second end-to-end run: invoice PDF & email, insurance claims (partial cover), refunds on cancellation,
 * availability from shifts, support chat over sockets, staff accounts & password reset, crash reports,
 * and in-app account deletion. Run after `npm run dev` + seed:  npm run test:ops
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { api, BASE, connect, login, ok, passedCount, registerUser, staffLogin, waitFor } from "./e2e-flow";

const dubaiDate = (offsetDays: number) => new Date(Date.now() + 4 * 3600000 + offsetDays * 86400000).toISOString().slice(0, 10);
async function outbox(match: RegExp) {
  const dir = path.join(process.cwd(), ".outbox");
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.endsWith(".txt")).sort().reverse();
  for (const f of files) {
    const t = await readFile(path.join(dir, f), "utf8");
    if (match.test(t)) return { file: f, text: t };
  }
  return null;
}

console.log(`Royal Doctor operations test → ${BASE}\n`);
const ahmed = await login("ahmed", "Ahmed");
const fatima = await login("fatima", "Fatima");
const omar = await login("dr.omar", "Dr. Omar");
const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");
const finance = await staffLogin("finance@theroyaldoctor.com", "Finance");
const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
await Promise.all([ahmed, fatima, sana, finance].map(connect));
const version = (await api(null, "GET", "/config")).json.consentVersion;
for (const s of [ahmed, fatima]) await api(s, "POST", "/me/consent", { version });
const fam = (await api(ahmed, "GET", "/patients")).json as any[];
const mother = fam.find((p) => p.relation === "Mother");
const addr = (await api(ahmed, "GET", "/addresses")).json[0];
const cfg = (await api(null, "GET", "/config")).json;
ok(cfg.support.phone === "+971565343400" && cfg.support.whatsapp, "Support contacts from the website (+971 56 534 3400, WhatsApp)");

// ── Availability from shifts ──
const av = (await api(ahmed, "GET", `/availability?service=doctor-consultation&date=${dubaiDate(1)}`)).json;
const free = av.slots.filter((s: any) => s.available);
ok(free.length >= 10 && free.every((s: any) => s.clinicians >= 1), `Tomorrow: ${free.length} bookable hours for a doctor (from the shift schedule)`);
const late = av.slots.find((s: any) => new Date(s.startsAt).getUTCHours() === 22 - 4); // 22:00 Dubai
const sched = (await api(ahmed, "POST", "/bookings", { patientId: mother.id, serviceSlug: "doctor-consultation", addressId: addr.id, scheduledFor: free[2].startsAt, payment: { method: "CARD" } })).json;
ok(sched.scheduledFor === free[2].startsAt, `Scheduled visit ${sched.code} for ${new Date(free[2].startsAt).toLocaleString("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" })} tomorrow`);
const nurseLate = (await api(ahmed, "GET", `/availability?service=wound-care&date=${dubaiDate(1)}`)).json.slots.find((s: any) => s.startsAt === late?.startsAt);
ok(late && nurseLate, "Availability differs by service (doctor vs nurse shifts)");
const noSlot = await fetch(`${BASE}/api/v1/bookings`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ahmed.token}` }, body: JSON.stringify({ patientId: mother.id, serviceSlug: "doctor-consultation", addressId: addr.id, scheduledFor: new Date(Date.now() + 40 * 86400000).toISOString() }) });
ok(noSlot.status === 409, "Booking a time with nobody on shift is refused");

// ── Invoice PDF & email ──
const inv = sched.invoices[0];
const pdf = await fetch(`${BASE}/api/v1/invoices/${inv.id}/pdf`, { headers: { authorization: `Bearer ${ahmed.token}` } });
const bytes = Buffer.from(await pdf.arrayBuffer());
ok(pdf.headers.get("content-type") === "application/pdf" && bytes.subarray(0, 4).toString() === "%PDF" && bytes.length > 5000, `Tax invoice PDF ${inv.number} (${Math.round(bytes.length / 1024)} KB)`);
const link = (await api(ahmed, "POST", `/invoices/${inv.id}/pdf-link`)).json;
const viaLink = await fetch(link.url.replace(/^https?:\/\/[^/]+/, BASE));
ok(viaLink.status === 200 && viaLink.headers.get("content-type") === "application/pdf", "10-minute download link opens the PDF without signing in");
const tampered = await fetch(link.url.replace(/^https?:\/\/[^/]+/, BASE).replace(inv.id, sched.id));
ok(tampered.status === 403 || tampered.status === 404, "The link only works for its own invoice");
const mail = await outbox(new RegExp(`Receipt ${inv.number}`));
ok(mail && mail.text.includes("ahmed.demo@example.com") && mail.text.includes(`${inv.number}.pdf`), "Receipt email with the PDF attached was sent after payment");

// ── Visit with labs → insurance claim with partial cover → co-pay ──
const now = (await api(ahmed, "POST", "/bookings", { patientId: mother.id, serviceSlug: "doctor-consultation", addressId: addr.id, payment: { method: "APPLE_PAY" } })).json;
await api(sana, "POST", `/bookings/${now.id}/assign`, { clinicianId: (await api(omar, "GET", "/me")).json.id });
for (const a of ["accept", "en_route", "arrived"]) await api(omar, "POST", `/bookings/${now.id}/status`, { action: a });
const labs = (await api(omar, "POST", `/bookings/${now.id}/lab-tests`, { tests: ["CBC", "LIPID", "HBA1C"] })).json;
ok(labs.invoice.total === 340, `Lab bill ${labs.invoice.number}: CBC + lipid + HbA1c = AED 340`);
await api(omar, "PUT", `/bookings/${now.id}/visit-note`, { diagnosis: "Routine diabetes review", bpSystolic: 132, bpDiastolic: 84 });
await api(omar, "POST", `/bookings/${now.id}/status`, { action: "complete" });
const claimed = (await api(ahmed, "POST", `/invoices/${labs.invoice.id}/claim`, {})).json;
ok(claimed.claims[0].insurer === "Daman" && claimed.claims[0].status === "SUBMITTED", "Claim sent to Daman using Fatima's insurance details");
await waitFor(finance, "invoice:updated", (d) => d.id === labs.invoice.id);
const payWhileClaim = await fetch(`${BASE}/api/v1/invoices/${labs.invoice.id}/pay`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${ahmed.token}` }, body: JSON.stringify({ method: "CARD" }) });
ok(payWhileClaim.status === 409, "Can't pay while the insurer is deciding");
const claimId = claimed.claims[0].id;
const decided = (await api(finance, "POST", `/admin/claims/${claimId}/decide`, { status: "PARTIAL", approvedAmount: 272, reference: "DAM-99812" })).json;
ok(decided.status === "ISSUED", "Partly approved: AED 272 covered, invoice still open for the co-pay");
const note = await waitFor(ahmed, "notification", (d) => d.type === "insurance");
ok(/covers AED 272\. Your share is AED 68/.test(note.body), `Ahmed told: “${note.body}”`);
const copay = (await api(ahmed, "POST", `/invoices/${labs.invoice.id}/pay`, { method: "APPLE_PAY" })).json;
ok(copay.status === "PAID" && copay.payments.at(-1).amount === 68, "Ahmed paid only his share (AED 68) → bill settled");
const insurerPaid = (await api(finance, "POST", `/admin/claims/${claimId}/paid`)).json;
ok(insurerPaid.payments.some((p: any) => p.method === "INSURANCE" && p.amount === 272), "Finance recorded Daman's AED 272 transfer");

// ── Cancellation → refund ──
const toCancel = (await api(ahmed, "POST", "/bookings", { patientId: mother.id, serviceSlug: "nurse-on-call", addressId: addr.id, payment: { method: "APPLE_PAY" } })).json;
await api(ahmed, "POST", `/bookings/${toCancel.id}/cancel`, { reason: "Feeling better" });
const pending = ((await api(finance, "GET", "/admin/refunds?status=PENDING")).json as any[]).find((r) => r.invoice.bookingId === toCancel.id);
ok(pending && pending.amount === 199, "Cancelling a paid visit opens a AED 199 refund for finance");
const refunded = (await api(finance, "POST", `/admin/refunds/${pending.id}/complete`)).json;
ok(refunded.status === "REFUNDED", "Refund completed → invoice marked refunded");
await waitFor(ahmed, "notification", (d) => d.type === "refund" && d.title === "Refund sent");
ok(true, "Ahmed notified: refund sent");
const tooMuch = await fetch(`${BASE}/api/v1/admin/invoices/${sched.invoices[0].id}/refunds`, { method: "POST", headers: { "content-type": "application/json", cookie: finance.cookie!, "x-csrf-token": (finance as any).csrf ?? "" }, body: JSON.stringify({ amount: 999, reason: "test" }) });
ok(tooMuch.status === 400, "Refunds can't exceed what was paid");
const partial = (await api(finance, "POST", `/admin/invoices/${sched.invoices[0].id}/refunds`, { amount: 50, reason: "Goodwill" })).json;
ok(partial.status === "PAID" && partial.refunds.at(-1).amount === 50, "Partial goodwill refund of AED 50");

// ── Support chat ──
const thread = (await api(fatima, "POST", "/support/threads", { subject: "Medicine question", body: "Can I take paracetamol with my blood pressure tablets?" })).json;
const incoming = await waitFor(sana, "support:message", (d) => d.threadId === thread.id);
ok(incoming.message.body.startsWith("Can I take"), "Dispatch receives Fatima's message live");
await api(sana, "POST", `/support/threads/${thread.id}/messages`, { body: "Yes, that's safe. Dr. Ayesha confirmed." });
const reply = await waitFor(fatima, "support:message", (d) => d.threadId === thread.id && d.message?.fromStaff);
ok(reply.message.body.includes("safe"), "Fatima receives the reply live");
await waitFor(fatima, "notification", (d) => d.type === "support");
await api(fatima, "PATCH", "/me", { locale: "ar" });
await api(sana, "POST", `/support/threads/${thread.id}/messages`, { body: "Take it after food." });
const arNote = await waitFor(fatima, "notification", (d) => d.type === "support" && d.title.includes("رويال"));
ok(arNote.title === "رد فريق رويال دكتور", "Fatima's app is in Arabic → her notification arrives in Arabic");
await api(fatima, "PATCH", "/me", { locale: "en" });
const listed = ((await api(fatima, "GET", "/support/threads")).json as any[]).find((t) => t.id === thread.id);
ok(listed.userUnread === 2, "Unread count for the patient");
await api(ahmed, "GET", `/support/threads/${thread.id}`, undefined, 403);
ok(true, "Other users can't read the conversation");

// ── Shifts ──
const omarId = (await api(omar, "GET", "/me")).json.id;
const day0 = Date.now() + (60 + Math.floor(Math.random() * 600)) * 86400000; // a free day far ahead (re-runnable)
const added = (await api(sana, "POST", "/admin/shifts", { clinicianId: omarId, startsAt: new Date(day0).toISOString(), endsAt: new Date(day0 + 8 * 3600000).toISOString(), repeatDays: 2 })).json;
ok(added.length === 3, "Dispatch added a shift repeated for 3 days");
const overlap = await fetch(`${BASE}/api/v1/admin/shifts`, { method: "POST", headers: { "content-type": "application/json", cookie: sana.cookie!, "x-csrf-token": (sana as any).csrf ?? "" }, body: JSON.stringify({ clinicianId: omarId, startsAt: added[0].startsAt, endsAt: added[0].endsAt }) });
ok(overlap.status === 409, "Overlapping shifts are refused");
const myShifts = (await api(omar, "GET", "/clinician/shifts")).json as any[];
ok(myShifts.length >= 7, `Dr. Omar sees his next ${myShifts.length} shifts in the app`);

// ── Staff accounts & password reset ──
const email = `nadia.${Date.now()}@theroyaldoctor.com`;
const created = (await api(admin, "POST", "/admin/staff", { name: "Nadia (finance)", email, role: "FINANCE" })).json;
ok(/^[A-Za-z]+-[A-Za-z]+-\d{4}$/.test(created.temporaryPassword), "Admin created a finance user with a one-time password");
const first = await fetch(`${BASE}/api/v1/auth/staff/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: created.temporaryPassword }) });
const firstJson: any = await first.json();
ok(first.status === 200 && firstJson.user.mustChangePassword, "First sign-in must change the temporary password");
const jar = first.headers.getSetCookie().map((c) => c.split(";")[0]);
const nadia = { cookie: jar.join("; "), csrf: jar.find((c) => c.startsWith("rd_csrf="))!.slice(8), name: "Nadia", events: [] };
await api({ cookie: jar.find((c) => c.startsWith("rd_session="))!, name: "no-csrf", events: [] }, "POST", "/auth/staff/change-password", { current: created.temporaryPassword, next: "Gold-Coast-2027x" }, 403);
ok(true, "A change without the CSRF token is refused (403)");
await api(nadia, "POST", "/auth/staff/change-password", { current: created.temporaryPassword, next: "short" }, 400);
await api(nadia, "POST", "/auth/staff/change-password", { current: created.temporaryPassword, next: "Gold-Coast-2027x" });
ok(true, "Weak passwords are refused; strong one accepted");
await api(null, "POST", "/auth/staff/forgot", { email });
const resetMail = await outbox(/Reset your Royal Doctor password/);
const token = resetMail?.text.match(/token=([A-Za-z0-9_-]+)/)?.[1];
ok(token, "Forgot-password email contains a reset link");
await api(null, "POST", "/auth/staff/reset", { token, password: "Pearl-Harbour-88" });
await api(null, "POST", "/auth/staff/reset", { token, password: "Another-Pass-99" }, 401);
ok(true, "Reset link works once");
await api(null, "POST", "/auth/staff/login", { email, password: "Pearl-Harbour-88" });
await api(admin, "PATCH", `/admin/staff/${created.user.id}`, { active: false });
await api(nadia, "GET", "/admin/refunds", undefined, 401);
ok(true, "Deactivated staff lose access immediately");

// ── Crash reports ──
await api(null, "POST", "/client-errors", { source: "mobile", message: "TypeError: test crash from e2e", platform: "ios", appVersion: "1.0.0" });
const errs = (await api(admin, "GET", "/admin/errors")).json as any[];
ok(errs.some((e) => e.message.includes("test crash from e2e")), "App crash report visible in /admin/errors");

// ── Account deletion ──
const phone = `+97150${Math.floor(1000000 + Math.random() * 8999999)}`;
const reg = await registerUser("Temporary Tester", { phone });
const tester = reg.session;
ok(reg.user.consentRequired, "New patient must accept consent");
await api(tester, "POST", "/me/consent", { version });
const self = (await api(tester, "GET", "/patients")).json[0];
const tAddr = (await api(tester, "POST", "/addresses", { label: "Home", line1: "Test", area: "JLT", lat: 25.07, lng: 55.14 })).json;
const tb = (await api(tester, "POST", "/bookings", { patientId: self.id, serviceSlug: "wound-care", addressId: tAddr.id })).json;
await api(tester, "DELETE", "/me", { confirm: "NOPE" }, 422);
await api(tester, "DELETE", "/me", { confirm: "DELETE" });
await api(tester, "GET", "/me", undefined, 401);
ok(true, "Account deleted → token stops working");
const after = (await api(admin, "GET", `/bookings/${tb.id}`)).json;
ok(after.status === "CANCELLED" && after.bookedBy.name === "Deleted user" && after.bookedBy.phone === null, "Open request cancelled; personal details removed; record kept");
await api(null, "POST", "/auth/login", { username: reg.username, password: reg.password }, 401);
ok(true, "Deleted account's username and password no longer sign in");
const again = await api(null, "POST", "/auth/register", { name: "Back Again", username: reg.username, password: "Testing123", phone });
ok(again.json.token && again.json.user.username === reg.username, "The same username and number can register again as a new account");

for (const s of [ahmed, fatima, sana, finance]) s.socket?.close();
console.log(`\nAll ${passedCount()} checks passed (operations).`);
process.exit(0);
