"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../_lib/api";

export default function Login() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await api("POST", "/auth/staff/login", { email, password });
      router.replace("/admin");
      router.refresh();
    } catch (x) {
      setErr((x as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="card col" style={{ gap: 16 }} onSubmit={submit}>
        <img className="brand-logo" src="/brand/logo.png" alt="Royal Doctor" style={{ width: 230, margin: "0 auto 6px" }} />
        <div>
          <h2 style={{ color: "var(--navy)", fontSize: 22 }}>Management sign in</h2>
          <p className="muted" style={{ margin: "4px 0 0" }}>Dispatch, finance, lab and admin staff</p>
        </div>
        <div className="field">
          <label htmlFor="email">Work email</label>
          <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="pw">Password</label>
          <input id="pw" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {err && <div className="err">{err}</div>}
        <button className="btn" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <a href="/admin/forgot" className="small" style={{ textAlign: "center", color: "var(--navy)", fontWeight: 600 }}>Forgot password?</a>
        <p className="muted small" style={{ margin: 0, textAlign: "center" }}>Every sign-in and record view is logged for DHA compliance.</p>
      </form>
    </div>
  );
}
