"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { useAction } from "../../_components/biz";

const DUR: [string, number | null][] = [["1 hour", 60], ["24 hours", 1440], ["7 days", 10080], ["30 days", 43200], ["Until removed", null]];

/** Block an address by hand. */
export function BlockForm({ myIp }: { myIp: string | null }) {
  const [ip, setIp] = useState("");
  const [dur, setDur] = useState("1440");
  const [reason, setReason] = useState("");
  const { busy, err, run, router } = useAction();
  return (
    <div>
      <div className="fgrid">
        <div className="field"><label>IP address</label><input className="input mono" value={ip} placeholder="e.g. 203.0.113.7" onChange={(e) => setIp(e.target.value)} /></div>
        <div className="field"><label>For how long</label><select className="input" value={dur} onChange={(e) => setDur(e.target.value)}>{DUR.map(([l, m]) => <option key={l} value={m === null ? "" : String(m)}>{l}</option>)}</select></div>
        <div className="field w2"><label>Reason (optional)</label><input className="input" value={reason} placeholder="e.g. spam enquiries" onChange={(e) => setReason(e.target.value)} /></div>
      </div>
      <div className="row" style={{ gap: 10, marginTop: 10 }}>
        <button className="btn" disabled={busy || !ip.trim()} onClick={() => void run(() => api("POST", "/admin/security/blocks", { ip: ip.trim(), minutes: dur ? Number(dur) : null, reason: reason || null }), () => { setIp(""); setReason(""); router.refresh(); })}>{busy ? "Blocking…" : "Block address"}</button>
        <span className="muted small">Your address now: <b className="mono">{myIp ?? "unknown"}</b> (it can&apos;t be blocked from here)</span>
        {err && <span className="err">{err}</span>}
      </div>
    </div>
  );
}
