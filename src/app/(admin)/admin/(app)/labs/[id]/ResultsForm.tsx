"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../../_lib/api";
import { FLAG, previewFlag, ref } from "../../../_lib/format";

type Comp = { id: string; name: string; unit: string | null; refLow: number | null; refHigh: number | null; refText: string | null; qualitative: boolean };
type Res = { componentId: string | null; name: string; valueNum: number | null; valueText: string | null; flag: string; comment: string | null };
export type OrderJson = {
  id: string; status: string; reportNo: string | null; labPartner: string | null;
  items: { id: string; test: { code: string; name: string; sampleType: string; components: Comp[] }; results: Res[] }[];
};
type Cell = { value: string; flag: string; comment: string };

const QUAL_FLAGS = ["NORMAL", "NEGATIVE", "POSITIVE", "ABNORMAL"];

/** One row per measured value. Numbers get a live flag preview from the reference range. */
export function ResultsForm({ order, editable, fileCount = 0 }: { order: OrderJson; editable: boolean; fileCount?: number }) {
  const router = useRouter();
  const init: Record<string, Cell> = {};
  for (const it of order.items)
    for (const c of it.test.components) {
      const r = it.results.find((x) => x.componentId === c.id || x.name === c.name);
      init[c.id] = { value: r ? String(r.valueNum ?? r.valueText ?? "") : "", flag: r?.flag ?? (c.qualitative ? "NORMAL" : ""), comment: r?.comment ?? "" };
    }
  const [cells, setCells] = useState(init);
  const [reportNo, setReportNo] = useState(order.reportNo ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const set = (id: string, patch: Partial<Cell>) => setCells((s) => ({ ...s, [id]: { ...s[id], ...patch } }));

  async function save(final: boolean) {
    setBusy(true);
    setMsg("");
    try {
      const items = order.items
        .map((it) => ({
          testCode: it.test.code,
          values: it.test.components
            .filter((c) => cells[c.id].value.trim() !== "")
            .map((c) => {
              const cell = cells[c.id];
              const num = Number(cell.value);
              return c.qualitative || Number.isNaN(num)
                ? { componentId: c.id, valueText: cell.value.trim(), flag: (cell.flag || "NORMAL") as never, comment: cell.comment || undefined }
                : { componentId: c.id, valueNum: num, comment: cell.comment || undefined };
            }),
        }))
        .filter((i) => i.values.length);
      if (final && order.items.some((it) => it.test.components.some((c) => !c.qualitative && cells[c.id].value.trim() === "") && !it.test.components.some((c) => c.qualitative))) {
        if (!confirm("Some values are empty. Release anyway?")) return setBusy(false);
      }
      if (final && !fileCount) {
        if (!confirm("No lab report file is attached. Release the results without the lab's report? You can upload it later — the patient will see it then.")) return setBusy(false);
      }
      await api("PUT", `/lab-orders/${order.id}/results`, { reportNo: reportNo || undefined, final, items });
      setMsg(final ? "Released — the patient and the doctor have been notified." : "Draft saved.");
      router.refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="col" style={{ gap: 18 }}>
      {order.items.map((it) => (
        <div className="card" key={it.id}>
          <h3><span className="row"><span className="tag">{it.test.code}</span>{it.test.name.replace(/^[A-Z0-9]+ · /, "")}</span> <small>{it.test.sampleType} sample</small></h3>
          <table className="t" style={{ tableLayout: "fixed" }}>
            <thead><tr><th style={{ width: "24%" }}>Component</th><th style={{ width: "20%" }}>Result</th><th style={{ width: "13%" }}>Unit</th><th style={{ width: "17%" }}>Reference</th><th style={{ width: "13%" }}>Range</th><th style={{ width: "13%" }}>Flag</th></tr></thead>
            <tbody>
              {it.test.components.map((c) => {
                const cell = cells[c.id];
                const n = cell.value.trim() === "" ? null : Number(cell.value);
                const auto = c.qualitative ? null : previewFlag(n, c.refLow, c.refHigh);
                const flag = c.qualitative ? cell.flag : auto;
                const lo = c.refLow, hi = c.refHigh;
                let pos: number | null = null;
                if (n !== null && !Number.isNaN(n) && (lo !== null || hi !== null)) {
                  const a = lo ?? 0, z = hi ?? (lo ?? 0) * 2, span = Math.max(z - a, 1e-9);
                  pos = Math.min(97, Math.max(3, ((n - (a - span / 2)) / (span * 2)) * 100));
                }
                return (
                  <tr key={c.id}>
                    <td><b>{c.name}</b></td>
                    <td>
                      <input className={`input ${flag ? `flag-${flag}` : ""}`} style={{ width: "100%" }} disabled={!editable} inputMode={c.qualitative ? "text" : "decimal"}
                        placeholder={c.qualitative ? "e.g. No growth" : "value"} value={cell.value} onChange={(e) => set(c.id, { value: e.target.value })} />
                    </td>
                    <td className="muted">{c.unit ?? ""}</td>
                    <td className="small">{ref(c)}</td>
                    <td>{pos !== null ? <div className="bar"><div className="ok" /><div className="dot" style={{ left: `${pos}%`, background: flag === "NORMAL" ? "var(--green)" : "var(--amber)" }} /></div> : <span className="muted">—</span>}</td>
                    <td>
                      {c.qualitative ? (
                        <select className="input" style={{ height: 34 }} disabled={!editable} value={cell.flag} onChange={(e) => set(c.id, { flag: e.target.value })}>
                          {QUAL_FLAGS.map((f) => <option key={f} value={f}>{FLAG[f].label}</option>)}
                        </select>
                      ) : flag ? <span className={`tag ${FLAG[flag].tone}`}>{FLAG[flag].label}</span> : <span className="muted">—</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ))}
      {editable && (
        <div className="card row between">
          <div className="row">
            <div className="field"><label>Lab report no.</label><input className="input" value={reportNo} onChange={(e) => setReportNo(e.target.value)} placeholder="LR-…" /></div>
          </div>
          <div className="row">
            {msg && <span className={msg.startsWith("Released") || msg.startsWith("Draft") ? "muted" : "err"}>{msg}</span>}
            <button className="btn ghost" disabled={busy} onClick={() => save(false)}>Save draft</button>
            <button className="btn gold" disabled={busy} onClick={() => save(true)}>Release to patient &amp; doctor</button>
          </div>
        </div>
      )}
    </div>
  );
}
