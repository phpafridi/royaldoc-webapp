"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";

/** New clinicians sign in to the app with the username and password set here (they can change the password in the app). */
export function AddClinician() {
  const router = useRouter();
  const [f, setF] = useState({ name: "", username: "", password: "", phone: "", type: "DOCTOR", licenseNo: "", specialty: "" });
  const [msg, setMsg] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="card"
      style={{ marginTop: 18 }}
      onSubmit={async (e) => {
        e.preventDefault();
        setMsg("");
        try {
          await api("POST", "/admin/clinicians", { ...f, specialty: f.specialty || undefined });
          setMsg(`Added. App sign-in: username “${f.username.trim().toLowerCase()}” with the password you set — share it with them privately.`);
          setF({ name: "", username: "", password: "", phone: "", type: "DOCTOR", licenseNo: "", specialty: "" });
          router.refresh();
        } catch (x) {
          setMsg((x as Error).message);
        }
      }}
    >
      <h3>Add clinician</h3>
      <div className="grid g4" style={{ gridTemplateColumns: "1.3fr 1fr 1fr 1fr", alignItems: "end" }}>
        <div className="field"><label>Full name</label><input className="input" value={f.name} onChange={set("name")} required placeholder="Dr. …" /></div>
        <div className="field"><label>Mobile</label><input className="input" value={f.phone} onChange={set("phone")} required placeholder="05x xxx xxxx" /></div>
        <div className="field"><label>Type</label><select className="input" value={f.type} onChange={set("type")}><option value="DOCTOR">Doctor</option><option value="NURSE">Nurse</option><option value="PHYSIO">Therapist</option><option value="LAB_TECH">Lab technician</option></select></div>
        <div className="field"><label>DHA licence no.</label><input className="input" value={f.licenseNo} onChange={set("licenseNo")} required /></div>
        <div className="field"><label>Specialty</label><input className="input" value={f.specialty} onChange={set("specialty")} /></div>
        <div className="field"><label>App username</label><input className="input" value={f.username} onChange={set("username")} required autoComplete="off" placeholder="dr.sara" /></div>
        <div className="field"><label>App password</label><input className="input" value={f.password} onChange={set("password")} required autoComplete="new-password" placeholder="8+ letters & numbers" /></div>
        <button className="btn">Add</button>
      </div>
      {msg && <p className="small" style={{ marginBottom: 0 }}>{msg}</p>}
    </form>
  );
}

/** Deactivated clinicians can't sign in and aren't offered for dispatch. */
export function ActiveToggle({ id, active }: { id: string; active: boolean }) {
  const router = useRouter();
  const [err, setErr] = useState("");
  return (
    <span className="col" style={{ alignItems: "flex-end", gap: 4 }}>
      <button className={`btn sm ${active ? "danger" : ""}`} onClick={async () => { setErr(""); try { await api("PATCH", `/admin/clinicians/${id}`, { active: !active }); router.refresh(); } catch (e) { setErr((e as Error).message); } }}>{active ? "Deactivate" : "Reactivate"}</button>
      {err && <span className="err">{err}</span>}
    </span>
  );
}
