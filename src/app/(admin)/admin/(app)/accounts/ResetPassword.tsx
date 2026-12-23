"use client";

import { useState } from "react";
import { api } from "../../_lib/api";

/** Gives an app user a temporary password (shown once) — for people who forgot theirs. */
export function ResetPassword({ id }: { id: string }) {
  const [out, setOut] = useState<{ username: string | null; password: string } | null>(null);
  const [err, setErr] = useState("");
  if (out)
    return (
      <span className="col" style={{ alignItems: "flex-end", gap: 2 }}>
        <span className="small">New password for <b>{out.username ?? "this user"}</b>:</span>
        <span className="mono" style={{ fontWeight: 600, userSelect: "all" }}>{out.password}</span>
        <span className="muted small">Shown once — give it to them privately.</span>
      </span>
    );
  return (
    <span className="col" style={{ alignItems: "flex-end", gap: 2 }}>
      <button
        className="btn sm ghost"
        onClick={async () => {
          if (!confirm("Set a new temporary password? Their current password stops working.")) return;
          setErr("");
          try {
            setOut(await api("POST", `/admin/users/${id}/password`));
          } catch (e) {
            setErr((e as Error).message);
          }
        }}
      >
        Reset password
      </button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}
