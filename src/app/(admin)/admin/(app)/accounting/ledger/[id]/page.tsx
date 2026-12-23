import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { ledger } from "@/server/business/accounting";
import { PARTY } from "@/server/business/ledgers";
import { day } from "../../../../_lib/format";
import { CsvButton, LedgerSearch, PrintButton } from "../../Client";
import { iso, money, PeriodBar, readPeriod } from "../../period";

const KIND: Record<string, string> = { ASSET: "Asset", LIABILITY: "Liability", EQUITY: "Equity", INCOME: "Income", EXPENSE: "Expense" };
const NATURE: Record<string, string> = { ASSET: "what we have", LIABILITY: "what we owe", EQUITY: "owner's money", INCOME: "earned", EXPENSE: "spent" };

export default async function Ledger({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string; to?: string; q?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { id } = await params;
  const sp = await searchParams;
  if (!(await db.account.findUnique({ where: { id } }))) notFound();
  const { fromS, toS, from, to } = readPeriod(sp, "month");
  const l = await ledger(id, from, to);
  const debits = l.rows.reduce((s, r) => s + r.debit, 0), credits = l.rows.reduce((s, r) => s + r.credit, 0);
  const q = sp.q?.trim().toLowerCase();
  const rows = q ? l.rows.filter((r) => [r.entry.number, r.entry.memo, r.label, r.partner].some((x) => x?.toLowerCase().includes(q))) : l.rows;
  const period = fromS ? `${day(from!)} – ${day(to)}` : `up to ${day(to)}`;
  const a = l.account;
  return (
    <>
      <div className="noprint"><LedgerSearch /></div>
      <div className="top">
        <div>
          <div className="muted small noprint"><Link href="/admin/accounting?tab=ledgers">Ledgers</Link> / Accounts /</div>
          <h1>{a.code} · {a.name}</h1>
          <p>{KIND[a.type]} account · {NATURE[a.type]}{a.description ? ` · ${a.description}` : ""}</p>
        </div>
        <div className="row noprint">
          <PrintButton />
          <CsvButton name={`ledger-${a.code}-${fromS || "start"}-${toS}`} rows={[["Date", "Entry", "Description", "With", "Debit", "Credit", "Balance"], ...(fromS ? [[fromS, "", "Opening balance", "", "", "", l.opening]] : []), ...l.rows.map((r) => [iso(r.entry.date), r.entry.number, `${r.entry.memo}${r.label ? ` · ${r.label}` : ""}`, r.partner ?? "", r.debit || "", r.credit || "", r.running]), [toS, "", "Closing balance", "", debits, credits, l.closing]]} />
        </div>
      </div>
      <div className="print-only print-head"><b>The Royal Doctor Home Healthcare</b> · General ledger · {a.code} {a.name} · {period}</div>
      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card kpi"><div className="l">Opening balance</div><div className="v">{money(l.opening)}</div><div className="s">{fromS ? `on ${day(from!)}` : "since the beginning"}</div></div>
        <div className="card kpi"><div className="l">Debits</div><div className="v">{money(debits)}</div><div className="s">{l.rows.filter((r) => r.debit).length} lines</div></div>
        <div className="card kpi"><div className="l">Credits</div><div className="v">{money(credits)}</div><div className="s">{l.rows.filter((r) => r.credit).length} lines</div></div>
        <div className="card kpi gold"><div className="l">Closing balance</div><div className="v">AED {money(l.closing)}</div><div className="s">on {day(to)}</div></div>
      </div>
      <div className="noprint"><PeriodBar fromS={fromS} toS={toS} keep={{}} q={sp.q} placeholder="Search entry, description or name" /></div>
      <div className="card" style={{ padding: 8 }}>
        <div className="row between" style={{ padding: "8px 10px" }}><b>Transactions · {period}</b>{q && <span className="muted small">{rows.length} of {l.rows.length} lines match “{sp.q}” · balances still count every line</span>}</div>
        <table className="t ledger">
          <thead><tr><th>Date</th><th>Entry</th><th>Description</th><th>With</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Balance</th></tr></thead>
          <tbody>
            <tr className="ob"><td className="small">{fromS ? day(from!) : ""}</td><td colSpan={5}>Opening balance</td><td className="num"><b>{money(l.opening)}</b></td></tr>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small nowrap">{day(r.entry.date)}</td>
                <td className="nowrap"><Link href={`/admin/accounting/entry/${r.entry.id}`}>{r.entry.number}</Link><div className="muted small">{r.entry.source}</div></td>
                <td className="small">{r.entry.memo}{r.label && <span className="muted"> · {r.label}</span>}</td>
                <td className="small">{r.partyType && r.partyId ? <Link href={`/admin/accounting/party/${PARTY[r.partyType].slug}/${encodeURIComponent(r.partyId)}`}>{r.partner ?? r.partyId}</Link> : <span className="muted">{r.partner ?? ""}</span>}</td>
                <td className="num">{r.debit ? money(r.debit) : ""}</td>
                <td className="num">{r.credit ? money(r.credit) : ""}</td>
                <td className="num"><b>{money(r.running)}</b></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="empty">{q ? "No lines match your search." : "No transactions in this period."}</td></tr>}
            <tr className="cb"><td colSpan={4}><b>Closing balance</b></td><td className="num"><b>{money(debits)}</b></td><td className="num"><b>{money(credits)}</b></td><td className="num"><b>{money(l.closing)}</b></td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
