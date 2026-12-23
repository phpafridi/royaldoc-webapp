"use client";

import { useState } from "react";

export function CopyLink({ url }: { url: string }) {
  const [ok, setOk] = useState(false);
  const full = url.startsWith("http") ? url : (typeof window !== "undefined" ? window.location.origin : "") + url;
  return (
    <div className="row" style={{ gap: 6 }}>
      <input className="input mono" readOnly value={full} style={{ flex: 1, fontSize: 12 }} onFocus={(e) => e.currentTarget.select()} />
      <button type="button" className="btn sm" onClick={() => { void navigator.clipboard?.writeText(full).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); }); }}>{ok ? "Copied" : "Copy"}</button>
    </div>
  );
}
