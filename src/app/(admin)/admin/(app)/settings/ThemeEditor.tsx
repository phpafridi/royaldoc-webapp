"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";
import { contrast, DEFAULT_COLORS, GROUPS, isHex, PRESETS, READABLE, resolveTheme, TOKENS, type Colors } from "@/lib/adminTheme";

const root = () => document.documentElement;
const applyLive = (c: Colors) => { for (const t of TOKENS) root().style.setProperty(`--${t.key}`, c[t.key]); };
const clearLive = () => { for (const t of TOKENS) root().style.removeProperty(`--${t.key}`); };

/** Settings → Colours: presets, every colour of the command center, live preview while you edit. */
export function ThemeEditor({ saved, updatedBy, updatedAt }: { saved: string; updatedBy: string | null; updatedAt: string | null }) {
  const router = useRouter();
  const start = useMemo(() => resolveTheme(saved), [saved]);
  const [preset, setPreset] = useState(start.preset);
  const [colors, setColors] = useState<Colors>(start.colors);
  const [hex, setHex] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<string>("Brand");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const live = useRef(false);

  const dirty = TOKENS.some((t) => colors[t.key] !== start.colors[t.key]) || preset !== start.preset;
  const base = PRESETS.find((p) => p.id === preset)?.colors ?? DEFAULT_COLORS;
  const changedFromPreset = TOKENS.filter((t) => colors[t.key] !== base[t.key]).length;

  // Live preview: the whole command center (sidebar included) changes while you edit.
  useEffect(() => {
    if (!dirty && !live.current) return;
    live.current = true;
    applyLive(colors);
  }, [colors, dirty]);
  useEffect(() => () => clearLive(), []); // leaving the page without saving drops the preview
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const set = (k: string, v: string) => { setColors((c) => ({ ...c, [k]: v.toLowerCase() })); setHex((h) => ({ ...h, [k]: v })); setMsg(""); };
  const pick = (id: string) => { const p = PRESETS.find((x) => x.id === id)!; setPreset(id); setColors({ ...DEFAULT_COLORS, ...p.colors }); setHex({}); setMsg(""); };
  // Short bold labels (tags, badges) read fine from 3:1; normal text needs 4.5:1.
  const warnings = READABLE.map(([fg, bg, what]) => ({ what, ratio: contrast(colors[fg], colors[bg]), fg, bg, min: /tags|Current page|buttons/.test(what) ? 3 : 4.5 })).filter((w) => w.ratio < w.min);

  async function save() {
    setBusy(true); setMsg("");
    const overrides = Object.fromEntries(TOKENS.filter((t) => colors[t.key] !== base[t.key]).map((t) => [t.key, colors[t.key]]));
    try {
      await api("PUT", "/admin/settings", { changes: { "ui.theme": JSON.stringify({ preset, colors: overrides }) } });
      setMsg("Saved — everyone sees these colours now.");
      router.refresh();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  async function resetAll() {
    if (!confirm("Go back to the original Royal Doctor colours for everyone?")) return;
    setBusy(true);
    try {
      await api("PUT", "/admin/settings", { changes: { "ui.theme": null } });
      setPreset("royal"); setColors({ ...DEFAULT_COLORS }); setHex({}); clearLive(); live.current = false;
      setMsg("Back to the original colours.");
      router.refresh();
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  const discard = () => { setPreset(start.preset); setColors(start.colors); setHex({}); clearLive(); live.current = false; setMsg(""); };

  return (
    <div className="card theme-ed" id="colours">
      <div className="row between wrap" style={{ gap: 10 }}>
        <div>
          <h3 style={{ margin: 0 }}>Colours</h3>
          <div className="muted small">Every colour of the command center. Pick a theme, then change anything — the whole screen previews it as you go. {updatedBy ? `Last saved by ${updatedBy}${updatedAt ? ` · ${new Date(updatedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" })}` : ""}.` : ""}</div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {dirty && <button className="btn ghost" disabled={busy} onClick={discard}>Discard changes</button>}
          <button className="btn ghost" disabled={busy} onClick={() => void resetAll()}>Reset to original</button>
          <button className="btn gold" disabled={busy || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save colours"}</button>
        </div>
      </div>
      {dirty && <div className="theme-dirty">Previewing — not saved yet. Only you can see this until you click <b>Save colours</b>.</div>}
      {msg && <div className={msg.startsWith("Saved") || msg.startsWith("Back") ? "ok-banner" : "err"} style={{ marginTop: 8 }}>{msg}</div>}

      <h4 className="theme-h">1. Start from a theme</h4>
      <div className="theme-presets">
        {PRESETS.map((p) => {
          const c = { ...DEFAULT_COLORS, ...p.colors };
          return (
            <button key={p.id} type="button" className={`theme-p ${preset === p.id ? "on" : ""}`} onClick={() => pick(p.id)} aria-pressed={preset === p.id}>
              <span className="mini" style={{ background: c.bg, borderColor: c.line }}>
                <span className="mside" style={{ background: c["side-bg"] }}><i style={{ background: c["side-active-bg"] }} /><i style={{ background: c["side-txt"], opacity: .5 }} /><i style={{ background: c["side-txt"], opacity: .5 }} /></span>
                <span className="mmain">
                  <span className="mcard" style={{ background: c.card, borderColor: c.line }}><i style={{ background: c.ink }} /><i style={{ background: c.mut, width: "60%" }} /></span>
                  <span className="mrow"><b style={{ background: c.navy }} /><b style={{ background: c.gold }} /><em style={{ background: c["green-soft"], borderColor: c.green }} /></span>
                </span>
              </span>
              <span className="pn"><b>{p.name}</b><small>{p.note}</small></span>
            </button>
          );
        })}
      </div>

      <div className="theme-grid">
        <div>
          <h4 className="theme-h">2. Change any colour {changedFromPreset > 0 && <span className="tag gold">{changedFromPreset} changed from the theme</span>}</h4>
          {GROUPS.map((g) => (
            <details key={g} className="theme-group" open={open === g} onToggle={(e) => (e.currentTarget as HTMLDetailsElement).open && setOpen(g)}>
              <summary><b>{g}</b><span className="swatches">{TOKENS.filter((t) => t.group === g).slice(0, 10).map((t) => <i key={t.key} style={{ background: colors[t.key] }} />)}</span></summary>
              <div className="theme-rows">
                {TOKENS.filter((t) => t.group === g).map((t) => {
                  const shown = hex[t.key] ?? colors[t.key];
                  const changed = colors[t.key] !== base[t.key];
                  return (
                    <label key={t.key} className="theme-row">
                      <input type="color" value={colors[t.key]} onChange={(e) => set(t.key, e.target.value)} aria-label={t.label} />
                      <span className="tl"><b>{t.label}{changed && <em title="Changed from the theme"> •</em>}</b>{t.help && <small>{t.help}</small>}</span>
                      <input className="input mono" value={shown} maxLength={7} spellCheck={false}
                        onChange={(e) => { const v = e.target.value.trim(); setHex((h) => ({ ...h, [t.key]: v })); const full = /^#?[0-9a-f]{6}$/i.test(v) ? (v.startsWith("#") ? v : `#${v}`) : null; if (full && isHex(full)) setColors((c) => ({ ...c, [t.key]: full.toLowerCase() })); }}
                        onBlur={() => setHex((h) => { const n = { ...h }; delete n[t.key]; return n; })} />
                      {changed ? <button type="button" className="btn sm ghost" title="Back to the theme's colour" onClick={(e) => { e.preventDefault(); set(t.key, base[t.key]); }}>↺</button> : <span style={{ width: 30 }} />}
                    </label>
                  );
                })}
              </div>
            </details>
          ))}
        </div>

        <div className="theme-side">
          <h4 className="theme-h">Preview</h4>
          <div className="theme-preview">
            <div className="row wrap" style={{ gap: 8 }}><button type="button" className="btn">Primary</button><button type="button" className="btn gold">Accent</button><button type="button" className="btn ghost">Ghost</button></div>
            <div className="row wrap" style={{ gap: 6 }}><span className="tag green">Paid</span><span className="tag amber">Due soon</span><span className="tag red">Overdue</span><span className="chip blue">Leave</span><span className="chip violet">Holiday</span><span className="tag gold">Accent</span><span className="tag gray">Draft</span></div>
            <div className="kpi gold card" style={{ padding: 14 }}><div className="l">Highlighted card</div><div className="v">AED 12,480</div><div className="s">soft text on primary</div></div>
            <div className="card" style={{ padding: 12 }}><b style={{ color: "var(--ink)" }}>Main text</b><div style={{ color: "var(--txt)" }}>Body text on a card</div><div className="muted small">Muted text · 22 Dec 2026</div><input className="input" placeholder="An input" style={{ marginTop: 8, width: "100%" }} /></div>
            <div className="tabs"><a className="on">Selected</a><a>Tab</a><a>Tab</a></div>
            <div className="row" style={{ gap: 6 }}>{["stage-new", "stage-contacted", "stage-qualified", "stage-quoted"].map((k) => <span key={k} className="theme-stage" style={{ borderLeftColor: `var(--${k})` }}>{TOKENS.find((t) => t.key === k)!.label.replace("CRM: ", "")}</span>)}</div>
          </div>
          <h4 className="theme-h">Easy to read?</h4>
          {warnings.length ? (
            <div className="theme-warn">{warnings.map((w) => <div key={w.what}><span className="sw" style={{ background: colors[w.bg], color: colors[w.fg] }}>Aa</span>{w.what} <b>{w.ratio.toFixed(1)}:1</b> {w.ratio < 3 ? "— hard to read" : "— a bit faint"}</div>)}<small className="muted">Aim for 4.5:1 or more for text (3:1 for buttons and tags) so it&apos;s easy to read for everyone.</small></div>
          ) : <div className="ok-banner small">All text is easy to read with these colours ✓</div>}
        </div>
      </div>
    </div>
  );
}
