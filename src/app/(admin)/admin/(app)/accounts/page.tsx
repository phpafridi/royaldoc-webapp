import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { dateTime } from "../../_lib/format";
import { ResetPassword } from "./ResetPassword";
import { ChatPause } from "../support/ChatPause";

/** Patients and clinicians who use the mobile app: find an account, see its username, reset a forgotten password. */
export default async function Accounts({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const me = await requireStaff(["ADMIN", "DISPATCHER"]);
  const q = ((await searchParams).q ?? "").trim().slice(0, 80);
  const users = await db.user.findMany({
    where: {
      role: { in: ["PATIENT", "CLINICIAN"] },
      deletedAt: null,
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { username: { contains: q.toLowerCase() } }, { phone: { contains: q.replace(/\s/g, "") } }, { email: { contains: q.toLowerCase() } }] } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const total = await db.user.count({ where: { role: "PATIENT", deletedAt: null } });
  return (
    <>
      <div className="top">
        <div>
          <h1>App accounts</h1>
          <p>{total} patient accounts. People register in the app with a username and password; clinicians are added under Clinicians.</p>
        </div>
      </div>
      <form className="row" style={{ marginBottom: 14 }}>
        <input className="input" style={{ width: 360 }} name="q" defaultValue={q} placeholder="Search name, username, mobile or email" />
        <button className="btn">Search</button>
      </form>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Name</th><th>Username</th><th>Type</th><th>Mobile</th><th>Email</th><th>Joined</th><th>Last sign-in</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={{ opacity: u.active ? 1 : 0.55 }}>
                <td><b>{u.name}</b>{!u.active && <span className="tag gray" style={{ marginLeft: 6 }}>disabled</span>}</td>
                <td className="mono">{u.username ?? <span className="muted">—</span>}</td>
                <td>{u.role === "CLINICIAN" ? <span className="tag">Clinician</span> : "Patient"}</td>
                <td className="small">{u.phone ?? "—"}</td>
                <td className="small">{u.email ?? "—"}</td>
                <td className="small">{dateTime(u.createdAt)}</td>
                <td className="small">{dateTime(u.lastLoginAt)}</td>
                <td className="num"><div className="col" style={{ gap: 6, alignItems: "flex-end" }}>
                  <ChatPause userId={u.id} pausedUntil={u.chatPausedUntil?.toISOString() ?? null} />
                  {me.role === "ADMIN" ? <ResetPassword id={u.id} /> : null}
                </div></td>
              </tr>
            ))}
            {!users.length && <tr><td colSpan={8} className="muted">No accounts found.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
