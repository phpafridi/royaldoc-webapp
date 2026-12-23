import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { listShifts, localMidnight } from "@/server/services/shifts";
import { AddShift, RemoveShift } from "./ScheduleUI";

const TZ = "Asia/Dubai";
const hm = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const ymd = (d: Date) => new Date(d.getTime() + 4 * 3600000).toISOString().slice(0, 10);

export default async function Schedule({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  await requireStaff(["ADMIN", "DISPATCHER"]);
  const startYmd = (await searchParams).week ?? ymd(new Date());
  const start = localMidnight(startYmd);
  const days = Array.from({ length: 7 }, (_, i) => new Date(start.getTime() + i * 86400000));
  const end = new Date(start.getTime() + 7 * 86400000);
  const [clinicians, shifts] = await Promise.all([
    db.clinicianProfile.findMany({ where: { user: { active: true } }, include: { user: true }, orderBy: [{ type: "asc" }, { user: { name: "asc" } }] }),
    listShifts(start, end),
  ]);
  const prev = ymd(new Date(start.getTime() - 7 * 86400000));
  const next = ymd(end);
  return (
    <>
      <div className="top">
        <div><h1>Schedule</h1><p>Shifts decide which times patients can book · Dubai time</p></div>
        <div className="row"><Link className="btn ghost sm" href={`/admin/schedule?week=${prev}`}>← Previous</Link><Link className="btn ghost sm" href="/admin/schedule">This week</Link><Link className="btn ghost sm" href={`/admin/schedule?week=${next}`}>Next →</Link></div>
      </div>
      <div className="card" style={{ padding: 8, overflowX: "auto" }}>
        <table className="t" style={{ minWidth: 980 }}>
          <thead>
            <tr>
              <th style={{ width: 190 }}>Clinician</th>
              {days.map((d) => <th key={d.toISOString()}>{d.toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })}</th>)}
            </tr>
          </thead>
          <tbody>
            {clinicians.map((c) => (
              <tr key={c.userId}>
                <td><b>{c.user.name}</b><div className="muted small">{c.type.toLowerCase()}</div></td>
                {days.map((d) => {
                  const dayEnd = new Date(d.getTime() + 86400000);
                  const list = shifts.filter((s) => s.clinicianId === c.userId && s.startsAt < dayEnd && s.startsAt >= d);
                  return (
                    <td key={d.toISOString()} style={{ verticalAlign: "top" }}>
                      <div className="col" style={{ gap: 4 }}>
                        {list.map((s) => (
                          <span key={s.id} className="tag" style={{ justifyContent: "space-between" }}>
                            {hm(s.startsAt)}–{hm(s.endsAt)}
                            <RemoveShift id={s.id} />
                          </span>
                        ))}
                        {!list.length && <span className="muted small">—</span>}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <AddShift clinicians={clinicians.map((c) => ({ id: c.userId, name: c.user.name }))} defaultDate={startYmd} />
    </>
  );
}
