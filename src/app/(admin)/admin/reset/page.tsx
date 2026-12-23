"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { api } from "../_lib/api";

function ResetForm() {
  const token = useSearchParams().get("token") ?? "";
  const [p, setP] = useState({ a: "", b: "" });
  const [done, setDone] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form
      className="card col"
      style={{ gap: 14 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setErr("");
        if (p.a !== p.b) return setErr("The passwords don't match");
        try {
          await api("POST", "/auth/staff/reset", { token, password: p.a });
          setDone(true);
        } catch (x) {
          setErr((x as Error).message);
        }
      }}
    >
      <img className="brand-logo" src="/brand/logo.png" alt="Royal Doctor" style={{ width: 220, margin: "0 auto" }} />
      <h2 style={{ color: "var(--navy)", fontSize: 21 }}>Choose a new password</h2>
      {done ? (
        <p>Your password was changed. <Link href="/admin/login"><b>Sign in</b></Link></p>
      ) : (
        <>
          <div className="field"><label>New password</label><input className="input" type="password" autoComplete="new-password" value={p.a} onChange={(e) => setP({ ...p, a: e.target.value })} required /></div>
          <div className="field"><label>Again</label><input className="input" type="password" autoComplete="new-password" value={p.b} onChange={(e) => setP({ ...p, b: e.target.value })} required /></div>
          <p className="muted small" style={{ margin: 0 }}>At least 10 characters, with letters and numbers.</p>
          {err && <div className="err">{err}</div>}
          <button className="btn" disabled={!token}>Save password</button>
        </>
      )}
    </form>
  );
}

export default function Reset() {
  return (
    <div className="login">
      <Suspense>
        <ResetForm />
      </Suspense>
    </div>
  );
}
