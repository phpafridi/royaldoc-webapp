import { db } from "@/server/db";
import type { Option } from "../_components/biz";

/** Items for document lines: active services (with price) and stock items (with sale price or cost). */
export async function lineOptions(opts: { services?: boolean; cost?: boolean } = { services: true }): Promise<Option[]> {
  const [services, products] = await Promise.all([
    opts.services ? db.service.findMany({ where: { active: true }, orderBy: { name: "asc" } }) : Promise.resolve([]),
    db.product.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
  ]);
  return [
    ...services.map((s) => ({ id: s.slug, label: s.name, price: s.priceAed === null ? null : Number(s.priceAed), vatRate: 0.05, kind: "service" as const })),
    ...products.map((p) => ({ id: p.id, label: p.name, sub: p.sku, price: opts.cost ? Number(p.costPrice) : p.salePrice === null ? null : Number(p.salePrice), vatRate: Number(p.vatRate), kind: "product" as const })),
  ];
}

export const n = (v: unknown) => Number(v ?? 0);
