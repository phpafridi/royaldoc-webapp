import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { ensureChart } from "@/server/business/accounting";
import { aed, day } from "../../_lib/format";
import { ActionButton } from "../../_components/biz";
import { ExpenseForm } from "./Client";

const FROM: Record<string, string> = { BANK: "Bank", CASH: "Petty cash", EMPLOYEE: "Employee" };

export default async function Expenses({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireStaff(["ADMIN"]);
  await ensureChart();
  const sp = await searchParams;
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 7);
  const start = new Date(`${month}-01T00:00:00+04:00`);
  const end = new Date(new Date(start).setUTCMonth(start.getUTCMonth() + 1));
  const [accounts, rows, owed] = await Promise.all([
    db.account.findMany({ where: { type: "EXPENSE", active: true, OR: [{ key: null }, { key: { notIn: ["cogs", "stock_adj"] } }] }, orderBy: { code: "asc" } }),
    db.expense.findMany({ where: { date: { gte: start, lt: end } }, include: { account: true, by: { select: { name: true } } }, orderBy: { date: "desc" } }),
    db.expense.findMany({ where: { paidFrom: "EMPLOYEE", reimbursedAt: null, voidedAt: null }, select: { total: true, employeeName: true } }),
  ]);
  const live = rows.filter((r) => !r.voidedAt);
  const byCat = new Map<string, number>();
  for (const r of live) byCat.set(r.account.name, (byCat.get(r.account.name) ?? 0) + Number(r.amount));
  const prev = new Date(new Date(start).setUTCMonth(start.getUTCMonth() - 1) + 5 * 3600000).toISOString().slice(0, 7);
  const next = new Date(end.getTime() + 5 * 3600000).toISOString().slice(0, 7);
  return (
    <>
      <div className="top"><div><h1>Expenses</h1><p>Running costs with receipts · VAT you can reclaim · money owed back to staff</p></div>
        <div className="tabs"><a href={`?month=${prev}`}>←</a><a className="on">{start.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "Asia/Dubai" })}</a><a href={`?month=${next}`}>→</a></div>
      </div>
      <div className="grid g4" style={{ marginBottom: 18 }}>
        <div className="card kpi"><div className="l">Spent this month (before VAT)</div><div className="v">{aed(live.reduce((s, r) => s + Number(r.amount), 0))}</div><div className="s">{live.length} expenses</div></div>
        <div className="card kpi"><div className="l">VAT to reclaim</div><div className="v">{aed(live.reduce((s, r) => s + Number(r.vat), 0))}</div><div className="s">goes on the VAT return</div></div>
        <div className={`card kpi ${owed.length ? "gold" : ""}`}><div className="l">Owed back to staff</div><div className="v">{aed(owed.reduce((s, r) => s + Number(r.total), 0))}</div><div className="s">{[...new Set(owed.map((o) => o.employeeName))].join(", ") || "nothing owed"}</div></div>
        <div className="card kpi"><div className="l">Biggest category</div><div className="v" style={{ fontSize: 20 }}>{[...byCat].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—"}</div><div className="s">{aed([...byCat].sort((a, b) => b[1] - a[1])[0]?.[1] ?? 0)}</div></div>
      </div>
      <ExpenseForm accounts={accounts.map((a) => ({ id: a.id, code: a.code, name: a.name }))} />
      <div className="card" style={{ padding: 8, marginTop: 18 }}>
        <table className="t">
          <thead><tr><th>No.</th><th>Date</th><th>Category</th><th>Description</th><th>Paid from</th><th className="num">Amount</th><th className="num">VAT</th><th className="num">Total</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} style={{ opacity: r.voidedAt ? 0.45 : 1 }}>
                <td style={{ whiteSpace: "nowrap" }}><b>{r.number}</b>{r.voidedAt && <div className="tag gray">cancelled</div>}</td>
                <td className="small" style={{ whiteSpace: "nowrap" }}>{day(r.date)}</td>
                <td className="small">{r.account.name}</td>
                <td style={{ minWidth: 190 }}>{r.description}<div className="muted small">{r.payee ?? ""}{r.by ? ` · entered by ${r.by.name}` : ""}</div></td>
                <td className="small">{FROM[r.paidFrom]}{r.employeeName ? ` · ${r.employeeName}` : ""}{r.paidFrom === "EMPLOYEE" && !r.voidedAt && <div>{r.reimbursedAt ? <span className="tag green">paid back {day(r.reimbursedAt)}</span> : <span className="tag amber">to pay back</span>}</div>}</td>
                <td className="num">{Number(r.amount).toFixed(2)}</td>
                <td className="num">{Number(r.vat).toFixed(2)}</td>
                <td className="num" style={{ whiteSpace: "nowrap" }}><b>{Number(r.total).toFixed(2)}</b></td>
                <td style={{ width: 1 }}><div className="row wrap" style={{ gap: 6, justifyContent: "flex-end", maxWidth: 190 }}>
                  {r.receiptPath && <a className="btn sm ghost" href={`/api/v1/business/expenses/${r.id}/receipt`} target="_blank" rel="noreferrer">Receipt</a>}
                  {r.paidFrom === "EMPLOYEE" && !r.reimbursedAt && !r.voidedAt && <ActionButton label="Paid back" path={`/business/expenses/${r.id}/reimburse`} body={{ method: "BANK_TRANSFER" }} className="btn sm" />}
                  {!r.voidedAt && !r.reimbursedAt && <ActionButton label="Cancel" path={`/business/expenses/${r.id}/void`} className="btn sm danger" confirmText={`Cancel ${r.number}? It is reversed in the books.`} />}
                </div></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="empty">No expenses this month.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
