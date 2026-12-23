"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../_lib/api";

export function ChangePassword({ forced }: { forced?: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="col"
      style={{ gap: 12, marginTop: 14 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg("");
        if (f.next !== f.again) return setMsg("The new passwords don't match");
        setBusy(true);
        try {
          await api("POST", "/auth/staff/change-password", { current: f.current, next: f.next });
          setF({ current: "", next: "", again: "" });
          setMsg("Password changed.");
          router.refresh();
        } catch (x) {
          setMsg((x as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="field"><label>{forced ? "Temporary password" : "Current password"}</label><input className="input" type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} required /></div>
      <div className="field"><label>New password</label><input className="input" type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} required /></div>
      <div className="field"><label>New password again</label><input className="input" type="password" autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} required /></div>
      <p className="muted small" style={{ margin: 0 }}>At least 10 characters, with letters and numbers.</p>
      {msg && <div className={msg === "Password changed." ? "small" : "err"}>{msg}</div>}
      <button className="btn" disabled={busy}>{busy ? "Saving…" : "Change password"}</button>
    </form>
  );
}
