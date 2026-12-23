import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { DocEditor } from "../../../_components/DocEditor";
import { lineOptions } from "../../../_lib/biz-server";

export default async function NewQuote({ searchParams }: { searchParams: Promise<{ customer?: string; lead?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const [customers, options, lead] = await Promise.all([
    db.customer.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    lineOptions(),
    sp.lead ? db.lead.findUnique({ where: { id: sp.lead } }) : null,
  ]);
  return (
    <>
      <div className="top"><div><div className="muted small"><Link href="/admin/quotations">Quotations</Link> /</div><h1>New quotation</h1><p>{lead ? `For lead: ${lead.title}` : "Pick services or stock items — prices and VAT fill in, and you can change them"}</p></div></div>
      <DocEditor kind="quote" customers={customers} options={options} init={{ customerId: sp.customer, leadId: sp.lead ?? null, lines: lead ? [{ description: lead.title, qty: 1, unitPrice: Number(lead.value ?? 0), discountPct: 0, vatRate: 0.05 }] : undefined }} />
    </>
  );
}
