"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "../../../_lib/api";
import { F, plusDays, useAction } from "../../../_components/biz";
import type { PinPlace } from "../../../_components/PinPicker";

const PinPicker = dynamic(() => import("../../../_components/PinPicker"), { ssr: false, loading: () => <div className="pin-map" /> });

type Acc = { id: string; name: string; phone: string | null; username: string | null; patients: { id: string; name: string; relation: string; insurer: string | null }[]; addresses: { id: string; label: string; line: string }[] };
type Svc = { slug: string; name: string; price: string };
type Lead = { id: string; name: string; phone: string | null; email: string | null; interest: string | null; stage: string; source: string | null };
type Done = { bookingId: string; code: string; login: { username: string; password: string } | null; phone: string | null; visitUrl: string; when: string; service: string; patient: string; location: string | null };

const RELATIONS = ["Mother", "Father", "Child", "Spouse", "Sibling", "Grandparent", "Other"];
const EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Umm Al Quwain", "Ras Al Khaimah", "Fujairah"];

export function BookVisit({ lead, services }: { lead: Lead; services: Svc[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn gold" onClick={() => setOpen(true)}>＋ Book visit</button>
      {open && <Form lead={lead} services={services} close={() => setOpen(false)} />}
    </>
  );
}

function Form({ lead, services, close }: { lead: Lead; services: Svc[]; close: () => void }) {
  const [accounts, setAccounts] = useState<Acc[] | null>(null);
  const [accId, setAccId] = useState<string>("new");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Acc[]>([]);
  const [na, setNa] = useState({ name: lead.name, phone: lead.phone ?? "", email: lead.email ?? "", appAccess: false });
  const src = (lead.source ?? "").toLowerCase();
  const [channel, setChannel] = useState(src.includes("whatsapp") ? "whatsapp" : src.includes("walk") ? "walk-in" : src.includes("website") || src.includes(" ad") ? "website" : "phone");
  const [patientId, setPatientId] = useState<string>("self");
  const [np, setNp] = useState({ name: "", relation: "Mother", gender: "" });
  const [addrId, setAddrId] = useState<string>("new");
  const [ad, setAd] = useState({ label: "Home", line1: "", area: "", emirate: "Dubai", notes: "" });
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [v, setV] = useState({ serviceSlug: services[0]?.slug ?? "", date: plusDays(1), time: "10:00", payWith: "CASH", symptoms: lead.interest ?? "" });
  const [markWon, setMarkWon] = useState(!["WON", "LOST"].includes(lead.stage));
  const [done, setDone] = useState<Done | null>(null);
  const [copied, setCopied] = useState(false);
  const { busy, err, run, router } = useAction();
  const [slots, setSlots] = useState<{ startsAt: string; available: boolean }[] | null>(null);
  useEffect(() => {
    setSlots(null);
    if (!v.serviceSlug || !v.date) return;
    void api<{ slots: { startsAt: string; available: boolean }[] }>("GET", `/availability?service=${encodeURIComponent(v.serviceSlug)}&date=${v.date}`).then((r) => setSlots(r.slots)).catch(() => setSlots([]));
  }, [v.serviceSlug, v.date]);
  const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Dubai" });
  const free = (slots ?? []).filter((x) => x.available);
  const chosenFree = free.some((x) => Math.abs(new Date(x.startsAt).getTime() - new Date(`${v.date}T${v.time}:00+04:00`).getTime()) < 30 * 60000);

  // accounts that match the lead's mobile / email
  useEffect(() => {
    void api<{ accounts: Acc[] }>("GET", `/business/leads/${lead.id}/book`).then((r) => {
      setAccounts(r.accounts);
      if (r.accounts[0]) pick(r.accounts[0]);
    }).catch(() => setAccounts([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.id]);
  useEffect(() => {
    if (q.trim().length < 2) return setFound([]);
    const t = setTimeout(() => void api<Acc[]>("GET", `/business/patients?q=${encodeURIComponent(q)}`).then(setFound).catch(() => setFound([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && !busy && close();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [busy, close]);

  const all = [...(accounts ?? []), ...found.filter((f) => !(accounts ?? []).some((a) => a.id === f.id))];
  const acc = all.find((a) => a.id === accId) ?? null;
  function pick(a: Acc) {
    setAccounts((cur) => (cur && !cur.some((x) => x.id === a.id) ? [...cur, a] : cur));
    setAccId(a.id); setQ(""); setFound([]);
    setPatientId(a.patients[0]?.id ?? "self");
    setAddrId(a.addresses[0]?.id ?? "new");
  }
  const onPin = (lat: number, lng: number, place: PinPlace | null) => {
    setPin({ lat, lng });
    if (place) setAd((d) => ({
      ...d,
      area: d.area || place.area || place.city || "",
      line1: d.line1 || place.line1 || "",
      emirate: EMIRATES.find((e) => (place.region ?? place.city ?? "").includes(e)) ?? d.emirate,
    }));
  };

  const book = () =>
    run(
      () => api<Done>("POST", `/business/leads/${lead.id}/book`, {
        account: accId === "new" ? { mode: "new", name: na.name, phone: na.phone, email: na.email || null, appAccess: na.appAccess } : { mode: "existing", userId: accId },
        patient: patientId === "self" ? { mode: "new", name: accId === "new" ? na.name : acc?.name ?? lead.name, relation: "Self" }
          : patientId === "other" ? { mode: "new", name: np.name, relation: np.relation, gender: np.gender || null }
          : { mode: "existing", patientId },
        address: addrId === "new" ? { mode: "new", ...ad, lat: pin?.lat ?? null, lng: pin?.lng ?? null, notes: ad.notes || null } : { mode: "existing", addressId: addrId },
        ...v, symptoms: v.symptoms || null, markWon, channel,
      }),
      (r) => { setDone(r); router.refresh(); },
    );

  if (done) {
    const first = (accId === "new" ? na.name : acc?.name ?? lead.name).split(" ")[0];
    const msg = `Hello ${first}, your Royal Doctor home visit is booked ✅\n${done.service} for ${done.patient}\n${done.when}\nBooking ${done.code}\n\nFollow your visit (no app needed): ${done.visitUrl}${done.login ? `\n\nOr sign in to the Royal Doctor app — username: ${done.login.username}, temporary password: ${done.login.password} (change it under Profile → Password).` : ""}\nThe clinician will call you before arriving.`;
    return (
      <div className="adj-back">
        <div className="adj-box card">
          <h3 style={{ marginTop: 0 }}>✓ Visit {done.code} booked</h3>
          <p className="muted">It&apos;s on the Appointments page and Dispatch, and in the patient&apos;s app. Assign a clinician from Dispatch or the booking page.</p>
          {(done.location === "area" || done.location === "emirate") && <div className="warn-banner" style={{ marginBottom: 10 }}>No exact pin — the home is placed at the centre of {done.location === "area" ? "the area" : "the emirate"} on the map. Ask the patient to share their WhatsApp location, or the clinician confirms it by phone.</div>}
          <div className="bv-login">
            <b>Send the patient their visit details</b>
            <div className="muted small">The message has a private link where they can follow the visit — clinician on the way, time and bill — without the app.</div>
            <div className="mono small" style={{ margin: "8px 0", wordBreak: "break-all" }}>{done.visitUrl}</div>
            {done.login && <div className="row" style={{ gap: 24, margin: "8px 0" }}><span>App username <b className="mono">{done.login.username}</b></span><span>Temporary password <b className="mono">{done.login.password}</b> <span className="muted small">(shown once)</span></span></div>}
            <div className="row" style={{ gap: 8 }}>
              {done.phone && <a className="btn gold sm" target="_blank" rel="noreferrer" href={`https://wa.me/${done.phone.replace(/\D/g, "")}?text=${encodeURIComponent(msg)}`}>Send on WhatsApp ↗</a>}
              <button className="btn ghost sm" onClick={() => { void navigator.clipboard?.writeText(msg).then(() => setCopied(true)).catch(() => null); }}>{copied ? "Copied ✓" : "Copy message"}</button>
            </div>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 14, justifyContent: "flex-end" }}>
            <button className="btn ghost" onClick={close}>Close</button>
            <Link className="btn" href={`/admin/bookings/${done.bookingId}`}>Open booking</Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="adj-back" onMouseDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <div className="adj-box card" style={{ width: "min(720px, 100%)" }} role="dialog" aria-label="Book a visit">
        <div className="row between"><h3 style={{ margin: 0 }}>Book a home visit · {lead.name}</h3><button className="btn sm ghost" onClick={close} aria-label="Close">✕</button></div>

        <div className="adj-sec">1 · App account</div>
        {accounts === null ? <div className="muted small">Looking for an existing account…</div> : (
          <>
            {all.map((a) => (
              <label key={a.id} className={`bv-choice ${accId === a.id ? "on" : ""}`}>
                <input type="radio" checked={accId === a.id} onChange={() => pick(a)} />
                <span><b>{a.name}</b> <span className="muted small">{a.phone ?? ""}{a.username ? ` · @${a.username}` : ""}</span><br /><span className="muted small">{a.patients.map((p) => `${p.name} (${p.relation})`).join(", ") || "no patients yet"} · {a.addresses.length} address{a.addresses.length === 1 ? "" : "es"}</span>{(accounts ?? []).some((x) => x.id === a.id) && accounts!.indexOf(a) === 0 && <span className="tag green" style={{ marginLeft: 6 }}>same mobile as the lead</span>}</span>
              </label>
            ))}
            <label className={`bv-choice ${accId === "new" ? "on" : ""}`}>
              <input type="radio" checked={accId === "new"} onChange={() => { setAccId("new"); setPatientId("self"); setAddrId("new"); }} />
              <span><b>New patient</b><br /><span className="muted small">For someone who called, sent a WhatsApp or walked in. No app needed — they get a link to follow the visit.</span></span>
            </label>
            {accId === "new" ? (
              <div className="fgrid">
                <F label="Full name"><input className="input" value={na.name} onChange={(e) => setNa({ ...na, name: e.target.value })} /></F>
                <F label="UAE mobile"><input className="input" value={na.phone} placeholder="050 123 4567" onChange={(e) => setNa({ ...na, phone: e.target.value })} /></F>
                <F label="Email (optional)" className="w2"><input className="input" value={na.email} onChange={(e) => setNa({ ...na, email: e.target.value })} /></F>
                <label className="row small w4" style={{ gap: 6 }}><input type="checkbox" checked={na.appAccess} onChange={(e) => setNa({ ...na, appAccess: e.target.checked })} /> They also want to use the Royal Doctor app (you get a username and temporary password to send them)</label>
              </div>
            ) : null}
            <div style={{ position: "relative", marginTop: 6 }}>
              <input className="input" style={{ width: "100%" }} value={q} placeholder="…or find another app account by name, mobile or username" onChange={(e) => setQ(e.target.value)} />
              {found.length > 0 && <div className="card pin-results">{found.map((a) => <button type="button" key={a.id} onClick={() => pick(a)}><b>{a.name}</b><span className="muted small">{a.phone ?? ""} · @{a.username}</span></button>)}</div>}
            </div>
          </>
        )}

        <div className="adj-sec">2 · Who is the visit for</div>
        <div className="fgrid">
          <F label="Patient" className="w2">
            <select className="input" value={patientId} onChange={(e) => setPatientId(e.target.value)}>
              {acc ? acc.patients.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.relation}){p.insurer ? ` · ${p.insurer}` : ""}</option>) : <option value="self">{na.name || "The account holder"} (themself)</option>}
              <option value="other">Someone else in the family…</option>
            </select>
          </F>
          {patientId === "other" && <>
            <F label="Patient's full name"><input className="input" value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} /></F>
            <F label="Relation to account holder"><select className="input" value={np.relation} onChange={(e) => setNp({ ...np, relation: e.target.value })}>{RELATIONS.map((r) => <option key={r}>{r}</option>)}</select></F>
          </>}
        </div>

        <div className="adj-sec">3 · Where</div>
        {acc && acc.addresses.length > 0 && (
          <F label="Address">
            <select className="input" value={addrId} onChange={(e) => setAddrId(e.target.value)}>
              {acc.addresses.map((a) => <option key={a.id} value={a.id}>{a.label} · {a.line}</option>)}
              <option value="new">A new address…</option>
            </select>
          </F>
        )}
        {addrId === "new" && (
          <>
            <PinPicker value={pin} onChange={onPin} />
            {!pin && <div className="muted small" style={{ marginTop: 2 }}>No pin? Just type the address below — it&apos;s found on the map automatically (or placed at the area&apos;s centre and marked “approximate”).</div>}
            <div className="fgrid" style={{ marginTop: 6 }}>
              <F label="Building / villa, flat" className="w2"><input className="input" value={ad.line1} placeholder="e.g. Marina Gate 2, flat 1804" onChange={(e) => setAd({ ...ad, line1: e.target.value })} /></F>
              <F label="Area"><input className="input" value={ad.area} placeholder="e.g. Dubai Marina" onChange={(e) => setAd({ ...ad, area: e.target.value })} /></F>
              <F label="Emirate"><select className="input" value={ad.emirate} onChange={(e) => setAd({ ...ad, emirate: e.target.value })}>{EMIRATES.map((x) => <option key={x}>{x}</option>)}</select></F>
              <F label="Label"><select className="input" value={ad.label} onChange={(e) => setAd({ ...ad, label: e.target.value })}>{["Home", "Hotel", "Office", "Other"].map((x) => <option key={x}>{x}</option>)}</select></F>
              <F label="Directions for the clinician (optional)" className="w3"><input className="input" value={ad.notes} placeholder="e.g. gate 3, call on arrival" onChange={(e) => setAd({ ...ad, notes: e.target.value })} /></F>
            </div>
          </>
        )}

        <div className="adj-sec">4 · Visit</div>
        <div className="fgrid">
          <F label="Service" className="w2"><select className="input" value={v.serviceSlug} onChange={(e) => setV({ ...v, serviceSlug: e.target.value })}>{services.map((s) => <option key={s.slug} value={s.slug}>{s.name} · {s.price}</option>)}</select></F>
          <F label="Date"><input className="input" type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></F>
          <F label="Time (Dubai)"><input className="input" type="time" step={900} value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} /></F>
          <div className="field w4">
            <label>Free times that day</label>
            {slots === null ? <span className="muted small">Checking the clinicians&apos; shifts…</span> : free.length ? (
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {free.map((x) => { const t = hhmm(x.startsAt); return <button type="button" key={x.startsAt} className={`btn sm ${t === v.time ? "" : "ghost"}`} onClick={() => setV({ ...v, time: t })}>{t}</button>; })}
              </div>
            ) : <span className="small" style={{ color: "var(--amber)" }}>No clinician for this service is on shift with a free slot that day — pick another day, or add a shift under Schedule.</span>}
            {slots !== null && free.length > 0 && !chosenFree && <span className="small" style={{ color: "var(--amber)" }}>{v.time} isn&apos;t free — pick one of the times above.</span>}
          </div>
          <F label="Payment" className="w2"><select className="input" value={v.payWith} onChange={(e) => setV({ ...v, payWith: e.target.value })}><option value="CASH">Cash at the visit</option><option value="INSURANCE">Bill their insurance</option><option value="LATER">Patient pays in the app</option></select></F>
          <F label="Reason / symptoms" className="w2"><input className="input" value={v.symptoms} onChange={(e) => setV({ ...v, symptoms: e.target.value })} placeholder="What the caller told you" /></F>
        </div>

        <div className="row" style={{ gap: 10, marginTop: 12, alignItems: "center" }}>
          <span className="small muted">Booked by</span>
          <select className="input" style={{ width: 180, height: 34 }} value={channel} onChange={(e) => setChannel(e.target.value)}>
            <option value="phone">Phone call</option><option value="whatsapp">WhatsApp</option><option value="walk-in">Walk-in</option><option value="website">Website / ad form</option><option value="email">Email</option>
          </select>
        </div>
        <label className="row small" style={{ gap: 6, marginTop: 8 }}><input type="checkbox" checked={markWon} onChange={(e) => setMarkWon(e.target.checked)} disabled={["WON", "LOST"].includes(lead.stage)} /> Mark this lead as <b>Won</b> (it moves off the board into Customers)</label>
        <div className="row between" style={{ marginTop: 14 }}>
          <span className="err">{err}</span>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost" onClick={close} disabled={busy}>Cancel</button>
            <button className="btn gold" disabled={busy} onClick={() => void book()}>{busy ? "Booking…" : "Book visit"}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
