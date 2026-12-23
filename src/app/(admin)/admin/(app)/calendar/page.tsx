import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { calendarRange, type CalItem } from "@/server/business/calendar";
import { time } from "../../_lib/format";
import { ActionButton } from "../../_components/biz";
import { EventForm } from "./Client";

const K = (d: Date | string) => new Date(new Date(d).getTime() + 4 * 3600000).toISOString().slice(0, 10);
const LAYERS: [string, string][] = [["visit", "Visits"], ["shift", "Shifts"], ["event", "Team events"]];

export default async function Calendar({ searchParams }: { searchParams: Promise<{ m?: string; d?: string; hide?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const todayK = K(new Date());
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? sp.m! : todayK.slice(0, 7);
  const sel = /^\d{4}-\d{2}-\d{2}$/.test(sp.d ?? "") ? sp.d! : month === todayK.slice(0, 7) ? todayK : `${month}-01`;
  const hide = new Set((sp.hide ?? "").split(",").filter(Boolean));
  const first = new Date(`${month}-01T12:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7; // weeks start Monday
  const gridStart = new Date(first.getTime() - lead * 86400000);
  const cells = Array.from({ length: 42 }, (_, i) => K(new Date(gridStart.getTime() + i * 86400000 - 4 * 3600000 + 12 * 3600000)));
  const from = new Date(`${cells[0]}T00:00:00+04:00`), to = new Date(`${cells[41]}T23:59:59+04:00`);
  const [items, staff] = await Promise.all([calendarRange(from, to), db.user.findMany({ where: { role: { in: ["ADMIN", "DISPATCHER", "FINANCE", "LAB", "CLINICIAN"] }, active: true }, select: { id: true, name: true, role: true }, orderBy: { name: "asc" } })]);
  const shown = items.filter((i) => !hide.has(i.kind));
  // An item shows on each day it covers (multi-day leave); night shifts show on the start day.
  const onDay = (k: string) => shown.filter((i) => (i.kind === "event" ? K(i.start) <= k && K(new Date(new Date(i.end).getTime() - 1000)) >= k : K(i.start) === k));
  const nav = (p: Record<string, string | undefined>) => `?${new URLSearchParams(Object.entries({ m: month, d: sel, hide: sp.hide, ...p }).filter(([, v]) => v) as [string, string][])}`;
  const prev = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 7);
  const dayAll = onDay(sel);
  const dayShifts = dayAll.filter((i) => i.kind === "shift");
  const dayItems = dayAll.filter((i) => i.kind !== "shift");
  const chip = (i: CalItem) => <Link key={i.kind + i.id} href={nav({ d: K(i.start) })} className={`chip ${i.tone}`} title={`${i.title}${i.sub ? ` · ${i.sub}` : ""}`}>{i.allDay ? "" : `${time(i.start)} `}{i.kind === "visit" ? i.title.split(" · ")[1] ?? i.title : i.title}</Link>;
  return (
    <>
      <div className="top">
        <div><h1>Calendar</h1><p>Visits, clinician shifts and team events in one place · Dubai time</p></div>
        <div className="row">
          <div className="tabs">{LAYERS.map(([k, l]) => { const off = hide.has(k); const nextHide = off ? [...hide].filter((x) => x !== k) : [...hide, k]; return <Link key={k} href={nav({ hide: nextHide.join(",") || undefined })} className={off ? "" : "on"}>{l}</Link>; })}</div>
          <div className="tabs"><Link href={nav({ m: prev, d: undefined })}>←</Link><Link href={nav({ m: todayK.slice(0, 7), d: todayK })} className="on">{first.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })}</Link><Link href={nav({ m: next, d: undefined })}>→</Link></div>
        </div>
      </div>
      <div className="split" style={{ gridTemplateColumns: "minmax(0,1fr) 360px" }}>
        <div className="cal">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div className="dh" key={d}>{d}</div>)}
          {cells.map((k) => {
            const list = onDay(k);
            const visits = list.filter((i) => i.kind === "visit");
            const shifts = list.filter((i) => i.kind === "shift");
            const events = list.filter((i) => i.kind === "event");
            const top = [...events, ...visits].slice(0, 3);
            const more = events.length + visits.length - top.length;
            return (
              <div key={k} className={`d ${k.slice(0, 7) !== month ? "out" : ""} ${k === sel ? "sel" : ""}`}>
                <Link href={nav({ d: k })} className={`n ${k === todayK ? "today" : ""}`}><span>{Number(k.slice(8))}</span>{visits.length > 0 && <small className="muted">{visits.length} visit{visits.length === 1 ? "" : "s"}</small>}</Link>
                {top.map(chip)}
                {more > 0 && <Link href={nav({ d: k })} className="muted small">+{more} more</Link>}
                {shifts.length > 0 && <Link href={nav({ d: k })} className="chip green">{shifts.length} on shift</Link>}
              </div>
            );
          })}
        </div>
        <div className="col" style={{ gap: 14 }}>
          <div className="card">
            <h3>{new Date(`${sel}T12:00:00+04:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Dubai" })}</h3>
            {dayItems.map((i) => (
              <div key={i.kind + i.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                <div className="row between"><span className={`chip ${i.tone}`} style={{ display: "inline-block" }}>{i.allDay ? "All day" : `${time(i.start)}–${time(i.end)}`}</span><span className="muted small">{i.kind === "visit" ? "visit" : i.kind === "shift" ? "shift" : (i.eventKind ?? "").toLowerCase()}</span></div>
                <div style={{ marginTop: 4 }}>{i.href ? <Link href={i.href}><b>{i.title}</b></Link> : <b>{i.title}</b>}</div>
                {i.sub && <div className="muted small">{i.sub}</div>}
                {i.location && <div className="small">📍 {i.location}</div>}
                {i.notes && <div className="small muted" style={{ whiteSpace: "pre-wrap" }}>{i.notes}</div>}
                {i.kind === "event" && <div className="row" style={{ marginTop: 6 }}><a className="btn sm ghost" href={`/api/v1/business/events/${i.id}/ics`}>Add to phone (.ics)</a><ActionButton label="Delete" method="DELETE" path={`/business/events/${i.id}`} className="btn sm danger" confirmText={`Delete "${i.title}"?`} /></div>}
              </div>
            ))}
            {dayShifts.length > 0 && (
              <div style={{ padding: "10px 0 0" }}>
                <div className="row between"><span className="chip green" style={{ display: "inline-block" }}>On shift · {dayShifts.length}</span><Link className="small" href="/admin/schedule">Schedule →</Link></div>
                {dayShifts.map((s) => <div key={s.id} className="row between small" style={{ padding: "3px 0" }}><span>{s.title.replace(/ on shift$/, "")}</span><span className="muted mono">{time(s.start)}–{time(s.end)}</span></div>)}
              </div>
            )}
            {!dayAll.length && <div className="muted">Nothing on this day.</div>}
          </div>
          <EventForm date={sel} staff={staff} />
        </div>
      </div>
    </>
  );
}
