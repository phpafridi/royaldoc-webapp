"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../_lib/api";
import { ChatPause } from "./ChatPause";
import { useLive } from "../../_components/Live";
import { dateTime, time } from "../../_lib/format";

export type ThreadJson = { id: string; subject: string; status: string; staffUnread: number; lastMessageAt: string; bookingId: string | null; user: { id: string; name: string; phone: string | null; role: string; chatPausedUntil?: string | null }; messages: { body: string; fromStaff: boolean }[] };
type Msg = { id: string; body: string; fromStaff: boolean; createdAt: string; sender: { name: string } };

export function SupportInbox({ threads, initial }: { threads: ThreadJson[]; initial: string | null }) {
  const router = useRouter();
  const { socket } = useLive();
  const [sel, setSel] = useState<string | null>(initial ?? threads[0]?.id ?? null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const current = threads.find((t) => t.id === sel);

  const load = async (id: string) => setMsgs((await api<{ messages: Msg[] }>("GET", `/support/threads/${id}`)).messages);
  useEffect(() => { if (sel) void load(sel); }, [sel]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);
  useEffect(() => {
    if (!socket) return;
    const on = (p: { threadId: string; message?: Msg }) => {
      if (p.threadId === sel && p.message) setMsgs((m) => (m.some((x) => x.id === p.message!.id) ? m : [...m, p.message!]));
      router.refresh();
    };
    socket.on("support:message", on);
    return () => { socket.off("support:message", on); };
  }, [socket, sel, router]);

  return (
    <div className="split" style={{ gridTemplateColumns: "340px minmax(0,1fr)" }}>
      <div className="card" style={{ padding: 6 }}>
        {threads.map((t) => (
          <button key={t.id} onClick={() => setSel(t.id)} className="req" style={{ display: "block", width: "100%", textAlign: "left", marginBottom: 6, cursor: "pointer", borderColor: t.id === sel ? "var(--navy)" : undefined, background: t.id === sel ? "var(--navy-soft)" : "var(--card)" }}>
            <div className="row between"><b>{t.user.name}</b>{t.staffUnread ? <span className="tag gold">{t.staffUnread} new</span> : t.status === "CLOSED" ? <span className="tag gray">closed</span> : null}</div>
            <div className="small strong" style={{ marginTop: 2 }}>{t.subject}</div>
            <div className="muted small" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{t.messages[0]?.fromStaff ? "You: " : ""}{t.messages[0]?.body}</div>
            <div className="muted small">{t.user.role.toLowerCase()} · {dateTime(t.lastMessageAt)}</div>
          </button>
        ))}
        {!threads.length && <div className="empty">No conversations yet.</div>}
      </div>
      <div className="card" style={{ display: "flex", flexDirection: "column", minHeight: 560 }}>
        {current ? (
          <>
            <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
              <h3 style={{ margin: 0 }}>{current.subject} <small>{current.user.name} · {current.user.phone ?? ""}{current.bookingId ? " · about a visit" : ""}</small></h3>
              <ChatPause userId={current.user.id} pausedUntil={current.user.chatPausedUntil ?? null} />
            </div>
            <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "6px 2px", maxHeight: 520 }}>
              {msgs.map((m) => (
                <div key={m.id} style={{ alignSelf: m.fromStaff ? "flex-end" : "flex-start", maxWidth: "72%", background: m.fromStaff ? "var(--navy)" : "var(--bg)", color: m.fromStaff ? "var(--on-primary)" : "var(--ink)", borderRadius: 14, padding: "8px 12px" }}>
                  <div>{m.body}</div>
                  <div style={{ fontSize: 11, opacity: 0.7, marginTop: 2 }}>{m.sender.name} · {time(m.createdAt)}</div>
                </div>
              ))}
              <div ref={end} />
            </div>
            <form
              className="row"
              style={{ marginTop: 10 }}
              onSubmit={async (e) => {
                e.preventDefault();
                if (!text.trim()) return;
                setErr("");
                try {
                  const m = await api<Msg>("POST", `/support/threads/${current.id}/messages`, { body: text });
                  setMsgs((x) => (x.some((y) => y.id === m.id) ? x : [...x, m]));
                  setText("");
                } catch (x) {
                  setErr((x as Error).message);
                }
              }}
            >
              <input className="input" style={{ flex: 1 }} placeholder="Reply…" value={text} onChange={(e) => setText(e.target.value)} />
              <button className="btn">Send</button>
              {current.status === "OPEN" && <button type="button" className="btn ghost" onClick={async () => { await api("POST", `/support/threads/${current.id}/close`); router.refresh(); }}>Close</button>}
            </form>
            {err && <div className="err">{err}</div>}
          </>
        ) : (
          <div className="empty">Select a conversation.</div>
        )}
      </div>
    </div>
  );
}
