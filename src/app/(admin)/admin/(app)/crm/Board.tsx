"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../_lib/api";
import { useLive } from "../../_components/Live";

export type BoardLead = {
  id: string; title: string; name: string; company: string | null; phone: string | null; source: string; stage: string;
  value: number | null; owner: string | null; nextActionAt: string | null; nextAction: string | null; lostReason: string | null;
  campaign: string | null; customerId: string | null; createdAt: string; last: { kind: string; body: string; at: string; outcome: string | null } | null;
};

/** Open stages only: Won and Lost leave the board and live in Customers. */
export const STAGES = [
  { key: "NEW", label: "New", color: "var(--stage-new)" },
  { key: "CONTACTED", label: "Contacted", color: "var(--stage-contacted)" },
  { key: "QUALIFIED", label: "Qualified", color: "var(--stage-qualified)" },
  { key: "QUOTED", label: "Quoted", color: "var(--stage-quoted)" },
] as const;
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m || 1} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? "yesterday" : `${d} days ago`;
};

const aed = (n: number) => `AED ${n.toLocaleString("en-AE", { maximumFractionDigits: 0 })}`;
const initials = (n: string) => n.split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
const OUTCOME: Record<string, string> = { answered: "answered", no_answer: "no answer", busy: "busy", wrong_number: "wrong number", call_back: "asked to call back", interested: "interested", not_interested: "not interested" };
const ICON: Record<string, string> = { call: "☎", whatsapp: "✆", email: "✉", meeting: "◉", note: "✎", stage: "➜", form: "✦" };

function due(at: string | null) {
  if (!at) return null;
  const d = new Date(at), now = new Date();
  const dubai = (x: Date) => new Date(x.getTime() + 4 * 3600000).toISOString().slice(0, 10);
  const label = d.toLocaleString("en-GB", { timeZone: "Asia/Dubai", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  if (d < now) return { tone: "over", label: `Overdue · ${label}` };
  if (dubai(d) === dubai(now)) return { tone: "today", label: `Today · ${d.toLocaleTimeString("en-GB", { timeZone: "Asia/Dubai", hour: "2-digit", minute: "2-digit" })}` };
  return { tone: "later", label };
}
const isAd = (s: string) => /ad\b|ad ·|Meta|Google|TikTok|Snapchat/i.test(s);

/** CRM pipeline: drag a card to another stage. Won adds the lead to Customers; Lost asks why. */
export function Board({ initial, closed }: { initial: BoardLead[]; closed: { won: number; lost: number; wonValue: number } }) {
  const [leads, setLeads] = useState(initial);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; href?: string; bad?: boolean } | null>(null);
  const { socket } = useLive();
  useEffect(() => setLeads(initial), [initial]);
  useEffect(() => {
    if (!socket) return;
    const on = (p: { name: string; again?: boolean }) => setToast({ text: p.again ? `${p.name} filled the form again` : `New lead: ${p.name} — refresh to see it`, href: "/admin/crm" });
    socket.on("lead:new", on);
    return () => { socket.off("lead:new", on); };
  }, [socket]);
  useEffect(() => {
    if (!toast) return;
    const h = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(h);
  }, [toast]);

  // Newest first in every column.
  const byStage = useMemo(() => Object.fromEntries(STAGES.map((s) => [s.key, leads.filter((l) => l.stage === s.key).sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))])), [leads]);
  const [counts, setCounts] = useState(closed);
  useEffect(() => setCounts(closed), [closed]);

  async function move(id: string, stage: string) {
    const lead = leads.find((l) => l.id === id);
    if (!lead || lead.stage === stage) return;
    let lostReason: string | undefined;
    if (stage === "LOST") {
      lostReason = window.prompt(`Why was “${lead.title}” lost? (price, chose another provider, no longer needed…)`)?.trim();
      if (!lostReason) return;
    }
    const before = leads;
    setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, stage, lostReason: lostReason ?? null } : l)));
    try {
      const r = await api<{ customer?: { id: string; name: string } }>("PUT", `/business/leads/${id}/stage`, { stage, lostReason });
      if (stage === "WON" || stage === "LOST") {
        // Closed: off the board, into Customers with its Won / Lost tag.
        setLeads((ls) => ls.filter((l) => l.id !== id));
        setCounts((c) => (stage === "WON" ? { ...c, won: c.won + 1, wonValue: c.wonValue + (lead.value ?? 0) } : { ...c, lost: c.lost + 1 }));
        setToast({ text: `${stage === "WON" ? "Won" : "Lost"} · ${r.customer?.name ?? lead.name} moved to Customers`, href: `/admin/customers?show=${stage === "WON" ? "won" : "lost"}` });
      }
    } catch (e) {
      setLeads(before);
      setToast({ text: (e as Error).message, bad: true });
    }
  }

  return (
    <>
      <div className="crm-board">
        {STAGES.map((st) => {
          const list = byStage[st.key] ?? [];
          const total = list.reduce((s, l) => s + (l.value ?? 0), 0);
          return (
            <section key={st.key} className={`crm-col ${over === st.key ? "over" : ""}`} style={{ ["--c" as string]: st.color }}
              onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== st.key) setOver(st.key); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
              onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || drag; setOver(null); setDrag(null); if (id) void move(id, st.key); }}>
              <header><span className="dot" />{st.label}<span className="n">{list.length}</span>{total ? <span className="sum">{aed(total)}</span> : null}</header>
              <div className="crm-sort">Newest first</div>
              <div className="crm-list">
                {list.map((l) => {
                  const d = !["WON", "LOST"].includes(l.stage) ? due(l.nextActionAt) : null;
                  const wa = l.phone ? `https://wa.me/${l.phone.replace(/\D/g, "").replace(/^0(?=5)/, "971")}` : null;
                  return (
                    <article key={l.id} className={`crm-card ${drag === l.id ? "dragging" : ""}`} draggable
                      onDragStart={(e) => { e.dataTransfer.setData("text/plain", l.id); e.dataTransfer.effectAllowed = "move"; setDrag(l.id); }}
                      onDragEnd={() => { setDrag(null); setOver(null); }}>
                      <Link href={`/admin/crm/${l.id}`} className="crm-card-main" draggable={false}>
                        <div className="crm-top">
                          <span className="av">{initials(l.name)}</span>
                          <div style={{ minWidth: 0 }}>
                            <b title={l.title}>{l.title}</b>
                            <div className="m">{l.company ? `${l.company} · ` : ""}{l.name}</div>
                          </div>
                        </div>
                        <div className="crm-tags">
                          <span className={`src ${isAd(l.source) ? "ad" : ""}`} title={l.campaign ? `Campaign: ${l.campaign}` : undefined}>{l.source}</span>
                          {l.value ? <span className="val">{aed(l.value)}</span> : null}
                          {l.customerId ? <span className="cust">customer</span> : null}
                        </div>
                        {d ? <div className={`due ${d.tone}`}>⏰ {l.nextAction ?? "Follow up"} · {d.label}</div> : null}
                        
                        <div className="added">Added {ago(l.createdAt)}</div>
                        {l.last ? <div className="last">{ICON[l.last.kind] ?? "•"} {l.last.outcome ? `${OUTCOME[l.last.outcome] ?? l.last.outcome} · ` : ""}{l.last.body.split("\n")[0]}</div> : null}
                      </Link>
                      <footer>
                        <span className="m">{l.owner ?? "Unassigned"}</span>
                        <span className="acts">
                          {l.phone ? <a href={`tel:${l.phone}`} title={`Call ${l.phone}`} draggable={false}>☎</a> : null}
                          {wa ? <a href={wa} target="_blank" rel="noreferrer" title="WhatsApp" draggable={false}>✆</a> : null}
                        </span>
                      </footer>
                    </article>
                  );
                })}
                {!list.length ? <div className="crm-empty">Drop a lead here</div> : null}
              </div>
            </section>
          );
        })}
      </div>
      <div className="crm-close">
        {(["WON", "LOST"] as const).map((k) => (
          <div key={k} className={`zone ${k === "WON" ? "won" : "lost"} ${over === k ? "over" : ""}`}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== k) setOver(k); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={(e) => { e.preventDefault(); const id = e.dataTransfer.getData("text/plain") || drag; setOver(null); setDrag(null); if (id) void move(id, k); }}>
            <span className="ic">{k === "WON" ? "✓" : "✕"}</span>
            <div style={{ flex: 1 }}>
              <b>Drop here · {k === "WON" ? "Won" : "Lost"}</b>
              <span>{k === "WON" ? "Leaves the board and goes to Customers, tagged Won" : "Asks why, then goes to Customers, tagged Lost"}</span>
            </div>
            <a href={`/admin/customers?show=${k === "WON" ? "won" : "lost"}`}>{k === "WON" ? `${counts.won} this month${counts.wonValue ? ` · ${aed(counts.wonValue)}` : ""}` : `${counts.lost} this month`} →</a>
          </div>
        ))}
      </div>
      {toast ? (
        <div className={`crm-toast ${toast.bad ? "bad" : ""}`} role="status">
          {toast.text}{toast.href ? <> · <a href={toast.href}>{toast.bad ? "" : "open"}</a></> : null}
        </div>
      ) : null}
    </>
  );
}
