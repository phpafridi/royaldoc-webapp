/**
 * Double-entry books (UAE, AED, 5 % VAT).
 *
 * Every money or stock event becomes one balanced journal entry. Automatic entries carry a
 * `sourceKey` (e.g. "inv:<id>") so they are posted exactly once, whether they are created in the
 * same transaction as the document (business modules) or picked up later by `syncLedger()`
 * (patient app billing: visit/lab invoices, card/cash/insurance payments, claims, refunds).
 */
import type { AccountType, PartyType } from "@/generated/prisma/enums.ts";
import { CHART } from "./chart";
import { db, type Tx } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { nextNumber } from "../codes";
import { audit } from "../audit";
import type { AuthUser } from "../auth";

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const num = (v: unknown) => Number(v ?? 0);

let chartReady: Promise<void> | null = null;
/** Creates any missing default accounts (never renames or removes yours). */
export function ensureChart() {
  chartReady ??= (async () => {
    const have = await db.account.findMany({ select: { id: true, code: true, key: true } });
    const codes = new Set(have.map((a) => a.code));
    const keys = new Set(have.map((a) => a.key).filter(Boolean));
    for (const a of CHART) {
      // An existing account with the same code gets its system key (added in a later version).
      const same = have.find((h) => h.code === a.code);
      if (same && a.key && !same.key && !keys.has(a.key)) { await db.account.update({ where: { id: same.id }, data: { key: a.key } }).catch(() => undefined); continue; }
      if (codes.has(a.code) || (a.key && keys.has(a.key))) continue;
      await db.account.create({ data: a }).catch(() => undefined);
    }
  })().catch((e) => {
    chartReady = null;
    throw e;
  });
  return chartReady;
}

const keyCache = new Map<string, string>();
async function accountId(tx: Tx, keyOrId: string) {
  if (!keyOrId.includes("_") && keyOrId.length > 20) return keyOrId; // already an id (cuid)
  const hit = keyCache.get(keyOrId);
  if (hit) return hit;
  const a = await tx.account.findUnique({ where: { key: keyOrId } });
  if (!a) {
    await ensureChart();
    const again = await tx.account.findUnique({ where: { key: keyOrId } });
    if (!again) throw new Error(`System account "${keyOrId}" is missing`);
    keyCache.set(keyOrId, again.id);
    return again.id;
  }
  keyCache.set(keyOrId, a.id);
  return a.id;
}

/** Who a line is with: a supplier, customer (patients included), employee or insurer. Gives each of them a ledger. */
export type Party = { type: PartyType; id: string };
export type PostLine = { account: string; debit?: number; credit?: number; label?: string; partner?: string; party?: Party | null };
const partyOf = (l: { partyType: PartyType | null; partyId: string | null }): Party | undefined => (l.partyType && l.partyId ? { type: l.partyType, id: l.partyId } : undefined);

/** The customer record for an app user (patients become customers automatically). */
export async function appUserParty(tx: Tx | typeof db, userId: string): Promise<Party | undefined> {
  const c = await tx.customer.findFirst({ where: { userId }, select: { id: true } });
  if (c) return { type: "CUSTOMER", id: c.id };
  const u = await tx.user.findUnique({ where: { id: userId }, select: { name: true, phone: true, email: true, role: true } });
  if (!u || u.role !== "PATIENT") return undefined;
  const n = await tx.customer.create({ data: { kind: "PERSON", name: u.name, phone: u.phone, email: u.email, userId, notes: "Signed up in the app" } });
  return { type: "CUSTOMER", id: n.id };
}
export const insurerParty = (name?: string | null): Party | undefined => (name?.trim() ? { type: "INSURER", id: name.trim() } : undefined);
/** An employee found by name (only when exactly one matches). */
export async function employeeByName(tx: Tx | typeof db, name?: string | null): Promise<Party | undefined> {
  if (!name?.trim()) return undefined;
  const eq = { equals: name.trim(), mode: "insensitive" as const };
  let m = await tx.employee.findMany({ where: { name: eq }, select: { id: true }, take: 2 });
  // Also the name of their app / command-center account (e.g. "Nurse Maria L." for employee "Maria Lopez").
  if (!m.length) m = await tx.employee.findMany({ where: { user: { name: eq } }, select: { id: true }, take: 2 });
  return m.length === 1 ? { type: "EMPLOYEE", id: m[0].id } : undefined;
}

/** Lock date: nothing can be posted on or before it (closed VAT periods / audited years). */
export async function lockDate(tx: Tx | typeof db = db): Promise<Date | null> {
  const s = await tx.setting.findUnique({ where: { key: "accounting.lockDate" } });
  return s?.value ? new Date(`${s.value}T23:59:59.999+04:00`) : null;
}

/**
 * Posts one balanced entry. Automatic postings pass `key` and are skipped if already posted.
 * Lines with zero amounts are dropped; debit must equal credit to the fils.
 */
export async function post(
  tx: Tx,
  e: { key?: string; date: Date; memo: string; source: string; sourceId?: string; by?: string | null; lines: PostLine[]; manual?: boolean },
) {
  if (e.key) {
    const done = await tx.journalEntry.findUnique({ where: { sourceKey: e.key }, select: { id: true } });
    if (done) return null;
  }
  const lines = e.lines
    .map((l) => ({ ...l, debit: r2(l.debit ?? 0), credit: r2(l.credit ?? 0) }))
    .filter((l) => l.debit !== 0 || l.credit !== 0)
    .map((l) => (l.debit < 0 || l.credit < 0 ? { ...l, debit: Math.abs(l.credit), credit: Math.abs(l.debit) } : l));
  if (!lines.length) return null;
  const dr = r2(lines.reduce((s, l) => s + l.debit, 0));
  const cr = r2(lines.reduce((s, l) => s + l.credit, 0));
  if (dr !== cr) throw badRequest(`Entry doesn't balance: debits AED ${dr.toFixed(2)} vs credits AED ${cr.toFixed(2)}`);
  if (e.manual) {
    const lock = await lockDate(tx);
    if (lock && e.date <= lock) throw conflict(`The books are locked up to ${lock.toISOString().slice(0, 10)} — pick a later date or move the lock date in Accounting → Settings`);
  }
  const n = await nextNumber(tx, "journal", 1001);
  const resolved = await Promise.all(lines.map(async (l) => ({ accountId: await accountId(tx, l.account), debit: l.debit, credit: l.credit, label: l.label, partner: l.partner, partyType: l.party?.type ?? null, partyId: l.party?.id ?? null })));
  return tx.journalEntry.create({
    data: { number: `JE-${n}`, date: e.date, memo: e.memo, source: e.source, sourceId: e.sourceId, sourceKey: e.key, byId: e.by ?? null, lines: { create: resolved } },
  });
}

/** Undo an automatic entry by posting its mirror image (keeps the audit trail; nothing is deleted). */
export async function reverse(tx: Tx, originalKey: string, key: string, memo: string, by?: string | null, date = new Date()) {
  const orig = await tx.journalEntry.findUnique({ where: { sourceKey: originalKey }, include: { lines: true } });
  if (!orig) return null;
  return post(tx, {
    key,
    date,
    memo,
    source: orig.source ?? "reversal",
    sourceId: orig.sourceId ?? undefined,
    by,
    lines: orig.lines.map((l) => ({ account: l.accountId, debit: num(l.credit), credit: num(l.debit), label: l.label ?? undefined, partner: l.partner ?? undefined, party: partyOf(l) })),
  });
}

/** Money received / paid through: cash drawer or bank. */
export const moneyAccount = (method: string) => (method === "CASH" ? "cash" : "bank");

// ───────────── patient app billing → ledger (picked up after the fact) ─────────────

async function missing(table: string, prefix: string, where: string) {
  // ids of rows that have no journal entry with sourceKey = prefix || id
  return db.$queryRawUnsafe<{ id: string }[]>(
    `SELECT t."id" FROM "${table}" t WHERE ${where} AND NOT EXISTS (SELECT 1 FROM "JournalEntry" j WHERE j."sourceKey" = '${prefix}' || t."id") LIMIT 500`,
  );
}

let syncing: Promise<number> | null = null;
/** Posts anything from the patient app that isn't in the books yet. Safe to call any time. */
export function syncLedger(): Promise<number> {
  syncing ??= (async () => {
    await ensureChart();
    let count = 0;
    // Visit & lab invoices: Dr receivable / Cr revenue + VAT output
    for (const { id } of await missing("Invoice", "inv:", `t."status" <> 'VOID'`)) {
      const inv = await db.invoice.findUnique({ where: { id }, include: { patient: true } });
      if (!inv) continue;
      const party = await appUserParty(db, inv.billedToId);
      await db.$transaction((tx) =>
        post(tx, {
          key: `inv:${id}`, date: inv.issuedAt, memo: `${inv.number} · ${inv.kind === "LAB" ? "lab tests" : "home visit"} · ${inv.patient.name}`, source: "invoice", sourceId: id,
          lines: [
            { account: "ar", debit: num(inv.total), partner: inv.patient.name, party },
            { account: inv.kind === "LAB" ? "rev_lab" : "rev_visit", credit: num(inv.subtotal) },
            { account: "vat_out", credit: num(inv.vat), label: `VAT ${(num(inv.vatRate) * 100).toFixed(0)}%` },
          ],
        }),
      );
      count++;
    }
    // Invoices cancelled after they were booked: reverse them
    for (const { id } of await db.$queryRawUnsafe<{ id: string }[]>(
      `SELECT i."id" FROM "Invoice" i WHERE i."status" = 'VOID' AND EXISTS (SELECT 1 FROM "JournalEntry" j WHERE j."sourceKey" = 'inv:' || i."id") AND NOT EXISTS (SELECT 1 FROM "JournalEntry" j WHERE j."sourceKey" = 'inv-void:' || i."id") LIMIT 500`,
    )) {
      await db.$transaction((tx) => reverse(tx, `inv:${id}`, `inv-void:${id}`, "Invoice cancelled"));
      count++;
    }
    // Payments: Dr cash/bank / Cr receivable (insurer payments clear insurance receivable)
    for (const { id } of await missing("Payment", "pay:", `t."status" = 'SUCCEEDED'`)) {
      const p = await db.payment.findUnique({ where: { id }, include: { invoice: { include: { patient: true } } } });
      if (!p) continue;
      const ins = p.method === "INSURANCE";
      const party = ins ? insurerParty((await db.insuranceClaim.findFirst({ where: { invoiceId: p.invoiceId }, orderBy: { submittedAt: "desc" } }))?.insurer) : await appUserParty(db, p.invoice.billedToId);
      await db.$transaction((tx) =>
        post(tx, {
          key: `pay:${id}`, date: p.createdAt, memo: `${p.invoice.number} paid · ${p.method.replace("_", " ").toLowerCase()}`, source: "payment", sourceId: id,
          lines: [
            { account: moneyAccount(p.method), debit: num(p.amount), label: p.provider },
            { account: ins ? "ins_ar" : "ar", credit: num(p.amount), partner: ins ? party?.id : p.invoice.patient.name, party },
          ],
        }),
      );
      count++;
    }
    // Insurance approved: the approved part moves from the patient to the insurer
    for (const { id } of await missing("InsuranceClaim", "claim:", `t."status" IN ('APPROVED','PARTIAL','PAID') AND t."approvedAmount" > 0`)) {
      const c = await db.insuranceClaim.findUnique({ where: { id }, include: { invoice: { include: { patient: true } } } });
      if (!c) continue;
      const patientParty = await appUserParty(db, c.invoice.billedToId);
      await db.$transaction((tx) =>
        post(tx, {
          key: `claim:${id}`, date: c.decidedAt ?? c.submittedAt, memo: `${c.invoice.number} · ${c.insurer} approved`, source: "claim", sourceId: id,
          lines: [
            { account: "ins_ar", debit: num(c.approvedAmount), partner: c.insurer, party: insurerParty(c.insurer) },
            { account: "ar", credit: num(c.approvedAmount), partner: c.invoice.patient.name, party: patientParty },
          ],
        }),
      );
      count++;
    }
    // Refunds: Dr refunds (+ the VAT part) / Cr where the money came from
    for (const { id } of await missing("Refund", "ref:", `t."status" = 'COMPLETED'`)) {
      const r = await db.refund.findUnique({ where: { id }, include: { invoice: { include: { patient: true } } } });
      if (!r) continue;
      const total = num(r.invoice.total);
      const vatPart = total > 0 ? r2((num(r.amount) * num(r.invoice.vat)) / total) : 0;
      await db.$transaction((tx) =>
        post(tx, {
          key: `ref:${id}`, date: r.completedAt ?? r.createdAt, memo: `${r.invoice.number} refund · ${r.reason}`, source: "refund", sourceId: id,
          lines: [
            { account: "refunds", debit: r2(num(r.amount) - vatPart), partner: r.invoice.patient.name },
            { account: "vat_out", debit: vatPart },
            { account: moneyAccount(r.method ?? "CARD"), credit: num(r.amount) },
          ],
        }),
      );
      count++;
    }
    await linkParties();
    return count;
  })().finally(() => {
    syncing = null;
  });
  return syncing;
}

// ───────────── reports ─────────────

export type Balance = { id: string; code: string; name: string; type: AccountType; debit: number; credit: number; balance: number };

/** Sums per account between two dates (inclusive). balance = natural sign (assets/expenses debit-positive). */
export async function balances(from?: Date, to?: Date): Promise<Balance[]> {
  await syncLedger();
  const rows = await db.$queryRawUnsafe<{ accountId: string; debit: string; credit: string }[]>(
    `SELECT l."accountId", COALESCE(SUM(l."debit"),0) AS debit, COALESCE(SUM(l."credit"),0) AS credit
       FROM "JournalLine" l JOIN "JournalEntry" e ON e."id" = l."entryId"
      WHERE ($1::timestamptz IS NULL OR e."date" >= $1) AND ($2::timestamptz IS NULL OR e."date" <= $2)
      GROUP BY l."accountId"`,
    from ?? null,
    to ?? null,
  );
  const by = new Map(rows.map((r) => [r.accountId, r]));
  const accounts = await db.account.findMany({ orderBy: { code: "asc" } });
  return accounts.map((a) => {
    const r = by.get(a.id);
    const debit = r2(num(r?.debit));
    const credit = r2(num(r?.credit));
    const debitNature = a.type === "ASSET" || a.type === "EXPENSE";
    return { id: a.id, code: a.code, name: a.name, type: a.type, debit, credit, balance: r2(debitNature ? debit - credit : credit - debit) };
  });
}

export async function profitAndLoss(from: Date, to: Date) {
  const b = await balances(from, to);
  const income = b.filter((a) => a.type === "INCOME" && (a.debit || a.credit));
  const expense = b.filter((a) => a.type === "EXPENSE" && (a.debit || a.credit));
  const revenue = r2(income.reduce((s, a) => s + a.balance, 0));
  const cogs = r2(expense.filter((a) => a.code.startsWith("5")).reduce((s, a) => s + a.balance, 0));
  const opex = r2(expense.filter((a) => !a.code.startsWith("5")).reduce((s, a) => s + a.balance, 0));
  return { income, expense, revenue, cogs, grossProfit: r2(revenue - cogs), opex, netProfit: r2(revenue - cogs - opex) };
}

export async function balanceSheet(asOf: Date) {
  const b = await balances(undefined, asOf);
  const pick = (t: AccountType) => b.filter((a) => a.type === t && a.balance !== 0);
  const assets = pick("ASSET");
  const liabilities = pick("LIABILITY");
  const equity = pick("EQUITY");
  // Profit not yet closed to retained earnings
  const earnings = r2(b.filter((a) => a.type === "INCOME").reduce((s, a) => s + a.balance, 0) - b.filter((a) => a.type === "EXPENSE").reduce((s, a) => s + a.balance, 0));
  const totalAssets = r2(assets.reduce((s, a) => s + a.balance, 0));
  const totalLiabilities = r2(liabilities.reduce((s, a) => s + a.balance, 0));
  const totalEquity = r2(equity.reduce((s, a) => s + a.balance, 0) + earnings);
  return { assets, liabilities, equity, earnings, totalAssets, totalLiabilities, totalEquity, balanced: r2(totalAssets - totalLiabilities - totalEquity) === 0 };
}

/**
 * UAE VAT return (form VAT 201), from the documents of the period:
 * box 1 standard-rated supplies (Dubai), box 4 zero-rated supplies, box 9 standard-rated expenses.
 */
export async function vatReturn(from: Date, to: Date) {
  await syncLedger();
  const range = { gte: from, lte: to };
  const [patientInv, salesLines, refunds, poMoves, expenses] = await Promise.all([
    db.invoice.findMany({ where: { issuedAt: range, status: { not: "VOID" } }, select: { subtotal: true, vat: true } }),
    db.salesInvoiceLine.findMany({ where: { invoice: { issueDate: range, status: { in: ["OPEN", "PAID"] } } }, select: { net: true, vat: true } }),
    db.refund.findMany({ where: { status: "COMPLETED", completedAt: range }, include: { invoice: { select: { total: true, vat: true } } } }),
    db.journalLine.findMany({ where: { entry: { date: range, source: "receipt" }, account: { key: "vat_in" } }, select: { debit: true, credit: true, entry: { select: { lines: { select: { debit: true, account: { select: { key: true } } } } } } } }),
    db.expense.findMany({ where: { date: range, voidedAt: null }, select: { amount: true, vat: true } }),
  ]);
  let stdNet = 0, stdVat = 0, zeroNet = 0;
  for (const i of [...patientInv.map((x) => ({ net: num(x.subtotal), vat: num(x.vat) })), ...salesLines.map((x) => ({ net: num(x.net), vat: num(x.vat) }))]) {
    if (i.vat > 0) { stdNet += i.net; stdVat += i.vat; } else zeroNet += i.net;
  }
  // Refunds reduce output (credit notes)
  let adjNet = 0, adjVat = 0;
  for (const r of refunds) {
    const t = num(r.invoice.total);
    const v = t > 0 ? (num(r.amount) * num(r.invoice.vat)) / t : 0;
    if (v > 0) { adjVat += v; adjNet += num(r.amount) - v; } else zeroNet -= num(r.amount);
  }
  let expNet = 0, expVat = 0;
  for (const l of poMoves) {
    const vat = num(l.debit) - num(l.credit);
    if (vat <= 0) continue;
    expVat += vat;
    expNet += l.entry.lines.filter((x) => x.account.key === "inventory" || x.account.key === "other_exp").reduce((s, x) => s + num(x.debit), 0);
  }
  for (const e of expenses) if (num(e.vat) > 0) { expNet += num(e.amount); expVat += num(e.vat); }
  const box1 = { net: r2(stdNet - adjNet), vat: r2(stdVat - adjVat) };
  const box4 = { net: r2(zeroNet) };
  const box9 = { net: r2(expNet), vat: r2(expVat) };
  return { box1, box4, box8: { net: r2(box1.net + box4.net), vat: box1.vat }, box9, box10: { vat: box9.vat }, payable: r2(box1.vat - box9.vat) };
}

export async function ledger(accountId: string, from?: Date, to?: Date) {
  await syncLedger();
  const account = await db.account.findUnique({ where: { id: accountId } });
  if (!account) throw notFound("Account");
  const debitNature = account.type === "ASSET" || account.type === "EXPENSE";
  const opening = from ? (await balances(undefined, new Date(from.getTime() - 1))).find((a) => a.id === accountId)?.balance ?? 0 : 0;
  const lines = await db.journalLine.findMany({
    where: { accountId, entry: { date: { gte: from, lte: to } } },
    include: { entry: { select: { id: true, number: true, date: true, memo: true, source: true } } },
    orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }],
    take: 2000,
  });
  let run = opening;
  const rows = lines.map((l) => {
    run = r2(run + (debitNature ? num(l.debit) - num(l.credit) : num(l.credit) - num(l.debit)));
    return { ...l, debit: num(l.debit), credit: num(l.credit), running: run };
  });
  return { account, opening, rows, closing: run };
}

// ───────────── manual entries & accounts ─────────────

export async function manualEntry(u: AuthUser, input: { date: string; memo: string; lines: LineIn[] }, ip?: string | null) {
  if (input.lines.length < 2) throw badRequest("A journal entry needs at least two lines");
  const e = await db.$transaction((tx) =>
    post(tx, {
      date: new Date(`${input.date}T12:00:00+04:00`), memo: input.memo, source: "manual", by: u.id, manual: true,
      lines: input.lines.map((l) => ({ account: l.accountId, debit: l.debit, credit: l.credit, label: l.label, partner: l.partner, party: lineParty(l) })),
    }),
  );
  if (!e) throw badRequest("Enter amounts on the lines");
  await audit(u.id, "create", "JournalEntry", e.id, { memo: input.memo }, ip);
  return e;
}

/** Only manual entries can be reversed by hand; automatic ones follow their document. */
export async function reverseManual(u: AuthUser, entryId: string, ip?: string | null) {
  const e = await db.journalEntry.findUnique({ where: { id: entryId } });
  if (!e) throw notFound("Journal entry");
  if (!EDITABLE.includes(e.source ?? "")) throw conflict("This entry was made automatically — use “Correct” instead");
  if (await undoneBy(db, e.id)) throw conflict("Already reversed");
  const key = e.sourceKey ?? `manual:${e.id}`;
  await db.$transaction(async (tx) => {
    if (!e.sourceKey) await tx.journalEntry.update({ where: { id: e.id }, data: { sourceKey: key } });
    const rev = await reverse(tx, key, `manual-rev:${e.id}`, `Reversal of ${e.number} · ${e.memo}`, u.id);
    if (!rev) throw conflict("Already reversed");
  });
  await audit(u.id, "reverse", "JournalEntry", e.id, {}, ip);
}

// ───────────── editing & correcting entries ─────────────

type LineIn = { accountId: string; debit: number; credit: number; label?: string; partner?: string; partyType?: PartyType | null; partyId?: string | null };
const lineParty = (l: LineIn): Party | undefined => (l.partyType && l.partyId ? { type: l.partyType, id: l.partyId } : undefined);
const EDITABLE = ["manual", "correction"];

/** Has this entry been undone already (reversed by hand, or replaced by a correction)? */
async function undoneBy(tx: Tx | typeof db, id: string) {
  return tx.journalEntry.findFirst({ where: { sourceKey: { in: [`manual-rev:${id}`, `corr-rev:${id}`] } }, select: { number: true, source: true } });
}

function cleanLines(lines: LineIn[]) {
  const out = lines.map((l) => ({ ...l, debit: r2(l.debit || 0), credit: r2(l.credit || 0) })).filter((l) => l.debit || l.credit);
  if (out.length < 2) throw badRequest("A journal entry needs at least two lines with amounts");
  const dr = r2(out.reduce((s, l) => s + l.debit, 0)), cr = r2(out.reduce((s, l) => s + l.credit, 0));
  if (dr !== cr) throw badRequest(`Entry doesn't balance: debits AED ${dr.toFixed(2)} vs credits AED ${cr.toFixed(2)}`);
  return out;
}

async function assertOpen(tx: Tx | typeof db, date: Date, what: string) {
  const lock = await lockDate(tx);
  if (lock && date <= lock) throw conflict(`${what} is on or before the lock date (${lock.toISOString().slice(0, 10)}) — choose a later date, or move the lock date in Accounting → Lock date`);
}

/** One entry with its lines, what made it, and whether it can be edited or corrected. */
export async function entryDetail(id: string) {
  const e = await db.journalEntry.findUnique({ where: { id }, include: { lines: { include: { account: true } }, by: { select: { name: true } } } });
  if (!e) throw notFound("Journal entry");
  const undone = await db.journalEntry.findFirst({ where: { sourceKey: { in: [`manual-rev:${id}`, `corr-rev:${id}`] } }, select: { id: true, number: true } });
  const replacement = await db.journalEntry.findFirst({ where: { source: "correction", sourceId: id }, select: { id: true, number: true } });
  const correctionOf = e.source === "correction" && e.sourceId ? await db.journalEntry.findUnique({ where: { id: e.sourceId }, select: { id: true, number: true } }) : null;
  const isReversal = !!e.sourceKey && /(-rev|-void|-reopen)/.test(e.sourceKey.split(":")[0]);
  return { entry: e, undone, replacement, correctionOf, canEdit: EDITABLE.includes(e.source ?? "") && !undone && !isReversal, canCorrect: !EDITABLE.includes(e.source ?? "") && !undone && !isReversal };
}

/** Change a manual entry (or a correction) in place. The old version is kept in the audit log. */
export async function updateEntry(u: AuthUser, id: string, input: { date: string; memo: string; lines: LineIn[] }, ip?: string | null) {
  const lines = cleanLines(input.lines);
  const date = new Date(`${input.date}T12:00:00+04:00`);
  const before = await db.$transaction(async (tx) => {
    const e = await tx.journalEntry.findUnique({ where: { id }, include: { lines: { include: { account: { select: { code: true } } } } } });
    if (!e) throw notFound("Journal entry");
    if (!EDITABLE.includes(e.source ?? "")) throw conflict("This entry was made automatically — use “Correct” instead, so the original stays on record");
    if (e.sourceKey && /-rev:/.test(e.sourceKey)) throw conflict("This is a reversal — reverse or correct the original entry instead");
    const undone = await undoneBy(tx, id);
    if (undone) throw conflict(`This entry was already reversed by ${undone.number}`);
    await assertOpen(tx, e.date, "The entry's current date");
    await assertOpen(tx, date, "The new date");
    await tx.journalLine.deleteMany({ where: { entryId: id } });
    await tx.journalEntry.update({ where: { id }, data: { date, memo: input.memo, lines: { create: lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit, label: l.label, partner: l.partner, partyType: lineParty(l)?.type ?? null, partyId: lineParty(l)?.id ?? null })) } } });
    return { date: e.date.toISOString().slice(0, 10), memo: e.memo, lines: e.lines.map((l) => `${l.account.code} Dr ${Number(l.debit)} Cr ${Number(l.credit)}`) };
  });
  await audit(u.id, "edit", "JournalEntry", id, { before, after: { date: input.date, memo: input.memo } }, ip);
  return entryDetail(id);
}

/**
 * Correct an automatic entry (invoice, payment, payroll, stock…): its mirror image cancels it and
 * the corrected version is posted, both on the correction date. Nothing is deleted.
 */
export async function correctEntry(u: AuthUser, id: string, input: { date: string; memo: string; lines: LineIn[] }, ip?: string | null) {
  const lines = cleanLines(input.lines);
  const date = new Date(`${input.date}T12:00:00+04:00`);
  const result = await db.$transaction(async (tx) => {
    const e = await tx.journalEntry.findUnique({ where: { id }, include: { lines: true } });
    if (!e) throw notFound("Journal entry");
    if (EDITABLE.includes(e.source ?? "")) throw conflict("Manual entries can be edited directly — use “Edit”");
    const undone = await undoneBy(tx, id);
    if (undone) throw conflict(`Already corrected or reversed by ${undone.number} — correct that entry instead`);
    await assertOpen(tx, date, "The correction date");
    const rev = await post(tx, {
      key: `corr-rev:${id}`, date, memo: `Cancels ${e.number} (corrected) · ${e.memo}`, source: "correction-reversal", sourceId: id, by: u.id,
      lines: e.lines.map((l) => ({ account: l.accountId, debit: num(l.credit), credit: num(l.debit), label: l.label ?? undefined, partner: l.partner ?? undefined, party: partyOf(l) })),
    });
    const fixed = await post(tx, {
      date, memo: input.memo || `Correction of ${e.number}`, source: "correction", sourceId: id, by: u.id,
      lines: lines.map((l) => ({ account: l.accountId, debit: l.debit, credit: l.credit, label: l.label, partner: l.partner, party: lineParty(l) })),
    });
    return { reversal: rev?.number, entry: fixed! };
  });
  await audit(u.id, "correct", "JournalEntry", id, { reversal: result.reversal, replacement: result.entry.number }, ip);
  return result.entry;
}

export async function saveAccount(u: AuthUser, input: { id?: string; code: string; name: string; type: AccountType; description?: string; active?: boolean }, ip?: string | null) {
  const clash = await db.account.findUnique({ where: { code: input.code } });
  if (clash && clash.id !== input.id) throw conflict(`Account code ${input.code} is already used by "${clash.name}"`);
  if (input.id) {
    const a = await db.account.findUnique({ where: { id: input.id } });
    if (!a) throw notFound("Account");
    if (a.key && input.type !== a.type) throw conflict("This is a system account — its type can't change");
    if (a.key && input.active === false) throw conflict("System accounts can't be archived");
    const row = await db.account.update({ where: { id: a.id }, data: { code: input.code, name: input.name, type: input.type, description: input.description, active: input.active ?? a.active } });
    await audit(u.id, "update", "Account", a.id, { code: input.code }, ip);
    return row;
  }
  const row = await db.account.create({ data: { code: input.code, name: input.name, type: input.type, description: input.description } });
  await audit(u.id, "create", "Account", row.id, { code: input.code }, ip);
  return row;
}

export async function setLockDate(u: AuthUser, date: string | null, ip?: string | null) {
  await db.setting.upsert({ where: { key: "accounting.lockDate" }, create: { key: "accounting.lockDate", value: date ?? "", updatedById: u.id }, update: { value: date ?? "", updatedById: u.id } });
  await audit(u.id, "lock_date", "Accounting", null, { date }, ip);
}

/** Headline numbers for the accounting dashboard. */
export async function overview() {
  const b = await balances();
  const by = (code: string) => b.find((a) => a.code === code)?.balance ?? 0;
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 4 * 3600000);
  const pl = await profitAndLoss(monthStart, now);
  return {
    cash: by("1000"),
    bank: by("1010"),
    receivable: r2(by("1100") + by("1110")),
    insurance: by("1110"),
    inventory: by("1200"),
    payable: by("2000"),
    vatDue: r2(by("2100") - by("1300")),
    owedEmployees: by("2200"),
    month: { revenue: pl.revenue, netProfit: pl.netProfit },
  };
}

// ───────────── linking older entries to their supplier / customer / employee / insurer ─────────────

let linkedOnce: Promise<void> | null = null;
/**
 * Entries posted before party ledgers existed only carried a name. This finds who each receivable /
 * payable line belongs to from the document that made it (invoice, purchase order, payment, payroll…),
 * and for hand-made entries by an exact, unique name match. Runs once per start; safe to repeat.
 */
export function linkParties(): Promise<void> {
  linkedOnce ??= doLink().catch((e) => { linkedOnce = null; console.error("linkParties", e); });
  return linkedOnce;
}

async function byName(name: string | null | undefined): Promise<Party | undefined> {
  const n = name?.trim();
  if (!n) return undefined;
  const eq = { equals: n, mode: "insensitive" as const };
  const v = await db.vendor.findMany({ where: { name: eq }, select: { id: true }, take: 2 });
  const c = await db.customer.findMany({ where: { name: eq }, select: { id: true }, take: 2 });
  const e = await db.employee.findMany({ where: { OR: [{ name: eq }, { user: { name: eq } }] }, select: { id: true }, take: 2 });
  const hits = [...v.map((x) => ({ type: "VENDOR" as const, id: x.id })), ...c.map((x) => ({ type: "CUSTOMER" as const, id: x.id })), ...e.map((x) => ({ type: "EMPLOYEE" as const, id: x.id }))];
  return hits.length === 1 ? hits[0] : undefined;
}

async function doLink() {
  const open = await db.journalLine.findMany({
    where: { partyType: null, account: { type: { in: ["ASSET", "LIABILITY"] }, OR: [{ key: null }, { key: { notIn: ["cash", "bank", "inventory", "vat_in", "vat_out"] } }] } },
    include: { entry: true, account: { select: { key: true } } },
    orderBy: { entry: { date: "asc" } },
  });
  if (!open.length) return;
  const set = (id: string, p?: Party) => (p ? db.journalLine.update({ where: { id }, data: { partyType: p.type, partyId: p.id } }) : null);
  const entries = new Map<string, typeof open>();
  for (const l of open) entries.set(l.entryId, [...(entries.get(l.entryId) ?? []), l]);
  const later: string[] = [];
  for (const [entryId, lines] of entries) {
    const e = lines[0].entry;
    const sid = e.sourceId ?? "";
    try {
      switch (e.source) {
        case "invoice": {
          const inv = await db.invoice.findUnique({ where: { id: sid } });
          if (inv) { const p = await appUserParty(db, inv.billedToId); for (const l of lines) if (l.account.key === "ar") await set(l.id, p); }
          break;
        }
        case "payment": {
          const pay = await db.payment.findUnique({ where: { id: sid }, include: { invoice: true } });
          if (!pay) break;
          for (const l of lines) {
            if (l.account.key === "ar") await set(l.id, await appUserParty(db, pay.invoice.billedToId));
            if (l.account.key === "ins_ar") await set(l.id, insurerParty((await db.insuranceClaim.findFirst({ where: { invoiceId: pay.invoiceId }, orderBy: { submittedAt: "desc" } }))?.insurer));
          }
          break;
        }
        case "claim": {
          const c = await db.insuranceClaim.findUnique({ where: { id: sid }, include: { invoice: true } });
          if (!c) break;
          for (const l of lines) {
            if (l.account.key === "ins_ar") await set(l.id, insurerParty(c.insurer));
            if (l.account.key === "ar") await set(l.id, await appUserParty(db, c.invoice.billedToId));
          }
          break;
        }
        case "receipt": {
          const po = await db.purchaseOrder.findUnique({ where: { id: sid } });
          if (po) for (const l of lines) if (l.account.key === "ap") await set(l.id, { type: "VENDOR", id: po.vendorId });
          break;
        }
        case "vendor_payment": {
          const vp = await db.vendorPayment.findUnique({ where: { id: sid }, include: { po: true } });
          if (vp) for (const l of lines) if (l.account.key === "ap") await set(l.id, { type: "VENDOR", id: vp.po.vendorId });
          break;
        }
        case "sales": {
          const si = await db.salesInvoice.findUnique({ where: { id: sid } });
          if (si) for (const l of lines) if (l.account.key === "ar") await set(l.id, { type: "CUSTOMER", id: si.customerId });
          break;
        }
        case "customer_payment": {
          const cp = await db.customerPayment.findUnique({ where: { id: sid }, include: { invoice: true } });
          if (cp) for (const l of lines) if (l.account.key === "ar") await set(l.id, { type: "CUSTOMER", id: cp.invoice.customerId });
          break;
        }
        case "expense": {
          const ex = await db.expense.findUnique({ where: { id: sid } });
          for (const l of lines) if (l.account.key === "emp_payable") await set(l.id, await employeeByName(db, l.partner ?? ex?.employeeName));
          break;
        }
        case "payroll": {
          const slips = await db.payslip.findMany({ where: { runId: sid }, include: { employee: { select: { id: true, name: true } } } });
          for (const l of lines) {
            const k = l.account.key;
            if (k !== "salaries_payable" && k !== "emp_advance") continue;
            const per = slips.map((p) => ({ p, amt: r2(k === "salaries_payable" ? num(p.net) : num(p.otherDeduction)) })).filter((x) => x.amt > 0);
            const amount = r2(num(l.debit) + num(l.credit));
            if (!per.length || Math.abs(r2(per.reduce((s, x) => s + x.amt, 0)) - amount) > 0.01) continue; // payslips changed since: leave as one line
            const side = num(l.debit) > 0 ? "debit" : "credit";
            await db.$transaction([
              db.journalLine.delete({ where: { id: l.id } }),
              db.journalLine.createMany({ data: per.map((x) => ({ entryId, accountId: l.accountId, debit: side === "debit" ? x.amt : 0, credit: side === "credit" ? x.amt : 0, label: l.label, partner: x.p.employee.name, partyType: "EMPLOYEE" as const, partyId: x.p.employee.id })) }),
            ]);
          }
          break;
        }
        case "correction-reversal":
          later.push(entryId);
          break;
        default:
          for (const l of lines) await set(l.id, await byName(l.partner));
      }
    } catch (err) {
      console.error("linkParties", e.number, err);
    }
  }
  // A correction's reversal mirrors the original entry line for line.
  for (const entryId of later) {
    const e = await db.journalEntry.findUnique({ where: { id: entryId }, include: { lines: true } });
    const orig = e?.sourceId ? await db.journalEntry.findUnique({ where: { id: e.sourceId }, include: { lines: true } }) : null;
    if (!e || !orig) continue;
    const used = new Set<string>();
    for (const l of e.lines.filter((x) => !x.partyType)) {
      const o = orig.lines.find((x) => !used.has(x.id) && x.partyType && x.accountId === l.accountId && num(x.debit) === num(l.credit) && num(x.credit) === num(l.debit));
      if (o) { used.add(o.id); await set(l.id, partyOf(o)); }
    }
  }
}
