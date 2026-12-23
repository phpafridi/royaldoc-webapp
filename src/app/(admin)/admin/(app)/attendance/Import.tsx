"use client";

import { useState } from "react";
import { api } from "../../_lib/api";
import { useAction } from "../../_components/biz";

type Layout = { sheet?: string; headerRow: number; id: number | null; name: number | null; datetime: number | null; date: number | null; time: number | null; in: number | null; out: number | null; dayFirst: boolean };
type Preview = { layout: Layout; sheets: string[]; columns: string[]; rows: string[][]; totalRows: number; found: { punches: number; rows: number; unreadable: number; sampleBad: string[]; people: number; matched: number; unmatched: string[]; from: string | null; to: string | null;
  byName?: { name: string; machineId: string; onFile: string | null }[]; outside?: { name: string; join: string; left: string | null; before: number; after: number }[] } };
const ROLES: [keyof Layout, string, string][] = [["id", "Employee ID (on machine)", "AC-No., User ID…"], ["name", "Name", "used if no ID"], ["datetime", "Date and time together", "e.g. 01/12/2026 08:55"], ["date", "Date", "if date is in its own column"], ["time", "Time(s)", "one or several times"], ["in", "Clock in", ""], ["out", "Clock out", ""]];

export function AttendanceImport() {
  const [file, setFile] = useState<{ name: string; data: string } | null>(null);
  const [pv, setPv] = useState<Preview | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [remember, setRemember] = useState(true);
  const [done, setDone] = useState<{ punches: number; skipped: number; unmatched: string[] } | null>(null);
  const { busy, err, setErr, run } = useAction();
  const load = (f: File) => {
    setDone(null); setPv(null);
    if (f.size > 15 * 1024 * 1024) return setErr("File is too large (15 MB max)");
    const r = new FileReader();
    r.onload = () => { const data = String(r.result).split(",")[1]; const file = { name: f.name, data }; setFile(file); void run(() => api<Preview>("POST", "/hr/attendance/preview", { file }), (p) => { setPv(p); setLayout(p.layout); }); };
    r.readAsDataURL(f);
  };
  const recheck = (l: Layout) => { setLayout(l); if (file) void run(() => api<Preview>("POST", "/hr/attendance/preview", { file, layout: l }), (p) => setPv(p)); };
  return (
    <details className="panel" open>
      <summary>Import from the biometric machine</summary>
      <div className="in col" style={{ gap: 14 }}>
        <p className="muted small" style={{ margin: 0 }}>Export the attendance log from your machine&apos;s software (Excel .xlsx, .csv, or the <span className="mono">attlog.dat</span> file) and drop it here. Columns are found automatically; check them below, then import. Importing the same file twice is safe.</p>
        <details className="card" style={{ boxShadow: "none", padding: "12px 16px", background: "var(--soft2)" }} open={!file}>
          <summary style={{ cursor: "pointer", fontWeight: 600, color: "var(--navy)" }}>Sample files — what the export should look like</summary>
          <div className="col" style={{ gap: 12, marginTop: 10 }}>
            <p className="muted small" style={{ margin: 0 }}>Any of these layouts works. Each person needs their <b>ID on the machine</b> (set on the Employees page) and the <b>date and time</b> of every punch. The samples below use your own employees&apos; IDs, so you can import one to try it.</p>
            <div className="grid g3">
              <div>
                <b className="small">1 · One row per punch (ZKTeco “Att. log”)</b>
                <table className="t" style={{ fontSize: 12, marginTop: 6 }}><thead><tr><th>Name</th><th>AC-No.</th><th>Time</th></tr></thead><tbody><tr><td>Maria Lopez</td><td className="mono">1003</td><td className="mono">01/12/2026 07:58</td></tr><tr><td>Maria Lopez</td><td className="mono">1003</td><td className="mono">01/12/2026 17:06</td></tr></tbody></table>
                <a className="btn sm ghost" style={{ marginTop: 6 }} href="/api/v1/hr/attendance/sample/punches.xlsx">Download sample (.xlsx)</a>
              </div>
              <div>
                <b className="small">2 · One row per day with in and out</b>
                <table className="t" style={{ fontSize: 12, marginTop: 6 }}><thead><tr><th>Emp ID</th><th>Date</th><th>Clock In</th><th>Clock Out</th></tr></thead><tbody><tr><td className="mono">1003</td><td className="mono">01/12/2026</td><td className="mono">07:58</td><td className="mono">17:06</td></tr><tr><td className="mono">1008</td><td className="mono">01/12/2026</td><td className="mono">06:55</td><td className="mono">16:02</td></tr></tbody></table>
                <a className="btn sm ghost" style={{ marginTop: 6 }} href="/api/v1/hr/attendance/sample/daily.csv">Download sample (.csv)</a>
              </div>
              <div>
                <b className="small">3 · The machine&apos;s own log file (attlog.dat)</b>
                <pre className="mono" style={{ fontSize: 11.5, background: "var(--card)", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 10px", margin: "6px 0 0", overflow: "auto" }}>{"     1003\t2026-12-01 07:58:12\t1\t0\n     1003\t2026-12-01 17:06:40\t1\t1"}</pre>
                <a className="btn sm ghost" style={{ marginTop: 6 }} href="/api/v1/hr/attendance/sample/attlog.dat">Download sample (.dat)</a>
              </div>
            </div>
            <p className="muted small" style={{ margin: 0 }}>Dates can be 01/12/2026, 2026-12-01 or 1-Dec-2026; times 07:58 or 7:58 AM. Extra columns (department, state, verify type…) are ignored. Old binary .xls: open in Excel → Save As → .xlsx.</p>
          </div>
        </details>
        <label className="card" style={{ border: "2px dashed var(--line)", textAlign: "center", padding: 22, cursor: "pointer", boxShadow: "none" }}>
          <input type="file" accept=".xlsx,.xls,.csv,.txt,.dat" style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && load(e.target.files[0])} />
          <b>{file ? file.name : "Choose the export file"}</b><div className="muted small">.xlsx · .csv · .txt · .dat — up to 15 MB</div>
        </label>
        {busy && !pv && <div className="muted">Reading the file…</div>}
        {err && <div className="err">{err}</div>}
        {pv && layout && (
          <>
            {pv.sheets.length > 1 && <div className="row"><span className="muted">Sheet</span><select className="input" value={layout.sheet} onChange={(e) => recheck({ ...layout, sheet: e.target.value })}>{pv.sheets.map((s) => <option key={s}>{s}</option>)}</select></div>}
            <div className="fgrid">
              {ROLES.map(([k, label, hint]) => (
                <div className="field" key={k}><label>{label}</label>
                  <select className="input" value={layout[k] === null || layout[k] === undefined ? "" : String(layout[k])} onChange={(e) => recheck({ ...layout, [k]: e.target.value === "" ? null : Number(e.target.value) })}>
                    <option value="">— not in this file —</option>{pv.columns.map((c, i) => <option key={i} value={i}>{c}</option>)}
                  </select>{hint && <span className="muted small">{hint}</span>}
                </div>
              ))}
              <div className="field"><label>Header row</label><select className="input" value={layout.headerRow} onChange={(e) => recheck({ ...layout, headerRow: Number(e.target.value) })}><option value={-1}>No header</option>{Array.from({ length: 10 }, (_, i) => <option key={i} value={i}>Row {i + 1}</option>)}</select></div>
              <div className="field"><label>Dates are written</label><select className="input" value={layout.dayFirst ? "d" : "m"} onChange={(e) => recheck({ ...layout, dayFirst: e.target.value === "d" })}><option value="d">Day/Month/Year (UAE)</option><option value="m">Month/Day/Year (US)</option></select></div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="t" style={{ fontSize: 12.5 }}>
                <thead><tr>{pv.columns.map((c, i) => { const role = ROLES.find(([k]) => layout[k] === i); return <th key={i} style={{ background: role ? "var(--navy-soft)" : undefined, color: role ? "var(--navy)" : undefined }}>{c}{role && <div style={{ fontSize: 10 }}>→ {role[1]}</div>}</th>; })}</tr></thead>
                <tbody>{pv.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="mono">{c}</td>)}</tr>)}</tbody>
              </table>
            </div>
            <div className={pv.found.punches && !pv.found.unreadable ? "ok-banner" : "warn-banner"}>
              {pv.found.punches} punches read from {pv.found.rows} rows{pv.found.from ? ` · ${pv.found.from} → ${pv.found.to}` : ""} · {pv.found.matched} of {pv.found.people} people matched to employees{pv.found.unreadable ? ` · ${pv.found.unreadable} rows couldn't be read` : ""}
            </div>
            {pv.found.sampleBad.length > 0 && <div className="muted small">Unreadable rows look like: {pv.found.sampleBad.map((s, i) => <div key={i} className="mono">{s}</div>)}</div>}
            {(pv.found.outside ?? []).map((o) => (
              <div key={o.name} className="warn-banner small">
                <b>{o.name}</b>: {o.before ? `${o.before} punch${o.before === 1 ? " is" : "es are"} before the joining date (${o.join})` : ""}{o.before && o.after ? " and " : ""}{o.after ? `${o.after} after the leaving date (${o.left})` : ""} — they&apos;re kept but don&apos;t count. If {o.name} started earlier, correct the joining date under <a href="/admin/hr">Employees</a>.
              </div>
            ))}
            {(pv.found.byName ?? []).length > 0 && (
              <div className="small muted">
                <b>Matched by name</b> — the biometric ID on file is different from the machine&apos;s:{" "}
                {pv.found.byName!.map((b) => `${b.name} (machine ${b.machineId}, on file ${b.onFile ?? "none"})`).join(", ")}. It works, but two people with the same name would be mixed up — set the biometric ID to the machine&apos;s under <a href="/admin/hr">Employees</a>.
              </div>
            )}
            {pv.found.unmatched.length > 0 && <div className="small"><b>Not matched</b> (add these people as employees with this biometric ID, or they&apos;re skipped): <span className="mono">{pv.found.unmatched.join(", ")}</span></div>}
            <div className="row">
              <button className="btn gold" disabled={busy || !pv.found.punches} onClick={() => run(() => api<{ punches: number; skipped: number; unmatched: string[] }>("POST", "/hr/attendance/import", { file, layout, remember }), (r) => { setDone(r); setTimeout(() => location.reload(), 1600); })}>Import {pv.found.punches} punches</button>
              <label className="row small"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember these columns for next time</label>
            </div>
            {done && <div className="ok-banner">Imported {done.punches} new punches{done.skipped ? ` (${done.skipped} were already there)` : ""}.{done.unmatched.length ? ` ${done.unmatched.length} unknown ID(s) skipped.` : ""}</div>}
          </>
        )}
      </div>
    </details>
  );
}

export function HolidayForm() {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const { busy, err, run } = useAction();
  return (
    <div className="row wrap"><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Eid Al Adha, National Day…" style={{ flex: 1, minWidth: 160 }} /><button className="btn sm" disabled={busy} onClick={() => run(() => api("POST", "/hr/holidays", { date, name }))}>Add holiday</button>{err && <span className="err">{err}</span>}</div>
  );
}
