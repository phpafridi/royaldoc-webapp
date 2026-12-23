/**
 * Ledgers for everyone the business deals with.
 *
 * Account ledger  — every line on one account (cash, bank, VAT, revenue…) with a running balance.
 * Party ledger    — a statement for one supplier, customer (patients included), employee or insurer:
 *                   every receivable / payable line tagged with them, opening and closing balance,
 *                   the documents still open, and how old the amount owed is.
 *
 * Balances are shown the way people talk about them:
 *   customers & insurers → "owes us"   (debits − credits on receivable accounts)
 *   suppliers & employees → "we owe"   (credits − debits on payable accounts; an advance reduces it)
 */
import { Prisma } from "@/generated/prisma/client.ts";
import type { PartyType } from "@/generated/prisma/enums.ts";
import { db } from "../db";
import { notFound } from "../errors";
import { balances, num, r2, syncLedger } from "./accounting";

export const PARTY: Record<PartyType, { one: string; many: string; owes: string; up: string; down: string; slug: string; left: string; totalUp: string; totalDown: string }> = {
  VENDOR: { one: "Supplier", many: "Suppliers", owes: "We owe", up: "Bills (goods received)", down: "Paid", slug: "vendor", left: "Left to pay them", totalUp: "Total billed by them", totalDown: "Total paid to them" },
  CUSTOMER: { one: "Customer", many: "Customers & patients", owes: "Owes us", up: "Invoiced", down: "Received", slug: "customer", left: "Left to collect", totalUp: "Total invoiced", totalDown: "Total received from them" },
  EMPLOYEE: { one: "Employee", many: "Employees", owes: "We owe", up: "Salary & claims owed", down: "Paid / recovered", slug: "employee", left: "Still owed to them", totalUp: "Total salary & claims earned", totalDown: "Total paid to them" },
  INSURER: { one: "Insurer", many: "Insurers", owes: "Owes us", up: "Claims approved", down: "Received", slug: "insurer", left: "Left to collect", totalUp: "Total claims approved", totalDown: "Total received from them" },
};
export const partyFromSlug = (s: string): PartyType | null => (Object.entries(PARTY).find(([, v]) => v.slug === s)?.[0] as PartyType) ?? null;
const owedToUs = (t: PartyType) => t === "CUSTOMER" || t === "INSURER";
const BS = Prisma.sql`a."type" IN ('ASSET','LIABILITY')`;

export type PartyRow = { id: string; name: string; sub: string; opening: number; up: number; down: number; balance: number; last: Date | null; active: boolean };

/** One row per supplier / customer / employee / insurer with period totals and what's owed at `to`. */
export async function partySummaries(type: PartyType, opt: { from: Date; to: Date; q?: string; withBalance?: boolean; limit?: number }) {
  await syncLedger();
  const sums = await db.$queryRaw<{ id: string; dr_before: number; cr_before: number; dr: number; cr: number; last: Date | null }[]>`
    SELECT l."partyId" AS id,
      COALESCE(SUM(CASE WHEN e."date" < ${opt.from} THEN l."debit" END), 0)::float8 AS dr_before,
      COALESCE(SUM(CASE WHEN e."date" < ${opt.from} THEN l."credit" END), 0)::float8 AS cr_before,
      COALESCE(SUM(CASE WHEN e."date" >= ${opt.from} AND e."date" <= ${opt.to} THEN l."debit" END), 0)::float8 AS dr,
      COALESCE(SUM(CASE WHEN e."date" >= ${opt.from} AND e."date" <= ${opt.to} THEN l."credit" END), 0)::float8 AS cr,
      MAX(CASE WHEN e."date" <= ${opt.to} THEN e."date" END) AS last
    FROM "JournalLine" l JOIN "JournalEntry" e ON e."id" = l."entryId" JOIN "Account" a ON a."id" = l."accountId"
    WHERE l."partyType" = ${type}::"PartyType" AND ${BS}
    GROUP BY l."partyId"`;
  const byId = new Map(sums.map((s) => [s.id, s]));
  const q = opt.q?.trim();
  const like = q ? { contains: q, mode: "insensitive" as const } : undefined;
  let people: { id: string; name: string; sub: string; active: boolean }[] = [];
  if (type === "VENDOR") {
    people = (await db.vendor.findMany({ where: like ? { OR: [{ name: like }, { contactName: like }, { phone: like }, { email: like }, { trn: like }] } : {}, orderBy: { name: "asc" } }))
      .map((v) => ({ id: v.id, name: v.name, sub: [v.contactName, v.phone, `${v.paymentTerms} days`].filter(Boolean).join(" · "), active: v.active }));
  } else if (type === "CUSTOMER") {
    // Every customer with money movements, plus matches for a search. (App sign-ups with nothing billed stay out of the way.)
    const ids = [...byId.keys()];
    people = (await db.customer.findMany({ where: like ? { OR: [{ name: like }, { contactName: like }, { phone: like }, { email: like }, { trn: like }] } : { id: { in: ids } }, orderBy: { name: "asc" }, take: 2000 }))
      .map((c) => ({ id: c.id, name: c.name, sub: [c.kind === "PERSON" ? (c.userId ? "patient (app)" : "person") : "company", c.phone].filter(Boolean).join(" · "), active: c.active }));
  } else if (type === "EMPLOYEE") {
    people = (await db.employee.findMany({ where: like ? { OR: [{ name: like }, { code: like }, { designation: like }] } : {}, orderBy: { name: "asc" } }))
      .map((e) => ({ id: e.id, name: e.name, sub: [e.code, e.designation].filter(Boolean).join(" · "), active: e.active }));
  } else {
    const names = new Set<string>([...byId.keys(), ...(await db.insuranceClaim.findMany({ distinct: ["insurer"], select: { insurer: true } })).map((c) => c.insurer.trim())]);
    people = [...names].filter((n) => !q || n.toLowerCase().includes(q.toLowerCase())).sort().map((n) => ({ id: n, name: n, sub: "insurance company", active: true }));
  }
  const sign = owedToUs(type) ? 1 : -1;
  let rows: PartyRow[] = people.map((p) => {
    const s = byId.get(p.id);
    const opening = r2(sign * ((s?.dr_before ?? 0) - (s?.cr_before ?? 0)));
    const up = r2(owedToUs(type) ? s?.dr ?? 0 : s?.cr ?? 0);
    const down = r2(owedToUs(type) ? s?.cr ?? 0 : s?.dr ?? 0);
    return { ...p, opening, up, down, balance: r2(opening + up - down), last: s?.last ?? null };
  });
  if (opt.withBalance) rows = rows.filter((r) => Math.abs(r.balance) >= 0.005);
  rows.sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || (b.last?.getTime() ?? 0) - (a.last?.getTime() ?? 0) || a.name.localeCompare(b.name));
  const total = rows.reduce((t, r) => ({ opening: t.opening + r.opening, up: t.up + r.up, down: t.down + r.down, balance: t.balance + r.balance }), { opening: 0, up: 0, down: 0, balance: 0 });
  return { rows: rows.slice(0, opt.limit ?? 500), count: rows.length, total: { opening: r2(total.opening), up: r2(total.up), down: r2(total.down), balance: r2(total.balance) } };
}

/** Every account with opening, period debits / credits and closing balance. */
export async function accountSummaries(opt: { from: Date; to: Date; q?: string; type?: string }) {
  const before = await balances(undefined, new Date(opt.from.getTime() - 1));
  const period = await balances(opt.from, opt.to);
  const accounts = await db.account.findMany({ orderBy: { code: "asc" } });
  const q = opt.q?.trim().toLowerCase();
  return accounts
    .filter((a) => (!q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)) && (!opt.type || a.type === opt.type))
    .map((a) => {
      const o = before.find((b) => b.id === a.id)?.balance ?? 0;
      const p = period.find((b) => b.id === a.id);
      return { id: a.id, code: a.code, name: a.name, type: a.type, active: a.active, system: !!a.key, opening: r2(o), debit: r2(p?.debit ?? 0), credit: r2(p?.credit ?? 0), closing: r2(o + (p?.balance ?? 0)) };
    });
}

/** Where a journal entry came from, as a link to the document. */
async function docLinks(lines: { entry: { source: string | null; sourceId: string | null } }[]) {
  const ids = (src: string[]) => [...new Set(lines.filter((l) => src.includes(l.entry.source ?? "") && l.entry.sourceId).map((l) => l.entry.sourceId!))];
  const out = new Map<string, { label: string; href: string }>();
  for (const po of await db.purchaseOrder.findMany({ where: { id: { in: ids(["receipt"]) } }, select: { id: true, number: true, billNo: true } })) out.set(po.id, { label: po.billNo ? `${po.number} · bill ${po.billNo}` : po.number, href: `/admin/purchase/${po.id}` });
  for (const vp of await db.vendorPayment.findMany({ where: { id: { in: ids(["vendor_payment"]) } }, include: { po: { select: { id: true, number: true } } } })) out.set(vp.id, { label: `${vp.po.number}${vp.reference ? ` · ${vp.reference}` : ""}`, href: `/admin/purchase/${vp.po.id}` });
  for (const si of await db.salesInvoice.findMany({ where: { id: { in: ids(["sales"]) } }, select: { id: true, number: true } })) out.set(si.id, { label: si.number, href: `/admin/sales-invoices/${si.id}` });
  for (const cp of await db.customerPayment.findMany({ where: { id: { in: ids(["customer_payment"]) } }, include: { invoice: { select: { id: true, number: true } } } })) out.set(cp.id, { label: cp.invoice.number, href: `/admin/sales-invoices/${cp.invoice.id}` });
  for (const inv of await db.invoice.findMany({ where: { id: { in: ids(["invoice"]) } }, select: { id: true, number: true } })) out.set(inv.id, { label: inv.number, href: `/admin/invoices?q=${inv.number}` });
  for (const p of await db.payment.findMany({ where: { id: { in: ids(["payment"]) } }, include: { invoice: { select: { number: true } } } })) out.set(p.id, { label: p.invoice.number, href: `/admin/invoices?q=${p.invoice.number}` });
  for (const c of await db.insuranceClaim.findMany({ where: { id: { in: ids(["claim"]) } }, include: { invoice: { select: { number: true } } } })) out.set(c.id, { label: `claim · ${c.invoice.number}`, href: `/admin/finance` });
  for (const e of await db.expense.findMany({ where: { id: { in: ids(["expense"]) } }, select: { id: true, number: true } })) out.set(e.id, { label: e.number, href: `/admin/expenses` });
  for (const r of await db.payrollRun.findMany({ where: { id: { in: ids(["payroll"]) } }, select: { id: true, month: true } })) out.set(r.id, { label: `Payroll ${r.month}`, href: `/admin/payroll/${r.id}` });
  return out;
}

export type StatementRow = { id: string; entryId: string; number: string; date: Date; memo: string; source: string | null; account: string; label: string | null; doc: { label: string; href: string } | null; up: number; down: number; running: number };

/** Who the party is, in a few words. */
export async function partyInfo(type: PartyType, id: string) {
  if (type === "VENDOR") {
    const v = await db.vendor.findUnique({ where: { id } });
    if (!v) throw notFound("Supplier");
    return { name: v.name, lines: [v.contactName, v.phone, v.email, v.trn && `TRN ${v.trn}`, `Pays in ${v.paymentTerms} days`].filter(Boolean) as string[], href: "/admin/vendors", terms: v.paymentTerms };
  }
  if (type === "CUSTOMER") {
    const c = await db.customer.findUnique({ where: { id } });
    if (!c) throw notFound("Customer");
    return { name: c.name, lines: [c.kind === "COMPANY" ? c.contactName : c.userId ? "Patient · app account" : "Person", c.phone, c.email, c.trn && `TRN ${c.trn}`].filter(Boolean) as string[], href: `/admin/customers?q=${encodeURIComponent(c.name)}`, terms: 0 };
  }
  if (type === "EMPLOYEE") {
    const e = await db.employee.findUnique({ where: { id } });
    if (!e) throw notFound("Employee");
    return { name: e.name, lines: [e.code, e.designation, e.department].filter(Boolean) as string[], href: `/admin/hr/${e.id}`, terms: 0 };
  }
  return { name: id, lines: ["Insurance company"], href: "/admin/finance", terms: 30 };
}

/** A statement: opening balance, every line in the period with a running balance, closing balance. */
export async function partyStatement(type: PartyType, id: string, from: Date | undefined, to: Date) {
  await syncLedger();
  const sign = owedToUs(type) ? 1 : -1;
  const where = { partyType: type, partyId: id, account: { type: { in: ["ASSET" as const, "LIABILITY" as const] } } };
  const before = from ? await db.journalLine.aggregate({ where: { ...where, entry: { date: { lt: from } } }, _sum: { debit: true, credit: true } }) : null;
  const opening = r2(sign * (num(before?._sum.debit) - num(before?._sum.credit)));
  const lines = await db.journalLine.findMany({
    where: { ...where, entry: { date: { gte: from, lte: to } } },
    include: { entry: { select: { id: true, number: true, date: true, memo: true, source: true, sourceId: true } }, account: { select: { code: true, name: true } } },
    orderBy: [{ entry: { date: "asc" } }, { entry: { number: "asc" } }],
    take: 5000,
  });
  const docs = await docLinks(lines);
  let run = opening;
  const rows: StatementRow[] = lines.map((l) => {
    const dr = num(l.debit), cr = num(l.credit);
    const up = owedToUs(type) ? dr : cr, down = owedToUs(type) ? cr : dr;
    run = r2(run + up - down);
    return { id: l.id, entryId: l.entry.id, number: l.entry.number, date: l.entry.date, memo: l.entry.memo, source: l.entry.source, account: `${l.account.code} · ${l.account.name}`, label: l.label, doc: l.entry.sourceId ? docs.get(l.entry.sourceId) ?? null : null, up, down, running: run };
  });
  return { opening, rows, up: r2(rows.reduce((s, r) => s + r.up, 0)), down: r2(rows.reduce((s, r) => s + r.down, 0)), closing: run };
}

export type OpenDoc = { label: string; href: string; date: Date; due: Date; amount: number; open: number; note?: string };
const DAY = 86400000;

/** Documents not yet settled (bills, invoices, claims, payslips, staff expenses) with their due dates. */
export async function openDocuments(type: PartyType, id: string): Promise<OpenDoc[]> {
  const out: OpenDoc[] = [];
  if (type === "VENDOR") {
    const v = await db.vendor.findUnique({ where: { id } });
    const pos = await db.purchaseOrder.findMany({ where: { vendorId: id, status: { not: "CANCELLED" } }, orderBy: { orderDate: "asc" } });
    for (const po of pos) {
      const open = r2(num(po.billed) - num(po.paid));
      if (open < 0.005) continue;
      const first = await db.journalEntry.findFirst({ where: { source: "receipt", sourceId: po.id }, orderBy: { date: "asc" }, select: { date: true } });
      const date = first?.date ?? po.orderDate;
      out.push({ label: po.billNo ? `${po.number} · bill ${po.billNo}` : po.number, href: `/admin/purchase/${po.id}`, date, due: new Date(date.getTime() + (v?.paymentTerms ?? 30) * DAY), amount: num(po.billed), open });
    }
  } else if (type === "CUSTOMER") {
    for (const si of await db.salesInvoice.findMany({ where: { customerId: id, status: "OPEN" }, orderBy: { issueDate: "asc" } })) {
      const open = r2(num(si.total) - num(si.paid));
      if (open >= 0.005) out.push({ label: si.number, href: `/admin/sales-invoices/${si.id}`, date: si.issueDate, due: si.dueDate, amount: num(si.total), open });
    }
    const c = await db.customer.findUnique({ where: { id }, select: { userId: true } });
    if (c?.userId) {
      const invs = await db.invoice.findMany({ where: { billedToId: c.userId, status: "ISSUED" }, include: { payments: { where: { status: "SUCCEEDED" } } }, orderBy: { issuedAt: "asc" } });
      for (const inv of invs) {
        const claims = await db.insuranceClaim.findMany({ where: { invoiceId: inv.id, status: { in: ["APPROVED", "PARTIAL", "PAID"] } } });
        const open = r2(num(inv.total) - inv.payments.filter((p) => p.method !== "INSURANCE").reduce((s, p) => s + num(p.amount), 0) - claims.reduce((s, x) => s + num(x.approvedAmount), 0));
        if (open >= 0.005) out.push({ label: inv.number, href: `/admin/invoices?q=${inv.number}`, date: inv.issuedAt, due: inv.issuedAt, amount: num(inv.total), open, note: inv.dueMethod === "INSURANCE" ? "waiting for the insurer's decision" : inv.dueMethod === "CASH" ? "cash at the visit" : undefined });
      }
    }
  } else if (type === "INSURER") {
    const claims = await db.insuranceClaim.findMany({ where: { insurer: { equals: id, mode: "insensitive" }, status: { in: ["APPROVED", "PARTIAL"] } }, include: { invoice: { include: { payments: { where: { status: "SUCCEEDED", method: "INSURANCE" } } } } }, orderBy: { submittedAt: "asc" } });
    for (const c of claims) {
      const open = r2(num(c.approvedAmount) - c.invoice.payments.reduce((s, p) => s + num(p.amount), 0));
      const date = c.decidedAt ?? c.submittedAt;
      if (open >= 0.005) out.push({ label: `Claim · ${c.invoice.number}`, href: "/admin/finance", date, due: new Date(date.getTime() + 30 * DAY), amount: num(c.approvedAmount), open });
    }
  } else {
    const e = await db.employee.findUnique({ where: { id }, select: { name: true, user: { select: { name: true } } } });
    if (e) {
      const names = [e.name, ...(e.user?.name ? [e.user.name] : [])];
      for (const x of await db.expense.findMany({ where: { paidFrom: "EMPLOYEE", reimbursedAt: null, voidedAt: null, OR: names.map((n) => ({ employeeName: { equals: n, mode: "insensitive" as const } })) }, orderBy: { date: "asc" } }))
        out.push({ label: `${x.number} · ${x.description}`, href: "/admin/expenses", date: x.date, due: x.date, amount: num(x.total), open: num(x.total), note: "paid from their own pocket" });
    }
    for (const p of await db.payslip.findMany({ where: { employeeId: id, run: { status: "APPROVED" } }, include: { run: true } })) {
      const end = new Date(`${p.run.month}-01T00:00:00+04:00`);
      end.setMonth(end.getMonth() + 1);
      out.push({ label: `Salary ${p.run.month}`, href: `/admin/payroll/${p.runId}`, date: new Date(end.getTime() - DAY), due: new Date(end.getTime() + 9 * DAY), amount: num(p.net), open: num(p.net) });
    }
  }
  return out;
}

/** How old the open amounts are, by days past the due date. */
export function aging(docs: OpenDoc[], now = new Date()) {
  const b = { current: 0, d30: 0, d60: 0, d90: 0, older: 0 };
  for (const d of docs) {
    const late = Math.floor((now.getTime() - d.due.getTime()) / DAY);
    if (late <= 0) b.current += d.open;
    else if (late <= 30) b.d30 += d.open;
    else if (late <= 60) b.d60 += d.open;
    else if (late <= 90) b.d90 += d.open;
    else b.older += d.open;
  }
  return { current: r2(b.current), d30: r2(b.d30), d60: r2(b.d60), d90: r2(b.d90), older: r2(b.older), overdue: r2(b.d30 + b.d60 + b.d90 + b.older) };
}

/** Parties for the picker on manual journal entries. */
export async function partyOptions() {
  const [v, c, e, i] = await Promise.all([
    db.vendor.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    db.customer.findMany({ where: { active: true }, select: { id: true, name: true, phone: true }, orderBy: { name: "asc" }, take: 3000 }),
    db.employee.findMany({ select: { id: true, name: true, code: true }, orderBy: { name: "asc" } }),
    db.insuranceClaim.findMany({ distinct: ["insurer"], select: { insurer: true } }),
  ]);
  return [
    ...v.map((x) => ({ type: "VENDOR" as const, id: x.id, name: x.name, sub: "Supplier" })),
    ...c.map((x) => ({ type: "CUSTOMER" as const, id: x.id, name: x.name, sub: `Customer${x.phone ? ` · ${x.phone}` : ""}` })),
    ...e.map((x) => ({ type: "EMPLOYEE" as const, id: x.id, name: x.name, sub: `Employee · ${x.code}` })),
    ...i.map((x) => ({ type: "INSURER" as const, id: x.insurer.trim(), name: x.insurer.trim(), sub: "Insurer" })),
  ];
}

export type LedgerHit = { kind: "ACCOUNT" | PartyType; id: string; name: string; sub: string; href: string; balance: number; owes: string };

/** Search box on Accounting: any supplier, customer, employee, insurer or account, with what's owed now. */
export async function searchLedgers(qRaw: string): Promise<LedgerHit[]> {
  const q = qRaw.trim();
  if (!q) return [];
  await syncLedger();
  const like = { contains: q, mode: "insensitive" as const };
  const digits = q.replace(/\D/g, "");
  const phone = digits.length >= 4 ? [{ phone: { contains: digits.slice(-9) } }] : [];
  const [v, c, e, ins, accs] = await Promise.all([
    db.vendor.findMany({ where: { OR: [{ name: like }, { contactName: like }, { trn: like }, ...phone] }, take: 6, orderBy: { name: "asc" } }),
    db.customer.findMany({ where: { OR: [{ name: like }, { contactName: like }, { email: like }, ...phone] }, take: 6, orderBy: { name: "asc" } }),
    db.employee.findMany({ where: { OR: [{ name: like }, { code: like }, { designation: like }, { user: { name: like } }] }, take: 6, orderBy: { name: "asc" } }),
    db.insuranceClaim.findMany({ where: { insurer: like }, distinct: ["insurer"], select: { insurer: true }, take: 4 }),
    db.account.findMany({ where: { OR: [{ name: like }, { code: { startsWith: q } }] }, take: 6, orderBy: { code: "asc" } }),
  ]);
  const hits: Omit<LedgerHit, "balance" | "owes">[] = [
    ...e.map((x) => ({ kind: "EMPLOYEE" as const, id: x.id, name: x.name, sub: ["Employee", x.code, x.designation].filter(Boolean).join(" · ") })),
    ...v.map((x) => ({ kind: "VENDOR" as const, id: x.id, name: x.name, sub: ["Supplier", x.contactName, x.phone].filter(Boolean).join(" · ") })),
    ...c.map((x) => ({ kind: "CUSTOMER" as const, id: x.id, name: x.name, sub: [x.userId ? "Patient" : "Customer", x.phone].filter(Boolean).join(" · ") })),
    ...ins.map((x) => ({ kind: "INSURER" as const, id: x.insurer.trim(), name: x.insurer.trim(), sub: "Insurer" })),
    ...accs.map((a) => ({ kind: "ACCOUNT" as const, id: a.id, name: `${a.code} · ${a.name}`, sub: `Account · ${a.type.toLowerCase()}` })),
  ].map((h) => ({ ...h, href: h.kind === "ACCOUNT" ? `/admin/accounting/ledger/${h.id}?from=all` : `/admin/accounting/party/${PARTY[h.kind].slug}/${encodeURIComponent(h.id)}` }));
  const partyIds = hits.filter((h) => h.kind !== "ACCOUNT").map((h) => h.id);
  const sums = partyIds.length ? await db.$queryRaw<{ t: PartyType; id: string; bal: number }[]>`
    SELECT l."partyType" AS t, l."partyId" AS id, COALESCE(SUM(l."debit" - l."credit"), 0)::float8 AS bal
    FROM "JournalLine" l JOIN "Account" a ON a."id" = l."accountId"
    WHERE ${BS} AND l."partyId" IN (${Prisma.join(partyIds)}) GROUP BY 1, 2` : [];
  const accBal = accs.length ? await balances(undefined, new Date(Date.now() + 86400000)) : [];
  return hits.map((h) => {
    if (h.kind === "ACCOUNT") return { ...h, balance: r2(accBal.find((b) => b.id === h.id)?.balance ?? 0), owes: "Balance" };
    const raw = sums.find((s) => s.t === h.kind && s.id === h.id)?.bal ?? 0;
    return { ...h, balance: r2(owedToUs(h.kind) ? raw : -raw), owes: owedToUs(h.kind) ? "Owes us" : "We owe" };
  });
}

export type SalaryRow = { id: string; runId: string; month: string; status: string; paidAt: Date | null; pay: number; overtime: number; bonus: number; absence: number; advance: number; other: number; gross: number; net: number; note: string | null; present: number; workDays: number };

/** One employee's salary for a year, month by month, from the payroll. */
export async function salaryHistory(employeeId: string, year: number) {
  const slips = await db.payslip.findMany({ where: { employeeId, run: { month: { startsWith: `${year}-` } } }, include: { run: true }, orderBy: { run: { month: "asc" } } });
  const rows: SalaryRow[] = slips.map((p) => ({
    id: p.id, runId: p.runId, month: p.run.month, status: p.run.status, paidAt: p.run.paidAt,
    pay: r2(num(p.basic) + num(p.housing) + num(p.transport) + num(p.otherAllowance)),
    overtime: num(p.overtimePay), bonus: num(p.bonus), absence: r2(num(p.absenceDeduction) + num(p.lateDeduction)), advance: num(p.advanceDeduction), other: num(p.otherDeduction),
    gross: num(p.gross), net: num(p.net), note: p.note, present: p.presentDays, workDays: p.workDays,
  }));
  const sum = (k: keyof SalaryRow) => r2(rows.reduce((s, r) => s + (r[k] as number), 0));
  const paidRows = rows.filter((r) => r.status === "PAID");
  const years = (await db.payslip.findMany({ where: { employeeId }, select: { run: { select: { month: true } } } })).map((p) => Number(p.run.month.slice(0, 4)));
  return {
    rows,
    total: { pay: sum("pay"), overtime: sum("overtime"), bonus: sum("bonus"), absence: sum("absence"), advance: sum("advance"), other: sum("other"), gross: sum("gross"), net: sum("net") },
    paid: r2(paidRows.reduce((s, r) => s + r.net, 0)),
    unpaid: r2(rows.filter((r) => r.status === "APPROVED").reduce((s, r) => s + r.net, 0)),
    years: [...new Set([...years, new Date().getFullYear()])].sort((a, b) => b - a),
  };
}
