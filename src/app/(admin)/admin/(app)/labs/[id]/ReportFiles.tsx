"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../../_lib/api";

export type FileJson = { id: string; name: string; type: string; size: number; createdAt: string; uploadedBy: { name: string } | null };
const OK = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const when = (s: string) => new Date(s).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" });
const toBase64 = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("Couldn't read the file")); r.readAsDataURL(f); });

/** The lab's own report (scan, photo or PDF) — proof of the test, downloadable by the patient in the app. */
export function ReportFiles({ orderId, files, canEdit, released }: { orderId: string; files: FileJson[]; canEdit: boolean; released: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const url = (f: FileJson, dl = false) => `/api/v1/lab-orders/${orderId}/files/${f.id}${dl ? "?download=1" : ""}`;

  async function upload(list: FileList | File[]) {
    setErr("");
    const arr = Array.from(list);
    for (const [i, f] of arr.entries()) {
      if (!OK.includes(f.type)) { setErr(`${f.name}: upload a PDF or a photo (JPG, PNG, WebP)`); continue; }
      if (f.size > 10 * 1024 * 1024) { setErr(`${f.name} is larger than 10 MB`); continue; }
      setBusy(arr.length > 1 ? `Uploading ${i + 1} of ${arr.length}…` : `Uploading ${f.name}…`);
      try {
        await api("POST", `/lab-orders/${orderId}/files`, { name: f.name, type: f.type, data: await toBase64(f) });
      } catch (e) { setErr(`${f.name}: ${(e as Error).message}`); }
    }
    setBusy("");
    if (input.current) input.current.value = "";
    router.refresh();
  }
  async function remove(f: FileJson) {
    if (!confirm(`Remove ${f.name}?${released ? " The patient can currently download it in the app." : ""}`)) return;
    setBusy("Removing…");
    try { await api("DELETE", `/lab-orders/${orderId}/files/${f.id}`); } catch (e) { setErr((e as Error).message); }
    setBusy(""); router.refresh();
  }

  return (
    <div className="card lab-files">
      <div className="row between wrap" style={{ gap: 8, marginBottom: 10 }}>
        <div><h3 style={{ margin: 0 }}>Lab report (proof)</h3><div className="muted small">The lab&apos;s own report — scan, photo or PDF. {released ? "The patient and doctor can open and download it in the app." : "The patient can download it in the app once results are released."}</div></div>
        {files.length > 0 && <span className={`tag ${released ? "green" : "gray"}`}>{files.length} file{files.length > 1 ? "s" : ""}{released ? " · visible in the app" : " · not released yet"}</span>}
      </div>
      {files.length > 0 && (
        <div className="lf-list">
          {files.map((f) => (
            <div key={f.id} className="lf-item">
              <a className="lf-thumb" href={url(f)} target="_blank" rel="noreferrer" title="Open">
                {f.type.startsWith("image/") ? <img src={url(f)} alt="" /> : <span className="lf-pdf">PDF</span>}
              </a>
              <div className="lf-meta">
                <a href={url(f)} target="_blank" rel="noreferrer"><b>{f.name}</b></a>
                <span className="muted small">{size(f.size)} · {when(f.createdAt)}{f.uploadedBy ? ` · ${f.uploadedBy.name}` : ""}</span>
                <div className="row" style={{ gap: 6, marginTop: 6 }}>
                  <a className="btn sm ghost" href={url(f)} target="_blank" rel="noreferrer">View</a>
                  <a className="btn sm ghost" href={url(f, true)}>Download</a>
                  {canEdit && <button className="btn sm ghost danger" disabled={!!busy} onClick={() => void remove(f)}>Remove</button>}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      {canEdit && (
        <div className={`lf-drop ${drag ? "on" : ""}`} onClick={() => !busy && input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy && e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0-4 4m4-4 4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /></svg>
          <div><b>{busy || (files.length ? "Add another page or file" : "Upload the lab's report")}</b><div className="muted small">Drop files here or click to choose · PDF, JPG, PNG or WebP · up to 10 MB each</div></div>
          <input ref={input} type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp" hidden onChange={(e) => e.target.files?.length && void upload(e.target.files)} />
        </div>
      )}
      {!canEdit && !files.length && <div className="muted small">No report file attached yet.</div>}
      {err && <div className="err" style={{ marginTop: 8 }}>{err}</div>}
    </div>
  );
}
