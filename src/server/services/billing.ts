import type { ClaimStatus, PaymentMethod } from "@/generated/prisma/enums.ts";
import type { AuthUser } from "../auth";
import { db, type Tx } from "../db";
import { S } from "../settings";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { emit, EV, room } from "../realtime";
import { audit } from "../audit";
import { notify } from "../notify";
import { isStaff } from "./access";
import { addEvent, onCommit, txn } from "./events";

const round2 = (n: number) => Math.round(n * 100) / 100;

export function totals(items: { unitPrice: number; qty: number }[]) {
  const subtotal = round2(items.reduce((s, i) => s + i.unitPrice * i.qty, 0));
  const vatRate = S().vatRate;
  const vat = round2(subtotal * vatRate);
  return { subtotal, vat, total: round2(subtotal + vat), vatRate };
}

export const invoiceInclude = {
  items: true,
  payments: { orderBy: { createdAt: "asc" as const } },
  refunds: { orderBy: { createdAt: "asc" as const } },
  claims: { orderBy: { submittedAt: "asc" as const } },
};

type Money = { total: unknown; payments: { status: string; amount: unknown }[]; refunds: { status: string; amount: unknown }[]; claims: { status: string; approvedAmount: unknown }[] };

/**
 * paid      = payments received (patient and insurer)
 * covered   = insurance approved but not yet paid by the insurer
 * balance   = what the patient still owes
 */
export function money(inv: Money) {
  const total = Number(inv.total);
  const paid = round2(inv.payments.filter((p) => p.status === "SUCCEEDED").reduce((s, p) => s + Number(p.amount), 0));
  const refunded = round2(inv.refunds.filter((r) => r.status === "COMPLETED").reduce((s, r) => s + Number(r.amount), 0));
  const refundPending = round2(inv.refunds.filter((r) => r.status === "PENDING").reduce((s, r) => s + Number(r.amount), 0));
  const covered = round2(inv.claims.filter((c) => c.status === "APPROVED" || c.status === "PARTIAL").reduce((s, c) => s + Number(c.approvedAmount ?? 0), 0));
  const claimOpen = inv.claims.some((c) => c.status === "SUBMITTED");
  const balance = Math.max(0, round2(total - paid - covered));
  return { total, paid, refunded, refundPending, covered, balance, claimOpen, refundable: Math.max(0, round2(paid - refunded - refundPending)) };
}

/** Keeps invoice.status in step with payments, insurance and refunds. */
async function syncStatus(tx: Tx, invoiceId: string) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceInclude });
  if (inv.status === "VOID") return inv;
  const m = money(inv);
  let status = inv.status;
  if (m.paid > 0 && m.refunded >= m.paid) status = "REFUNDED";
  else if (m.balance <= 0) status = "PAID";
  else status = "ISSUED";
  return tx.invoice.update({
    where: { id: invoiceId },
    data: { status, paidAt: status === "PAID" ? (inv.paidAt ?? new Date()) : inv.paidAt },
    include: invoiceInclude,
  });
}

// ───────────── creating invoices ─────────────

/** Visit invoice INV-<n>, created with the booking. */
export async function createVisitInvoice(tx: Tx, b: { id: string; patientId: string; bookedById: string }, n: number, service: { slug: string; name: string; priceAed: number }) {
  const items = [{ code: service.slug, description: service.name, qty: 1, unitPrice: service.priceAed }];
  const t = totals(items);
  return tx.invoice.create({
    data: {
      number: `INV-${n}`, kind: "VISIT", bookingId: b.id, patientId: b.patientId, billedToId: b.bookedById,
      subtotal: t.subtotal, vatRate: t.vatRate, vat: t.vat, total: t.total,
      items: { create: items.map((i) => ({ ...i, total: i.unitPrice * i.qty })) },
    },
    include: invoiceInclude,
  });
}

/** (Re)build the lab invoice for a lab order from its items. Always separate from the visit invoice. */
export async function upsertLabInvoice(tx: Tx, orderId: string, number: string) {
  const order = await tx.labOrder.findUniqueOrThrow({ where: { id: orderId }, include: { items: { include: { test: true } }, booking: true, invoice: { include: invoiceInclude } } });
  if (order.invoice && (order.invoice.status !== "ISSUED" || money(order.invoice).paid > 0 || order.invoice.claims.length)) throw conflict("This lab bill is already paid");
  const items = order.items.map((i) => ({ code: i.test.code, description: i.test.name, qty: 1, unitPrice: Number(i.priceAed) }));
  const t = totals(items);
  const billedToId = order.booking?.bookedById ?? (await tx.patient.findUniqueOrThrow({ where: { id: order.patientId } })).accountId;
  const data = { subtotal: t.subtotal, vatRate: t.vatRate, vat: t.vat, total: t.total };
  if (order.invoice) {
    await tx.invoiceItem.deleteMany({ where: { invoiceId: order.invoice.id } });
    return tx.invoice.update({ where: { id: order.invoice.id }, data: { ...data, items: { create: items.map((i) => ({ ...i, total: i.unitPrice })) } }, include: invoiceInclude });
  }
  return tx.invoice.create({
    data: { ...data, number, kind: "LAB", bookingId: order.bookingId, labOrderId: order.id, patientId: order.patientId, billedToId, items: { create: items.map((i) => ({ ...i, total: i.unitPrice })) } },
    include: invoiceInclude,
  });
}

// ───────────── provider seams ─────────────

/**
 * Payment provider seam. `mock` succeeds immediately so the whole flow can be tried.
 * Replace with your UAE gateway (Network International, Checkout.com, Stripe…); Apple Pay tokens
 * from the app arrive in `token`.
 */
async function charge(method: PaymentMethod, amount: number, token?: string) {
  const provider = S().paymentProvider;
  if (provider === "mock") return { provider, ref: `mock_${Date.now()}` };
  throw badRequest(`Payment provider "${provider}" is not configured (amount ${amount}, method ${method}, token ${token ? "given" : "missing"})`);
}

/** Refund seam: reverses a card / Apple Pay payment through the same gateway. */
async function refundThroughProvider(amount: number, paymentRef: string | null) {
  const provider = S().paymentProvider;
  if (provider === "mock") return { ref: `mock_refund_${Date.now()}` };
  throw badRequest(`Refunds through "${provider}" are not configured (amount ${amount}, payment ${paymentRef ?? "—"})`);
}

// ───────────── access ─────────────

async function loadForPayer(u: AuthUser, invoiceId: string) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, include: { ...invoiceInclude, patient: true } });
  if (!inv) throw notFound("Invoice");
  if (!isStaff(u) && inv.billedToId !== u.id && inv.patient.loginUserId !== u.id) throw forbidden();
  if (inv.status === "VOID") throw conflict("This invoice was cancelled");
  return inv;
}

// ───────────── payments ─────────────

const METHOD_LABEL: Record<PaymentMethod, string> = { CARD: "Card", APPLE_PAY: "Apple Pay", CASH: "Cash at the visit", INSURANCE: "Insurance" };

export async function payInvoice(u: AuthUser, invoiceId: string, method: PaymentMethod, token?: string, ip?: string | null) {
  if (!S().payMethods[method]) throw badRequest(`${METHOD_LABEL[method]} is not available right now — choose another way to pay`);
  if (method === "INSURANCE") return submitClaim(u, invoiceId, {}, ip);
  if (method === "CASH") return payOnVisit(u, invoiceId, ip);
  const inv = await loadForPayer(u, invoiceId);
  const m = money(inv);
  if (m.claimOpen) throw conflict("An insurance claim is being reviewed — you'll be told what's left to pay");
  if (m.balance <= 0) throw conflict("Nothing left to pay on this invoice");
  const result = await charge(method, m.balance, token);
  const updated = await txn(async (tx) => {
    await tx.payment.create({ data: { invoiceId, method, amount: m.balance, provider: result.provider, providerRef: result.ref, status: "SUCCEEDED" } });
    const row = await syncStatus(tx, invoiceId);
    if (inv.bookingId) await addEvent(tx, inv.bookingId, "payment", `${inv.number} paid · ${method.replace("_", " ").toLowerCase()} · AED ${m.balance}`, u.id);
    await audit(u.id, "pay", "Invoice", invoiceId, { method, amount: m.balance }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  if (updated.status === "PAID") void emailInvoice(invoiceId, "receipt");
  return updated;
}

/** The clinician at the visit confirms the cash was handed over. */
export async function collectCash(u: AuthUser, invoiceId: string, ip?: string | null) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, include: { ...invoiceInclude, booking: true } });
  if (!inv) throw notFound("Invoice");
  if (u.role !== "CLINICIAN" || inv.booking?.clinicianId !== u.id) throw forbidden("Only the clinician on this visit can confirm cash");
  if (inv.dueMethod !== "CASH") throw conflict("This bill is not set to cash");
  if (!["ARRIVED", "IN_PROGRESS", "COMPLETED"].includes(inv.booking.status)) throw conflict("Collect the cash when you're with the patient");
  const m = money(inv);
  if (m.balance <= 0) throw conflict("Already paid");
  const updated = await txn(async (tx) => {
    await tx.payment.create({ data: { invoiceId, method: "CASH", amount: m.balance, provider: "cash", providerRef: `collected by ${u.name}`, status: "SUCCEEDED" } });
    const row = await syncStatus(tx, invoiceId);
    await addEvent(tx, inv.booking!.id, "payment", `${inv.number} · AED ${m.balance} cash collected by ${u.name}`, u.id);
    await audit(u.id, "cash_collected", "Invoice", invoiceId, { amount: m.balance }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  await notify([inv.billedToId], { type: "invoice_paid", title: `${inv.number} paid`, body: `AED ${m.balance} cash received. Thank you.`, data: { invoiceId }, ar: { title: `تم دفع ${inv.number}`, body: `تم استلام ${m.balance} درهم نقدًا. شكراً لك.` } });
  return updated;
}

/** "Pay cash at the visit": nothing is charged now; the clinician collects it and marks it received. */
async function payOnVisit(u: AuthUser, invoiceId: string, ip?: string | null) {
  const inv = await loadForPayer(u, invoiceId);
  const m = money(inv);
  if (m.balance <= 0) throw conflict("Nothing left to pay on this invoice");
  const updated = await txn(async (tx) => {
    const row = await tx.invoice.update({ where: { id: invoiceId }, data: { dueMethod: "CASH" }, include: invoiceInclude });
    if (inv.bookingId) await addEvent(tx, inv.bookingId, "payment", `${inv.number} · pay AED ${m.balance} in cash at the visit`, u.id);
    await audit(u.id, "pay_on_visit", "Invoice", invoiceId, { method: "CASH", amount: m.balance }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  return updated;
}

/** Finance records money received outside the app (cash, card machine, bank transfer). */
export async function markPaid(u: AuthUser, invoiceId: string, method: PaymentMethod, ip?: string | null) {
  const inv = await loadForPayer(u, invoiceId);
  const m = money(inv);
  if (m.balance <= 0) throw conflict("Already paid");
  const updated = await txn(async (tx) => {
    await tx.payment.create({ data: { invoiceId, method, amount: m.balance, provider: "manual", status: "SUCCEEDED" } });
    const row = await syncStatus(tx, invoiceId);
    if (inv.bookingId) await addEvent(tx, inv.bookingId, "payment", `${inv.number} marked paid · ${method.toLowerCase()} · AED ${m.balance}`, u.id);
    await audit(u.id, "mark_paid", "Invoice", invoiceId, { method, amount: m.balance }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  await notify([inv.billedToId], { type: "invoice_paid", title: `${inv.number} paid`, body: `AED ${m.balance} received. Thank you.`, data: { invoiceId }, ar: { title: `تم دفع ${inv.number}`, body: `تم استلام ${m.balance} درهم. شكراً لك.` } });
  void emailInvoice(invoiceId, "receipt");
  return updated;
}

// ───────────── insurance claims ─────────────

export async function submitClaim(u: AuthUser, invoiceId: string, input: { insurer?: string; memberNo?: string }, ip?: string | null) {
  const inv = await loadForPayer(u, invoiceId);
  const m = money(inv);
  if (m.claimOpen) throw conflict("A claim for this invoice is already being reviewed");
  if (inv.claims.some((c) => ["APPROVED", "PARTIAL", "PAID"].includes(c.status))) throw conflict("Insurance has already decided on this invoice");
  if (m.balance <= 0) throw conflict("Nothing left to claim on this invoice");
  const insurer = input.insurer?.trim() || inv.patient.insurer;
  const memberNo = input.memberNo?.trim() || inv.patient.insuranceNo;
  if (!insurer || !memberNo) throw badRequest("Add the insurance company and member number");
  const updated = await txn(async (tx) => {
    if (input.insurer || input.memberNo) await tx.patient.update({ where: { id: inv.patientId }, data: { insurer, insuranceNo: memberNo } });
    const claim = await tx.insuranceClaim.create({ data: { invoiceId, insurer, memberNo, claimedAmount: m.balance } });
    await tx.invoice.update({ where: { id: invoiceId }, data: { dueMethod: "INSURANCE" } });
    if (inv.bookingId) await addEvent(tx, inv.bookingId, "insurance_claim", `${inv.number} · claim sent to ${insurer} · AED ${m.balance}`, u.id);
    await audit(u.id, "claim", "Invoice", invoiceId, { insurer, claimId: claim.id }, ip, tx);
    return tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceInclude });
  });
  afterMoneyChange(updated);
  const claimId = updated.claims.find((c) => c.status === "SUBMITTED")?.id;
  emit(room.ops, EV.kpi, { reason: "claim" });
  await notify([inv.billedToId], {
    type: "insurance_claim", title: `Claim sent to ${insurer}`, body: `${inv.number} · AED ${m.balance}. The claim PDF is ready in your bill.`, data: { invoiceId, claimId },
    ar: { title: `أُرسلت المطالبة إلى ${insurer}`, body: `${inv.number} · ${m.balance} درهم. ملف المطالبة PDF جاهز في فاتورتك.` },
  });
  return updated;
}

/** Finance records the insurer's decision. PARTIAL: the patient pays the rest (co-pay). */
export async function decideClaim(u: AuthUser, claimId: string, input: { status: Extract<ClaimStatus, "APPROVED" | "PARTIAL" | "REJECTED">; approvedAmount?: number; reference?: string; note?: string }, ip?: string | null) {
  const claim = await db.insuranceClaim.findUnique({ where: { id: claimId }, include: { invoice: { include: { patient: true } } } });
  if (!claim) throw notFound("Claim");
  if (claim.status !== "SUBMITTED") throw conflict("This claim is already decided");
  const claimed = Number(claim.claimedAmount);
  let approved = 0;
  if (input.status === "APPROVED") approved = input.approvedAmount ?? claimed;
  if (input.status === "PARTIAL") {
    if (input.approvedAmount == null || input.approvedAmount <= 0 || input.approvedAmount >= claimed) throw badRequest(`Partial approval must be between 0 and ${claimed}`);
    approved = input.approvedAmount;
  }
  if (approved > claimed) throw badRequest("Approved amount cannot exceed the claim");
  const updated = await txn(async (tx) => {
    await tx.insuranceClaim.update({ where: { id: claimId }, data: { status: input.status, approvedAmount: input.status === "REJECTED" ? null : approved, reference: input.reference, note: input.note, decidedAt: new Date(), decidedById: u.id } });
    const row = await syncStatus(tx, claim.invoiceId);
    if (claim.invoice.bookingId) await addEvent(tx, claim.invoice.bookingId, "insurance_claim", `${claim.invoice.number} · ${claim.insurer} ${input.status.toLowerCase()}${approved ? ` · covers AED ${approved}` : ""}`, u.id);
    await audit(u.id, "claim_decision", "InsuranceClaim", claimId, { status: input.status, approved }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  const share = money(updated).balance;
  const body =
    input.status === "REJECTED" ? `${claim.insurer} did not approve ${claim.invoice.number}${input.note ? ` (${input.note})` : ""}. Please pay AED ${share} in the app.`
    : share > 0 ? `${claim.insurer} covers AED ${approved}. Your share is AED ${share}.`
    : `${claim.insurer} covers the full AED ${approved}. Nothing to pay.`;
  const bodyAr =
    input.status === "REJECTED" ? `لم توافق ${claim.insurer} على ${claim.invoice.number}. يرجى دفع ${share} درهم في التطبيق.`
    : share > 0 ? `تغطي ${claim.insurer} مبلغ ${approved} درهم. حصتك ${share} درهم.`
    : `تغطي ${claim.insurer} كامل المبلغ ${approved} درهم. لا شيء للدفع.`;
  await notify([claim.invoice.billedToId], { type: "insurance", title: input.status === "REJECTED" ? "Insurance claim not approved" : "Insurance claim approved", body, data: { invoiceId: claim.invoiceId }, ar: { title: input.status === "REJECTED" ? "لم تتم الموافقة على مطالبة التأمين" : "تمت الموافقة على مطالبة التأمين", body: bodyAr } });
  if (updated.status === "PAID") void emailInvoice(claim.invoiceId, "receipt");
  return updated;
}

/** The insurer has transferred the approved amount. */
export async function markClaimPaid(u: AuthUser, claimId: string, ip?: string | null) {
  const claim = await db.insuranceClaim.findUnique({ where: { id: claimId }, include: { invoice: true } });
  if (!claim) throw notFound("Claim");
  if (!["APPROVED", "PARTIAL"].includes(claim.status)) throw conflict("Only approved claims can be marked paid");
  const updated = await txn(async (tx) => {
    await tx.insuranceClaim.update({ where: { id: claimId }, data: { status: "PAID" } });
    await tx.payment.create({ data: { invoiceId: claim.invoiceId, method: "INSURANCE", amount: claim.approvedAmount!, provider: claim.insurer, providerRef: claim.reference, status: "SUCCEEDED" } });
    const row = await syncStatus(tx, claim.invoiceId);
    await audit(u.id, "claim_paid", "InsuranceClaim", claimId, { amount: Number(claim.approvedAmount) }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  return updated;
}

// ───────────── refunds ─────────────

/** Opened automatically when a paid visit is cancelled; finance completes it. */
export async function openRefund(tx: Tx, invoiceId: string, reason: string, actorId: string | null) {
  const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, include: invoiceInclude });
  const m = money(inv);
  if (m.refundable <= 0) return null;
  const r = await tx.refund.create({ data: { invoiceId, amount: m.refundable, reason, createdById: actorId, method: inv.payments.find((p) => p.status === "SUCCEEDED")?.method } });
  onCommit(tx, () => emit([room.ops, room.role("FINANCE")], EV.kpi, { reason: "refund" }));
  return r;
}

/** Finance: refund part or all of what was paid. `processNow` sends it to the gateway immediately. */
export async function createRefund(u: AuthUser, invoiceId: string, amount: number, reason: string, ip?: string | null) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, include: invoiceInclude });
  if (!inv) throw notFound("Invoice");
  const m = money(inv);
  if (amount <= 0 || amount > m.refundable) throw badRequest(`You can refund up to AED ${m.refundable}`);
  const r = await db.refund.create({ data: { invoiceId, amount, reason, createdById: u.id, method: inv.payments.find((p) => p.status === "SUCCEEDED")?.method } });
  await audit(u.id, "refund_create", "Invoice", invoiceId, { amount, reason }, ip);
  return completeRefund(u, r.id, ip);
}

export async function completeRefund(u: AuthUser, refundId: string, ip?: string | null) {
  const r = await db.refund.findUnique({ where: { id: refundId }, include: { invoice: { include: { payments: true } } } });
  if (!r) throw notFound("Refund");
  if (r.status !== "PENDING") throw conflict("This refund is already processed");
  const pay = r.invoice.payments.find((p) => p.status === "SUCCEEDED" && p.method !== "INSURANCE");
  const result = await refundThroughProvider(Number(r.amount), pay?.providerRef ?? null);
  const updated = await txn(async (tx) => {
    await tx.refund.update({ where: { id: refundId }, data: { status: "COMPLETED", completedAt: new Date(), providerRef: result.ref } });
    const row = await syncStatus(tx, r.invoiceId);
    if (r.invoice.bookingId) await addEvent(tx, r.invoice.bookingId, "refund", `${r.invoice.number} refunded · AED ${Number(r.amount)}`, u.id);
    await audit(u.id, "refund_complete", "Refund", refundId, { amount: Number(r.amount) }, ip, tx);
    return row;
  });
  afterMoneyChange(updated);
  await notify([r.invoice.billedToId], { type: "refund", title: "Refund sent", body: `AED ${Number(r.amount)} for ${r.invoice.number} is on its way to your ${pay?.method === "APPLE_PAY" ? "Apple Pay card" : "card"} (3–7 working days).`, data: { invoiceId: r.invoiceId }, ar: { title: "تم إرسال المبلغ المسترد", body: `${Number(r.amount)} درهم عن ${r.invoice.number} في طريقها إلى بطاقتك (٣–٧ أيام عمل).` } });
  return updated;
}

export async function rejectRefund(u: AuthUser, refundId: string, note: string, ip?: string | null) {
  const r = await db.refund.findUnique({ where: { id: refundId } });
  if (!r) throw notFound("Refund");
  if (r.status !== "PENDING") throw conflict("This refund is already processed");
  await db.refund.update({ where: { id: refundId }, data: { status: "REJECTED", reason: `${r.reason} · declined: ${note}` } });
  await audit(u.id, "refund_reject", "Refund", refundId, { note }, ip);
  emit([room.ops, room.role("FINANCE")], EV.kpi, { reason: "refund" });
}

// ───────────── broadcast & email ─────────────

function afterMoneyChange(inv: { id: string; billedToId: string; patientId: string; bookingId: string | null }) {
  publishInvoice(inv);
  // Keep the books current (Accounting): post the invoice / payment / refund that just changed.
  void import("../business/accounting").then((a) => a.syncLedger()).catch((e) => console.error("[ledger] sync failed", e));
  if (inv.bookingId) emit(room.booking(inv.bookingId), EV.bookingUpdated, { id: inv.bookingId });
}

export function publishInvoice(inv: { id: string; billedToId: string; patientId: string; bookingId: string | null }) {
  emit([room.user(inv.billedToId), room.ops, room.role("FINANCE")], EV.invoiceUpdated, { id: inv.id, bookingId: inv.bookingId });
  emit([room.ops, room.role("FINANCE")], EV.kpi, { reason: "invoice" });
}

/** Emails the tax invoice PDF to the payer when they have an email address on file. */
export async function emailInvoice(invoiceId: string, kind: "receipt" | "copy" = "receipt") {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, include: { billedTo: true } });
  if (!inv?.billedTo.email) return { sent: false, reason: "no email on file" };
  const { renderInvoicePdf } = await import("../pdf");
  const pdf = await renderInvoicePdf(invoiceId);
  const r = await (await import("../mailer")).sendMail({
    to: inv.billedTo.email,
    subject: `${kind === "receipt" ? "Receipt" : "Invoice"} ${inv.number} · ${S().company.name}`,
    text: `Dear ${inv.billedTo.name},\n\n${kind === "receipt" ? "Thank you for your payment." : "Please find your invoice attached."} Your tax invoice ${inv.number} (AED ${Number(inv.total)}) is attached as a PDF.\n\n${S().company.name}\n${S().company.phone} · ${S().company.email}`,
    attachments: [{ filename: `${inv.number}.pdf`, content: pdf, contentType: "application/pdf" }],
  });
  return { sent: true, delivered: r.delivered };
}
