import Link from "next/link";
import type { LabOrderStatus } from "@/generated/prisma/client.ts";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveBadge, LiveRefresh } from "../../_components/Live";
import { aed, dateTime } from "../../_lib/format";

const TABS: { key: string; label: string; status: LabOrderStatus[] }[] = [
  { key: "pending", label: "Awaiting results", status: ["COLLECTED", "IN_LAB", "ORDERED"] },
  { key: "released", label: "Released", status: ["RESULTED"] },
  { key: "reviewed", label: "Reviewed", status: ["REVIEWED"] },
];

export default async function Labs({ searchParams }: { searchParams: Promise<{ t?: string }> }) {
  await requireStaff(["ADMIN", "LAB", "DISPATCHER"]);
  const tab = (await searchParams).t;
  const t = TABS.find((x) => x.key === tab) ?? TABS[0];
  const orders = await db.labOrder.findMany({
    where: { status: { in: t.status } },
    include: { items: { include: { test: true, results: true } }, patient: true, booking: true, orderedBy: true, invoice: true, _count: { select: { files: true } } },
    orderBy: { createdAt: "asc" },
  });
  return (
    <>
      <div className="top"><div><h1>Lab results</h1><p>Enter values with units and reference ranges — flags are computed automatically</p></div><LiveBadge /></div>
      <LiveRefresh events={["lab:updated"]} />
      <div className="tabs" style={{ marginBottom: 14 }}>
        {TABS.map((x) => <Link key={x.key} href={`/admin/labs?t=${x.key}`} className={x.key === t.key ? "on" : ""}>{x.label}</Link>)}
      </div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Order</th><th>Patient</th><th>Tests</th><th>Collected</th><th>Ordered by</th><th>Lab bill</th><th /></tr></thead>
          <tbody>
            {orders.map((o) => {
              const flagged = o.items.flatMap((i) => i.results).filter((r) => !["NORMAL", "NEGATIVE"].includes(r.flag)).length;
              return (
                <tr key={o.id}>
                  <td><b>{o.code}</b><div className="muted small">{o.booking?.code}</div>{o._count.files > 0 ? <span className="tag green" title="Lab's report attached">📎 report</span> : t.key !== "pending" ? <span className="tag gray" title="No lab report file attached">no report file</span> : null}</td>
                  <td>{o.patient.name}<div className="muted small">{o.patient.gender ?? ""}</div></td>
                  <td><div className="row wrap" style={{ gap: 4 }}>{o.items.map((i) => <span key={i.id} className="tag">{i.test.code}</span>)}</div>{flagged ? <div className="small" style={{ color: "var(--amber)", marginTop: 4 }}>{flagged} flagged</div> : null}</td>
                  <td className="small">{dateTime(o.collectedAt)}</td>
                  <td>{o.orderedBy.name}</td>
                  <td>{o.invoice ? <span className={`tag ${o.invoice.status === "PAID" ? "green" : "amber"}`}>{o.invoice.number} · {aed(o.invoice.total.toString())}</span> : "—"}</td>
                  <td className="num"><Link className="btn sm" href={`/admin/labs/${o.id}`}>{t.key === "pending" ? "Enter results" : "Open"}</Link></td>
                </tr>
              );
            })}
            {!orders.length && <tr><td colSpan={7} className="empty">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
