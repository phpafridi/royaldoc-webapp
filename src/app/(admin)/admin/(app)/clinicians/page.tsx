import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { LiveBadge, LiveRefresh } from "../../_components/Live";
import { AddClinician, ActiveToggle } from "./AddClinician";
import { ResetPassword } from "../accounts/ResetPassword";
import { dateTime, STATUS } from "../../_lib/format";

export default async function Clinicians() {
  const user = await requireStaff(["ADMIN", "DISPATCHER"]);
  const rows = await db.clinicianProfile.findMany({
    include: {
      user: true,

      bookings: { where: { status: { in: ["ASSIGNED", "ACCEPTED", "EN_ROUTE", "ARRIVED", "IN_PROGRESS"] } }, select: { code: true, status: true } },
      _count: { select: { bookings: { where: { status: "COMPLETED" } } } },
    },
    orderBy: [{ onDuty: "desc" }, { user: { name: "asc" } }],
  });
  return (
    <>
      <div className="top"><div><h1>Clinicians</h1><p>{rows.filter((r) => r.onDuty).length} of {rows.length} on duty</p></div><LiveBadge /></div>
      <LiveRefresh events={["clinician:duty", "booking:updated"]} />
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Name</th><th>Type</th><th>DHA licence</th><th>Duty</th><th>Current job</th><th>Last seen</th><th className="num">Visits</th><th className="num">Rating</th>{user.role === "ADMIN" ? <th /> : null}</tr></thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.userId} style={{ opacity: c.user.active ? 1 : 0.55 }}>
                <td><b>{c.user.name}</b><div className="muted small">{c.user.username ? `@${c.user.username} · ` : ""}{c.user.phone}{c.specialty ? ` · ${c.specialty}` : ""}</div></td>
                <td>{c.type.toLowerCase().replace("_", " ")}</td>
                <td className="mono small">{c.licenseNo}</td>
                <td>{c.onDuty ? <span className="tag green">On duty</span> : <span className="tag gray">Off</span>}</td>
                <td>{c.bookings[0] ? <span className="tag amber">{c.bookings[0].code} · {STATUS[c.bookings[0].status].label}</span> : "—"}</td>
                <td className="small">{dateTime(c.lastSeenAt)}</td>
                <td className="num">{c._count.bookings}</td>
                <td className="num">{c.ratingCount ? `${c.ratingAvg.toFixed(1)}★ (${c.ratingCount})` : "—"}</td>
                {user.role === "ADMIN" ? <td className="num"><span className="row" style={{ justifyContent: "flex-end", gap: 6, alignItems: "flex-start" }}><ResetPassword id={c.userId} /><ActiveToggle id={c.userId} active={c.user.active} /></span></td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {user.role === "ADMIN" && <AddClinician />}
    </>
  );
}
