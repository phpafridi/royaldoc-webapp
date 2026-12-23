/**
 * Sales: customers (people, hotels, companies), CRM leads, quotations and customer invoices.
 * Lead → quotation → accepted → customer invoice → payments. Invoices post to the books when
 * issued (receivable / revenue / VAT) and goods on them leave the store at cost.
 */
import { emit, room } from "../realtime";
import { notify } from "../notify";
import type { LeadStage, MoneyMethod } from "@/generated/prisma/enums.ts";
import { db, type Tx } from "../db";
import { badRequest, conflict, notFound } from "../errors";
import { nextNumber } from "../codes";
import { audit } from "../audit";
import type { AuthUser } from "../auth";
import { moneyAccount, num, post, r2, reverse } from "./accounting";
import { sellFromStore, unsell } from "./stock";

export type LineIn = { productId?: string | null; serviceSlug?: string | null; description: string; qty: number; unitPrice: number; discountPct?: number; vatRate: number };

/** Net, VAT and totals; VAT is rounded per line as it appears on the document. */
export function priceLines(lines: LineIn[]) {
  const out = lines.map((l, i) => {
    const net = r2(l.qty * l.unitPrice * (1 - (l.discountPct ?? 0) / 100));
    return { productId: l.productId || null, serviceSlug: l.serviceSlug || null, description: l.description.trim(), qty: l.qty, unitPrice: l.unitPrice, discountPct: l.discountPct ?? 0, vatRate: l.vatRate, net, vat: r2(net * l.vatRate), sort: i };
  });
  const subtotal = r2(out.reduce((s, l) => s + l.net, 0));
  const vat = r2(out.reduce((s, l) => s + l.vat, 0));
  return { lines: out, subtotal, vat, total: r2(subtotal + vat) };
}

const day = (d: string) => new Date(`${d}T12:00:00+04:00`);

// ───────────── customers ─────────────

/** Every app sign-up is also a customer (a person), linked to the app account. Safe to call again. */
export async function customerForAppUser(userId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { id: true, name: true, phone: true, email: true, role: true } });
  if (!u || u.role !== "PATIENT") return null;
  const linked = await db.customer.findFirst({ where: { userId: u.id } });
  if (linked) return db.customer.update({ where: { id: linked.id }, data: { name: u.name, phone: u.phone, email: u.email } });
  return db.customer.create({ data: { kind: "PERSON", name: u.name, phone: u.phone, email: u.email, userId: u.id, notes: "Signed up in the app" } });
}

export async function saveCustomer(u: AuthUser, input: { id?: string; kind: "PERSON" | "COMPANY"; name: string; contactName?: string; phone?: string; email?: string; trn?: string; address?: string; notes?: string; userId?: string | null; active?: boolean }, ip?: string | null) {
  if (input.trn && !/^\d{15}$/.test(input.trn.replace(/\s/g, ""))) throw badRequest("TRN must be the 15-digit UAE tax registration number");
  // Companies must have unique names; two people (e.g. app sign-ups) may share one.
  const dup = input.kind === "COMPANY" ? await db.customer.findFirst({ where: { kind: "COMPANY", name: { equals: input.name.trim(), mode: "insensitive" }, NOT: input.id ? { id: input.id } : undefined } }) : null;
  if (dup) throw conflict(`A customer called “${dup.name}” already exists${dup.active ? "" : " (archived)"} — edit that one instead`);
  const data = { ...input, name: input.name.trim(), trn: input.trn?.replace(/\s/g, "") || null, id: undefined };
  const row = input.id ? await db.customer.update({ where: { id: input.id }, data }) : await db.customer.create({ data });
  await audit(u.id, input.id ? "update" : "create", "Customer", row.id, { name: row.name }, ip);
  return row;
}

// ───────────── CRM ─────────────

export const STAGES: LeadStage[] = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST"];

export async function saveLead(u: AuthUser, input: { id?: string; title: string; name: string; company?: string; phone?: string; email?: string; source: string; interest?: string; value?: number | null; ownerId?: string | null; nextAction?: string; nextActionAt?: string | null; notes?: string }, ip?: string | null) {
  const data = { ...input, id: undefined, nextActionAt: input.nextActionAt ? new Date(input.nextActionAt) : null, value: input.value ?? null, ownerId: input.ownerId || null };
  const row = input.id
    ? await db.lead.update({ where: { id: input.id }, data })
    : await db.lead.create({ data: { ...data, ownerId: data.ownerId ?? u.id, activities: { create: { kind: "stage", body: `Lead created · ${input.source}`, byId: u.id } } } });
  await audit(u.id, input.id ? "update" : "create", "Lead", row.id, { title: row.title }, ip);
  return row;
}

export async function moveLead(u: AuthUser, id: string, stage: LeadStage, lostReason?: string, ip?: string | null) {
  const lead = await db.lead.findUnique({ where: { id } });
  if (!lead) throw notFound("Lead");
  if (stage === "LOST" && !lostReason?.trim()) throw badRequest("Say why the lead was lost — it helps the team learn");
  const row = await db.lead.update({
    where: { id },
    data: { stage, lostReason: stage === "LOST" ? lostReason : null, closedAt: stage === "WON" || stage === "LOST" ? new Date() : null, activities: { create: { kind: "stage", body: `${lead.stage.toLowerCase()} → ${stage.toLowerCase()}${stage === "LOST" ? ` · ${lostReason}` : ""}`, byId: u.id } } },
  });
  await audit(u.id, "stage", "Lead", id, { from: lead.stage, to: stage }, ip);
  // Won or Lost → the lead leaves the board and is kept in Customers (tagged Won / Lost from the lead).
  if ((stage === "WON" || stage === "LOST") && !["WON", "LOST"].includes(lead.stage)) {
    const c = await customerFromLead(u, id, ip);
    await db.leadActivity.create({ data: { leadId: id, kind: "stage", body: `Added to customers · ${c.name} · ${stage === "WON" ? "Won" : "Lost"}`, byId: u.id } });
    return { ...row, customerId: c.id, customer: { id: c.id, name: c.name } };
  }
  return row;
}

export async function logActivity(u: AuthUser, leadId: string, input: { kind: string; body: string; outcome?: string; nextActionAt?: string | null; nextAction?: string }, ip?: string | null) {
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw notFound("Lead");
  const nextAt = input.nextActionAt ? new Date(input.nextActionAt) : null;
  const a = await db.$transaction(async (tx) => {
    const row = await tx.leadActivity.create({ data: { leadId, kind: input.kind, body: input.body, outcome: input.outcome ?? null, nextAt, byId: u.id } });
    const data: Record<string, unknown> = {};
    // Setting a follow-up date replaces the lead's next step; logging without one clears a step that's now done.
    if (nextAt) Object.assign(data, { nextActionAt: nextAt, nextAction: input.nextAction?.trim() || (input.kind === "call" ? "Call back" : "Follow up") });
    else if (input.nextActionAt === null) Object.assign(data, { nextActionAt: null, nextAction: null });
    if (lead.stage === "NEW" && ["call", "whatsapp", "email", "meeting"].includes(input.kind) && input.outcome !== "no_answer" && input.outcome !== "busy") data.stage = "CONTACTED";
    if (Object.keys(data).length) await tx.lead.update({ where: { id: leadId }, data });
    return row;
  });
  await audit(u.id, "activity", "Lead", leadId, { kind: input.kind, outcome: input.outcome }, ip);
  return a;
}

const digits = (p?: string | null) => (p ?? "").replace(/\D/g, "").replace(/^00/, "").replace(/^0(?=5)/, "971");
/** Same phone? Compares the full number (last 9 digits after normalising 05… / +9715… / 009715…). */
const samePhone = (a?: string | null, b?: string | null) => {
  const x = digits(a).slice(-9), y = digits(b).slice(-9);
  return x.length >= 8 && x === y;
};
/** Rows whose phone is the same number, whatever the spacing or prefix (narrowed by the last 4 digits first). */
export async function byPhone<T extends { phone: string | null }>(phone: string | null | undefined, find: (last4: string) => Promise<T[]>): Promise<T[]> {
  const d = digits(phone);
  if (d.length < 8) return [];
  return (await find(d.slice(-4))).filter((r) => samePhone(r.phone, phone));
}

/**
 * A lead from the public form or a Meta lead ad. The same phone within 30 days adds to the open lead instead of
 * making a duplicate. Staff are told live.
 */
export async function leadFromForm(input: {
  name: string; phone: string; email?: string | null; interest?: string | null; area?: string | null; message?: string | null; bestTime?: string | null;
  source: string; campaign?: string | null; adName?: string | null; formName?: string | null; metaLeadId?: string | null; answers?: Record<string, string> | null;
}) {
  if (input.metaLeadId) {
    const seen = await db.lead.findUnique({ where: { metaLeadId: input.metaLeadId } });
    if (seen) return { lead: seen, duplicate: true };
  }
  const [recent] = await byPhone(input.phone, (l4) => db.lead.findMany({ where: { phone: { contains: l4 }, stage: { notIn: ["WON", "LOST"] }, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } }, orderBy: { createdAt: "desc" }, take: 50 }));
  const summary = [input.interest && `Interested in: ${input.interest}`, input.area && `Area: ${input.area}`, input.bestTime && `Best time to call: ${input.bestTime}`, input.message && `Message: ${input.message}`, input.campaign && `Campaign: ${input.campaign}`, input.adName && `Ad: ${input.adName}`, input.formName && `Form: ${input.formName}`]
    .filter(Boolean).join("\n");
  if (recent) {
    await db.leadActivity.create({ data: { leadId: recent.id, kind: "form", body: `Filled the form again (${input.source})${summary ? "\n" + summary : ""}` } });
    const lead = await db.lead.update({ where: { id: recent.id }, data: { nextActionAt: recent.nextActionAt ?? new Date(), nextAction: recent.nextAction ?? "Call back — new enquiry", ...(input.metaLeadId && !recent.metaLeadId ? { metaLeadId: input.metaLeadId } : {}) } });
    emit(room.ops, "lead:new", { id: lead.id, name: lead.name, again: true });
    return { lead, duplicate: true };
  }
  const lead = await db.lead.create({
    data: {
      title: `${input.interest || "Home healthcare"} enquiry`,
      name: input.name.trim(), phone: input.phone.trim(), email: input.email || null, source: input.source, interest: input.interest || null,
      campaign: input.campaign || null, adName: input.adName || null, formName: input.formName || null, metaLeadId: input.metaLeadId || null,
      answers: input.answers ?? undefined, notes: input.message || null,
      nextActionAt: new Date(), nextAction: "Call the new lead",
      activities: { create: { kind: "form", body: `New enquiry · ${input.source}${summary ? "\n" + summary : ""}` } },
    },
  });
  emit(room.ops, "lead:new", { id: lead.id, name: lead.name });
  const admins = await db.user.findMany({ where: { role: "ADMIN", active: true }, select: { id: true } });
  await notify(admins.map((a) => a.id), { type: "lead", title: `New lead · ${lead.name}`, body: `${input.source}${input.interest ? " · " + input.interest : ""} · ${lead.phone}`, data: { leadId: lead.id } }).catch(() => undefined);
  return { lead, duplicate: false };
}

/** Make (or reuse) the customer record for a lead, so a quotation can be sent. */
export async function customerFromLead(u: AuthUser, leadId: string, ip?: string | null) {
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw notFound("Lead");
  if (lead.customerId) return db.customer.findUniqueOrThrow({ where: { id: lead.customerId } });
  // Same company / person already a customer (e.g. a second enquiry or an app sign-up): link to it instead of a duplicate
  const [samePerson] = lead.company ? [] : await byPhone(lead.phone, (l4) => db.customer.findMany({ where: { phone: { contains: l4 }, kind: "PERSON" }, orderBy: { createdAt: "asc" }, take: 50 }));
  const existing =
    samePerson ??
    (await db.customer.findFirst({ where: { name: { equals: (lead.company || lead.name).trim(), mode: "insensitive" }, kind: lead.company ? "COMPANY" : "PERSON" } }));
  if (existing) {
    await db.lead.update({ where: { id: leadId }, data: { customerId: existing.id } });
    return existing;
  }
  const [appUser] = lead.company ? [] : await byPhone(lead.phone, (l4) => db.user.findMany({ where: { role: "PATIENT", phone: { contains: l4 } }, select: { id: true, phone: true }, take: 50 }));
  const c = await db.customer.create({ data: { kind: lead.company ? "COMPANY" : "PERSON", name: lead.company || lead.name, contactName: lead.company ? lead.name : null, phone: lead.phone, email: lead.email, userId: appUser?.id ?? null, notes: `From CRM lead · ${lead.source}` } });
  await db.lead.update({ where: { id: leadId }, data: { customerId: c.id } });
  await audit(u.id, "create", "Customer", c.id, { fromLead: leadId }, ip);
  return c;
}

// ───────────── quotations ─────────────

export async function saveQuote(u: AuthUser, input: { id?: string; customerId: string; leadId?: string | null; validUntil: string; notes?: string; terms?: string; lines: LineIn[] }, ip?: string | null) {
  if (!input.lines.length) throw badRequest("Add at least one line");
  const p = priceLines(input.lines);
  const row = await db.$transaction(async (tx) => {
    if (input.id) {
      const q = await tx.quotation.findUnique({ where: { id: input.id } });
      if (!q) throw notFound("Quotation");
      if (q.status !== "DRAFT" && q.status !== "SENT") throw conflict(`This quotation is ${q.status.toLowerCase()} — it can't be changed`);
      await tx.quoteLine.deleteMany({ where: { quotationId: q.id } });
      return tx.quotation.update({ where: { id: q.id }, data: { customerId: input.customerId, leadId: input.leadId || null, validUntil: day(input.validUntil), notes: input.notes, terms: input.terms, subtotal: p.subtotal, vat: p.vat, total: p.total, lines: { create: p.lines } } });
    }
    const n = await nextNumber(tx, "quotation", 1001);
    const q = await tx.quotation.create({ data: { number: `QT-${n}`, customerId: input.customerId, leadId: input.leadId || null, validUntil: day(input.validUntil), notes: input.notes, terms: input.terms, subtotal: p.subtotal, vat: p.vat, total: p.total, createdById: u.id, lines: { create: p.lines } } });
    if (input.leadId) {
      const lead = await tx.lead.findUnique({ where: { id: input.leadId } });
      if (lead && ["NEW", "CONTACTED", "QUALIFIED"].includes(lead.stage)) await tx.lead.update({ where: { id: lead.id }, data: { stage: "QUOTED", value: p.total, customerId: input.customerId } });
      if (lead) await tx.leadActivity.create({ data: { leadId: lead.id, kind: "stage", body: `Quotation ${q.number} · AED ${p.total.toFixed(2)}`, byId: u.id } });
    }
    return q;
  });
  await audit(u.id, input.id ? "update" : "create", "Quotation", row.id, { total: p.total }, ip);
  return row;
}

export async function setQuoteStatus(u: AuthUser, id: string, status: "SENT" | "ACCEPTED" | "DECLINED" | "CANCELLED", ip?: string | null) {
  const q = await db.quotation.findUnique({ where: { id } });
  if (!q) throw notFound("Quotation");
  const allowed: Record<string, string[]> = { SENT: ["DRAFT", "SENT"], ACCEPTED: ["DRAFT", "SENT"], DECLINED: ["DRAFT", "SENT"], CANCELLED: ["DRAFT", "SENT", "ACCEPTED"] };
  if (!allowed[status].includes(q.status)) throw conflict(`A ${q.status.toLowerCase()} quotation can't be marked ${status.toLowerCase()}`);
  const row = await db.$transaction(async (tx) => {
    const r = await tx.quotation.update({ where: { id }, data: { status, sentAt: status === "SENT" ? new Date() : q.sentAt, decidedAt: ["ACCEPTED", "DECLINED"].includes(status) ? new Date() : q.decidedAt } });
    if (q.leadId && (status === "ACCEPTED" || status === "DECLINED")) {
      await tx.lead.update({ where: { id: q.leadId }, data: { stage: status === "ACCEPTED" ? "WON" : "LOST", closedAt: new Date(), lostReason: status === "DECLINED" ? `Quotation ${q.number} declined` : null } });
      await tx.leadActivity.create({ data: { leadId: q.leadId, kind: "stage", body: `${q.number} ${status.toLowerCase()}`, byId: u.id } });
    }
    return r;
  });
  await audit(u.id, status.toLowerCase(), "Quotation", id, {}, ip);
  return row;
}

/** Accepted (or sent) quotation → draft customer invoice with the same lines. */
export async function invoiceFromQuote(u: AuthUser, id: string, ip?: string | null) {
  const q = await db.quotation.findUnique({ where: { id }, include: { lines: { orderBy: { sort: "asc" } }, invoice: true } });
  if (!q) throw notFound("Quotation");
  if (q.invoice) throw conflict(`Already invoiced as ${q.invoice.number}`);
  if (!["SENT", "ACCEPTED", "DRAFT"].includes(q.status)) throw conflict(`A ${q.status.toLowerCase()} quotation can't be invoiced`);
  const inv = await db.$transaction(async (tx) => {
    const n = await nextNumber(tx, "sales_invoice", 1001);
    const cust = await tx.customer.findUniqueOrThrow({ where: { id: q.customerId } });
    void cust;
    const row = await tx.salesInvoice.create({
      data: {
        number: `SI-${n}`, customerId: q.customerId, quotationId: q.id, dueDate: new Date(Date.now() + 30 * 86400000), notes: q.notes, subtotal: q.subtotal, vat: q.vat, total: q.total, createdById: u.id,
        lines: { create: q.lines.map((l) => ({ productId: l.productId, serviceSlug: l.serviceSlug, description: l.description, qty: l.qty, unitPrice: l.unitPrice, discountPct: l.discountPct, vatRate: l.vatRate, net: l.net, vat: l.vat, sort: l.sort })) },
      },
    });
    await tx.quotation.update({ where: { id: q.id }, data: { status: "INVOICED", decidedAt: q.decidedAt ?? new Date() } });
    if (q.leadId) await tx.lead.update({ where: { id: q.leadId }, data: { stage: "WON", closedAt: new Date() } });
    return row;
  });
  await audit(u.id, "invoice", "Quotation", id, { invoice: inv.number }, ip);
  return inv;
}

// ───────────── customer invoices ─────────────

export async function saveSalesInvoice(u: AuthUser, input: { id?: string; customerId: string; issueDate: string; dueDate: string; notes?: string; lines: LineIn[] }, ip?: string | null) {
  if (!input.lines.length) throw badRequest("Add at least one line");
  if (input.dueDate < input.issueDate) throw badRequest("The due date can't be before the invoice date");
  const p = priceLines(input.lines);
  const row = await db.$transaction(async (tx) => {
    if (input.id) {
      const inv = await tx.salesInvoice.findUnique({ where: { id: input.id } });
      if (!inv) throw notFound("Invoice");
      if (inv.status !== "DRAFT") throw conflict("Only draft invoices can be edited — cancel it and issue a new one");
      await tx.salesInvoiceLine.deleteMany({ where: { invoiceId: inv.id } });
      return tx.salesInvoice.update({ where: { id: inv.id }, data: { customerId: input.customerId, issueDate: day(input.issueDate), dueDate: day(input.dueDate), notes: input.notes, subtotal: p.subtotal, vat: p.vat, total: p.total, lines: { create: p.lines } } });
    }
    const n = await nextNumber(tx, "sales_invoice", 1001);
    return tx.salesInvoice.create({ data: { number: `SI-${n}`, customerId: input.customerId, issueDate: day(input.issueDate), dueDate: day(input.dueDate), notes: input.notes, subtotal: p.subtotal, vat: p.vat, total: p.total, createdById: u.id, lines: { create: p.lines } } });
  });
  await audit(u.id, input.id ? "update" : "create", "SalesInvoice", row.id, { total: p.total }, ip);
  return row;
}

const revenueFor = (l: { productId: string | null; serviceSlug: string | null }) => (l.productId ? "rev_goods" : l.serviceSlug ? "rev_visit" : "rev_contract");

/** Draft → issued: numbers are final, goods leave the store, the invoice goes into the books. */
export async function issueSalesInvoice(u: AuthUser, id: string, ip?: string | null) {
  const row = await db.$transaction(async (tx) => {
    const inv = await tx.salesInvoice.findUnique({ where: { id }, include: { lines: true, customer: true } });
    if (!inv) throw notFound("Invoice");
    if (inv.status !== "DRAFT") throw conflict("Already issued");
    let cost = 0;
    for (const l of inv.lines) {
      if (!l.productId) continue;
      const q = num(l.qty);
      if (!Number.isInteger(q)) throw badRequest(`"${l.description}": stock items are sold in whole units`);
      cost += await sellFromStore(tx, { productId: l.productId, qty: q, salesInvoiceId: inv.id, byId: u.id });
    }
    const byRev = new Map<string, number>();
    for (const l of inv.lines) byRev.set(revenueFor(l), r2((byRev.get(revenueFor(l)) ?? 0) + num(l.net)));
    await post(tx, {
      key: `si:${inv.id}`, date: inv.issueDate, memo: `${inv.number} · ${inv.customer.name}`, source: "sales", sourceId: inv.id, by: u.id,
      lines: [
        { account: "ar", debit: num(inv.total), partner: inv.customer.name, party: { type: "CUSTOMER", id: inv.customerId } },
        ...[...byRev].map(([account, credit]) => ({ account, credit })),
        { account: "vat_out", credit: num(inv.vat), label: "VAT" },
      ],
    });
    if (cost > 0) await post(tx, { key: `si-cost:${inv.id}`, date: inv.issueDate, memo: `${inv.number} · cost of goods sold`, source: "sales", sourceId: inv.id, by: u.id, lines: [{ account: "cogs", debit: cost }, { account: "inventory", credit: cost }] });
    return tx.salesInvoice.update({ where: { id }, data: { status: "OPEN", postedAt: new Date() } });
  });
  await audit(u.id, "issue", "SalesInvoice", id, {}, ip);
  return row;
}

export async function recordCustomerPayment(u: AuthUser, id: string, input: { amount: number; method: MoneyMethod; date: string; reference?: string }, ip?: string | null) {
  const row = await db.$transaction(async (tx) => {
    const inv = await tx.salesInvoice.findUnique({ where: { id }, include: { customer: true } });
    if (!inv) throw notFound("Invoice");
    if (inv.status !== "OPEN") throw conflict(inv.status === "DRAFT" ? "Issue the invoice first" : `This invoice is ${inv.status.toLowerCase()}`);
    const due = r2(num(inv.total) - num(inv.paid));
    if (input.amount <= 0 || input.amount > due + 0.001) throw badRequest(`Enter up to AED ${due.toFixed(2)} (what's left to pay)`);
    const pay = await tx.customerPayment.create({ data: { invoiceId: id, method: input.method, amount: input.amount, date: day(input.date), reference: input.reference, byId: u.id } });
    await post(tx, { key: `cp:${pay.id}`, date: pay.date, memo: `${inv.number} payment · ${input.method.replace("_", " ").toLowerCase()}${input.reference ? ` · ${input.reference}` : ""}`, source: "customer_payment", sourceId: pay.id, by: u.id, lines: [{ account: moneyAccount(input.method), debit: input.amount }, { account: "ar", credit: input.amount, partner: inv.customer.name, party: { type: "CUSTOMER", id: inv.customerId } }] });
    const paid = r2(num(inv.paid) + input.amount);
    return tx.salesInvoice.update({ where: { id }, data: { paid, status: paid >= num(inv.total) - 0.001 ? "PAID" : "OPEN" } });
  });
  await audit(u.id, "payment", "SalesInvoice", id, { amount: input.amount, method: input.method }, ip);
  return row;
}

/** Cancel: drafts just close; issued invoices are reversed in the books and goods return to the store. */
export async function voidSalesInvoice(u: AuthUser, id: string, reason: string, ip?: string | null) {
  const row = await db.$transaction(async (tx: Tx) => {
    const inv = await tx.salesInvoice.findUnique({ where: { id } });
    if (!inv) throw notFound("Invoice");
    if (inv.status === "VOID") throw conflict("Already cancelled");
    if (num(inv.paid) > 0) throw conflict("Payments were recorded on this invoice — refund the customer and record a credit, or contact your accountant");
    if (inv.status === "OPEN") {
      await reverse(tx, `si:${id}`, `si-void:${id}`, `${inv.number} cancelled · ${reason}`, u.id);
      const back = await unsell(tx, id, u.id);
      if (back > 0) await reverse(tx, `si-cost:${id}`, `si-cost-void:${id}`, `${inv.number} cancelled · goods back in store`, u.id);
    }
    if (inv.quotationId) await tx.quotation.update({ where: { id: inv.quotationId }, data: { status: "ACCEPTED" } });
    return tx.salesInvoice.update({ where: { id }, data: { status: "VOID", voidedAt: new Date(), notes: [inv.notes, `Cancelled: ${reason}`].filter(Boolean).join("\n"), quotationId: null } });
  });
  await audit(u.id, "void", "SalesInvoice", id, { reason }, ip);
  return row;
}
