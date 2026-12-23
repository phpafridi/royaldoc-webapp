import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { ChangePassword } from "../../_components/ChangePassword";
import { dateTime } from "../../_lib/format";

export default async function Account() {
  const u = await requireStaff();
  const me = await db.user.findUniqueOrThrow({ where: { id: u.id } });
  return (
    <>
      <div className="top"><div><h1>My account</h1><p>{me.email} · {me.role.toLowerCase()} · last sign-in {dateTime(me.lastLoginAt)}</p></div></div>
      <div className="card" style={{ maxWidth: 480 }}>
        <h3>Change password</h3>
        <ChangePassword />
      </div>
    </>
  );
}
