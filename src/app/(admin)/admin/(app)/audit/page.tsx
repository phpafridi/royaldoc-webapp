import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { dateTime } from "../../_lib/format";

export default async function Audit() {
  await requireStaff(["ADMIN"]);
  const rows = await db.auditLog.findMany({ include: { actor: true }, orderBy: { createdAt: "desc" }, take: 300 });
  return (
    <>
      <div className="top"><div><h1>Audit log</h1><p>Who viewed or changed patient records, payments and settings</p></div></div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>Record</th><th>Details</th><th>IP</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="small">{dateTime(r.createdAt)}</td>
                <td>{r.actor?.name ?? "system"}</td>
                <td className="small muted">{r.actor?.role.toLowerCase()}</td>
                <td><span className="tag gray">{r.action}</span></td>
                <td className="small">{r.entity} <span className="muted mono">{r.entityId?.slice(-8)}</span></td>
                <td className="small muted" style={{ maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.meta ? JSON.stringify(r.meta) : ""}</td>
                <td className="small muted">{r.ip ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
