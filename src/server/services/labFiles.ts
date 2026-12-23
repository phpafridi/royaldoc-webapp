/**
 * The lab's own report (scan, photo or PDF) attached to a lab order as proof of the test.
 *  - Lab staff and admins upload / remove (JPG, PNG, WebP or PDF, checked by content, 10 MB each, up to 10 per order).
 *  - Patients (and their family account) can open it once the results are released; clinicians who
 *    ordered or saw the patient can open it any time. Every opening is in the audit log.
 *  - Files live outside the web root; the app gets a 10-minute link, like invoice PDFs.
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { db } from "../db";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { getLabOrder } from "./labs";
import { isStaff } from "./access";

const DIR = path.join(process.cwd(), "storage", "lab-reports");
const MAX = 10 * 1024 * 1024;
const KINDS: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  "image/webp": { ext: "webp", magic: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
  "application/pdf": { ext: "pdf", magic: (b) => b.subarray(0, 5).toString() === "%PDF-" },
};
const UPLOADERS = ["ADMIN", "LAB"];
const released = (status: string) => status === "RESULTED" || status === "REVIEWED";
const cleanName = (n: string, ext: string) => {
  const base = n.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "lab-report";
  return base.toLowerCase().endsWith(`.${ext}`) || (ext === "jpg" && /\.jpe?g$/i.test(base)) ? base : `${base}.${ext}`;
};

export async function uploadLabFile(u: AuthUser, orderId: string, input: { name: string; type: string; data: string }, ip?: string | null) {
  if (!UPLOADERS.includes(u.role)) throw forbidden("Only lab staff can upload lab reports");
  const o = await db.labOrder.findUnique({ where: { id: orderId }, include: { _count: { select: { files: true } } } });
  if (!o) throw notFound("Lab order");
  if (o.status === "CANCELLED") throw conflict("This lab order was cancelled");
  if (o._count.files >= 10) throw badRequest("Up to 10 files per lab order — remove one first");
  const k = KINDS[input.type];
  if (!k) throw badRequest("Upload the lab report as a PDF or a photo (JPG, PNG, WebP)");
  const buf = Buffer.from(input.data, "base64");
  if (!buf.length) throw badRequest("The file is empty");
  if (buf.length > MAX) throw badRequest("The file is too large (10 MB max) — scan at a lower resolution or upload a PDF");
  if (!k.magic(buf)) throw badRequest("That file isn't a real PDF or image");
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  const stored = `${randomUUID()}.${k.ext}`;
  await writeFile(path.join(DIR, stored), buf, { mode: 0o600 });
  const f = await db.labReportFile.create({ data: { orderId, name: cleanName(input.name, k.ext), type: input.type, size: buf.length, path: stored, uploadedById: u.id } });
  await audit(u.id, "upload", "LabReportFile", f.id, { order: o.code, name: f.name, size: f.size }, ip);
  return { id: f.id, name: f.name, type: f.type, size: f.size, createdAt: f.createdAt };
}

export async function deleteLabFile(u: AuthUser, orderId: string, fileId: string, ip?: string | null) {
  if (!UPLOADERS.includes(u.role)) throw forbidden("Only lab staff can remove lab reports");
  const f = await db.labReportFile.findFirst({ where: { id: fileId, orderId }, include: { order: true } });
  if (!f) throw notFound("File");
  await db.labReportFile.delete({ where: { id: f.id } });
  await unlink(path.join(DIR, path.basename(f.path))).catch(() => undefined);
  await audit(u.id, "delete", "LabReportFile", f.id, { order: f.order.code, name: f.name, releasedToPatient: released(f.order.status) }, ip);
  return { ok: true };
}

/** Checks the person may open this file (same rules as the results themselves). */
export async function assertFileAccess(u: AuthUser, orderId: string, fileId: string) {
  const o = await getLabOrder(u, orderId); // throws if they can't see the order at all
  if (!isStaff(u) && u.role !== "CLINICIAN" && !released(o.status)) throw forbidden("The lab report is available once your results are released");
  const f = await db.labReportFile.findFirst({ where: { id: fileId, orderId } });
  if (!f) throw notFound("File");
  return { order: o, file: f };
}

export async function readLabFile(fileId: string) {
  const f = await db.labReportFile.findUnique({ where: { id: fileId }, include: { order: { select: { code: true, patientId: true } } } });
  if (!f) throw notFound("File");
  const data = await readFile(path.join(DIR, path.basename(f.path))).catch(() => null);
  if (!data) throw notFound("File");
  return { file: f, data };
}
