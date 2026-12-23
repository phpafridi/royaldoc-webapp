import Link from "next/link";
import { requireStaff } from "@/server/session";
import { db } from "@/server/db";
import { lineOptions } from "../../../_lib/biz-server";
import { PoEditor } from "../Client";

export default async function NewPo({ searchParams }: { searchParams: Promise<{ product?: string }> }) {
  await requireStaff(["ADMIN"]);
  const sp = await searchParams;
  const [vendors, options, product] = await Promise.all([
    db.vendor.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    lineOptions({ services: false, cost: true }),
    sp.product ? db.product.findUnique({ where: { id: sp.product } }) : null,
  ]);
  return (
    <>
      <div className="top"><div><div className="muted small"><Link href="/admin/purchase">Purchase</Link> /</div><h1>New purchase order</h1><p>{vendors.length ? "Pick items from the catalogue — the last cost fills in" : <>Add a vendor first on the <Link href="/admin/purchase">Purchase</Link> page</>}</p></div></div>
      <PoEditor vendors={vendors} options={options} init={{ lines: product ? [{ productId: product.id, description: product.name, qty: Math.max(product.reorderLevel * 2, 10), unitPrice: Number(product.costPrice), discountPct: 0, vatRate: Number(product.vatRate) }] : undefined }} />
    </>
  );
}
