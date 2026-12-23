import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { DocEditor } from "../../../_components/DocEditor";
import { lineOptions } from "../../../_lib/biz-server";

export default async function NewSalesInvoice({ searchParams }: { searchParams: Promise<{ customer?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const [customers, options] = await Promise.all([db.customer.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }), lineOptions()]);
  return (
    <>
      <div className="top"><div><div className="muted small"><Link href="/admin/sales-invoices">Customer invoices</Link> /</div><h1>New invoice</h1><p>Saved as a draft — check it, then issue it. Stock items leave the store when it&apos;s issued.</p></div></div>
      <DocEditor kind="invoice" customers={customers} options={options} init={{ customerId: sp.customer }} />
    </>
  );
}
