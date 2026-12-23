import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/session";
import { aging, openDocuments, PARTY, partyFromSlug, partyInfo, partyStatement, salaryHistory } from "@/server/business/ledgers";
import { day } from "../../../../../_lib/format";
import { CsvButton, LedgerSearch, PrintButton } from "../../../Client";
import { advanceState } from "@/server/hr/advances";
import { iso, money, PeriodBar, readPeriod } from "../../../period";

const DAY = 86400000;

export default async function PartyLedger({ params, searchParams }: { params: Promise<{ type: string; id: string }>; searchParams: Promise<{ from?: string; to?: string; q?: string; year?: string }> }) {
  await requireStaff(["ADMIN"]);
  const { type: slug, id: rawId } = await params;
  const type = partyFromSlug(slug);
  if (!type) notFound();
  const id = decodeURIComponent(rawId);
  const sp = await searchParams;
  const P = PARTY[type];
  const info = await partyInfo(type, id).catch(() => null);
  if (!info) notFound();
  const { fromS, toS, from, to } = readPeriod(sp, "all");
  const st = await partyStatement(type, id, from, to);
  const docs = await openDocuments(type, id);
  const ag = aging(docs);
  const docsOpen = docs.reduce((s, d) => s + d.open, 0);
  const onAccount = Math.round((st.closing - docsOpen) * 100) / 100;
  const q = sp.q?.trim().toLowerCase();
  const rows = q ? st.rows.filter((r) => [r.number, r.memo, r.doc?.label, r.account, r.label].some((x) => x?.toLowerCase().includes(q))) : st.rows;
  const now = Date.now();
  const year = /^\d{4}$/.test(sp.year ?? "") ? Number(sp.year) : new Date().getFullYear();
  const sal = type === "EMPLOYEE" ? await salaryHistory(id, year) : null;
  const adv = type === "EMPLOYEE" ? (await advanceState([id])).get(id) : undefined;
  const period = fromS ? `${day(from!)} – ${day(to)}` : `up to ${day(to)}`;
  const sign = (n: number) => <span style={{ color: n < 0 ? "var(--green)" : undefined }}>{money(n)}</span>;

  return (
    <>
      <div className="noprint"><LedgerSearch /></div>
      <div className="top">
        <div>
          <div className="muted small noprint"><Link href={`/admin/accounting?tab=ledgers&of=${P.slug}`}>Ledgers</Link> / {P.many} /</div>
          <h1>{info.name}</h1>
          <p>{P.one} ledger · {info.lines.join(" · ")}</p>
        </div>
        <div className="row noprint">
          <Link className="btn ghost" href={info.href}>Open {P.one.toLowerCase()}</Link>
          <PrintButton label="Print statement" />
          <CsvButton name={`${P.slug}-ledger-${info.name.replace(/\W+/g, "-")}-${fromS || "start"}-${toS}`} rows={[["Date", "Entry", "Document", "Description", "Account", P.up, P.down, "Balance"], ...(fromS ? [[fromS, "", "", "Opening balance", "", "", "", st.opening]] : []), ...st.rows.map((r) => [iso(r.date), r.number, r.doc?.label ?? "", r.memo, r.account, r.up || "", r.down || "", r.running]), [toS, "", "", "Closing balance", "", st.up, st.down, st.closing]]} />
        </div>
      </div>
      <div className="print-only print-head"><b>The Royal Doctor Home Healthcare</b> · Statement of account · {info.name} · {period}</div>

      <div className="grid g4" style={{ marginBottom: 14 }}>
        <div className="card kpi gold"><div className="l">{P.left}</div><div className="v">AED {money(Math.max(st.closing, 0))}</div><div className="s">{st.closing < -0.004 ? `in credit: ${P.owes === "We owe" ? "they owe us" : "we owe them"} ${money(-st.closing)}` : `on ${day(to)}`}</div></div>
        <div className="card kpi"><div className="l">{fromS ? P.up : P.totalUp}</div><div className="v">{money(st.up)}</div><div className="s">{period}</div></div>
        <div className="card kpi"><div className="l">{fromS ? P.down : P.totalDown}</div><div className="v">{money(st.down)}</div><div className="s">{fromS ? `opening balance ${money(st.opening)}` : "since the beginning"}</div></div>
        <div className="card kpi" style={ag.overdue > 0 ? { borderColor: "var(--red)" } : undefined}><div className="l">Overdue</div><div className="v" style={{ color: ag.overdue > 0 ? "var(--red)" : "var(--green)" }}>{money(ag.overdue)}</div><div className="s">{ag.overdue > 0 ? "past the due date" : "nothing overdue"}</div></div>
      </div>

      {sal && (
        <div className="card" style={{ padding: 8, marginBottom: 14, overflowX: "auto" }}>
          <div className="row between wrap" style={{ padding: "8px 10px", gap: 10 }}>
            <div><b>Salary by month · {year}</b><div className="muted small">From the payroll: what {info.name} earned, what was deducted and what was paid.</div></div>
            <div className="row" style={{ gap: 8 }}>
              <div className="seg noprint">{sal.years.map((y) => <Link key={y} className={y === year ? "on" : ""} href={`?${new URLSearchParams({ ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}), year: String(y) })}`}>{y}</Link>)}</div>
              <CsvButton name={`salary-${info.name.replace(/\W+/g, "-")}-${year}`} rows={[["Month", "Status", "Salary & allowances", "Overtime", "Bonus", "Absence & late", "Advance", "Other deductions", "Gross", "Net pay", "Paid on"], ...sal.rows.map((r) => [r.month, r.status, r.pay, r.overtime, r.bonus, r.absence, r.advance, r.other, r.gross, r.net, r.paidAt ? iso(r.paidAt) : ""]), ["Total", "", sal.total.pay, sal.total.overtime, sal.total.bonus, sal.total.absence, sal.total.advance, sal.total.other, sal.total.gross, sal.total.net, ""]]} />
            </div>
          </div>
          <div className="grid g4" style={{ padding: "0 10px 10px" }}>
            <div className="sal-k"><span>Net pay in {year}</span><b>AED {money(sal.total.net)}</b></div>
            <div className="sal-k"><span>Paid</span><b style={{ color: "var(--green)" }}>AED {money(sal.paid)}</b></div>
            <div className="sal-k"><span>Approved, not paid yet</span><b style={{ color: sal.unpaid > 0 ? "var(--amber)" : undefined }}>AED {money(sal.unpaid)}</b></div>
            <div className="sal-k" style={adv && adv.left > 0 ? { background: "var(--amber-soft)", borderColor: "transparent" } : undefined}><span>Advance still to repay</span><b style={{ color: adv && adv.left > 0 ? "var(--amber)" : undefined }}>AED {money(adv?.left ?? 0)}</b><Link className="small" href={`/admin/hr/${id}#advances`}>{adv && adv.given > 0 ? `given ${money(adv.given)} · repaid ${money(adv.recovered)}` : "give an advance →"}</Link></div>
          </div>
          <table className="t ledger">
            <thead><tr><th>Month</th><th className="num">Salary & allowances</th><th className="num">Overtime</th><th className="num">Bonus</th><th className="num">Absence & late</th><th className="num">Advance</th><th className="num">Other ded.</th><th className="num">Net pay</th><th>Status</th><th>Payslip</th></tr></thead>
            <tbody>
              {sal.rows.map((r) => (
                <tr key={r.id}>
                  <td className="nowrap"><Link href={`/admin/payroll/${r.runId}`}><b>{new Date(`${r.month}-15T12:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</b></Link><div className="muted small">{r.present}/{r.workDays} days worked{r.note ? ` · ${r.note}` : ""}</div></td>
                  <td className="num">{money(r.pay)}</td>
                  <td className="num">{r.overtime ? money(r.overtime) : ""}</td>
                  <td className="num">{r.bonus ? money(r.bonus) : ""}</td>
                  <td className="num" style={{ color: r.absence ? "var(--red)" : undefined }}>{r.absence ? `−${money(r.absence)}` : ""}</td>
                  <td className="num" style={{ color: r.advance ? "var(--amber)" : undefined }}>{r.advance ? `−${money(r.advance)}` : ""}</td>
                  <td className="num" style={{ color: r.other ? "var(--red)" : undefined }}>{r.other ? `−${money(r.other)}` : ""}</td>
                  <td className="num"><b>{money(r.net)}</b></td>
                  <td className="nowrap">{r.status === "PAID" ? <span className="tag green">paid {r.paidAt ? day(r.paidAt) : ""}</span> : r.status === "APPROVED" ? <span className="tag amber">approved · not paid</span> : <span className="tag gray">draft</span>}</td>
                  <td className="noprint"><a href={`/api/v1/hr/payslips/${r.id}/pdf`} target="_blank" rel="noreferrer">PDF</a></td>
                </tr>
              ))}
              {!sal.rows.length && <tr><td colSpan={10} className="empty">No payroll for {info.name} in {year}.</td></tr>}
              {sal.rows.length > 0 && <tr className="cb"><td><b>Total {year}</b></td><td className="num"><b>{money(sal.total.pay)}</b></td><td className="num"><b>{money(sal.total.overtime)}</b></td><td className="num"><b>{money(sal.total.bonus)}</b></td><td className="num"><b>{sal.total.absence ? `−${money(sal.total.absence)}` : "0.00"}</b></td><td className="num"><b>{sal.total.advance ? `−${money(sal.total.advance)}` : "0.00"}</b></td><td className="num"><b>{sal.total.other ? `−${money(sal.total.other)}` : "0.00"}</b></td><td className="num"><b>{money(sal.total.net)}</b></td><td colSpan={2} /></tr>}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid ledger-2" style={{ marginBottom: 14 }}>
        <div className="card">
          <h3>How old is it?</h3>
          <div className="aging">
            {([["Not due yet", ag.current, "ok"], ["1–30 days late", ag.d30, "amber"], ["31–60 days late", ag.d60, "red"], ["61–90 days late", ag.d90, "red"], ["Over 90 days late", ag.older, "red"]] as const).map(([l, v, c]) => {
              const tot = ag.current + ag.overdue;
              return (
                <div key={l} className={`ag ${v > 0 ? c : "zero"}`}>
                  <span className="l">{l}</span>
                  <span className="bar"><i style={{ width: `${tot > 0 ? Math.max(v > 0 ? 4 : 0, (v / tot) * 100) : 0}%` }} /></span>
                  <span className="v">{money(v)}</span>
                </div>
              );
            })}
          </div>
          {Math.abs(onAccount) >= 0.01 && <p className="muted small" style={{ marginBottom: 0 }}>{money(onAccount)} of the balance isn&apos;t linked to an open document (opening balances, advances or hand-made entries).</p>}
        </div>
        <div className="card" style={{ padding: 8 }}>
          <div className="row between" style={{ padding: "8px 10px" }}><b>Open documents</b><span className="muted small">{docs.length ? `${docs.length} not settled · AED ${money(docsOpen)}` : ""}</span></div>
          <table className="t">
            <thead><tr><th>Document</th><th>Date</th><th>Due</th><th className="num">Amount</th><th className="num">Still open</th></tr></thead>
            <tbody>
              {docs.map((d, i) => {
                const late = Math.floor((now - d.due.getTime()) / DAY);
                return <tr key={i}><td><Link href={d.href}><b>{d.label}</b></Link>{d.note && <div className="muted small">{d.note}</div>}</td><td className="small">{day(d.date)}</td><td className="small">{day(d.due)}{late > 0 ? <div><span className="tag red">{late} days late</span></div> : <div className="muted">{late === 0 ? "due today" : `in ${-late} days`}</div>}</td><td className="num">{money(d.amount)}</td><td className="num"><b>{money(d.open)}</b></td></tr>;
              })}
              {!docs.length && <tr><td colSpan={5} className="empty">Nothing open — fully settled.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="noprint"><PeriodBar fromS={fromS} toS={toS} keep={{}} q={sp.q} placeholder="Search entry, document or description" /></div>
      <div className="card" style={{ padding: 8 }}>
        <div className="row between" style={{ padding: "8px 10px" }}><b>Statement · {period}</b>{q && <span className="muted small">{rows.length} of {st.rows.length} lines match “{sp.q}” · balances still count every line</span>}</div>
        <table className="t ledger">
          <thead><tr><th>Date</th><th>Entry</th><th>Document</th><th>Description</th><th className="num">{P.up}</th><th className="num">{P.down}</th><th className="num">Balance</th></tr></thead>
          <tbody>
            <tr className="ob"><td className="small">{fromS ? day(from!) : ""}</td><td colSpan={5}>Opening balance</td><td className="num"><b>{sign(st.opening)}</b></td></tr>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small nowrap">{day(r.date)}</td>
                <td className="nowrap"><Link href={`/admin/accounting/entry/${r.entryId}`}>{r.number}</Link></td>
                <td className="small">{r.doc ? <Link href={r.doc.href}>{r.doc.label}</Link> : <span className="muted">{r.source === "manual" ? "manual entry" : r.source ?? ""}</span>}</td>
                <td className="small">{r.memo}{r.label && <span className="muted"> · {r.label}</span>}<div className="muted">{r.account}</div></td>
                <td className="num">{r.up ? money(r.up) : ""}</td>
                <td className="num">{r.down ? money(r.down) : ""}</td>
                <td className="num"><b>{sign(r.running)}</b></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="empty">{q ? "No lines match your search." : "No transactions in this period."}</td></tr>}
            <tr className="cb"><td colSpan={4}><b>Closing balance · {P.owes.toLowerCase()}</b></td><td className="num"><b>{money(st.up)}</b></td><td className="num"><b>{money(st.down)}</b></td><td className="num"><b>{sign(st.closing)}</b></td></tr>
          </tbody>
        </table>
      </div>
    </>
  );
}
