import Link from "next/link";

/** Dubai date (YYYY-MM-DD) for a moment. */
export const iso = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);
const okDate = (s?: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? "") ? s! : "");

/** Reads ?from=&to= (empty from = since the beginning). */
export function readPeriod(sp: { from?: string; to?: string }, defaultFrom: "all" | "month" | "year" = "all") {
  const today = iso(new Date());
  const fromS = sp.from === "all" ? "" : okDate(sp.from) || (defaultFrom === "month" ? `${today.slice(0, 8)}01` : defaultFrom === "year" ? `${today.slice(0, 4)}-01-01` : "");
  const toS = okDate(sp.to) || today;
  return { fromS, toS, from: fromS ? new Date(`${fromS}T00:00:00+04:00`) : undefined, to: new Date(`${toS}T23:59:59.999+04:00`) };
}

export function presets() {
  const t = iso(new Date());
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
  const lastOfPrev = iso(new Date(Date.UTC(y, m - 1, 0, 12)));
  return [
    { label: "This month", from: `${t.slice(0, 8)}01`, to: t },
    { label: "Last month", from: `${py}-${String(pm).padStart(2, "0")}-01`, to: lastOfPrev },
    { label: "This year", from: `${y}-01-01`, to: t },
    { label: "All time", from: "all", to: t },
  ];
}

/** Date range bar: quick periods + custom dates + search, keeping other query values. */
export function PeriodBar({ fromS, toS, keep, q, placeholder, extra }: { fromS: string; toS: string; keep: Record<string, string | undefined>; q?: string; placeholder?: string; extra?: React.ReactNode }) {
  const base = Object.fromEntries(Object.entries(keep).filter(([, v]) => v)) as Record<string, string>;
  const ps = presets();
  return (
    <div className="ledger-bar">
      <div className="seg">
        {ps.map((p) => {
          const on = (p.from === "all" ? fromS === "" : p.from === fromS) && p.to === toS;
          return <Link key={p.label} className={on ? "on" : ""} href={`?${new URLSearchParams({ ...base, ...(q ? { q } : {}), from: p.from, to: p.to })}`}>{p.label}</Link>;
        })}
      </div>
      <form className="row wrap" style={{ gap: 8 }}>
        {Object.entries(base).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        <input className="input" type="date" name="from" defaultValue={fromS} aria-label="From" />
        <span className="muted">to</span>
        <input className="input" type="date" name="to" defaultValue={toS} aria-label="To" />
        {placeholder && <input className="input" name="q" defaultValue={q} placeholder={placeholder} style={{ width: 260 }} />}
        {extra}
        <button className="btn">Show</button>
      </form>
    </div>
  );
}

export const money = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : n.toLocaleString("en-AE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
