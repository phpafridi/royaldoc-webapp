"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api } from "../_lib/api";

/** Line icons (24×24, stroke). */
const I = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  send: "M4 12l16-8-6 16-2-7z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  people: "M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 19v-1a3 3 0 0 0-3-3M17 5a3 3 0 0 1 0 6",
  flask: "M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3",
  chat: "M4 5h16v11H8l-4 4z",
  target: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  user: "M4 20a8 8 0 0 1 16 0M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  file: "M6 3h9l4 4v14H6zM14 3v5h5",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
  swap: "M4 12a8 8 0 0 1 14-5M20 12a8 8 0 0 1-14 5M18 3v4h-4M6 21v-4h4",
  wallet: "M3 7h18v12H3zM16 13h2M5 7l2-3h10l2 3",
  sigma: "M18 5H7l6 7-6 7h11",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  cart: "M3 4h3l2 11h11l2-8H7M9 20h.01M18 20h.01",
  store: "M4 10v10h16V10M3 10l2-6h14l2 6z",
  money: "M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  phone: "M7 3h10v18H7zM11 18h2",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  lock: "M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3M12 15v2",
  gear: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1",
  log: "M5 4h14v16H5zM8 8h8M8 12h8M8 16h5",
  alert: "M12 3l10 18H2zM12 10v5M12 18h.01",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.3-4.3",
  chevD: "M6 9l6 6 6-6",
  chevR: "M9 6l6 6-6 6",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
};
const Ico = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);

type Item = { href: string; label: string; icon: string; roles: string[]; count?: string; keywords?: string };
type Group = { key: string; name: string; items: Item[] };
const ALL = ["ADMIN", "DISPATCHER", "FINANCE", "LAB"];
const GROUPS: Group[] = [
  { key: "ops", name: "Operations", items: [
    { href: "/admin", label: "Dashboard", icon: I.home, roles: ALL },
    { href: "/admin/dispatch", label: "Dispatch", icon: I.send, roles: ["ADMIN", "DISPATCHER"], count: "requests", keywords: "assign map" },
    { href: "/admin/bookings", label: "Bookings", icon: I.list, roles: ["ADMIN", "DISPATCHER", "FINANCE"], keywords: "visits" },
    { href: "/admin/schedule", label: "Schedule", icon: I.cal, roles: ["ADMIN", "DISPATCHER"], keywords: "shifts roster" },
    { href: "/admin/clinicians", label: "Clinicians", icon: I.people, roles: ["ADMIN", "DISPATCHER"], keywords: "doctors nurses" },
  ] },
  { key: "clinical", name: "Clinical", items: [
    { href: "/admin/labs", label: "Lab results", icon: I.flask, roles: ["ADMIN", "LAB", "DISPATCHER"], count: "labs" },
    { href: "/admin/support", label: "Support chat", icon: I.chat, roles: ["ADMIN", "DISPATCHER"], count: "support", keywords: "messages" },
  ] },
  { key: "sales", name: "Sales & CRM", items: [
    { href: "/admin/crm", label: "CRM pipeline", icon: I.target, roles: ["ADMIN"], count: "leads", keywords: "leads ads" },
    { href: "/admin/customers", label: "Customers", icon: I.user, roles: ["ADMIN"], keywords: "clients won lost" },
    { href: "/admin/quotations", label: "Quotations", icon: I.file, roles: ["ADMIN"], keywords: "quotes" },
    { href: "/admin/appointments", label: "Appointments", icon: I.clock, roles: ["ADMIN"] },
    { href: "/admin/calendar", label: "Calendar", icon: I.cal, roles: ["ADMIN"] },
  ] },
  { key: "finance", name: "Finance", items: [
    { href: "/admin/invoices", label: "Visit invoices", icon: I.receipt, roles: ["ADMIN", "FINANCE"], count: "unpaid", keywords: "payments" },
    { href: "/admin/sales-invoices", label: "Customer invoices", icon: I.file, roles: ["ADMIN"], count: "overdue" },
    { href: "/admin/finance", label: "Claims & refunds", icon: I.swap, roles: ["ADMIN", "FINANCE"], count: "finance", keywords: "insurance" },
    { href: "/admin/expenses", label: "Expenses", icon: I.wallet, roles: ["ADMIN"] },
    { href: "/admin/accounting", label: "Accounting", icon: I.sigma, roles: ["ADMIN"], keywords: "journal vat ledger profit" },
  ] },
  { key: "stock", name: "Stock & purchase", items: [
    { href: "/admin/inventory", label: "Inventory", icon: I.box, roles: ["ADMIN"], count: "stockAlerts", keywords: "medicines stock" },
    { href: "/admin/purchase", label: "Purchase orders", icon: I.cart, roles: ["ADMIN"] },
    { href: "/admin/vendors", label: "Vendors", icon: I.store, roles: ["ADMIN"], keywords: "suppliers" },
  ] },
  { key: "hr", name: "People & HR", items: [
    { href: "/admin/hr", label: "Employees", icon: I.user, roles: ["ADMIN"], keywords: "staff hr" },
    { href: "/admin/attendance", label: "Attendance", icon: I.clock, roles: ["ADMIN"], keywords: "biometric punches" },
    { href: "/admin/payroll", label: "Payroll", icon: I.money, roles: ["ADMIN"], keywords: "salaries wps" },
  ] },
  { key: "admin", name: "Admin", items: [
    { href: "/admin/catalogue", label: "Services & tests", icon: I.grid, roles: ["ADMIN"], keywords: "prices catalogue" },
    { href: "/admin/accounts", label: "App accounts", icon: I.phone, roles: ["ADMIN", "DISPATCHER"], keywords: "patients users" },
    { href: "/admin/staff", label: "Staff accounts", icon: I.shield, roles: ["ADMIN"] },
    { href: "/admin/settings", label: "Settings", icon: I.gear, roles: ["ADMIN"] },
    { href: "/admin/security", label: "Security", icon: I.lock, roles: ["ADMIN"], count: "blocked" },
    { href: "/admin/audit", label: "Audit log", icon: I.log, roles: ["ADMIN"] },
    { href: "/admin/errors", label: "App errors", icon: I.alert, roles: ["ADMIN"], count: "errors" },
  ] },
];

const isOn = (path: string, href: string) => (href === "/admin" ? path === "/admin" : path === href || path.startsWith(href + "/"));
const read = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

export function Nav({ role, name, counts }: { role: string; name: string; counts: Record<string, number> }) {
  const path = usePathname();
  const router = useRouter();
  const groups = useMemo(() => GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => i.roles.includes(role)) })).filter((g) => g.items.length), [role]);
  const current = groups.find((g) => g.items.some((i) => isOn(path, i.href)))?.key;

  // Open groups and slim mode are remembered on this computer; the current page's group is always open.
  const [open, setOpen] = useState<string[]>([]);
  const [slim, setSlim] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { setOpen(read<string[]>("rd.nav.open", ["ops"])); setSlim(read("rd.nav.slim", false)); setReady(true); }, []);
  useEffect(() => { if (current && ready) setOpen((o) => (o.includes(current) ? o : [...o, current])); }, [current, ready]);
  useEffect(() => { if (ready) write("rd.nav.open", open); }, [open, ready]);
  useEffect(() => { if (ready) write("rd.nav.slim", slim); }, [slim, ready]);
  const toggle = (k: string) => setOpen((o) => (o.includes(k) ? o.filter((x) => x !== k) : [...o, k]));

  // Keep the menu's scroll position across pages and reloads; always keep the current page in view.
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const y = Number(sessionStorage.getItem("rd.nav.scroll") ?? 0);
    if (y) el.scrollTop = y;
  }, [ready]);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>("a.nav.on");
    if (el) el.scrollIntoView({ block: "nearest" });
  }, [path, open, ready]);
  const onScroll = () => { if (box.current) sessionStorage.setItem("rd.nav.scroll", String(box.current.scrollTop)); };

  const badge = (i: Item) => (i.count ? counts[i.count] ?? 0 : 0);
  const [jump, setJump] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setJump((j) => !j); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  return (
    <aside className={`side ${slim ? "slim" : ""}`} aria-label="Main menu">
      <Link href="/admin" className="brand2" title="Royal Doctor · Dashboard">
        <img src="/brand/crest.png" alt="" />
        {!slim && <span><b>Royal Doctor</b><small>Command center</small></span>}
      </Link>
      <button className="jumpbtn" onClick={() => setJump(true)} title="Jump to a page (Ctrl K)">
        <Ico d={I.search} size={16} />
        {!slim && <><span>Jump to…</span><kbd>Ctrl K</kbd></>}
      </button>
      <div className="navbox" ref={box} onScroll={onScroll}>
        {groups.map((g) => {
          const isOpen = slim || open.includes(g.key) || g.key === current;
          const total = g.items.reduce((s, i) => s + badge(i), 0);
          return (
            <div key={g.key} className={`ngroup ${isOpen ? "open" : ""}`}>
              {!slim && (
                <button className={`nhead ${g.key === current ? "cur" : ""}`} aria-expanded={isOpen} onClick={() => toggle(g.key)}>
                  <span>{g.name}</span>
                  {!isOpen && total ? <span className="gcount">{total}</span> : null}
                  <Ico d={isOpen ? I.chevD : I.chevR} size={14} />
                </button>
              )}
              {isOpen && g.items.map((i) => {
                const on = isOn(path, i.href);
                const c = badge(i);
                return (
                  <Link key={i.href} href={i.href} className={`nav ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} title={slim ? `${i.label}${c ? ` · ${c}` : ""}` : undefined}>
                    <Ico d={i.icon} />
                    {!slim && <span className="lbl">{i.label}</span>}
                    {c ? <span className="count">{c}</span> : null}
                  </Link>
                );
              })}
              {slim && <div className="nsep" />}
            </div>
          );
        })}
      </div>
      <div className="me">
        <Link href="/admin/account" className="av" title={`${name} · my account`}>{name.slice(0, 1).toUpperCase()}</Link>
        {!slim && (
          <Link href="/admin/account" className="who"><b>{name}</b><span>{role.charAt(0) + role.slice(1).toLowerCase()}</span></Link>
        )}
        {!slim && (
          <button className="iconbtn" title="Sign out" aria-label="Sign out" onClick={async () => { await api("POST", "/auth/logout"); router.replace("/admin/login"); }}>
            <Ico d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" size={16} />
          </button>
        )}
        <button className="iconbtn" title={slim ? "Show full menu" : "Slim menu"} aria-label={slim ? "Show full menu" : "Slim menu"} onClick={() => setSlim(!slim)}>
          <Ico d={slim ? I.right : I.left} size={16} />
        </button>
      </div>
      {jump && <JumpTo groups={groups} onClose={() => setJump(false)} go={(href) => { setJump(false); router.push(href); }} />}
    </aside>
  );
}

/** Ctrl K: type a few letters, Enter opens the page. */
function JumpTo({ groups, onClose, go }: { groups: Group[]; onClose: () => void; go: (href: string) => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const all = useMemo(() => groups.flatMap((g) => g.items.map((i) => ({ ...i, group: g.name }))), [groups]);
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return all;
    return all
      .map((i) => ({ i, score: i.label.toLowerCase().startsWith(s) ? 0 : i.label.toLowerCase().includes(s) ? 1 : `${i.group} ${i.keywords ?? ""}`.toLowerCase().includes(s) ? 2 : 9 }))
      .filter((x) => x.score < 9).sort((a, b) => a.score - b.score).map((x) => x.i);
  }, [q, all]);
  useEffect(() => setSel(0), [q]);
  const key = useCallback((e: React.KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(hits.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter" && hits[sel]) go(hits[sel].href);
  }, [hits, sel, go, onClose]);
  return (
    <div className="jump-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="jump" role="dialog" aria-label="Jump to a page">
        <label className="jump-in">
          <Ico d={I.search} />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={key} placeholder="Jump to… e.g. inventory, payroll, crm" aria-label="Search pages" />
          <kbd>Esc</kbd>
        </label>
        <div className="jump-list" role="listbox">
          {hits.length ? hits.slice(0, 9).map((h, n) => (
            <button key={h.href} role="option" aria-selected={n === sel} className={n === sel ? "on" : ""} onMouseEnter={() => setSel(n)} onClick={() => go(h.href)}>
              <Ico d={h.icon} /><span className="l">{h.label}</span><span className="g">{h.group}</span>
            </button>
          )) : <div className="muted small" style={{ padding: 14 }}>No page matches “{q}”.</div>}
        </div>
      </div>
    </div>
  );
}
