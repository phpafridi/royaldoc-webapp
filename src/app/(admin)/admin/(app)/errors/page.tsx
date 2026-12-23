import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { dateTime } from "../../_lib/format";

export default async function Errors() {
  await requireStaff(["ADMIN"]);
  const rows = await db.clientError.findMany({ include: { user: true }, orderBy: { createdAt: "desc" }, take: 200 });
  return (
    <>
      <div className="top"><div><h1>App errors</h1><p>Crashes reported by the mobile app and the management app, and server errors</p></div></div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>When</th><th>Source</th><th>Message</th><th>User</th><th>Platform</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small">{dateTime(r.createdAt)}</td>
                <td><span className={`tag ${r.source === "server" ? "red" : r.source === "mobile" ? "amber" : ""}`}>{r.source}</span></td>
                <td>
                  <b className="small">{r.message}</b>
                  {r.stack && <details><summary className="muted small">stack</summary><pre style={{ whiteSpace: "pre-wrap", fontSize: 11, maxWidth: 700 }}>{r.stack}</pre></details>}
                </td>
                <td className="small">{r.user?.name ?? "—"}</td>
                <td className="small muted">{[r.platform, r.appVersion].filter(Boolean).join(" · ")}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={5} className="empty">No errors recorded. 🎉</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
