import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { ensureChart, lockDate } from "@/server/business/accounting";
import { day } from "../../../../_lib/format";
import { EntryEditor } from "../../EntryEditor";
import { partyOptions } from "@/server/business/ledgers";

export default async function NewEntry() {
  await requireStaff(["ADMIN"]);
  await ensureChart();
  const [accounts, lock] = await Promise.all([db.account.findMany({ where: { active: true }, orderBy: { code: "asc" }, select: { id: true, code: true, name: true, type: true } }), lockDate()]);
  const parties = await partyOptions();
  return (
    <>
      <div className="top"><div><div className="muted small"><Link href="/admin/accounting">Accounting</Link> / <Link href="/admin/accounting?tab=journal">Journal</Link> /</div><h1>New journal entry</h1><p>Record anything that didn&apos;t come from the app: capital, loans, advances, bank charges, transfers, opening balances, adjustments.{lock ? ` Books are locked up to ${day(lock)}.` : ""}</p></div></div>
      <EntryEditor accounts={accounts} parties={parties} mode="new" />
    </>
  );
}
