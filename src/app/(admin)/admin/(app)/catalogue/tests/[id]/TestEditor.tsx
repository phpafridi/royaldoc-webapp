"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../../../_lib/api";

type Comp = { id?: string; name: string; unit: string | null; refLow: number | null; refHigh: number | null; refText: string | null; qualitative: boolean };
export type TestJson = {
  id: string; code: string; name: string; nameAr: string | null; description: string | null; sampleType: string;
  priceAed: number; turnaroundHours: number; active: boolean; components: Comp[]; _count: { orderItems: number };
};
type Row = { id?: string; name: string; unit: string; low: string; high: string; text: string; qualitative: boolean };

const toRow = (c: Comp): Row => ({ id: c.id, name: c.name, unit: c.unit ?? "", low: c.refLow == null ? "" : String(c.refLow), high: c.refHigh == null ? "" : String(c.refHigh), text: c.refText ?? "", qualitative: c.qualitative });
const newRow = (): Row => ({ name: "", unit: "", low: "", high: "", text: "", qualitative: false });
const SAMPLES = ["Blood", "Urine", "Throat swab", "Nasal swab", "Stool", "Saliva", "Other"];

export function TestEditor({ test }: { test: TestJson | null }) {
  const router = useRouter();
  const [f, setF] = useState({
    code: test?.code ?? "", name: test?.name ?? "", nameAr: test?.nameAr ?? "", description: test?.description ?? "",
    sampleType: test?.sampleType ?? "Blood", price: test ? String(test.priceAed) : "", tat: test ? String(test.turnaroundHours) : "24", active: test?.active ?? true,
  });
  const [rows, setRows] = useState<Row[]>(test ? test.components.map(toRow) : [newRow()]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const setRow = (k: number, patch: Partial<Row>) => setRows((r) => r.map((x, i) => (i === k ? { ...x, ...patch } : x)));
  const move = (k: number, dir: -1 | 1) => setRows((r) => { const n = [...r]; const j = k + dir; if (j < 0 || j >= n.length) return r; [n[k], n[j]] = [n[j], n[k]]; return n; });
  const num = (s: string) => (s.trim() === "" ? null : Number(s));

  const save = async () => {
    setErr("");
    const components = rows.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name, unit: r.unit || null, refLow: r.qualitative ? null : num(r.low), refHigh: r.qualitative ? null : num(r.high), refText: r.text || null, qualitative: r.qualitative }));
    if (!components.length) return setErr("Add at least one value the lab reports");
    if (components.some((c) => (c.refLow !== null && !Number.isFinite(c.refLow)) || (c.refHigh !== null && !Number.isFinite(c.refHigh)))) return setErr("Normal ranges must be numbers");
    const payload = { code: f.code, name: f.name, nameAr: f.nameAr || null, description: f.description || null, sampleType: f.sampleType, priceAed: Number(f.price), turnaroundHours: Number(f.tat), active: f.active, components };
    if (!Number.isFinite(payload.priceAed)) return setErr("Enter a price");
    setBusy(true);
    try {
      if (test) await api("PATCH", `/admin/lab-tests/${test.id}`, payload);
      else await api("POST", "/admin/lab-tests", payload);
      router.push("/admin/catalogue");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!test || !confirm(`Delete ${test.code}? This can't be undone.`)) return;
    try {
      await api("DELETE", `/admin/lab-tests/${test.id}`);
      router.push("/admin/catalogue");
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="col" style={{ gap: 18 }}>
      <div className="card">
        <h3>Test</h3>
        <div className="grid" style={{ gridTemplateColumns: "140px repeat(3, minmax(0,1fr))", gap: 12 }}>
          <div className="field"><label>Code</label><input className="input mono" value={f.code} disabled={!!test && test._count.orderItems > 0} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="CBC" /></div>
          <div className="field"><label>Name (English)</label><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Complete blood count" /></div>
          <div className="field"><label>Name (Arabic)</label><input className="input" dir="rtl" value={f.nameAr} onChange={(e) => setF({ ...f, nameAr: e.target.value })} placeholder="تعداد الدم الكامل" /></div>
          <div className="field"><label>Sample</label><select className="input" value={SAMPLES.includes(f.sampleType) ? f.sampleType : "Other"} onChange={(e) => setF({ ...f, sampleType: e.target.value })}>{SAMPLES.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div className="field"><label>Price (AED)</label><input className="input mono" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></div>
          <div className="field"><label>Results within (hours)</label><input className="input mono" inputMode="numeric" value={f.tat} onChange={(e) => setF({ ...f, tat: e.target.value })} /></div>
          <div className="field" style={{ gridColumn: "span 1" }}><label>Description (optional)</label><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="field"><label>Can be ordered</label><label className="row" style={{ fontWeight: 500, height: 40 }}><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} style={{ width: 18, height: 18 }} />{f.active ? "Yes" : "No"}</label></div>
        </div>
      </div>

      <div className="card">
        <h3>Values the lab reports <small>with units and normal ranges — used to flag High / Low</small></h3>
        <table className="t">
          <thead><tr><th style={{ width: 36 }} /><th>Name</th><th style={{ width: 120 }}>Unit</th><th style={{ width: 110 }}>Normal from</th><th style={{ width: 110 }}>Normal to</th><th>Range text (optional)</th><th>Text result</th><th /></tr></thead>
          <tbody>
            {rows.map((r, k) => (
              <tr key={r.id ?? `n${k}`}>
                <td className="col" style={{ gap: 2 }}>
                  <button className="btn sm ghost" style={{ height: 20, padding: "0 6px" }} onClick={() => move(k, -1)} title="Move up">↑</button>
                  <button className="btn sm ghost" style={{ height: 20, padding: "0 6px" }} onClick={() => move(k, 1)} title="Move down">↓</button>
                </td>
                <td><input className="input" style={{ width: "100%" }} value={r.name} onChange={(e) => setRow(k, { name: e.target.value })} placeholder="Haemoglobin" /></td>
                <td><input className="input" style={{ width: "100%" }} value={r.unit} onChange={(e) => setRow(k, { unit: e.target.value })} placeholder="g/dL" /></td>
                <td><input className="input mono" style={{ width: "100%" }} disabled={r.qualitative} inputMode="decimal" value={r.low} onChange={(e) => setRow(k, { low: e.target.value })} placeholder="12.0" /></td>
                <td><input className="input mono" style={{ width: "100%" }} disabled={r.qualitative} inputMode="decimal" value={r.high} onChange={(e) => setRow(k, { high: e.target.value })} placeholder="15.5" /></td>
                <td><input className="input" style={{ width: "100%" }} value={r.text} onChange={(e) => setRow(k, { text: e.target.value })} placeholder={r.qualitative ? "e.g. Negative" : "only if not a plain from–to"} /></td>
                <td><label className="row" style={{ fontWeight: 500 }} title="For results like Positive / Negative or culture growth"><input type="checkbox" checked={r.qualitative} onChange={(e) => setRow(k, { qualitative: e.target.checked })} />text</label></td>
                <td><button className="btn sm danger" disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, i) => i !== k))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn ghost sm" style={{ marginTop: 10 }} onClick={() => setRows([...rows, newRow()])}>+ Add value</button>
        <p className="muted small" style={{ marginBottom: 0 }}>Leave “Normal from” empty for “below X” ranges (e.g. CRP &lt; 5), and “Normal to” empty for “above X” (e.g. HDL &gt; 50).</p>
      </div>

      <div className="row between">
        <span className="row">{test && test._count.orderItems === 0 && <button className="btn danger" onClick={remove}>Delete test</button>}</span>
        <span className="row">
          {err && <span className="err">{err}</span>}
          <button className="btn ghost" onClick={() => router.push("/admin/catalogue")}>Cancel</button>
          <button className="btn" disabled={busy || f.code.length < 2 || f.name.trim().length < 2} onClick={save}>{busy ? "Saving…" : test ? "Save changes" : "Add test"}</button>
        </span>
      </div>
    </div>
  );
}
