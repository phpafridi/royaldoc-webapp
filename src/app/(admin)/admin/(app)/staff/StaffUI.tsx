"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";
import { dateTime } from "../../_lib/format";

type U = { id: string; name: string; email: string | null; role: string; active: boolean; lastLoginAt: string | null; mustChangePassword: boolean };
const ROLES = ["ADMIN", "DISPATCHER", "FINANCE", "LAB"];

export function StaffRow({ u, self }: { u: U; self: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  const call = async (fn: () => Promise<unknown>) => {
    setMsg("");
    try {
      await fn();
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  return (
    <tr style={{ opacity: u.active ? 1 : 0.55 }}>
      <td><b>{u.name}</b>{self ? <span className="muted small"> · you</span> : null}</td>
      <td className="small">{u.email}</td>
      <td>
        <select className="input" style={{ height: 32 }} value={u.role} disabled={self} onChange={(e) => call(() => api("PATCH", `/admin/staff/${u.id}`, { role: e.target.value }))}>
          {ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}
        </select>
      </td>
      <td>{u.active ? <span className="tag green">Active</span> : <span className="tag gray">Deactivated</span>}{u.mustChangePassword && u.active ? <div className="muted small">temporary password</div> : null}</td>
      <td className="small">{dateTime(u.lastLoginAt)}</td>
      <td className="num">
        <span className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
          <button className="btn sm ghost" onClick={() => call(async () => { const r = await api<{ temporaryPassword: string }>("POST", `/admin/staff/${u.id}/reset-password`); setMsg(`Temporary password: ${r.temporaryPassword}`); })}>Reset password</button>
          {!self && <button className={`btn sm ${u.active ? "danger" : ""}`} onClick={() => call(() => api("PATCH", `/admin/staff/${u.id}`, { active: !u.active }))}>{u.active ? "Deactivate" : "Reactivate"}</button>}
        </span>
        {msg && <div className={msg.startsWith("Temporary") ? "small strong" : "err"} style={{ marginTop: 6 }}>{msg}</div>}
      </td>
    </tr>
  );
}

export function StaffForm() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", email: "", role: "DISPATCHER" });
  const [msg, setMsg] = useState("");
  return (
    <form
      className="card"
      style={{ marginTop: 18 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg("");
        try {
          const r = await api<{ temporaryPassword: string }>("POST", "/admin/staff", f);
          setMsg(`Created. Temporary password (shown once, also emailed): ${r.temporaryPassword}`);
          setF({ name: "", email: "", role: "DISPATCHER" });
          router.refresh();
        } catch (x) {
          setMsg((x as Error).message);
        }
      }}
    >
      <h3>Add staff member</h3>
      <div className="grid" style={{ gridTemplateColumns: "1.2fr 1.4fr 1fr auto", alignItems: "end" }}>
        <div className="field"><label>Name</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></div>
        <div className="field"><label>Work email</label><input className="input" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required /></div>
        <div className="field"><label>Role</label><select className="input" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>{ROLES.map((r) => <option key={r} value={r}>{r.toLowerCase()}</option>)}</select></div>
        <button className="btn">Add</button>
      </div>
      {msg && <p className={msg.startsWith("Created") ? "strong" : "err"} style={{ marginBottom: 0 }}>{msg}</p>}
    </form>
  );
}
