"use client";

import { useState } from "react";
import Link from "next/link";
import { api } from "../_lib/api";

export default function Forgot() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState("");
  return (
    <div className="login">
      <form
        className="card col"
        style={{ gap: 14 }}
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api("POST", "/auth/staff/forgot", { email });
            setSent(true);
          } catch (x) {
            setErr((x as Error).message);
          }
        }}
      >
        <img className="brand-logo" src="/brand/logo.png" alt="Royal Doctor" style={{ width: 220, margin: "0 auto" }} />
        <h2 style={{ color: "var(--navy)", fontSize: 21 }}>Reset your password</h2>
        {sent ? (
          <p>If <b>{email}</b> has a staff account, a reset link is on its way. It works for 30 minutes.</p>
        ) : (
          <>
            <div className="field"><label>Work email</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            {err && <div className="err">{err}</div>}
            <button className="btn">Send reset link</button>
          </>
        )}
        <Link href="/admin/login" className="muted small" style={{ textAlign: "center" }}>Back to sign in</Link>
      </form>
    </div>
  );
}
