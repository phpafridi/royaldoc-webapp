/**
 * Stock: products in batches (batch no. + expiry + unit cost) at locations — the main store
 * and one bag per clinician. Items leave first-expiry-first-out; expired batches are never used.
 * Every move that changes stock value posts to the books (inventory ↔ supplies used / write-offs).
 */
import type { MoveReason, ProductKind } from "@/generated/prisma/enums.ts";
import { db, type Tx } from "../db";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { post, r2, num } from "./accounting";

export async function warehouse(tx: Tx | typeof db = db) {
  const w = await tx.stockLocation.findFirst({ where: { kind: "WAREHOUSE", active: true }, orderBy: { createdAt: "asc" } });
  return w ?? tx.stockLocation.create({ data: { name: "Main store", kind: "WAREHOUSE" } });
}

/** A clinician's bag (created the first time it's needed). */
export async function bagOf(tx: Tx | typeof db, clinicianId: string) {
  const b = await tx.stockLocation.findUnique({ where: { clinicianId } });
  if (b) return b;
  const u = await tx.user.findUniqueOrThrow({ where: { id: clinicianId }, select: { name: true } });
  return tx.stockLocation.create({ data: { name: `${u.name} — bag`, kind: "BAG", clinicianId } });
}

const startOfToday = () => new Date(new Date().toISOString().slice(0, 10) + "T00:00:00+04:00");

/** Usable batches, first-expiry-first-out (no-expiry last, then oldest). */
async function usable(tx: Tx, productId: string, locationId: string) {
  const list = await tx.stockBatch.findMany({ where: { productId, locationId, qty: { gt: 0 } }, orderBy: [{ expiry: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  return list.filter((b) => !b.expiry || b.expiry >= startOfToday());
}

/** Adds a batch (or tops up the same batch at the same cost). */
async function putAway(tx: Tx, p: { productId: string; locationId: string; batchNo: string; expiry: Date | null; qty: number; unitCost: number }) {
  const same = await tx.stockBatch.findFirst({ where: { productId: p.productId, locationId: p.locationId, batchNo: p.batchNo, expiry: p.expiry, unitCost: p.unitCost } });
  if (same) return tx.stockBatch.update({ where: { id: same.id }, data: { qty: { increment: p.qty } } });
  return tx.stockBatch.create({ data: p });
}

/**
 * Takes `qty` out of a location FEFO and returns what was taken per batch.
 * Throws a clear message when there isn't enough usable (unexpired) stock.
 */
async function take(tx: Tx, productId: string, locationId: string, qty: number) {
  const batches = await usable(tx, productId, locationId);
  const have = batches.reduce((s, b) => s + b.qty, 0);
  if (have < qty) {
    const p = await tx.product.findUniqueOrThrow({ where: { id: productId } });
    const loc = await tx.stockLocation.findUniqueOrThrow({ where: { id: locationId } });
    throw conflict(`Not enough ${p.name}: ${have} ${p.unit} usable in ${loc.name}, ${qty} needed`);
  }
  const taken: { batchNo: string; expiry: Date | null; qty: number; unitCost: number }[] = [];
  let left = qty;
  for (const b of batches) {
    if (!left) break;
    const q = Math.min(left, b.qty);
    await tx.stockBatch.update({ where: { id: b.id }, data: { qty: { decrement: q } } });
    taken.push({ batchNo: b.batchNo, expiry: b.expiry, qty: q, unitCost: num(b.unitCost) });
    left -= q;
  }
  return taken;
}

type MoveIn = { productId: string; batchNo: string; expiry: Date | null; fromId?: string | null; toId?: string | null; qty: number; unitCost: number; reason: MoveReason; bookingId?: string; purchaseOrderId?: string; salesInvoiceId?: string; returnOfId?: string; note?: string; byId?: string | null };
const record = (tx: Tx, m: MoveIn) => tx.stockMove.create({ data: { ...m, fromId: m.fromId ?? null, toId: m.toId ?? null } });

// ───────────── products ─────────────

export async function saveProduct(u: AuthUser, input: { id?: string; sku: string; name: string; kind: ProductKind; unit: string; reorderLevel: number; costPrice?: number; salePrice?: number | null; vatRate: number; trackExpiry: boolean; active?: boolean; notes?: string }, ip?: string | null) {
  const sku = input.sku.trim().toUpperCase();
  const clash = await db.product.findUnique({ where: { sku } });
  if (clash && clash.id !== input.id) throw conflict(`SKU ${sku} is already used by "${clash.name}"`);
  const data = { sku, name: input.name.trim(), kind: input.kind, unit: input.unit, reorderLevel: input.reorderLevel, salePrice: input.salePrice ?? null, vatRate: input.vatRate, trackExpiry: input.trackExpiry, notes: input.notes, ...(input.costPrice !== undefined ? { costPrice: input.costPrice } : {}), ...(input.active !== undefined ? { active: input.active } : {}) };
  const row = input.id ? await db.product.update({ where: { id: input.id }, data }) : await db.product.create({ data });
  await audit(u.id, input.id ? "update" : "create", "Product", row.id, { sku }, ip);
  return row;
}

/** On hand per product (all locations) with value, low-stock and expiry flags. */
export async function stockSummary() {
  const [products, batches, wh] = await Promise.all([
    db.product.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] }),
    db.stockBatch.findMany({ where: { qty: { gt: 0 } }, include: { location: true }, orderBy: [{ expiry: { sort: "asc", nulls: "last" } }] }),
    warehouse(),
  ]);
  const today = startOfToday();
  const soon = new Date(today.getTime() + 60 * 86400000);
  return {
    warehouseId: wh.id,
    products: products.map((p) => {
      const mine = batches.filter((b) => b.productId === p.id);
      const good = mine.filter((b) => !b.expiry || b.expiry >= today);
      const onHand = good.reduce((s, b) => s + b.qty, 0);
      const inStore = good.filter((b) => b.locationId === wh.id).reduce((s, b) => s + b.qty, 0);
      return {
        ...p,
        costPrice: num(p.costPrice),
        salePrice: p.salePrice === null ? null : num(p.salePrice),
        vatRate: num(p.vatRate),
        onHand,
        inStore,
        inBags: onHand - inStore,
        value: r2(good.reduce((s, b) => s + b.qty * num(b.unitCost), 0)),
        expired: mine.filter((b) => b.expiry && b.expiry < today).reduce((s, b) => s + b.qty, 0),
        expiringSoon: good.filter((b) => b.expiry && b.expiry < soon).reduce((s, b) => s + b.qty, 0),
        nextExpiry: good.find((b) => b.expiry)?.expiry ?? null,
        low: p.active && onHand <= p.reorderLevel,
        batches: mine.map((b) => ({ id: b.id, location: b.location.name, locationId: b.locationId, batchNo: b.batchNo, expiry: b.expiry, qty: b.qty, unitCost: num(b.unitCost), expired: !!b.expiry && b.expiry < today })),
      };
    }),
  };
}

// ───────────── moves ─────────────

/** Purchase receipt: goods into the store (called from purchasing, which also posts the vendor bill). */
export async function receiveInto(tx: Tx, p: { productId: string; qty: number; unitCost: number; batchNo: string; expiry: Date | null; purchaseOrderId: string; byId: string }) {
  const wh = await warehouse(tx);
  await putAway(tx, { productId: p.productId, locationId: wh.id, batchNo: p.batchNo, expiry: p.expiry, qty: p.qty, unitCost: p.unitCost });
  await tx.product.update({ where: { id: p.productId }, data: { costPrice: p.unitCost } });
  return record(tx, { productId: p.productId, batchNo: p.batchNo, expiry: p.expiry, toId: wh.id, qty: p.qty, unitCost: p.unitCost, reason: "RECEIPT", purchaseOrderId: p.purchaseOrderId, byId: p.byId });
}

/** Store ↔ clinician bag (no value change, no posting). */
export async function transfer(u: AuthUser, input: { productId: string; qty: number; fromId: string; toId: string; note?: string }, ip?: string | null) {
  if (input.fromId === input.toId) throw badRequest("Pick two different places");
  await db.$transaction(async (tx) => {
    const taken = await take(tx, input.productId, input.fromId, input.qty);
    for (const t of taken) {
      await putAway(tx, { productId: input.productId, locationId: input.toId, batchNo: t.batchNo, expiry: t.expiry, qty: t.qty, unitCost: t.unitCost });
      await record(tx, { productId: input.productId, batchNo: t.batchNo, expiry: t.expiry, fromId: input.fromId, toId: input.toId, qty: t.qty, unitCost: t.unitCost, reason: "TRANSFER", note: input.note, byId: u.id });
    }
  });
  await audit(u.id, "transfer", "Product", input.productId, { qty: input.qty, from: input.fromId, to: input.toId }, ip);
}

/** Stock count: set a location's quantity for a product; the difference is booked as an adjustment. */
export async function adjust(u: AuthUser, input: { productId: string; locationId: string; countedQty: number; batchNo?: string; expiry?: string | null; unitCost?: number; note: string }, ip?: string | null) {
  await db.$transaction(async (tx) => {
    const product = await tx.product.findUniqueOrThrow({ where: { id: input.productId } });
    const batches = await usable(tx, input.productId, input.locationId);
    const have = batches.reduce((s, b) => s + b.qty, 0);
    const diff = input.countedQty - have;
    if (!diff) throw conflict(`Count matches the system (${have} ${product.unit}) — nothing to adjust`);
    let value = 0;
    if (diff < 0) {
      for (const t of await take(tx, input.productId, input.locationId, -diff)) {
        value -= t.qty * t.unitCost;
        await record(tx, { productId: input.productId, batchNo: t.batchNo, expiry: t.expiry, fromId: input.locationId, qty: t.qty, unitCost: t.unitCost, reason: "ADJUST", note: input.note, byId: u.id });
      }
    } else {
      const cost = input.unitCost ?? num(product.costPrice);
      const expiry = input.expiry ? new Date(`${input.expiry}T23:59:59+04:00`) : null;
      await putAway(tx, { productId: input.productId, locationId: input.locationId, batchNo: input.batchNo ?? "", expiry, qty: diff, unitCost: cost });
      value = diff * cost;
      await record(tx, { productId: input.productId, batchNo: input.batchNo ?? "", expiry, toId: input.locationId, qty: diff, unitCost: cost, reason: "ADJUST", note: input.note, byId: u.id });
    }
    await post(tx, {
      date: new Date(), memo: `Stock count · ${product.name} · ${diff > 0 ? "+" : ""}${diff} ${product.unit} · ${input.note}`, source: "stock", sourceId: product.id, by: u.id,
      lines: value > 0 ? [{ account: "inventory", debit: value }, { account: "stock_adj", credit: value }] : [{ account: "stock_adj", debit: -value }, { account: "inventory", credit: -value }],
    });
  });
  await audit(u.id, "adjust", "Product", input.productId, { counted: input.countedQty, note: input.note }, ip);
}

/** Throws away every expired batch (all locations) and books the loss. */
export async function writeOffExpired(u: AuthUser, ip?: string | null) {
  const today = startOfToday();
  const n = await db.$transaction(async (tx) => {
    const expired = await tx.stockBatch.findMany({ where: { qty: { gt: 0 }, expiry: { lt: today } }, include: { product: true } });
    let value = 0;
    for (const b of expired) {
      await tx.stockBatch.update({ where: { id: b.id }, data: { qty: 0 } });
      value += b.qty * num(b.unitCost);
      await record(tx, { productId: b.productId, batchNo: b.batchNo, expiry: b.expiry, fromId: b.locationId, qty: b.qty, unitCost: num(b.unitCost), reason: "EXPIRED", note: "Expired — disposed", byId: u.id });
    }
    if (value > 0) await post(tx, { date: new Date(), memo: `Expired stock disposed (${expired.length} batch${expired.length === 1 ? "" : "es"})`, source: "stock", by: u.id, lines: [{ account: "stock_adj", debit: value }, { account: "inventory", credit: value }] });
    return expired.length;
  });
  await audit(u.id, "write_off_expired", "Product", null, { batches: n }, ip);
  return { batches: n };
}

// ───────────── used on a visit (clinician app) ─────────────

async function visitFor(u: AuthUser, bookingId: string) {
  const b = await db.booking.findUnique({ where: { id: bookingId }, select: { id: true, code: true, clinicianId: true, status: true, patient: { select: { name: true } } } });
  if (!b) throw notFound("Visit");
  const staff = u.role === "ADMIN";
  if (!staff && b.clinicianId !== u.id) throw forbidden("Only the clinician on this visit can record supplies");
  return b;
}

export async function visitSupplies(u: AuthUser, bookingId: string) {
  await visitFor(u, bookingId);
  const moves = await db.stockMove.findMany({ where: { bookingId, reason: "USE" }, include: { product: true, returnedBy: true, from: true }, orderBy: { at: "asc" } });
  return moves.filter((m) => !m.returnedBy).map((m) => ({ id: m.id, productId: m.productId, name: m.product.name, unit: m.product.unit, qty: m.qty, batchNo: m.batchNo, expiry: m.expiry, from: m.from?.name ?? "", at: m.at }));
}

/** What a clinician can pick: everything usable in her bag first, then the store. */
export async function pickList(u: AuthUser, q?: string, kind?: "MEDICINE" | "CONSUMABLE") {
  const bag = u.role === "CLINICIAN" ? await bagOf(db, u.id) : null;
  const wh = await warehouse();
  const today = startOfToday();
  const products = await db.product.findMany({
    where: { active: true, kind: kind ?? { not: "EQUIPMENT" }, ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] } : {}) },
    include: { batches: { where: { qty: { gt: 0 }, locationId: { in: [wh.id, ...(bag ? [bag.id] : [])] }, OR: [{ expiry: null }, { expiry: { gte: today } }] } } },
    orderBy: { name: "asc" },
    take: 60,
  });
  const list = products.map((p) => ({
    id: p.id, sku: p.sku, name: p.name, unit: p.unit, kind: p.kind,
    inBag: bag ? p.batches.filter((b) => b.locationId === bag.id).reduce((s, b) => s + b.qty, 0) : 0,
    inStore: p.batches.filter((b) => b.locationId === wh.id).reduce((s, b) => s + b.qty, 0),
  }));
  // Her bag first, then what the store has; without a search, hide items nobody has.
  return list
    .filter((p) => q || p.inBag + p.inStore > 0)
    .sort((a, z) => Number(z.inBag > 0) - Number(a.inBag > 0) || Number(z.inStore > 0) - Number(a.inStore > 0) || a.name.localeCompare(z.name));
}

/** Records items used: taken from the clinician's bag first, the rest from the store; cost is booked. */
export async function useOnVisit(u: AuthUser, bookingId: string, input: { productId: string; qty: number }, ip?: string | null) {
  const b = await visitFor(u, bookingId);
  if (!["ARRIVED", "IN_PROGRESS", "COMPLETED"].includes(b.status)) throw conflict("Record supplies once you're with the patient");
  await db.$transaction((tx) => consumeOnVisit(tx, { booking: b, productId: input.productId, qty: input.qty, byId: u.id }));
  await audit(u.id, "supply_used", "Booking", bookingId, { productId: input.productId, qty: input.qty }, ip);
  return visitSupplies(u, bookingId);
}

/**
 * Takes `qty` of a product for a visit — her bag first, then the store, first expiry first — and books the cost.
 * Shared by "Supplies used" and by medicines given from our stock on a prescription.
 */
export async function consumeOnVisit(tx: Tx, p: { booking: { id: string; code: string; clinicianId: string | null; patient: { name: string } }; productId: string; qty: number; byId: string; why?: string }) {
  const b = p.booking;
  const product = await tx.product.findUnique({ where: { id: p.productId } });
  if (!product || !product.active) throw notFound("Item");
  if (product.kind === "EQUIPMENT") throw badRequest("Equipment isn't used up — only medicines and consumables are recorded on a visit");
  const sources = [...(b.clinicianId ? [await bagOf(tx, b.clinicianId)] : []), await warehouse(tx)];
  let left = p.qty;
  let value = 0;
  for (const loc of sources) {
    if (!left) break;
    const there = (await usable(tx, product.id, loc.id)).reduce((s, x) => s + x.qty, 0);
    const q = Math.min(left, there);
    if (!q) continue;
    for (const t of await take(tx, product.id, loc.id, q)) {
      value += t.qty * t.unitCost;
      await record(tx, { productId: product.id, batchNo: t.batchNo, expiry: t.expiry, fromId: loc.id, qty: t.qty, unitCost: t.unitCost, reason: "USE", bookingId: b.id, byId: p.byId });
    }
    left -= q;
  }
  if (left) throw conflict(`Not enough ${product.name} in stock — ${p.qty - left} ${product.unit} available. Ask the store to top up your bag.`);
  await post(tx, { date: new Date(), memo: `${b.code} · ${p.qty} ${product.unit} ${product.name} ${p.why ?? "used"} · ${b.patient.name}`, source: "stock", sourceId: b.id, by: p.byId, lines: [{ account: "cogs", debit: value }, { account: "inventory", credit: value }] });
  return product;
}

/** Undo a line recorded by mistake: the items go back where they came from. */
export async function undoUse(u: AuthUser, bookingId: string, moveId: string, ip?: string | null) {
  const b = await visitFor(u, bookingId);
  await db.$transaction(async (tx) => {
    const m = await tx.stockMove.findUnique({ where: { id: moveId }, include: { returnedBy: true, product: true } });
    if (!m || m.bookingId !== bookingId || m.reason !== "USE") throw notFound("Supply line");
    if (m.returnedBy) throw conflict("Already removed");
    await putAway(tx, { productId: m.productId, locationId: m.fromId!, batchNo: m.batchNo, expiry: m.expiry, qty: m.qty, unitCost: num(m.unitCost) });
    await record(tx, { productId: m.productId, batchNo: m.batchNo, expiry: m.expiry, toId: m.fromId, qty: m.qty, unitCost: num(m.unitCost), reason: "RETURN", bookingId, returnOfId: m.id, byId: u.id, note: "Removed from visit" });
    const value = m.qty * num(m.unitCost);
    await post(tx, { date: new Date(), memo: `${b.code} · ${m.product.name} removed from visit`, source: "stock", sourceId: bookingId, by: u.id, lines: [{ account: "inventory", debit: value }, { account: "cogs", credit: value }] });
  });
  await audit(u.id, "supply_removed", "Booking", bookingId, { moveId }, ip);
  return visitSupplies(u, bookingId);
}

/** Goods sold on a customer invoice leave the store at cost. */
export async function sellFromStore(tx: Tx, p: { productId: string; qty: number; salesInvoiceId: string; byId: string }) {
  const wh = await warehouse(tx);
  let value = 0;
  for (const t of await take(tx, p.productId, wh.id, p.qty)) {
    value += t.qty * t.unitCost;
    await record(tx, { productId: p.productId, batchNo: t.batchNo, expiry: t.expiry, fromId: wh.id, qty: t.qty, unitCost: t.unitCost, reason: "SALE", salesInvoiceId: p.salesInvoiceId, byId: p.byId });
  }
  return r2(value);
}

/** Goods back into the store when a customer invoice is cancelled. */
export async function unsell(tx: Tx, salesInvoiceId: string, byId: string) {
  const moves = await tx.stockMove.findMany({ where: { salesInvoiceId, reason: "SALE" } });
  let value = 0;
  for (const m of moves) {
    await putAway(tx, { productId: m.productId, locationId: m.fromId!, batchNo: m.batchNo, expiry: m.expiry, qty: m.qty, unitCost: num(m.unitCost) });
    await record(tx, { productId: m.productId, batchNo: m.batchNo, expiry: m.expiry, toId: m.fromId, qty: m.qty, unitCost: num(m.unitCost), reason: "RETURN", salesInvoiceId, byId, note: "Invoice cancelled" });
    value += m.qty * num(m.unitCost);
  }
  return r2(value);
}

export async function recentMoves(limit = 150) {
  return db.stockMove.findMany({ include: { product: true, from: true, to: true, by: { select: { name: true } }, booking: { select: { id: true, code: true } }, purchaseOrder: { select: { id: true, number: true } } }, orderBy: { at: "desc" }, take: limit });
}
