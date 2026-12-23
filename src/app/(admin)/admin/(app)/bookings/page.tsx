import Link from "next/link";
import type { BookingStatus, Prisma } from "@/generated/prisma/client.ts";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveBadge, LiveRefresh } from "../../_components/Live";
import { aed, dateTime, STATUS } from "../../_lib/format";

const FILTERS: { key: string; label: string; status?: BookingStatus[] }[] = [
  { key: "all", label: "All" },
  { key: "active", label: "Active", status: ["REQUESTED", "ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] },
  { key: "completed", label: "Completed", status: ["COMPLETED"] },
  { key: "cancelled", label: "Cancelled", status: ["CANCELLED"] },
];

export default async function Bookings({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  await requireStaff(["ADMIN", "DISPATCHER", "FINANCE"]);
  const sp = await searchParams;
  const f = FILTERS.find((x) => x.key === sp.f) ?? FILTERS[0];
  const where: Prisma.BookingWhereInput = f.status ? { status: { in: f.status } } : {};
  if (sp.q) where.OR = [{ code: { contains: sp.q, mode: "insensitive" } }, { patient: { name: { contains: sp.q, mode: "insensitive" } } }, { bookedBy: { phone: { contains: sp.q } } }];
  const rows = await db.booking.findMany({
    where,
    include: { service: true, patient: true, bookedBy: true, address: true, clinician: { include: { user: true } }, invoices: true, rating: true },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <>
      <div className="top">
        <div><h1>App Bookings</h1><p>{rows.length} shown</p></div>
        <LiveBadge />
      </div>
      <LiveRefresh events={["booking:updated", "invoice:updated"]} />
      <div className="row between" style={{ marginBottom: 14 }}>
        <div className="tabs">
          {FILTERS.map((x) => <Link key={x.key} href={`/admin/bookings?f=${x.key}${sp.q ? `&q=${encodeURIComponent(sp.q)}` : ""}`} className={x.key === f.key ? "on" : ""}>{x.label}</Link>)}
        </div>
        <form className="row">
          <input type="hidden" name="f" value={f.key} />
          <input className="input" name="q" defaultValue={sp.q} placeholder="Search code, patient or phone" style={{ width: 280 }} />
          <button className="btn ghost">Search</button>
        </form>
      </div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Booking</th><th>Created</th><th>Patient</th><th>Booked by</th><th>Service</th><th>Clinician</th><th>Status</th><th>Bills</th><th className="num">Rating</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id}>
                <td><Link href={`/admin/bookings/${b.id}`} className="strong">{b.code}</Link></td>
                <td className="small">{dateTime(b.createdAt)}</td>
                <td>{b.patient.name}<div className="muted small">{b.patient.relation}</div></td>
                <td>{b.bookedBy.name}<div className="muted small">{b.bookedBy.phone}</div></td>
                <td>{b.service.name}<div className="muted small">{b.address.area}</div></td>
                <td>{b.clinician?.user.name ?? "—"}</td>
                <td><span className={`tag ${STATUS[b.status].tone}`}>{STATUS[b.status].label}</span></td>
                <td>
                  <div className="col" style={{ gap: 4 }}>
                    {b.invoices.map((i) => <span key={i.id} className={`tag ${i.status === "PAID" ? "green" : i.status === "VOID" ? "gray" : "amber"}`}>{i.kind === "LAB" ? "Lab" : "Visit"} · {aed(i.total.toString())}</span>)}
                  </div>
                </td>
                <td className="num">{b.rating ? `${b.rating.stars}★` : "—"}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="empty">No bookings match.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
