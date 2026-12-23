import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { S } from "@/server/settings";
import { balanceSheet, balances, ensureChart, lockDate, overview, profitAndLoss, syncLedger, vatReturn, type Balance } from "@/server/business/accounting";
import { aed, day } from "../../_lib/format";
import { AccountForm, CsvButton, LedgerSearch, LockDate } from "./Client";
import { accountSummaries, PARTY, partyFromSlug, partySummaries } from "@/server/business/ledgers";
import { money, PeriodBar, readPeriod } from "./period";

const TABS: [string, string][] = [["", "Overview"], ["pl", "Profit & loss"], ["bs", "Balance sheet"], ["tb", "Trial balance"], ["vat", "VAT return"], ["journal", "Journal"], ["ledgers", "Ledgers"], ["accounts", "Chart of accounts"], ["settings", "Lock date"]];
const fmt = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : n.toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const iso = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);

export default async function Accounting({ searchParams }: { searchParams: Promise<{ tab?: string; from?: string; to?: string; q?: string; of?: string; bal?: string; kind?: string; src?: string }> }) {
  await requireStaff(["ADMIN"]);
  await ensureChart();
  await syncLedger();
  const sp = await searchParams;
  const tab = sp.tab ?? "";
  const now = new Date();
  const defFrom = `${iso(now).slice(0, 8)}01`;
  const fromS = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "") ? sp.from! : tab === "vat" ? `${iso(now).slice(0, 5)}${String(Math.floor((Number(iso(now).slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01` : defFrom;
  const toS = /^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? sp.to! : iso(now);
  const from = new Date(`${fromS}T00:00:00+04:00`), to = new Date(`${toS}T23:59:59.999+04:00`);
  const href = (t: string) => `?${new URLSearchParams({ ...(t ? { tab: t } : {}), ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) })}`;
  const range = (
    <form className="row" style={{ marginBottom: 14 }}>
      <input type="hidden" name="tab" value={tab} />
      {tab !== "bs" && <><span className="muted">From</span><input className="input" type="date" name="from" defaultValue={fromS} /></>}
      <span className="muted">{tab === "bs" ? "As of" : "to"}</span><input className="input" type="date" name="to" defaultValue={toS} />
      <button className="btn ghost">Show</button>
    </form>
  );

  let content: React.ReactNode = null;
  if (tab === "") {
    const o = await overview();
    const recent = await db.journalEntry.findMany({ include: { lines: true }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 8 });
    content = (
      <>
        <div className="grid g4" style={{ marginBottom: 18 }}>
          <div className="card kpi gold"><div className="l">Bank</div><div className="v">{aed(o.bank)}</div><div className="s">cash on hand {aed(o.cash)}</div></div>
          <Link href="?tab=ledgers&of=customer" className="card kpi"><div className="l">Owed to us</div><div className="v">{aed(o.receivable)}</div><div className="s">of which insurers {aed(o.insurance)}</div></Link>
          <Link href="?tab=ledgers&of=vendor" className="card kpi"><div className="l">We owe suppliers</div><div className="v">{aed(o.payable)}</div><div className="s">staff reimbursements {aed(o.owedEmployees)}</div></Link>
          <div className="card kpi"><div className="l">VAT {o.vatDue >= 0 ? "payable" : "refundable"} (to date)</div><div className="v">{aed(Math.abs(o.vatDue))}</div><div className="s">stock at cost {aed(o.inventory)}</div></div>
        </div>
        <div className="grid g2">
          <div className="card"><h3>This month</h3><dl className="dl"><dt>Revenue</dt><dd>{aed(o.month.revenue)}</dd><dt>Net profit</dt><dd style={{ color: o.month.netProfit < 0 ? "var(--red)" : "var(--green)" }}>{aed(o.month.netProfit)}</dd></dl><p className="muted small">Patient visits, lab tests, payments, insurance, refunds, customer invoices, purchases, stock used and expenses are posted automatically.</p><Link className="btn sm ghost" href="?tab=pl">Full profit &amp; loss →</Link></div>
          <div className="card"><h3>Latest entries <small><Link href="?tab=journal">all →</Link></small></h3>
            {recent.map((e) => <div key={e.id} className="row between small" style={{ padding: "5px 0", borderBottom: "1px solid var(--line)" }}><span><Link href={`/admin/accounting/entry/${e.id}`}><b>{e.number}</b></Link> · {e.memo}</span><span className="mono">{fmt(e.lines.reduce((s, l) => s + Number(l.debit), 0))}</span></div>)}
          </div>
        </div>
      </>
    );
  } else if (tab === "pl") {
    const pl = await profitAndLoss(from, to);
    const rows = (list: Balance[]) => list.map((a) => <tr key={a.id}><td style={{ paddingLeft: 24 }}><Link href={`/admin/accounting/ledger/${a.id}?from=${fromS}&to=${toS}`}>{a.code} · {a.name}</Link></td><td className="num">{fmt(a.balance)}</td></tr>);
    content = (
      <div className="card" style={{ maxWidth: 820 }}>
        <h3>Profit &amp; loss <small>{day(from)} – {day(to)} · AED <CsvButton name={`profit-and-loss-${fromS}-${toS}`} rows={[["Account", "Amount"], ...pl.income.map((a) => [`${a.code} ${a.name}`, a.balance]), ["Revenue", pl.revenue], ...pl.expense.map((a) => [`${a.code} ${a.name}`, a.balance]), ["Net profit", pl.netProfit]]} /></small></h3>
        <table className="t report"><tbody>
          <tr className="head"><td colSpan={2}>Revenue</td></tr>{rows(pl.income)}<tr className="sum"><td>Total revenue</td><td className="num">{fmt(pl.revenue)}</td></tr>
          <tr className="head"><td colSpan={2}>Cost of care</td></tr>{rows(pl.expense.filter((a) => a.code.startsWith("5")))}<tr className="sum"><td>Gross profit</td><td className="num">{fmt(pl.grossProfit)}</td></tr>
          <tr className="head"><td colSpan={2}>Operating expenses</td></tr>{rows(pl.expense.filter((a) => !a.code.startsWith("5")))}<tr className="sum"><td>Total operating expenses</td><td className="num">{fmt(pl.opex)}</td></tr>
          <tr className="sum"><td style={{ fontSize: 16 }}>Net profit</td><td className="num" style={{ fontSize: 16, color: pl.netProfit < 0 ? "var(--red)" : "var(--green)" }}>{fmt(pl.netProfit)}</td></tr>
        </tbody></table>
      </div>
    );
  } else if (tab === "bs") {
    const bs = await balanceSheet(to);
    const rows = (list: Balance[]) => list.map((a) => <tr key={a.id}><td style={{ paddingLeft: 24 }}><Link href={`/admin/accounting/ledger/${a.id}?to=${toS}`}>{a.code} · {a.name}</Link></td><td className="num">{fmt(a.balance)}</td></tr>);
    content = (
      <div className="card" style={{ maxWidth: 820 }}>
        <h3>Balance sheet <small>as of {day(to)} · AED</small></h3>
        {bs.balanced ? <div className="ok-banner" style={{ marginBottom: 10 }}>Assets = liabilities + equity ✓</div> : <div className="warn-banner">Doesn&apos;t balance — check manual entries</div>}
        <table className="t report"><tbody>
          <tr className="head"><td colSpan={2}>Assets</td></tr>{rows(bs.assets)}<tr className="sum"><td>Total assets</td><td className="num">{fmt(bs.totalAssets)}</td></tr>
          <tr className="head"><td colSpan={2}>Liabilities</td></tr>{rows(bs.liabilities)}<tr className="sum"><td>Total liabilities</td><td className="num">{fmt(bs.totalLiabilities)}</td></tr>
          <tr className="head"><td colSpan={2}>Equity</td></tr>{rows(bs.equity)}<tr><td style={{ paddingLeft: 24 }}>Profit to date (not yet closed)</td><td className="num">{fmt(bs.earnings)}</td></tr><tr className="sum"><td>Total equity</td><td className="num">{fmt(bs.totalEquity)}</td></tr>
          <tr className="sum"><td>Liabilities + equity</td><td className="num">{fmt(bs.totalLiabilities + bs.totalEquity)}</td></tr>
        </tbody></table>
      </div>
    );
  } else if (tab === "tb") {
    const tb = (await balances(from, to)).filter((a) => a.debit || a.credit);
    const dr = tb.reduce((s, a) => s + a.debit, 0), cr = tb.reduce((s, a) => s + a.credit, 0);
    content = (
      <div className="card" style={{ padding: 8 }}>
        <div className="row between" style={{ padding: "8px 10px" }}><b>Trial balance · {day(from)} – {day(to)}</b><CsvButton name={`trial-balance-${fromS}-${toS}`} rows={[["Code", "Account", "Debit", "Credit"], ...tb.map((a) => [a.code, a.name, a.debit, a.credit]), ["", "Total", dr, cr]]} /></div>
        <table className="t"><thead><tr><th>Code</th><th>Account</th><th>Type</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Net</th></tr></thead>
          <tbody>{tb.map((a) => <tr key={a.id}><td className="mono">{a.code}</td><td><Link href={`/admin/accounting/ledger/${a.id}?from=${fromS}&to=${toS}`}>{a.name}</Link></td><td className="small muted">{a.type.toLowerCase()}</td><td className="num">{fmt(a.debit)}</td><td className="num">{fmt(a.credit)}</td><td className="num">{fmt(a.balance)}</td></tr>)}
            <tr><td /><td><b>Total</b></td><td /><td className="num"><b>{fmt(dr)}</b></td><td className="num"><b>{fmt(cr)}</b></td><td>{Math.abs(dr - cr) < 0.005 ? <span className="tag green">balanced</span> : <span className="tag red">off by {fmt(dr - cr)}</span>}</td></tr></tbody>
        </table>
      </div>
    );
  } else if (tab === "vat") {
    const v = await vatReturn(from, to);
    const trn = S().company.trn;
    content = (
      <div className="card" style={{ maxWidth: 860 }}>
        <h3>VAT return (VAT 201) <small>{day(from)} – {day(to)} · Dubai · TRN {trn || "not set (Settings)"}</small></h3>
        <table className="t report"><thead><tr><th>Box</th><th>Description</th><th className="num">Amount (AED)</th><th className="num">VAT (AED)</th></tr></thead>
          <tbody>
            <tr><td>1b</td><td>Standard-rated supplies in Dubai (5%) — after refunds</td><td className="num">{fmt(v.box1.net)}</td><td className="num">{fmt(v.box1.vat)}</td></tr>
            <tr><td>4</td><td>Zero-rated supplies (e.g. zero-rated healthcare, medicines)</td><td className="num">{fmt(v.box4.net)}</td><td className="num">—</td></tr>
            <tr className="sum"><td>8</td><td>Totals — sales</td><td className="num">{fmt(v.box8.net)}</td><td className="num">{fmt(v.box8.vat)}</td></tr>
            <tr><td>9</td><td>Standard-rated expenses (purchases + expenses with a tax invoice)</td><td className="num">{fmt(v.box9.net)}</td><td className="num">{fmt(v.box9.vat)}</td></tr>
            <tr className="sum"><td>10</td><td>Totals — recoverable VAT</td><td /><td className="num">{fmt(v.box10.vat)}</td></tr>
            <tr className="sum"><td>14</td><td style={{ fontSize: 16 }}>{v.payable >= 0 ? "Payable tax for the period" : "Refundable tax for the period"}</td><td /><td className="num" style={{ fontSize: 16 }}>{fmt(Math.abs(v.payable))}</td></tr>
          </tbody>
        </table>
        <p className="muted small">Figures come from your patient invoices, customer invoices, refunds, purchase deliveries and expenses in the period. File the return on the FTA EmaraTax portal, then set the <Link href="?tab=settings">lock date</Link> to the period end so nothing changes afterwards. Ask your accountant to confirm which services are zero-rated or exempt.</p>
        <CsvButton name={`vat-return-${fromS}-${toS}`} rows={[["Box", "Description", "Amount", "VAT"], ["1b", "Standard-rated supplies Dubai", v.box1.net, v.box1.vat], ["4", "Zero-rated supplies", v.box4.net, 0], ["8", "Totals", v.box8.net, v.box8.vat], ["9", "Standard-rated expenses", v.box9.net, v.box9.vat], ["10", "Recoverable VAT", 0, v.box10.vat], ["14", v.payable >= 0 ? "Payable" : "Refundable", 0, Math.abs(v.payable)]]} />
      </div>
    );
  } else if (tab === "ledgers") {
    const of = sp.of ?? "accounts";
    const pt = partyFromSlug(of);
    const per = readPeriod(sp, "month");
    const pFrom = per.from ?? new Date("2000-01-01T00:00:00+04:00");
    const chips: [string, string][] = [["accounts", "Accounts"], ...Object.values(PARTY).map((p) => [p.slug, p.many] as [string, string])];
    const keep = { tab: "ledgers", of, bal: sp.bal, kind: sp.kind };
    const head = (
      <>
        <div className="ledger-kinds">{chips.map(([k, l]) => <Link key={k} href={`?${new URLSearchParams({ tab: "ledgers", of: k, ...(sp.from ? { from: sp.from } : {}), ...(sp.to ? { to: sp.to } : {}) })}`} className={of === k ? "on" : ""}>{l}</Link>)}</div>
        <PeriodBar fromS={per.fromS} toS={per.toS} keep={keep} q={sp.q} placeholder={pt ? `Search ${PARTY[pt].many.toLowerCase()} by name, phone, email${pt === "EMPLOYEE" ? ", employee no." : ""}` : "Search account code or name"}
          extra={pt ? <label className="row small" style={{ gap: 6 }}><input type="checkbox" name="bal" value="1" defaultChecked={sp.bal === "1"} /> Only with a balance</label>
            : <select className="input" name="kind" defaultValue={sp.kind ?? ""}><option value="">All types</option>{["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"].map((t) => <option key={t} value={t}>{t[0] + t.slice(1).toLowerCase()}</option>)}</select>} />
      </>
    );
    const period = per.fromS ? `${day(pFrom)} – ${day(per.to)}` : `up to ${day(per.to)}`;
    if (pt) {
      const P = PARTY[pt];
      const r = await partySummaries(pt, { from: pFrom, to: per.to, q: sp.q, withBalance: sp.bal === "1" });
      content = (
        <>
          {head}
          <div className="grid g4" style={{ marginBottom: 14 }}>
            <div className="card kpi gold"><div className="l">{P.owes} · all {P.many.toLowerCase()}</div><div className="v">AED {money(r.total.balance)}</div><div className="s">on {day(per.to)}</div></div>
            <div className="card kpi"><div className="l">{P.up}</div><div className="v">{money(r.total.up)}</div><div className="s">{period}</div></div>
            <div className="card kpi"><div className="l">{P.down}</div><div className="v">{money(r.total.down)}</div><div className="s">{period}</div></div>
            <div className="card kpi"><div className="l">{P.many}</div><div className="v">{r.count}</div><div className="s">{r.rows.filter((x) => Math.abs(x.balance) >= 0.005).length} with a balance</div></div>
          </div>
          <div className="card" style={{ padding: 8 }}>
            <div className="row between" style={{ padding: "8px 10px" }}><b>{P.many} · {period}</b><CsvButton name={`${P.slug}-balances-${per.toS}`} rows={[[P.one, "Details", "Opening", P.up, P.down, P.owes], ...r.rows.map((x) => [x.name, x.sub, x.opening, x.up, x.down, x.balance]), ["Total", "", r.total.opening, r.total.up, r.total.down, r.total.balance]]} /></div>
            <table className="t">
              <thead><tr><th>{P.one}</th><th className="num">Opening</th><th className="num">{P.up}</th><th className="num">{P.down}</th><th className="num">{P.owes}</th><th>Last activity</th><th /></tr></thead>
              <tbody>
                {r.rows.map((x) => {
                  const href = `/admin/accounting/party/${P.slug}/${encodeURIComponent(x.id)}`;
                  return (
                    <tr key={x.id} style={{ opacity: x.active ? 1 : 0.55 }}>
                      <td><Link href={href}><b>{x.name}</b></Link><div className="muted small">{x.sub}</div></td>
                      <td className="num">{money(x.opening)}</td><td className="num">{money(x.up)}</td><td className="num">{money(x.down)}</td>
                      <td className="num" style={{ color: x.balance > 0.004 ? "var(--amber)" : x.balance < -0.004 ? "var(--green)" : "var(--mut)" }}><b>{money(x.balance)}</b></td>
                      <td className="small muted">{x.last ? day(x.last) : "—"}</td>
                      <td><Link className="btn sm ghost" href={href}>Ledger</Link></td>
                    </tr>
                  );
                })}
                {!r.rows.length && <tr><td colSpan={7} className="empty">{sp.q ? `No ${P.many.toLowerCase()} match “${sp.q}”.` : `No ${P.many.toLowerCase()} with transactions yet.`}</td></tr>}
                {r.rows.length > 0 && <tr className="cb"><td><b>Total</b>{r.count > r.rows.length && <span className="muted small"> · first {r.rows.length} of {r.count} shown — search to narrow</span>}</td><td className="num"><b>{money(r.total.opening)}</b></td><td className="num"><b>{money(r.total.up)}</b></td><td className="num"><b>{money(r.total.down)}</b></td><td className="num"><b>{money(r.total.balance)}</b></td><td colSpan={2} /></tr>}
              </tbody>
            </table>
          </div>
          <p className="muted small">{P.owes === "Owes us" ? "Positive = they owe us. In brackets = we owe them (paid in advance or overpaid)." : "Positive = we owe them. In brackets = they owe us (advance or overpaid)."} Click a name for the full statement with open documents and how overdue they are.</p>
        </>
      );
    } else {
      const accs = await accountSummaries({ from: pFrom, to: per.to, q: sp.q, type: sp.kind || undefined });
      const groups: [string, string][] = [["ASSET", "Assets"], ["LIABILITY", "Liabilities"], ["EQUITY", "Equity"], ["INCOME", "Income"], ["EXPENSE", "Expenses"]];
      content = (
        <>
          {head}
          <div className="card" style={{ padding: 8 }}>
            <div className="row between" style={{ padding: "8px 10px" }}><b>Account balances · {period}</b><CsvButton name={`account-balances-${per.toS}`} rows={[["Code", "Account", "Type", "Opening", "Debit", "Credit", "Closing"], ...accs.map((a) => [a.code, a.name, a.type, a.opening, a.debit, a.credit, a.closing])]} /></div>
            <table className="t">
              <thead><tr><th>Code</th><th>Account</th><th className="num">Opening</th><th className="num">Debit</th><th className="num">Credit</th><th className="num">Closing</th><th /></tr></thead>
              <tbody>
                {groups.map(([t, label]) => {
                  const list = accs.filter((a) => a.type === t);
                  if (!list.length) return null;
                  return [
                    <tr key={t} className="grp"><td colSpan={7}>{label}</td></tr>,
                    ...list.map((a) => {
                      const href = `/admin/accounting/ledger/${a.id}?${new URLSearchParams({ from: per.fromS || "all", to: per.toS })}`;
                      const idle = !a.opening && !a.debit && !a.credit;
                      return <tr key={a.id} style={{ opacity: a.active ? (idle ? 0.6 : 1) : 0.45 }}><td className="mono">{a.code}</td><td><Link href={href}><b>{a.name}</b></Link></td><td className="num">{money(a.opening)}</td><td className="num">{a.debit ? money(a.debit) : ""}</td><td className="num">{a.credit ? money(a.credit) : ""}</td><td className="num"><b>{money(a.closing)}</b></td><td><Link className="btn sm ghost" href={href}>Ledger</Link></td></tr>;
                    }),
                  ];
                })}
                {!accs.length && <tr><td colSpan={7} className="empty">No accounts match “{sp.q}”.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      );
    }
  } else if (tab === "journal") {
    const qq = sp.q?.trim();
    const like = qq ? { contains: qq, mode: "insensitive" as const } : undefined;
    const entries = await db.journalEntry.findMany({
      where: {
        date: { gte: from, lte: to },
        ...(sp.src ? { source: sp.src === "manual" ? { in: ["manual", "correction", "correction-reversal"] } : sp.src } : {}),
        ...(like ? { OR: [{ number: like }, { memo: like }, { lines: { some: { OR: [{ partner: like }, { label: like }, { account: { name: like } }, { account: { code: like } }] } } }] } : {}),
      },
      include: { lines: { include: { account: true } }, by: { select: { name: true } } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 300,
    });
    content = (
      <>
        <div className="row between" style={{ marginBottom: 4 }}><p className="muted small" style={{ margin: 0 }}>Click an entry number to open it — manual entries can be edited or reversed; automatic ones can be corrected.</p><Link className="btn gold" href="/admin/accounting/entry/new">+ New journal entry</Link></div>
        <form className="row wrap" style={{ margin: "14px 0", gap: 8 }}><input type="hidden" name="tab" value="journal" /><input type="hidden" name="from" value={fromS} /><input type="hidden" name="to" value={toS} /><input className="input" name="q" defaultValue={sp.q} placeholder="Search entry no., description, account, supplier, customer…" style={{ width: 380 }} />
          <select className="input" name="src" defaultValue={sp.src ?? ""}><option value="">All kinds</option>{[["invoice", "Visit / lab invoices"], ["payment", "Patient payments"], ["claim", "Insurance claims"], ["refund", "Refunds"], ["sales", "Customer invoices"], ["customer_payment", "Customer payments"], ["receipt", "Goods received (supplier bills)"], ["vendor_payment", "Supplier payments"], ["expense", "Expenses"], ["payroll", "Payroll"], ["stock", "Stock"], ["manual", "Manual & corrections"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          <button className="btn">Search</button>{(sp.q || sp.src) && <Link className="btn ghost" href={`?tab=journal&from=${fromS}&to=${toS}`}>Clear</Link>}<span className="muted small">{entries.length === 300 ? "showing the latest 300 — narrow the dates or search" : `${entries.length} entries`}</span></form>
        <div className="card" style={{ padding: 8 }}>
          <table className="t">
            <thead><tr><th>Entry</th><th>Date</th><th>Description</th><th>Account</th><th className="num">Debit</th><th className="num">Credit</th><th /></tr></thead>
            <tbody>
              {entries.flatMap((e) => e.lines.map((l, i) => (
                <tr key={l.id} style={i === e.lines.length - 1 ? { borderBottom: "2px solid var(--line)" } : undefined}>
                  <td>{i === 0 && <><Link href={`/admin/accounting/entry/${e.id}`}><b>{e.number}</b></Link><div className="muted small">{e.source}</div></>}</td>
                  <td className="small">{i === 0 && day(e.date)}</td>
                  <td className="small">{i === 0 && <>{e.memo}{e.by && <div className="muted">by {e.by.name}</div>}</>}{l.label && <div className="muted">{l.label}</div>}</td>
                  <td className="small" style={{ paddingLeft: Number(l.credit) ? 26 : 10 }}><Link href={`/admin/accounting/ledger/${l.accountId}`}>{l.account.code} · {l.account.name}</Link>{l.partyType && l.partyId ? <div><Link className="muted" href={`/admin/accounting/party/${PARTY[l.partyType].slug}/${encodeURIComponent(l.partyId)}`}>{l.partner ?? l.partyId} →</Link></div> : l.partner && <div className="muted">{l.partner}</div>}</td>
                  <td className="num">{Number(l.debit) ? fmt(Number(l.debit)) : ""}</td>
                  <td className="num">{Number(l.credit) ? fmt(Number(l.credit)) : ""}</td>
                  <td>{i === 0 && <Link className="btn sm ghost" href={`/admin/accounting/entry/${e.id}`}>{e.source === "manual" || e.source === "correction" ? "Edit" : "Open"}</Link>}</td>
                </tr>
              )))}
              {!entries.length && <tr><td colSpan={7} className="empty">No entries in this period.</td></tr>}
            </tbody>
          </table>
        </div>
      </>
    );
  } else if (tab === "accounts") {
    const accounts = await db.account.findMany({ orderBy: { code: "asc" } });
    const b = await balances();
    content = (
      <>
        <div className="card" style={{ marginBottom: 14 }}><h3>Add an account</h3><AccountForm /></div>
        <div className="card" style={{ padding: 8 }}>
          <table className="t"><thead><tr><th>Code</th><th>Account</th><th>Type</th><th className="num">Balance</th><th /></tr></thead>
            <tbody>{accounts.map((a) => <tr key={a.id} style={{ opacity: a.active ? 1 : 0.5 }}><td className="mono">{a.code}</td><td><Link href={`/admin/accounting/ledger/${a.id}`}>{a.name}</Link>{a.key && <span className="tag gray" style={{ marginLeft: 6, fontSize: 11 }}>used automatically</span>}{a.description && <div className="muted small">{a.description}</div>}</td><td className="small">{a.type.toLowerCase()}</td><td className="num">{fmt(b.find((x) => x.id === a.id)?.balance ?? 0)}</td><td><AccountForm edit={{ id: a.id, code: a.code, name: a.name, type: a.type, description: a.description ?? "", active: a.active, system: !!a.key }} /></td></tr>)}</tbody>
          </table>
        </div>
      </>
    );
  } else if (tab === "settings") {
    const lock = await lockDate();
    content = (
      <div className="card" style={{ maxWidth: 700 }}>
        <h3>Lock date</h3>
        <p className="muted">No entry can be dated on or before the lock date — use it after filing a VAT return or closing a year, so the figures you reported never change.</p>
        <LockDate current={lock ? iso(lock) : ""} />
        <p className="small">{lock ? <>Books are locked up to <b>{day(lock)}</b>.</> : "Books are open."}</p>
      </div>
    );
  }

  return (
    <>
      <div className="top"><div><h1>Accounting</h1><p>Double-entry books in AED with UAE VAT · everything posts automatically · add or correct entries by hand</p></div><div className="row"><Link className="btn ghost" href="?tab=ledgers">Ledgers</Link><Link className="btn ghost" href="?tab=journal">Journal</Link><Link className="btn gold" href="/admin/accounting/entry/new">+ New journal entry</Link></div></div>
      <LedgerSearch />
      <div className="tabs" style={{ marginBottom: 16, flexWrap: "wrap" }}>{TABS.map(([k, l]) => <Link key={k} href={href(k)} className={tab === k ? "on" : ""}>{l}</Link>)}</div>
      {["pl", "bs", "tb", "vat", "journal"].includes(tab) && range}
      {content}
    </>
  );
}
