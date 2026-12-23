import { requireStaff } from "@/server/session";
import { listStaff } from "@/server/services/staff";
import { StaffForm, StaffRow } from "./StaffUI";

export default async function Staff() {
  const me = await requireStaff(["ADMIN"]);
  const rows = await listStaff();
  return (
    <>
      <div className="top"><div><h1>Staff accounts</h1><p>Management app access · temporary passwords are shown once and emailed</p></div></div>
      <div className="card" style={{ padding: 8 }}>
        <table className="t">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Last sign-in</th><th /></tr></thead>
          <tbody>{rows.map((u) => <StaffRow key={u.id} u={JSON.parse(JSON.stringify(u))} self={u.id === me.id} />)}</tbody>
        </table>
      </div>
      <StaffForm />
    </>
  );
}
