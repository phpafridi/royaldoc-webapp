"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { api } from "../../../_lib/api";
import { useAction } from "../../../_components/biz";

const PinPicker = dynamic(() => import("../../../_components/PinPicker"), { ssr: false, loading: () => <div className="pin-map" /> });

/** The private "follow your visit" link: copy it or send it on WhatsApp (for patients without the app). */
export function VisitLink({ url, phone, message }: { url: string; phone: string | null; message: string }) {
  const [copied, setCopied] = useState(false);
  const wa = phone ? phone.replace(/\D/g, "") : "";
  return (
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      {wa && <a className="btn sm gold" target="_blank" rel="noreferrer" href={`https://wa.me/${wa}?text=${encodeURIComponent(`${message}\n${url}`)}`}>Send link on WhatsApp ↗</a>}
      <button className="btn sm ghost" onClick={() => void navigator.clipboard?.writeText(url).then(() => setCopied(true)).catch(() => null)}>{copied ? "Copied ✓" : "Copy visit link"}</button>
      <a className="btn sm ghost" href={url} target="_blank" rel="noreferrer">Open</a>
    </div>
  );
}

/** Give a phone / WhatsApp / website patient app sign-in (or reset it). Shows the temporary password once. */
export function AppAccess({ userId, has, phone }: { userId: string; has: boolean; phone: string | null }) {
  const { busy, err, run } = useAction();
  const [creds, setCreds] = useState<{ username: string; password: string; name: string } | null>(null);
  if (creds) {
    const msg = `Hello ${creds.name.split(" ")[0]}, you can now use the Royal Doctor app — username: ${creds.username}, temporary password: ${creds.password}. Please change it under Profile → Password.`;
    return (
      <div className="bv-login" style={{ marginTop: 6 }}>
        <div>Username <b className="mono">{creds.username}</b> · Temporary password <b className="mono">{creds.password}</b> <span className="muted small">(shown once)</span></div>
        {phone && <a className="btn sm gold" style={{ marginTop: 6 }} target="_blank" rel="noreferrer" href={`https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`}>Send on WhatsApp ↗</a>}
      </div>
    );
  }
  return (
    <span>
      <button className="btn sm ghost" disabled={busy} onClick={() => { if (window.confirm(has ? "Make a new temporary password for this patient? Their current password stops working." : "Switch on app sign-in for this patient? You'll get a username and temporary password to send them.")) void run(() => api<{ username: string; password: string; name: string }>("POST", `/business/patient-accounts/${userId}/app-access`), setCreds); }}>{has ? "Reset app password" : "Give app access"}</button>
      {err && <span className="err small"> {err}</span>}
    </span>
  );
}

/** Put the exact pin on an approximate address (e.g. from a location the patient shared on WhatsApp). */
export function FixLocation({ addressId, lat, lng, approximate }: { addressId: string; lat: number; lng: number; approximate: boolean }) {
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(approximate ? null : { lat, lng });
  const [paste, setPaste] = useState("");
  const { busy, err, run, router } = useAction();
  const fromPaste = (v: string) => {
    setPaste(v);
    // a Google Maps / WhatsApp location link or "25.0805, 55.1403"
    const m = v.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/) ?? v.match(/[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/) ?? v.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (m) setPin({ lat: Number(m[1]), lng: Number(m[2]) });
  };
  if (!open) return <button className="btn sm ghost" onClick={() => setOpen(true)}>{approximate ? "Set exact location" : "Move pin"}</button>;
  return (
    <div className="adj-back" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
      <div className="adj-box card">
        <div className="row between"><h3 style={{ margin: 0 }}>Exact location</h3><button className="btn sm ghost" onClick={() => setOpen(false)}>✕</button></div>
        <p className="muted small">Paste the location the patient shared (a Google Maps link or coordinates), search, or click the map.</p>
        <input className="input" style={{ width: "100%", marginBottom: 8 }} placeholder="Paste a maps link or 25.0805, 55.1403" value={paste} onChange={(e) => fromPaste(e.target.value)} />
        <PinPicker key={pin ? `${pin.lat.toFixed(5)},${pin.lng.toFixed(5)}` : "none"} value={pin ?? { lat, lng }} onChange={(la, ln) => setPin({ lat: la, lng: ln })} />
        <div className="row between" style={{ marginTop: 10 }}>
          <span className="err">{err}</span>
          <button className="btn gold" disabled={busy || !pin} onClick={() => void run(() => api("PATCH", `/business/addresses/${addressId}`, pin), () => { setOpen(false); router.refresh(); })}>{busy ? "Saving…" : "Save location"}</button>
        </div>
      </div>
    </div>
  );
}
