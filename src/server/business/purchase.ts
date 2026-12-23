/**
 * Purchasing: vendors and purchase orders. Draft → ordered → received (in one or several
 * deliveries, each with batch no. and expiry) → paid. Each delivery is the vendor's bill:
 * Dr inventory (+ recoverable VAT) / Cr accounts payable. Payments: Dr payable / Cr bank or cash.
 *
 * Expenses: rent, fuel, fees… with the VAT you can reclaim and a photo of the receipt.
 */
import type { MoneyMethod, PaidFrom } from "@/generated/prisma/enums.ts";
import { db } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { nextNumber } from "../codes";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { employeeByName, moneyAccount, num, post, r2, reverse } from "./accounting";
import { receiveInto } from "./stock";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

// ───────────── vendors ─────────────

export async function saveVendor(u: AuthUser, input: { id?: string; name: string; contactName?: string; phone?: string; email?: string; trn?: string; address?: string; paymentTerms: number; notes?: string; active?: boolean }, ip?: string | null) {
  if (input.trn && !/^\d{15}$/.test(input.trn.replace(/\s/g, ""))) throw badRequest("TRN must be the 15-digit UAE tax registration number");
  const dup = await db.vendor.findFirst({ where: { name: { equals: input.name.trim(), mode: "insensitive" }, NOT: input.id ? { id: input.id } : undefined } });
  if (dup) throw conflict(`A vendor called “${dup.name}” already exists${dup.active ? "" : " (archived)"} — edit that one instead`);
  const data = { ...input, name: input.name.trim(), trn: input.trn?.replace(/\s/g, "") || null, id: undefined };
  const row = input.id ? await db.vendor.update({ where: { id: input.id }, data }) : await db.vendor.create({ data });
  await audit(u.id, input.id ? "update" : "create", "Vendor", row.id, { name: row.name }, ip);
  return row;
}

// ───────────── purchase orders ─────────────

type PoLineIn = { productId?: string | null; description: string; qty: number; unitCost: number; vatRate: number };

function price(lines: PoLineIn[]) {
  const out = lines.map((l, i) => {
    const net = r2(l.qty * l.unitCost);
    return { productId: l.productId || null, description: l.description.trim(), qty: l.qty, unitCost: l.unitCost, vatRate: l.vatRate, net, vat: r2(net * l.vatRate), sort: i };
  });
  const subtotal = r2(out.reduce((s, l) => s + l.net, 0));
  const vat = r2(out.reduce((s, l) => s + l.vat, 0));
  return { lines: out, subtotal, vat, total: r2(subtotal + vat) };
}

export async function savePo(u: AuthUser, input: { id?: string; vendorId: string; expectedDate?: string | null; notes?: string; lines: PoLineIn[] }, ip?: string | null) {
  if (!input.lines.length) throw badRequest("Add at least one item");
  const p = price(input.lines);
  const expectedDate = input.expectedDate ? new Date(`${input.expectedDate}T12:00:00+04:00`) : null;
  const row = await db.$transaction(async (tx) => {
    if (input.id) {
      const po = await tx.purchaseOrder.findUnique({ where: { id: input.id } });
      if (!po) throw notFound("Purchase order");
      if (po.status !== "DRAFT") throw conflict("Only draft orders can be edited");
      await tx.poLine.deleteMany({ where: { poId: po.id } });
      return tx.purchaseOrder.update({ where: { id: po.id }, data: { vendorId: input.vendorId, expectedDate, notes: input.notes, subtotal: p.subtotal, vat: p.vat, total: p.total, lines: { create: p.lines } } });
    }
    const n = await nextNumber(tx, "purchase_order", 1001);
    return tx.purchaseOrder.create({ data: { number: `PO-${n}`, vendorId: input.vendorId, expectedDate, notes: input.notes, subtotal: p.subtotal, vat: p.vat, total: p.total, createdById: u.id, lines: { create: p.lines } } });
  });
  await audit(u.id, input.id ? "update" : "create", "PurchaseOrder", row.id, { total: p.total }, ip);
  return row;
}

export async function confirmPo(u: AuthUser, id: string, ip?: string | null) {
  const po = await db.purchaseOrder.findUnique({ where: { id } });
  if (!po) throw notFound("Purchase order");
  if (po.status !== "DRAFT") throw conflict("Already confirmed");
  const row = await db.purchaseOrder.update({ where: { id }, data: { status: "ORDERED", orderDate: new Date() } });
  await audit(u.id, "confirm", "PurchaseOrder", id, {}, ip);
  return row;
}

export async function cancelPo(u: AuthUser, id: string, ip?: string | null) {
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { lines: true } });
  if (!po) throw notFound("Purchase order");
  if (po.lines.some((l) => l.received > 0)) throw conflict("Goods were already received on this order — it can't be cancelled");
  if (po.status === "CANCELLED") throw conflict("Already cancelled");
  const row = await db.purchaseOrder.update({ where: { id }, data: { status: "CANCELLED" } });
  await audit(u.id, "cancel", "PurchaseOrder", id, {}, ip);
  return row;
}

/** One delivery. Stock lines go into the store with batch/expiry; others (services, freight) are expensed. */
export async function receivePo(u: AuthUser, id: string, input: { billNo?: string; date?: string; lines: { lineId: string; qty: number; batchNo?: string; expiry?: string | null }[] }, ip?: string | null) {
  const row = await db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { lines: { include: { product: true } }, vendor: true } });
    if (!po) throw notFound("Purchase order");
    if (!["ORDERED", "PARTIAL"].includes(po.status)) throw conflict(po.status === "DRAFT" ? "Confirm the order first" : `This order is ${po.status.toLowerCase()}`);
    const lines = input.lines.filter((l) => l.qty > 0);
    if (!lines.length) throw badRequest("Enter the quantity received on at least one line");
    const date = input.date ? new Date(`${input.date}T12:00:00+04:00`) : new Date();
    let stockValue = 0, otherValue = 0, vat = 0;
    for (const r of lines) {
      const l = po.lines.find((x) => x.id === r.lineId);
      if (!l) throw badRequest("Unknown order line");
      if (l.received + r.qty > l.qty) throw badRequest(`"${l.description}": only ${l.qty - l.received} left to receive`);
      if (l.product?.trackExpiry && !r.expiry) throw badRequest(`"${l.description}": enter the expiry date from the pack`);
      const net = r2(r.qty * num(l.unitCost));
      vat += r2(net * num(l.vatRate));
      if (l.productId) {
        stockValue += net;
        await receiveInto(tx, { productId: l.productId, qty: r.qty, unitCost: num(l.unitCost), batchNo: r.batchNo?.trim() ?? "", expiry: r.expiry ? new Date(`${r.expiry}T23:59:59+04:00`) : null, purchaseOrderId: po.id, byId: u.id });
      } else otherValue += net;
      await tx.poLine.update({ where: { id: l.id }, data: { received: { increment: r.qty } } });
    }
    const total = r2(stockValue + otherValue + vat);
    const n = await tx.journalEntry.count({ where: { source: "receipt", sourceId: po.id } });
    await post(tx, {
      key: `rcv:${po.id}:${n + 1}`, date, memo: `${po.number} received · ${po.vendor.name}${input.billNo ? ` · bill ${input.billNo}` : ""}`, source: "receipt", sourceId: po.id, by: u.id,
      lines: [
        { account: "inventory", debit: stockValue },
        { account: "other_exp", debit: otherValue },
        { account: "vat_in", debit: vat, label: "Input VAT" },
        { account: "ap", credit: total, partner: po.vendor.name, party: { type: "VENDOR", id: po.vendorId } },
      ],
    });
    const after = await tx.poLine.findMany({ where: { poId: po.id } });
    const done = after.every((l) => l.received >= l.qty);
    return tx.purchaseOrder.update({ where: { id }, data: { status: done ? "RECEIVED" : "PARTIAL", billed: { increment: total }, billNo: input.billNo || po.billNo } });
  });
  await audit(u.id, "receive", "PurchaseOrder", id, { lines: input.lines.length }, ip);
  return row;
}

export async function payVendor(u: AuthUser, id: string, input: { amount: number; method: MoneyMethod; date: string; reference?: string }, ip?: string | null) {
  const row = await db.$transaction(async (tx) => {
    const po = await tx.purchaseOrder.findUnique({ where: { id }, include: { vendor: true } });
    if (!po) throw notFound("Purchase order");
    const due = r2(num(po.billed) - num(po.paid));
    if (due <= 0) throw conflict(num(po.billed) === 0 ? "Nothing to pay yet — receive the goods (the vendor's bill) first" : "Already paid in full");
    if (input.amount <= 0 || input.amount > due + 0.001) throw badRequest(`Enter up to AED ${due.toFixed(2)} (what's owed for goods received)`);
    const pay = await tx.vendorPayment.create({ data: { poId: id, method: input.method, amount: input.amount, date: new Date(`${input.date}T12:00:00+04:00`), reference: input.reference, byId: u.id } });
    await post(tx, { key: `vp:${pay.id}`, date: pay.date, memo: `${po.number} paid to ${po.vendor.name}${input.reference ? ` · ${input.reference}` : ""}`, source: "vendor_payment", sourceId: pay.id, by: u.id, lines: [{ account: "ap", debit: input.amount, partner: po.vendor.name, party: { type: "VENDOR", id: po.vendorId } }, { account: moneyAccount(input.method), credit: input.amount }] });
    return tx.purchaseOrder.update({ where: { id }, data: { paid: { increment: input.amount } } });
  });
  await audit(u.id, "pay", "PurchaseOrder", id, { amount: input.amount }, ip);
  return row;
}

// ───────────── expenses ─────────────

const RECEIPTS = path.join(process.cwd(), "storage", "receipts");
const KINDS: Record<string, { ext: string; magic: (b: Buffer) => boolean }> = {
  "image/jpeg": { ext: "jpg", magic: (b) => b[0] === 0xff && b[1] === 0xd8 },
  "image/png": { ext: "png", magic: (b) => b.subarray(1, 4).toString() === "PNG" },
  "application/pdf": { ext: "pdf", magic: (b) => b.subarray(0, 4).toString() === "%PDF" },
};

async function saveReceipt(base64: string, type: string) {
  const k = KINDS[type];
  if (!k) throw badRequest("Receipts can be a photo (JPG, PNG) or a PDF");
  const buf = Buffer.from(base64, "base64");
  if (buf.length > 5 * 1024 * 1024) throw badRequest("Receipt is too large (5 MB max)");
  if (!k.magic(buf)) throw badRequest("That file isn't a real JPG, PNG or PDF");
  await mkdir(RECEIPTS, { recursive: true, mode: 0o700 });
  const name = `${randomUUID()}.${k.ext}`;
  await writeFile(path.join(RECEIPTS, name), buf, { mode: 0o600 });
  return name;
}

export async function readReceipt(id: string) {
  const e = await db.expense.findUnique({ where: { id } });
  if (!e?.receiptPath) throw notFound("Receipt");
  return { data: await readFile(path.join(RECEIPTS, path.basename(e.receiptPath))), type: e.receiptType ?? "application/octet-stream", name: `${e.number}-receipt.${e.receiptPath.split(".").pop()}` };
}

const fromAccount = (p: PaidFrom) => (p === "EMPLOYEE" ? "emp_payable" : p === "CASH" ? "cash" : "bank");

export async function createExpense(u: AuthUser, input: { date: string; accountId: string; description: string; payee?: string; amount: number; vat: number; paidFrom: PaidFrom; employeeName?: string; receipt?: { data: string; type: string } | null }, ip?: string | null) {
  const acc = await db.account.findUnique({ where: { id: input.accountId } });
  if (!acc || acc.type !== "EXPENSE" && acc.type !== "ASSET") throw badRequest("Pick an expense category");
  if (input.vat > r2(input.amount * 0.05) + 0.01) throw badRequest(`VAT can't be more than 5% of the amount (AED ${r2(input.amount * 0.05).toFixed(2)})`);
  if (input.paidFrom === "EMPLOYEE" && !input.employeeName?.trim()) throw badRequest("Who paid it? We'll track what's owed back to them");
  const receiptPath = input.receipt ? await saveReceipt(input.receipt.data, input.receipt.type) : null;
  const total = r2(input.amount + input.vat);
  const row = await db.$transaction(async (tx) => {
    const n = await nextNumber(tx, "expense", 1001);
    const e = await tx.expense.create({ data: { number: `EXP-${n}`, date: new Date(`${input.date}T12:00:00+04:00`), accountId: acc.id, description: input.description, payee: input.payee, amount: input.amount, vat: input.vat, total, paidFrom: input.paidFrom, employeeName: input.employeeName, receiptPath, receiptType: input.receipt?.type ?? null, byId: u.id } });
    await post(tx, {
      key: `exp:${e.id}`, date: e.date, memo: `${e.number} · ${input.description}${input.payee ? ` · ${input.payee}` : ""}`, source: "expense", sourceId: e.id, by: u.id, manual: true,
      lines: [{ account: acc.id, debit: input.amount, partner: input.payee }, { account: "vat_in", debit: input.vat, label: "Input VAT" }, { account: fromAccount(input.paidFrom), credit: total, partner: input.employeeName, party: input.paidFrom === "EMPLOYEE" ? await employeeByName(tx, input.employeeName) : undefined }],
    });
    return e;
  });
  await audit(u.id, "create", "Expense", row.id, { total }, ip);
  return row;
}

export async function reimburseExpense(u: AuthUser, id: string, method: MoneyMethod, ip?: string | null) {
  await db.$transaction(async (tx) => {
    const e = await tx.expense.findUnique({ where: { id } });
    if (!e) throw notFound("Expense");
    if (e.paidFrom !== "EMPLOYEE") throw conflict("This wasn't paid by an employee");
    if (e.reimbursedAt) throw conflict("Already paid back");
    if (e.voidedAt) throw conflict("This expense was cancelled");
    await post(tx, { key: `exp-reimb:${e.id}`, date: new Date(), memo: `${e.number} paid back to ${e.employeeName}`, source: "expense", sourceId: e.id, by: u.id, lines: [{ account: "emp_payable", debit: num(e.total), partner: e.employeeName ?? undefined, party: await employeeByName(tx, e.employeeName) }, { account: moneyAccount(method), credit: num(e.total) }] });
    await tx.expense.update({ where: { id }, data: { reimbursedAt: new Date() } });
  });
  await audit(u.id, "reimburse", "Expense", id, {}, ip);
}

export async function voidExpense(u: AuthUser, id: string, ip?: string | null) {
  await db.$transaction(async (tx) => {
    const e = await tx.expense.findUnique({ where: { id } });
    if (!e) throw notFound("Expense");
    if (e.voidedAt) throw conflict("Already cancelled");
    if (e.reimbursedAt) throw conflict("Already paid back to the employee — record a correction in Accounting instead");
    await reverse(tx, `exp:${e.id}`, `exp-void:${e.id}`, `${e.number} cancelled`, u.id);
    await tx.expense.update({ where: { id }, data: { voidedAt: new Date() } });
  });
  await audit(u.id, "void", "Expense", id, {}, ip);
}
