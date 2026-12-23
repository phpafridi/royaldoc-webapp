import Link from "next/link";
import type { QuoteStatus } from "@/generated/prisma/enums.ts";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day } from "../../_lib/format";

import { QT_TONE } from "../../_lib/tones";
const TABS: [string, string][] = [["", "All"], ["DRAFT", "Draft"], ["SENT", "Sent"], ["ACCEPTED", "Accepted"], ["INVOICED", "Invoiced"], ["DECLINED", "Declined"]];

export default async function Quotations({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { status } = await searchParams;
  const [rows, groups] = await Promise.all([
    db.quotation.findMany({ where: status ? { status: status as QuoteStatus } : {}, include: { customer: true, lead: { select: { id: true, title: true } }, invoice: { select: { id: true, number: true } } }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.quotation.groupBy({ by: ["status"], _sum: { total: true }, _count: true }),
  ]);
  const g = (s: string) => groups.find((x) => x.status === s);
  const decided = (g("ACCEPTED")?._count ?? 0) + (g("INVOICED")?._count ?? 0) + (g("DECLINED")?._count ?? 0);
  return (
    <>
      <div className="top"><div><h1>Sales quotations</h1><p>Price offers for hotels, companies and families — accepted quotes become invoices in one click</p></div><div className="row"><Link className="btn ghost" href="/admin/customers">Customers</Link><Link className="btn gold" href="/admin/quotations/new">New quotation</Link></div></div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Waiting for the customer</div><div className="v">{g("SENT")?._count ?? 0}</div><div className="s">{aed(Number(g("SENT")?._sum.total ?? 0))}</div></div>
        <div className="card kpi"><div className="l">Drafts</div><div className="v">{g("DRAFT")?._count ?? 0}</div></div>
        <div className="card kpi"><div className="l">Accepted, not invoiced</div><div className="v">{g("ACCEPTED")?._count ?? 0}</div><div className="s">{aed(Number(g("ACCEPTED")?._sum.total ?? 0))}</div></div>
        <div className="card kpi"><div className="l">Win rate</div><div className="v">{decided ? Math.round((((g("ACCEPTED")?._count ?? 0) + (g("INVOICED")?._count ?? 0)) / decided) * 100) : 0}%</div></div>
      </div>
      <div className="tabs" style={{ marginBottom: 14 }}>{TABS.map(([k, l]) => <Link key={k} href={k ? `?status=${k}` : "?"} className={(status ?? "") === k ? "on" : ""}>{l}</Link>)}</div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Quotation</th><th>Customer</th><th>Lead</th><th>Date</th><th>Valid until</th><th className="num">Total</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id}>
                <td><Link href={`/admin/quotations/${q.id}`}><b>{q.number}</b></Link></td>
                <td>{q.customer.name}</td>
                <td className="small">{q.lead ? <Link href={`/admin/crm/${q.lead.id}`}>{q.lead.title}</Link> : "—"}</td>
                <td className="small">{day(q.issueDate)}</td>
                <td className="small" style={{ color: ["DRAFT", "SENT"].includes(q.status) && q.validUntil < new Date() ? "var(--red)" : undefined }}>{day(q.validUntil)}</td>
                <td className="num">{aed(q.total.toString())}</td>
                <td><span className={`tag ${QT_TONE[q.status]}`}>{q.status.toLowerCase()}</span>{q.invoice && <div className="small"><Link href={`/admin/sales-invoices/${q.invoice.id}`}>{q.invoice.number}</Link></div>}{["DRAFT", "SENT"].includes(q.status) && q.validUntil < new Date() && <div className="small" style={{ color: "var(--red)" }}>expired</div>}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="empty">No quotations{status ? " with this status" : " yet"}.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
