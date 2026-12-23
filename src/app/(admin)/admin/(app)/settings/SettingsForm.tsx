"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "../../_lib/api";
import { dateTime } from "../../_lib/format";

export type SettingRow = {
  key: string; section: string; label: string; help?: string; kind: string; placeholder?: string;
  options?: { value: string; label: string }[]; value: string; isSet: boolean; source: "saved" | "env" | "default";
  updatedAt: string | null; updatedBy: string | null;
};

const SOURCE: Record<string, { label: string; tone: string }> = { saved: { label: "saved here", tone: "green" }, env: { label: "from .env", tone: "" }, default: { label: "default", tone: "gray" } };

export function SettingsForm({ rows: initial }: { rows: SettingRow[]; myEmail: string }) {
  const [rows, setRows] = useState(initial);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const sections = useMemo(() => [...new Set(rows.filter((r) => r.kind !== "theme").map((r) => r.section))], [rows]);

  const save = async (section: string, changes: Record<string, string | null>) => {
    if (!Object.keys(changes).length) return;
    setBusy(section);
    setMsg((m) => ({ ...m, [section]: "" }));
    try {
      const r = await api<{ settings: SettingRow[] }>("PUT", "/admin/settings", { changes });
      setRows(r.settings);
      setDraft((d) => Object.fromEntries(Object.entries(d).filter(([k]) => !(k in changes))));
      setMsg((m) => ({ ...m, [section]: "Saved — in use now." }));
    } catch (e) {
      setMsg((m) => ({ ...m, [section]: (e as Error).message }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid g2">
      {sections.map((section) => {
        const list = rows.filter((r) => r.section === section);
        const changes = Object.fromEntries(list.filter((r) => r.key in draft).map((r) => [r.key, draft[r.key]]));
        const dirty = Object.keys(changes).length > 0;
        return (
          <div className="card" key={section} id={section === "CRM & Meta ads" ? "crm" : section === "Security" ? "security" : undefined}>
            <h3>{section}</h3>
            <div className="col" style={{ gap: 14 }}>
              {list.map((r) => {
                const val = draft[r.key] ?? r.value;
                const set = (v: string) => setDraft((d) => ({ ...d, [r.key]: v }));
                return (
                  <div className="field" key={r.key}>
                    <label className="row between">
                      <span>{r.label}</span>
                      <span className="row" style={{ gap: 6 }}>
                        <span className={`tag ${SOURCE[r.source].tone}`} title={r.updatedAt ? `Changed ${dateTime(r.updatedAt)} by ${r.updatedBy ?? "—"}` : undefined}>{SOURCE[r.source].label}</span>
                        {r.source === "saved" && (
                          <button type="button" className="btn sm ghost" style={{ height: 24 }} title="Go back to the .env value or default" onClick={() => save(section, { [r.key]: null })}>Reset</button>
                        )}
                      </span>
                    </label>
                    {r.kind === "bool" ? (
                      <label className="row" style={{ fontWeight: 500 }}>
                        <input type="checkbox" checked={val === "true"} onChange={(e) => set(e.target.checked ? "true" : "false")} style={{ width: 18, height: 18 }} />
                        {val === "true" ? "On" : "Off"}
                      </label>
                    ) : r.kind === "select" ? (
                      <select className="input" value={val} onChange={(e) => set(e.target.value)}>
                        {r.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    ) : r.kind === "secret" ? (
                      <div className="row">
                        <input className="input" style={{ flex: 1 }} type="password" autoComplete="new-password" placeholder={r.isSet ? "•••••••• set — type to replace" : r.placeholder ?? "not set"} value={draft[r.key] ?? ""} onChange={(e) => set(e.target.value)} />
                        {r.isSet && r.source === "saved" && <button type="button" className="btn sm danger" onClick={() => save(section, { [r.key]: "" })}>Clear</button>}
                      </div>
                    ) : (
                      <div className="row">
                        <input className="input" style={{ flex: 1 }} inputMode={r.kind === "percent" ? "decimal" : r.kind === "number" ? "numeric" : undefined} type={r.kind === "email" ? "email" : "text"} placeholder={r.placeholder} value={val} onChange={(e) => set(e.target.value)} />
                        {r.kind === "percent" && <span className="muted">%</span>}{r.kind === "number" && <span className="muted">min</span>}
                      </div>
                    )}
                    {r.help && <span className="muted small">{r.help}</span>}
                  </div>
                );
              })}
            </div>
            {section === "CRM & Meta ads" && <div style={{ marginTop: 14 }}><MetaHelp /></div>}
            <div className="row between" style={{ marginTop: 16 }}>
              <span className={msg[section]?.startsWith("Saved") ? "small" : "err"}>{msg[section]}</span>
              <span className="row">
                {section === "Email" && <TestEmail />}
                {section === "Monitoring" && <TestWebhook />}
                <button className="btn" disabled={!dirty || busy === section} onClick={() => save(section, changes)}>{busy === section ? "Saving…" : "Save"}</button>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TestEmail() {
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="btn ghost" onClick={() => setOpen(true)}>Send test</button>;
  return (
    <span className="row" style={{ gap: 6 }}>
      <input className="input" style={{ width: 200 }} type="email" placeholder="your@email" value={to} onChange={(e) => setTo(e.target.value)} />
      <button type="button" className="btn ghost" onClick={async () => { setNote("…"); try { setNote((await api<{ note: string }>("POST", "/admin/settings/test-email", { to })).note); } catch (e) { setNote((e as Error).message); } }}>Send</button>
      {note && <span className="small" style={{ maxWidth: 220 }}>{note}</span>}
    </span>
  );
}

function TestWebhook() {
  const [note, setNote] = useState("");
  return (
    <span className="row" style={{ gap: 6 }}>
      <button type="button" className="btn ghost" onClick={async () => { setNote("…"); try { await api("POST", "/admin/settings/test-webhook"); setNote("Test alert sent."); } catch (e) { setNote((e as Error).message); } }}>Send test alert</button>
      {note && <span className="small">{note}</span>}
    </span>
  );
}

/** Where to paste things in Meta, so Facebook / Instagram instant-form leads land in the CRM by themselves. */
function MetaHelp() {
  const [origin, setOrigin] = useState(""); // read after the first paint so server and browser render the same text
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <div className="muted small" style={{ background: "var(--navy-soft)", borderRadius: 12, padding: 12, lineHeight: 1.55 }}>
      <b style={{ color: "var(--navy)" }}>Connect Meta instant forms</b>
      <ol style={{ margin: "6px 0 0", paddingLeft: 18 }}>
        <li>In <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">Meta for Developers</a>, open your app › Webhooks › Page, and subscribe to <code>leadgen</code>.</li>
        <li>Callback URL: <code>{origin}/api/v1/webhooks/meta</code> (must be your public https address). Verify token: the word you typed above.</li>
        <li>Paste the app secret and a long-lived Page access token (with <code>leads_retrieval</code>) above, then Save.</li>
        <li>Send a test lead from Meta&apos;s <a href="https://developers.facebook.com/tools/lead-ads-testing" target="_blank" rel="noreferrer">Lead Ads Testing Tool</a>. It appears in CRM › New.</li>
      </ol>
      <div style={{ marginTop: 6 }}>Using a website ad instead? Point it at <code>{origin}/enquiry?utm_source=facebook&amp;utm_campaign=…</code> — no Meta setup needed.</div>
    </div>
  );
}
