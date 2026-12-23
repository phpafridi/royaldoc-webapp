import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "./db";
import { badRequest } from "./errors";
import { signPurposeToken } from "./auth";

/**
 * Profile pictures. Stored privately under storage/avatars (never in /public) and served only through
 * /api/v1/users/:id/avatar with a signed link (30 days) or a signed-in session.
 * Checked by content (JPEG / PNG / WebP magic bytes), max 3 MB.
 */
const DIR = path.join(process.cwd(), "storage", "avatars");
const MAX = 3 * 1024 * 1024;
const TYPES: { mime: string; ext: string; test: (b: Buffer) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: "image/webp", ext: "webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
];

export async function saveAvatar(userId: string, base64: string) {
  const clean = base64.replace(/^data:image\/[a-z]+;base64,/, "");
  const buf = Buffer.from(clean, "base64");
  if (buf.length < 100) throw badRequest("Photo: the picture is empty — try another one");
  if (buf.length > MAX) throw badRequest("Photo: too large (max 3 MB) — crop it or choose a smaller one");
  const type = TYPES.find((x) => x.test(buf));
  if (!type) throw badRequest("Photo: use a JPG, PNG or WebP picture");
  await mkdir(DIR, { recursive: true });
  const old = await db.user.findUnique({ where: { id: userId }, select: { avatarPath: true } });
  const file = `${userId}-${Date.now()}.${type.ext}`;
  await writeFile(path.join(DIR, file), buf, { mode: 0o600 });
  const u = await db.user.update({ where: { id: userId }, data: { avatarPath: file, avatarAt: new Date() } });
  if (old?.avatarPath && old.avatarPath !== file) await rm(path.join(DIR, path.basename(old.avatarPath)), { force: true });
  return u;
}

export async function removeAvatar(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { avatarPath: true } });
  if (u?.avatarPath) await rm(path.join(DIR, path.basename(u.avatarPath)), { force: true });
  return db.user.update({ where: { id: userId }, data: { avatarPath: null, avatarAt: null } });
}

export async function readAvatar(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { avatarPath: true } });
  if (!u?.avatarPath) return null;
  const file = path.basename(u.avatarPath);
  const buf = await readFile(path.join(DIR, file)).catch(() => null);
  if (!buf) return null;
  const mime = TYPES.find((x) => x.test(buf))?.mime ?? "application/octet-stream";
  return { buf, mime };
}

/** Signed picture link (relative), or null when the person has no photo. */
export async function avatarUrl(u: { id: string; avatarAt: Date | null } | null | undefined) {
  if (!u?.avatarAt) return null;
  const t = await signPurposeToken(u.id, "avatar", "30d");
  return `/api/v1/users/${u.id}/avatar?v=${u.avatarAt.getTime()}&t=${encodeURIComponent(t)}`;
}
