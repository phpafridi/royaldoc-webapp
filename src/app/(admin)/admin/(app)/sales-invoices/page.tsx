import Link from "next/link";
import type { SalesStatus } from "@/generated/prisma/enums.ts";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { aed, day } from "../../_lib/format";
import { SI_TONE } from "../../_lib/tones";

const TABS: [string, string][] = [["", "All"], ["DRAFT", "Draft"], ["OPEN", "Unpaid"], ["overdue", "Overdue"], ["PAID", "Paid"], ["VOID", "Cancelled"]];

export default async function SalesInvoices({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { status } = await searchParams;
  const now = new Date();
  const where = status === "overdue" ? { status: "OPEN" as const, dueDate: { lt: now } } : status ? { status: status as SalesStatus } : {};
  const monthStart = new Date(now.toISOString().slice(0, 8) + "01T00:00:00+04:00");
  const [rows, open, paidMonth] = await Promise.all([
    db.salesInvoice.findMany({ where, include: { customer: true, quotation: { select: { id: true, number: true } } }, orderBy: { createdAt: "desc" }, take: 300 }),
    db.salesInvoice.findMany({ where: { status: "OPEN" }, select: { total: true, paid: true, dueDate: true } }),
    db.customerPayment.aggregate({ where: { date: { gte: monthStart } }, _sum: { amount: true } }),
  ]);
  const owed = open.reduce((s, i) => s + Number(i.total) - Number(i.paid), 0);
  const overdue = open.filter((i) => i.dueDate < now);
  return (
    <>
      <div className="top"><div><h1>Customer invoices</h1><p>Tax invoices to hotels, companies and contract clients · patient visit bills are under <Link href="/admin/invoices">Invoices</Link></p></div><div className="row"><Link className="btn ghost" href="/admin/customers">Customers</Link><Link className="btn gold" href="/admin/sales-invoices/new">New invoice</Link></div></div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Customers owe</div><div className="v">{aed(owed)}</div><div className="s">{open.length} unpaid invoice{open.length === 1 ? "" : "s"}</div></div>
        <div className={`card kpi ${overdue.length ? "gold" : ""}`}><div className="l">Overdue</div><div className="v">{aed(overdue.reduce((s, i) => s + Number(i.total) - Number(i.paid), 0))}</div><div className="s">{overdue.length} past due date</div></div>
        <div className="card kpi"><div className="l">Received this month</div><div className="v">{aed(Number(paidMonth._sum.amount ?? 0))}</div></div>
        <div className="card kpi"><div className="l">Drafts</div><div className="v">{rows.filter((r) => r.status === "DRAFT").length}</div><div className="s">not issued yet</div></div>
      </div>
      <div className="tabs" style={{ marginBottom: 14 }}>{TABS.map(([k, l]) => <Link key={k} href={k ? `?status=${k}` : "?"} className={(status ?? "") === k ? "on" : ""}>{l}</Link>)}</div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Invoice</th><th>Customer</th><th>Date</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((i) => {
              const bal = Number(i.total) - Number(i.paid);
              const late = i.status === "OPEN" && i.dueDate < now;
              return (
                <tr key={i.id}>
                  <td><Link href={`/admin/sales-invoices/${i.id}`}><b>{i.number}</b></Link>{i.quotation && <div className="muted small">from {i.quotation.number}</div>}</td>
                  <td>{i.customer.name}</td>
                  <td className="small">{day(i.issueDate)}</td>
                  <td className="small" style={{ color: late ? "var(--red)" : undefined }}>{day(i.dueDate)}{late ? " · overdue" : ""}</td>
                  <td className="num">{aed(i.total.toString())}</td>
                  <td className="num">{i.status === "VOID" ? "—" : aed(bal)}</td>
                  <td><span className={`tag ${SI_TONE[i.status]}`}>{i.status === "OPEN" ? (Number(i.paid) > 0 ? "part paid" : "unpaid") : i.status === "VOID" ? "cancelled" : i.status.toLowerCase()}</span></td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={7} className="empty">No invoices{status ? " here" : " yet"}.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
