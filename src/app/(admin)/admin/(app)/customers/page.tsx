import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day } from "../../_lib/format";
import { CustomerForm } from "./CustomerForm";

export default async function Customers({ searchParams }: { searchParams: Promise<{ q?: string; show?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { q, show } = await searchParams;
  const kindWhere =
    show === "companies" ? { kind: "COMPANY" as const } : show === "people" ? { kind: "PERSON" as const, userId: null } : show === "app" ? { userId: { not: null } }
    : show === "won" ? { leads: { some: { stage: "WON" as const } } } : show === "lost" ? { leads: { some: { stage: "LOST" as const }, none: { stage: "WON" as const } } } : {};
  const [rows, counts] = await Promise.all([
    db.customer.findMany({
      where: { ...kindWhere, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" as const } }] } : {}) },
      include: { invoices: { where: { status: { in: ["OPEN", "PAID"] } }, select: { total: true, paid: true, status: true } }, _count: { select: { quotes: true, leads: true } }, leads: { where: { stage: { in: ["WON", "LOST"] } }, orderBy: { closedAt: "desc" }, take: 1, select: { id: true, stage: true, title: true, source: true, lostReason: true, closedAt: true, value: true } }, user: { select: { username: true, createdAt: true, lastLoginAt: true } } },
      orderBy: show === "app" || show === "won" || show === "lost" ? { createdAt: "desc" } : { name: "asc" },
      take: 300,
    }),
    Promise.all([db.customer.count(), db.customer.count({ where: { kind: "COMPANY" } }), db.customer.count({ where: { kind: "PERSON", userId: null } }), db.customer.count({ where: { userId: { not: null } } }), db.customer.count({ where: { leads: { some: { stage: "WON" } } } }), db.customer.count({ where: { leads: { some: { stage: "LOST" }, none: { stage: "WON" } } } })]),
  ]);
  const tab = (v?: string) => `/admin/customers${v || q ? "?" + new URLSearchParams({ ...(v ? { show: v } : {}), ...(q ? { q } : {}) }).toString() : ""}`;
  return (
    <>
      <div className="top"><div><h1>Customers</h1><p>Hotels, companies, private clients — and everyone who signs up in the app</p></div></div>
      <CustomerForm />
      <form className="row" style={{ margin: "16px 0 12px", gap: 10, flexWrap: "wrap" }}>
        <input className="input" name="q" defaultValue={q} placeholder="Search name, phone, email…" style={{ width: 300 }} />
        {show ? <input type="hidden" name="show" value={show} /> : null}
        <button className="btn ghost">Search</button>
        <div className="tabs" style={{ marginLeft: "auto" }}>
          <a href={tab()} className={!show ? "on" : ""}>All · {counts[0]}</a>
          <a href={tab("won")} className={show === "won" ? "on" : ""}>Won · {counts[4]}</a>
          <a href={tab("lost")} className={show === "lost" ? "on" : ""}>Lost · {counts[5]}</a>
          <a href={tab("companies")} className={show === "companies" ? "on" : ""}>Companies · {counts[1]}</a>
          <a href={tab("people")} className={show === "people" ? "on" : ""}>People · {counts[2]}</a>
          <a href={tab("app")} className={show === "app" ? "on" : ""}>App sign-ups · {counts[3]}</a>
        </div>
      </form>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Customer</th><th>From CRM</th><th>Contact</th><th>TRN</th><th className="num">Quotations</th><th className="num">Invoiced</th><th className="num">Owed</th><th /></tr></thead>
          <tbody>
            {rows.map((c) => {
              const invoiced = c.invoices.reduce((s, i) => s + Number(i.total), 0);
              const owed = c.invoices.reduce((s, i) => s + Number(i.total) - Number(i.paid), 0);
              return (
                <tr key={c.id}>
                  <td><b>{c.name}</b> {c.user ? <span className="tag green" style={{ fontSize: 11 }}>App</span> : null}
                    <div className="muted small">{c.kind === "COMPANY" ? "Company" : "Person"}{c.user ? ` · @${c.user.username} · joined ${day(c.user.createdAt)}` : ""}{c.active ? "" : " · archived"}</div></td>
                  <td className="small">
                    {c.leads[0] ? (
                      <>
                        <span className={`tag ${c.leads[0].stage === "WON" ? "won" : "lost"}`}>{c.leads[0].stage === "WON" ? "Won" : `Lost${c.leads[0].lostReason ? ` · ${c.leads[0].lostReason}` : ""}`}</span>
                        <div className="muted" style={{ marginTop: 3 }}><a href={`/admin/crm/${c.leads[0].id}`}>{c.leads[0].title}</a> · {c.leads[0].source}{c.leads[0].closedAt ? ` · ${day(c.leads[0].closedAt)}` : ""}{c.leads[0].stage === "WON" && c.leads[0].value ? ` · ${aed(Number(c.leads[0].value))}` : ""}</div>
                      </>
                    ) : c.user ? <span className="muted">Signed up in the app</span> : <span className="muted">—</span>}
                  </td>
                  <td className="small">{c.contactName && <div>{c.contactName}</div>}<div className="muted">{[c.phone, c.email].filter(Boolean).join(" · ")}</div></td>
                  <td className="mono small">{c.trn ?? "—"}</td>
                  <td className="num">{c._count.quotes}</td>
                  <td className="num">{aed(invoiced)}</td>
                  <td className="num" style={{ color: owed > 0 ? "var(--amber)" : undefined }}>{aed(owed)}</td>
                  <td><div className="row" style={{ gap: 6, justifyContent: "flex-end" }}><Link className="btn sm ghost" href={`/admin/accounting/party/customer/${c.id}`}>Ledger</Link><CustomerForm edit={{ id: c.id, kind: c.kind, name: c.name, contactName: c.contactName ?? "", phone: c.phone ?? "", email: c.email ?? "", trn: c.trn ?? "", address: c.address ?? "", notes: c.notes ?? "", active: c.active }} /></div></td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={8} className="empty">No customers yet — add one above, or create one from a CRM lead.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
