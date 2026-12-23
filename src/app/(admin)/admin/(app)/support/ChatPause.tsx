"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";

const OPTIONS = [
  { label: "1 hour", hours: 1 },
  { label: "4 hours", hours: 4 },
  { label: "24 hours", hours: 24 },
  { label: "3 days", hours: 72 },
  { label: "Until I turn it on", hours: null },
];

/** Do-not-disturb for one person's chat: pause for a while or until turned back on, and resume. */
export function ChatPause({ userId, pausedUntil }: { userId: string; pausedUntil: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const paused = pausedUntil && new Date(pausedUntil) > new Date();
  const set = async (hours: number | null) => {
    setBusy(true);
    setErr("");
    try {
      await api("PUT", `/admin/users/${userId}/chat-pause`, { hours });
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (paused) {
    const forever = new Date(pausedUntil!).getFullYear() >= 9999;
    return (
      <span className="row" style={{ gap: 8 }}>
        <span className="tag amber">Chat paused {forever ? "until turned on" : `until ${new Date(pausedUntil!).toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`}</span>
        <button className="btn sm" disabled={busy} onClick={() => set(0)}>Turn chat back on</button>
        {err && <span className="err">{err}</span>}
      </span>
    );
  }
  return (
    <span className="row" style={{ gap: 6 }}>
      <select className="input" style={{ height: 32, width: 170 }} defaultValue="" disabled={busy} aria-label="Pause this person's chat" onChange={(e) => { const o = OPTIONS[Number(e.target.value)]; if (o) void set(o.hours); e.target.value = ""; }}>
        <option value="" disabled>Do not disturb…</option>
        {OPTIONS.map((o, i) => <option key={o.label} value={i}>Pause {o.label.toLowerCase()}</option>)}
      </select>
      {err && <span className="err">{err}</span>}
    </span>
  );
}
