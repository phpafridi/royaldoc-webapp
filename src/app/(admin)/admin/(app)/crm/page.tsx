import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { ensureSettings, S } from "@/server/settings";
import { aed, dateTime } from "../../_lib/format";
import { NewLead } from "./Forms";
import { Board, type BoardLead } from "./Board";
import { CopyLink } from "./CopyLink";

const AD = /ad\b|ad ·|Meta|Google|TikTok|Snapchat/i;

export default async function Crm({ searchParams }: { searchParams: Promise<{ q?: string; owner?: string; src?: string }> }) {
  await requireStaff(["ADMIN"]);
  await ensureSettings();
  const sp = await searchParams;
  const since = new Date(Date.now() - 90 * 86400000);
  const monthStart = new Date(new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 8) + "01T00:00:00+04:00");
  const [all, staff, closedRows] = await Promise.all([
    db.lead.findMany({
      where: {
        stage: { notIn: ["WON", "LOST"] }, // closed leads live in Customers
        ...(sp.q ? { AND: [{ OR: [{ title: { contains: sp.q, mode: "insensitive" } }, { name: { contains: sp.q, mode: "insensitive" } }, { company: { contains: sp.q, mode: "insensitive" } }, { phone: { contains: sp.q } }, { campaign: { contains: sp.q, mode: "insensitive" } }] }] } : {}),
        ...(sp.owner ? { ownerId: sp.owner } : {}),
      },
      include: { owner: { select: { name: true } }, activities: { where: { kind: { not: "stage" } }, orderBy: { at: "desc" }, take: 1 } },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    db.user.findMany({ where: { role: { in: ["ADMIN", "DISPATCHER", "FINANCE"] }, active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.lead.findMany({ where: { stage: { in: ["WON", "LOST"] }, closedAt: { gte: since } }, select: { stage: true, value: true, closedAt: true, source: true } }),
  ]);
  const leads = sp.src === "ads" ? all.filter((l) => AD.test(l.source)) : sp.src === "other" ? all.filter((l) => !AD.test(l.source)) : all;
  const open = leads;
  const won = closedRows.filter((l) => l.stage === "WON" && l.closedAt && l.closedAt >= monthStart);
  const lostMonth = closedRows.filter((l) => l.stage === "LOST" && l.closedAt && l.closedAt >= monthStart);
  const closed = closedRows;
  const now = new Date();
  const endToday = new Date(new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10) + "T23:59:59+04:00");
  const dueNow = open.filter((l) => l.nextActionAt && l.nextActionAt <= endToday).sort((a, b) => +a.nextActionAt! - +b.nextActionAt!);
  const fromAds = all.filter((l) => AD.test(l.source) && l.createdAt >= new Date(Date.now() - 30 * 86400000));
  const adsWon = closedRows.filter((l) => AD.test(l.source) && l.stage === "WON" && l.closedAt! >= new Date(Date.now() - 30 * 86400000)).length;
  const formUrl = `${S().appUrl || ""}/enquiry`;

  const board: BoardLead[] = leads.map((l) => ({
    id: l.id, title: l.title, name: l.name, company: l.company, phone: l.phone, source: l.source, stage: l.stage,
    value: l.value ? Number(l.value) : null, owner: l.owner?.name ?? null, nextActionAt: l.nextActionAt?.toISOString() ?? null, nextAction: l.nextAction,
    lostReason: l.lostReason, campaign: l.campaign, customerId: l.customerId, createdAt: l.createdAt.toISOString(),
    last: l.activities[0] ? { kind: l.activities[0].kind, body: l.activities[0].body, at: l.activities[0].at.toISOString(), outcome: l.activities[0].outcome } : null,
  }));
  const tab = (src?: string) => { const q = new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.owner ? { owner: sp.owner } : {}), ...(src ? { src } : {}) }).toString(); return `/admin/crm${q ? `?${q}` : ""}`; };

  return (
    <>
      <div className="top"><div><h1>CRM</h1><p>Open leads, newest first — drag a card to the next stage, or onto Won / Lost to close it</p></div><div className="row"><Link className="btn ghost" href="/admin/customers">Customers</Link><NewLead staff={staff} /></div></div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card kpi"><div className="l">Open leads</div><div className="v">{open.length}</div><div className="s">{open.filter((l) => l.stage === "NEW").length} not contacted yet</div></div>
        <div className="card kpi"><div className="l">Pipeline value</div><div className="v">{aed(open.reduce((s, l) => s + Number(l.value ?? 0), 0))}</div><div className="s">won this month: {won.length} · {aed(won.reduce((s, l) => s + Number(l.value ?? 0), 0))}</div></div>
        <div className={`card kpi ${dueNow.length ? "gold" : ""}`}><div className="l">Follow-ups due today</div><div className="v">{dueNow.length}</div><div className="s">{dueNow.filter((l) => l.nextActionAt! < now).length} overdue · win rate (90 days) {closed.length ? Math.round((closed.filter((l) => l.stage === "WON").length / closed.length) * 100) : 0}%</div></div>
        <div className="card kpi"><div className="l">Leads from ads (30 days)</div><div className="v">{fromAds.length}</div><div className="s">{adsWon} won · <Link href={tab("ads")}>see them →</Link></div></div>
      </div>

      <div className="crm-panels">
        <details className={`panel ${dueNow.some((l) => l.nextActionAt! < now) ? "warn" : ""}`}>
          <summary>Follow up today <span className={`tag ${dueNow.some((l) => l.nextActionAt! < now) ? "red" : ""}`}>{dueNow.length}</span></summary>
          <div className="crm-due">
            {dueNow.length ? dueNow.slice(0, 10).map((l) => (
              <Link key={l.id} href={`/admin/crm/${l.id}`} className="row between">
                <span><b>{l.name}</b> <span className="muted small">· {l.nextAction ?? "Follow up"}</span></span>
                <span className={`tag ${l.nextActionAt! < now ? "red" : "amber"}`}>{dateTime(l.nextActionAt)}</span>
              </Link>
            )) : <p className="muted small">Nothing due today.</p>}
          </div>
        </details>
        <details className="panel">
          <summary>Ad lead form</summary>
          <p className="muted small" style={{ marginTop: 0 }}>Use this page as the destination of a Facebook, Instagram or Google ad. Everyone who fills it lands here as a New lead, with the ad&apos;s campaign. Meta instant-form leads arrive too, once connected under Settings › CRM &amp; Meta ads.</p>
          <CopyLink url={`${formUrl}?utm_source=facebook&utm_campaign=your-campaign`} />
          <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
            <a className="btn sm ghost" href="/enquiry" target="_blank" rel="noreferrer">Open the form ↗</a>
            <a className="btn sm ghost" href="/enquiry?lang=ar" target="_blank" rel="noreferrer">Arabic ↗</a>
            <Link className="btn sm ghost" href="/admin/settings#crm">Meta connection</Link>
          </div>
        </details>
      </div>

      <form className="row" style={{ margin: "16px 0 12px", gap: 10, flexWrap: "wrap" }}>
        <input className="input" name="q" defaultValue={sp.q} placeholder="Search name, company, phone, campaign…" style={{ width: 300 }} />
        <select className="input" name="owner" defaultValue={sp.owner ?? ""}><option value="">Everyone&apos;s leads</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        {sp.src ? <input type="hidden" name="src" value={sp.src} /> : null}
        <button className="btn ghost">Filter</button>
        <div className="tabs" style={{ marginLeft: "auto" }}>
          <Link href={tab()} className={!sp.src ? "on" : ""}>All sources</Link>
          <Link href={tab("ads")} className={sp.src === "ads" ? "on" : ""}>From ads</Link>
          <Link href={tab("other")} className={sp.src === "other" ? "on" : ""}>Other</Link>
        </div>
      </form>
      <Board initial={board} closed={{ won: won.length, lost: lostMonth.length, wonValue: won.reduce((s, l) => s + Number(l.value ?? 0), 0) }} />
    </>
  );
}
