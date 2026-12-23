"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";
import { ActiveSwitch } from "./ActiveSwitch";
import { PriceEdit } from "./PriceEdit";

export type ServiceRow = {
  id: string; slug: string; name: string; nameAr: string | null; description: string | null; descriptionAr: string | null;
  category: string; priceAed: number | null; durationMin: number; clinicianType: string; active: boolean; sortOrder: number; _count: { bookings: number };
};
type Draft = Omit<ServiceRow, "id" | "slug" | "_count" | "priceAed"> & { price: string };

const TYPES = [{ v: "DOCTOR", l: "Doctor" }, { v: "NURSE", l: "Nurse" }, { v: "PHYSIO", l: "Therapist" }, { v: "LAB_TECH", l: "Lab technician" }];
const empty: Draft = { name: "", nameAr: "", description: "", descriptionAr: "", category: "", price: "", durationMin: 45, clinicianType: "NURSE", active: true, sortOrder: 0 };
const toDraft = (s: ServiceRow): Draft => ({ ...s, nameAr: s.nameAr ?? "", description: s.description ?? "", descriptionAr: s.descriptionAr ?? "", price: s.priceAed === null ? "" : String(s.priceAed) });

export function ServicesEditor({ services }: { services: ServiceRow[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null); // service id or "new"
  const [d, setD] = useState<Draft>(empty);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD({ ...d, [k]: v });

  const open = (s?: ServiceRow) => {
    setErr("");
    setEditing(s ? s.id : "new");
    setD(s ? toDraft(s) : empty);
  };
  const submit = async () => {
    setBusy(true);
    setErr("");
    const payload = {
      name: d.name, nameAr: d.nameAr || null, description: d.description || null, descriptionAr: d.descriptionAr || null,
      category: d.category, priceAed: d.price.trim() === "" ? null : Number(d.price), durationMin: Number(d.durationMin),
      clinicianType: d.clinicianType, active: d.active, sortOrder: Number(d.sortOrder),
    };
    try {
      if (payload.priceAed !== null && !Number.isFinite(payload.priceAed)) throw new Error("Price must be a number (or empty for “price on request”)");
      if (editing === "new") await api("POST", "/admin/services", payload);
      else await api("PATCH", `/admin/services/${editing}`, payload);
      setEditing(null);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (s: ServiceRow) => {
    if (!confirm(`Delete “${s.name}”? This can't be undone.`)) return;
    try {
      await api("DELETE", `/admin/services/${s.id}`);
      router.refresh();
    } catch (e) {
      alert((e as Error).message);
    }
  };

  const form = (
    <tr>
      <td colSpan={8} style={{ background: "var(--bg)" }}>
        <div className="grid" style={{ gridTemplateColumns: "repeat(4, minmax(0,1fr))", gap: 12 }}>
          <div className="field"><label>Name (English)</label><input className="input" value={d.name} onChange={(e) => set("name", e.target.value)} /></div>
          <div className="field"><label>Name (Arabic)</label><input className="input" dir="rtl" value={d.nameAr ?? ""} onChange={(e) => set("nameAr", e.target.value)} placeholder="الاسم بالعربية" /></div>
          <div className="field"><label>Category</label><input className="input" value={d.category} onChange={(e) => set("category", e.target.value)} placeholder="Doctor, Nursing, Labs…" /></div>
          <div className="field"><label>Clinician</label><select className="input" value={d.clinicianType} onChange={(e) => set("clinicianType", e.target.value)}>{TYPES.map((t) => <option key={t.v} value={t.v}>{t.l}</option>)}</select></div>
          <div className="field" style={{ gridColumn: "span 2" }}><label>Description (English)</label><input className="input" value={d.description ?? ""} onChange={(e) => set("description", e.target.value)} /></div>
          <div className="field" style={{ gridColumn: "span 2" }}><label>Description (Arabic)</label><input className="input" dir="rtl" value={d.descriptionAr ?? ""} onChange={(e) => set("descriptionAr", e.target.value)} /></div>
          <div className="field"><label>Price (AED) — empty = price on request</label><input className="input mono" inputMode="decimal" value={d.price} onChange={(e) => set("price", e.target.value)} /></div>
          <div className="field"><label>Duration (minutes)</label><input className="input mono" inputMode="numeric" value={d.durationMin} onChange={(e) => set("durationMin", Number(e.target.value) || 0)} /></div>
          <div className="field"><label>Order in the app</label><input className="input mono" inputMode="numeric" value={d.sortOrder} onChange={(e) => set("sortOrder", Number(e.target.value) || 0)} /></div>
          <div className="field"><label>Available to book</label><label className="row" style={{ fontWeight: 500, height: 40 }}><input type="checkbox" checked={d.active} onChange={(e) => set("active", e.target.checked)} style={{ width: 18, height: 18 }} />{d.active ? "Yes" : "No"}</label></div>
        </div>
        <div className="row between" style={{ marginTop: 12 }}>
          <span className="err">{err}</span>
          <span className="row"><button className="btn ghost" onClick={() => setEditing(null)}>Cancel</button><button className="btn" disabled={busy || d.name.trim().length < 2 || d.category.trim().length < 2} onClick={submit}>{busy ? "Saving…" : editing === "new" ? "Add service" : "Save changes"}</button></span>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="card" style={{ padding: 8 }}>
      <div className="row between" style={{ padding: "8px 10px 4px" }}>
        <h3 style={{ margin: 0 }}>Home services <small>{services.filter((s) => s.active).length} bookable in the app</small></h3>
        <button className="btn" onClick={() => open()}>+ Add service</button>
      </div>
      <table className="t">
        <thead><tr><th>#</th><th>Service</th><th>Category</th><th>Clinician</th><th>Duration</th><th className="num">Price (AED)</th><th>On</th><th /></tr></thead>
        <tbody>
          {editing === "new" && form}
          {services.map((s) => (
            editing === s.id ? <Fragment key={s.id}>{form}</Fragment> : (
              <tr key={s.id} style={{ opacity: s.active ? 1 : 0.5 }}>
                <td className="muted">{s.sortOrder}</td>
                <td><b>{s.name}</b>{s.nameAr && <div className="small" dir="rtl" style={{ textAlign: "left", color: "var(--navy)" }}>{s.nameAr}</div>}<div className="muted small">{s.description}</div></td>
                <td>{s.category}</td>
                <td>{TYPES.find((t) => t.v === s.clinicianType)?.l}</td>
                <td>{s.durationMin} min</td>
                <td className="num"><PriceEdit kind="services" id={s.id} value={s.priceAed} allowNull /></td>
                <td><ActiveSwitch kind="services" id={s.id} active={s.active} /></td>
                <td className="num">
                  <span className="row" style={{ justifyContent: "flex-end", gap: 6 }}>
                    <button className="btn sm ghost" onClick={() => open(s)}>Edit</button>
                    {s._count.bookings === 0 && <button className="btn sm danger" onClick={() => remove(s)}>Delete</button>}
                  </span>
                </td>
              </tr>
            )
          ))}
        </tbody>
      </table>
    </div>
  );
}
