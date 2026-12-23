/**
 * Lab report files: lab staff upload the lab's own report; patients download it once released; nobody else can.
 * Needs a lab order with results released (RESULTED). Run: npm run test:labfiles
 */
import { BASE, login, ok, registerUser, staffLogin, type Session } from "./e2e-flow";

async function call(s: Session | null, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", origin: BASE, ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const { db } = await import("../src/server/db");
const order = await db.labOrder.findFirst({ where: { status: "RESULTED" }, include: { patient: { include: { account: true } } } });
if (!order) { console.log("No released lab order in this database"); process.exit(1); }
const owner = order.patient.account;
const lab = await staffLogin("lab@theroyaldoctor.com", "Lab");
const fin = await staffLogin("finance@theroyaldoctor.com", "Finance").catch(() => null);
const patient = await login(owner.username!, owner.name);
const stranger = (await registerUser("Samira Haddad")).session;
const doctor = await login("dr.ayesha", "Ayesha");

const pdf = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n");
const png = Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010806000000" + "1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082", "hex");

// upload
const up = await call(lab, "POST", `/lab-orders/${order.id}/files`, { name: "LR-26-1187 Al Borj lab report.pdf", type: "application/pdf", data: pdf.toString("base64") });
ok(up.status === 200 && up.json.id, `Lab staff upload the lab's PDF report to ${order.code}`);
const up2 = await call(lab, "POST", `/lab-orders/${order.id}/files`, { name: "page 2", type: "image/png", data: png.toString("base64") });
ok(up2.status === 200 && up2.json.name === "page 2.png", "…and a photo of page 2 (file name gets its extension)");
ok((await call(lab, "POST", `/lab-orders/${order.id}/files`, { name: "x.pdf", type: "application/pdf", data: Buffer.from("MZ this is a program").toString("base64") })).status === 400, "A file that isn't really a PDF is refused");
ok((await call(lab, "POST", `/lab-orders/${order.id}/files`, { name: "x.html", type: "text/html", data: Buffer.from("<script>").toString("base64") })).status === 400, "Other file types (HTML, programs) are refused");
if (fin) ok((await call(fin, "POST", `/lab-orders/${order.id}/files`, { name: "a.pdf", type: "application/pdf", data: pdf.toString("base64") })).status === 403, "Finance staff can't upload lab reports");
ok((await call(patient, "POST", `/lab-orders/${order.id}/files`, { name: "a.pdf", type: "application/pdf", data: pdf.toString("base64") })).status === 403, "Patients can't upload lab reports");

// patient sees and downloads (released)
const seen = await call(patient, "GET", `/lab-orders/${order.id}`);
ok(seen.json.files?.length === 2, "The patient sees both files with their results");
const link = await call(patient, "POST", `/lab-orders/${order.id}/files/${up.json.id}/link`);
ok(link.status === 200 && link.json.path.includes("?t="), "The app gets a 10-minute link");
const dl = await fetch(`${BASE}${link.json.path}`);
const body = Buffer.from(await dl.arrayBuffer());
ok(dl.status === 200 && dl.headers.get("content-type") === "application/pdf" && body.equals(pdf), "Opening the link gives back the exact PDF");
ok((dl.headers.get("content-disposition") ?? "").includes("Al%20Borj"), "Saved with its real file name");
const dl2 = await fetch(`${BASE}${link.json.path}&download=1`);
ok((dl2.headers.get("content-disposition") ?? "").startsWith("attachment"), "Download mode saves the file instead of showing it");
ok((await fetch(`${BASE}/api/v1/lab-orders/${order.id}/files/${up2.json.id}?t=${link.json.path.split("t=")[1]}`)).status === 403, "A link for one file can't open another");
ok((await fetch(`${BASE}/api/v1/lab-orders/${order.id}/files/${up.json.id}`)).status === 401, "No sign-in, no link: refused");
ok((await fetch(`${BASE}/api/v1/lab-orders/${order.id}/files/${up.json.id}?t=bad.token.here`)).status === 403, "A fake link is refused");
if (stranger) ok((await call(stranger, "POST", `/lab-orders/${order.id}/files/${up.json.id}/link`)).status === 403, "Another patient can't get a link");
ok((await call(doctor, "POST", `/lab-orders/${order.id}/files/${up.json.id}/link`)).status === 200, "The doctor who ordered the tests can open it");
const views = await db.auditLog.count({ where: { entity: "LabReportFile", entityId: up.json.id, action: "view" } });
ok(views >= 2, `Every opening is in the audit log (${views})`);

// not released yet → hidden from the patient
await db.labOrder.update({ where: { id: order.id }, data: { status: "IN_LAB" } });
const hidden = await call(patient, "GET", `/lab-orders/${order.id}`);
ok(Array.isArray(hidden.json.files) && hidden.json.files.length === 0, "Before release the patient doesn't see the files");
ok((await call(patient, "POST", `/lab-orders/${order.id}/files/${up.json.id}/link`)).status === 403, "…and can't get a link");
ok((await call(doctor, "POST", `/lab-orders/${order.id}/files/${up.json.id}/link`)).status === 200, "The doctor still can");
await db.labOrder.update({ where: { id: order.id }, data: { status: "RESULTED" } });

// remove
ok((await call(patient, "DELETE", `/lab-orders/${order.id}/files/${up2.json.id}`)).status === 403, "Patients can't remove files");
ok((await call(lab, "DELETE", `/lab-orders/${order.id}/files/${up2.json.id}`)).status === 200, "Lab staff remove a wrong page");
ok(!(await db.labReportFile.findUnique({ where: { id: up2.json.id } })), "…it's gone");
ok((await call(lab, "DELETE", `/lab-orders/${order.id}/files/${up.json.id}`)).status === 200, "Test file cleaned up");
console.log("\nAll lab report file checks passed ✓");
process.exit(0);
