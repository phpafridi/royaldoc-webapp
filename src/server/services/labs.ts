import type { ResultFlag } from "@/generated/prisma/enums.ts";
import type { AuthUser } from "../auth";
import { db } from "../db";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { emit, EV, room } from "../realtime";
import { audit } from "../audit";
import { notify } from "../notify";
import { addEvent, onCommit, txn } from "./events";
import { assertPatientAccess, isStaff } from "./access";
import { publishInvoice, upsertLabInvoice } from "./billing";
import { publishBooking } from "./bookings";
import { S } from "../settings";

export const labOrderInclude = {
  items: {
    include: {
      test: { include: { components: { orderBy: { sortOrder: "asc" as const } } } },
      results: { orderBy: { sortOrder: "asc" as const } },
    },
  },
  invoice: { include: { items: true } },
  patient: { select: { id: true, name: true, dob: true, gender: true, accountId: true, loginUserId: true } },
  orderedBy: { select: { id: true, name: true } },
  reviewedBy: { select: { id: true, name: true } },
  booking: { select: { id: true, code: true } },
  files: { select: { id: true, name: true, type: true, size: true, createdAt: true, uploadedBy: { select: { name: true } } }, orderBy: { createdAt: "asc" as const } },
};

/**
 * Clinician adds tests during the visit (samples collected at home). Any number of tests from the
 * catalogue; calling again adds more. The lab bill (INV-<n>-L) is separate from the visit bill and
 * is rebuilt while unpaid.
 */
export async function addLabTests(u: AuthUser, bookingId: string, testCodes: string[], collected = true, ip?: string | null) {
  if (u.role !== "CLINICIAN") throw forbidden("Only clinicians order lab tests");
  const codes = [...new Set(testCodes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
  if (!codes.length) throw badRequest("Choose at least one test");
  const b = await db.booking.findUnique({ where: { id: bookingId }, include: { patient: true } });
  if (!b) throw notFound("Booking");
  if (b.clinicianId !== u.id) throw forbidden("Not your visit");
  if (!["ARRIVED", "IN_PROGRESS"].includes(b.status)) throw conflict("Lab tests are added during the visit");
  const tests = await db.labTest.findMany({ where: { code: { in: codes }, active: true } });
  const missing = codes.filter((c) => !tests.some((t) => t.code === c));
  if (missing.length) throw badRequest(`Unknown test: ${missing.join(", ")}`);
  const n = b.code.replace("RD-", "");

  const { order, invoice, added } = await txn(async (tx) => {
    let order = await tx.labOrder.findFirst({
      where: { bookingId, status: { in: ["ORDERED", "COLLECTED"] }, OR: [{ invoice: null }, { invoice: { status: "ISSUED" } }] },
      orderBy: { createdAt: "desc" },
    });
    const count = await tx.labOrder.count({ where: { bookingId } });
    if (!order) {
      order = await tx.labOrder.create({
        data: {
          code: count ? `LO-${n}-${count + 1}` : `LO-${n}`,
          bookingId,
          patientId: b.patientId,
          orderedById: u.id,
          status: collected ? "COLLECTED" : "ORDERED",
          collectedAt: collected ? new Date() : null,
          labPartner: S().labPartner,
        },
      });
    }
    const existing = await tx.labOrderItem.findMany({ where: { orderId: order.id }, select: { testId: true } });
    const fresh = tests.filter((t) => !existing.some((e) => e.testId === t.id));
    for (const t of fresh) await tx.labOrderItem.create({ data: { orderId: order.id, testId: t.id, priceAed: t.priceAed } });
    const invNumber = order.code === `LO-${n}` ? `INV-${n}-L` : `INV-${n}-L${order.code.split("-").pop()}`;
    const invoice = await upsertLabInvoice(tx, order.id, invNumber);
    if (fresh.length) {
      await addEvent(tx, bookingId, "lab_order",
        `Lab samples · ${fresh.map((t) => t.code).join(", ")} · lab bill ${invoice.number} now AED ${Number(invoice.total)}`, u.id,
        { tests: fresh.map((t) => t.code) });
    }
    await audit(u.id, "lab_tests", "LabOrder", order.id, { added: fresh.map((t) => t.code) }, ip, tx);
    onCommit(tx, () => publishInvoice(invoice));
    return { order, invoice, added: fresh };
  });

  if (added.length) {
    await notify([b.bookedById], {
      type: "lab_bill",
      title: `Lab tests bill · AED ${Number(invoice.total)}`,
      body: `${invoice.items.length} test${invoice.items.length > 1 ? "s" : ""} for ${b.patient.name} · billed separately from the visit`,
      data: { invoiceId: invoice.id, labOrderId: order.id },
      ar: { title: `فاتورة التحاليل · ${Number(invoice.total)} درهم`, body: `${invoice.items.length} تحاليل لـ ${b.patient.name} · فاتورة منفصلة عن الزيارة` },
    });
  }
  publishLab(order.id, b.patient);
  await publishBooking(bookingId);
  return getLabOrder(u, order.id);
}

export async function removeLabTest(u: AuthUser, orderId: string, testCode: string) {
  const order = await db.labOrder.findUnique({ where: { id: orderId }, include: { booking: true, invoice: true, patient: true } });
  if (!order) throw notFound("Lab order");
  if (order.orderedById !== u.id && !isStaff(u)) throw forbidden();
  if (order.invoice?.status === "PAID") throw conflict("The lab bill is paid — ask finance to refund instead");
  if (!["ORDERED", "COLLECTED"].includes(order.status)) throw conflict("Results already started");
  await txn(async (tx) => {
    const t = await tx.labTest.findUnique({ where: { code: testCode.toUpperCase() } });
    if (!t) throw badRequest("Unknown test");
    await tx.labOrderItem.deleteMany({ where: { orderId, testId: t.id } });
    const inv = await upsertLabInvoice(tx, orderId, order.invoice?.number ?? `INV-${order.code.replace("LO-", "")}-L`);
    if (order.bookingId) await addEvent(tx, order.bookingId, "lab_order", `Removed ${t.code} · lab bill now AED ${Number(inv.total)}`, u.id);
    onCommit(tx, () => publishInvoice(inv));
  });
  publishLab(orderId, order.patient);
  if (order.bookingId) await publishBooking(order.bookingId);
  return getLabOrder(u, orderId);
}

export async function getLabOrder(u: AuthUser, id: string) {
  const o = await db.labOrder.findUnique({ where: { id }, include: labOrderInclude });
  if (!o) throw notFound("Lab order");
  if (!(isStaff(u) || u.role === "CLINICIAN")) await assertPatientAccess(u, o.patientId);
  if (u.role === "CLINICIAN" && o.orderedById !== u.id && !(await db.booking.count({ where: { patientId: o.patientId, clinicianId: u.id } }))) throw forbidden();
  const flagged = o.items.flatMap((i) => i.results).filter((r) => !["NORMAL", "NEGATIVE"].includes(r.flag)).length;
  return { ...o, summary: { tests: o.items.length, values: o.items.reduce((s, i) => s + i.results.length, 0), flagged } };
}

export function autoFlag(valueNum: number | null, refLow: number | null, refHigh: number | null): ResultFlag {
  if (valueNum === null) return "NORMAL";
  if (refLow !== null && valueNum < refLow) return "LOW";
  if (refHigh !== null && valueNum > refHigh) return "HIGH";
  return "NORMAL";
}

type ValueInput = { componentId?: string; name?: string; valueNum?: number | null; valueText?: string | null; unit?: string; refLow?: number | null; refHigh?: number | null; refText?: string; flag?: ResultFlag; comment?: string };

/**
 * Lab staff enter results (numbers with units and reference ranges, or qualitative text).
 * Flags are computed from the reference range unless given. `final` releases them to the patient.
 */
export async function enterResults(
  u: AuthUser,
  orderId: string,
  input: { reportNo?: string; labPartner?: string; items: { testCode: string; values: ValueInput[] }[]; final?: boolean },
  ip?: string | null,
) {
  if (!["LAB", "ADMIN"].includes(u.role)) throw forbidden("Only lab staff enter results");
  const order = await db.labOrder.findUnique({ where: { id: orderId }, include: { ...labOrderInclude } });
  if (!order) throw notFound("Lab order");
  if (["REVIEWED", "CANCELLED"].includes(order.status)) throw conflict(`Order is ${order.status.toLowerCase()}`);

  await txn(async (tx) => {
    for (const it of input.items) {
      const item = order.items.find((i) => i.test.code === it.testCode.toUpperCase());
      if (!item) throw badRequest(`${it.testCode} is not on this order`);
      await tx.labResultValue.deleteMany({ where: { orderItemId: item.id } });
      let k = 0;
      for (const v of it.values) {
        const comp = v.componentId ? item.test.components.find((c) => c.id === v.componentId) : item.test.components.find((c) => c.name === v.name);
        if (!comp && !v.name) throw badRequest(`${it.testCode}: each value needs a component or a name`);
        if (v.valueNum == null && !v.valueText) throw badRequest(`${it.testCode} · ${comp?.name ?? v.name}: enter a value`);
        const refLow = v.refLow ?? (comp?.refLow != null ? Number(comp.refLow) : null);
        const refHigh = v.refHigh ?? (comp?.refHigh != null ? Number(comp.refHigh) : null);
        const flag = v.flag ?? (comp?.qualitative ? "NORMAL" : autoFlag(v.valueNum ?? null, refLow, refHigh));
        await tx.labResultValue.create({
          data: {
            orderItemId: item.id,
            componentId: comp?.id,
            name: comp?.name ?? v.name!,
            valueNum: v.valueNum ?? null,
            valueText: v.valueText ?? null,
            unit: v.unit ?? comp?.unit,
            refLow,
            refHigh,
            refText: v.refText ?? comp?.refText,
            flag,
            comment: v.comment,
            sortOrder: comp?.sortOrder ?? k,
          },
        });
        k++;
      }
    }
    await tx.labOrder.update({
      where: { id: orderId },
      data: {
        reportNo: input.reportNo ?? order.reportNo,
        labPartner: input.labPartner ?? order.labPartner,
        status: input.final ? "RESULTED" : "IN_LAB",
        resultedAt: input.final ? new Date() : null,
      },
    });
    if (order.bookingId) await addEvent(tx, order.bookingId, "lab_result", input.final ? `Results released · ${order.code}` : `Results in progress · ${order.code}`, u.id);
    await audit(u.id, input.final ? "release" : "update", "LabResult", orderId, { tests: input.items.map((i) => i.testCode) }, ip, tx);
  });

  if (input.final) {
    const full = await getLabOrder(u, orderId);
    const p = order.patient;
    await notify([p.accountId, p.loginUserId], {
      type: "lab_result",
      title: "Lab results ready",
      body: `${full.items.length} test${full.items.length > 1 ? "s" : ""} for ${p.name} · ${full.summary.flagged ? `${full.summary.flagged} value${full.summary.flagged > 1 ? "s" : ""} flagged` : "all in range"}`,
      data: { labOrderId: orderId },
      ar: { title: "نتائج المختبر جاهزة", body: `${full.items.length} تحاليل لـ ${p.name} · ${full.summary.flagged ? `${full.summary.flagged} قيم خارج المعدل` : "جميعها ضمن المعدل"}` },
    });
    await notify([order.orderedById], { type: "lab_review", title: `Results to review · ${p.name}`, body: `${order.code} · ${full.summary.flagged} flagged`, data: { labOrderId: orderId } });
  }
  publishLab(orderId, order.patient);
  return getLabOrder(u, orderId);
}

export async function reviewResults(u: AuthUser, orderId: string, note: string, ip?: string | null) {
  if (!(u.role === "CLINICIAN" || u.role === "ADMIN")) throw forbidden();
  const order = await db.labOrder.findUnique({ where: { id: orderId }, include: { patient: true } });
  if (!order) throw notFound("Lab order");
  if (order.status !== "RESULTED" && order.status !== "REVIEWED") throw conflict("Results are not released yet");
  await txn(async (tx) => {
    await tx.labOrder.update({ where: { id: orderId }, data: { status: "REVIEWED", reviewedAt: new Date(), reviewedById: u.id, reviewNote: note } });
    if (order.bookingId) await addEvent(tx, order.bookingId, "lab_review", `Results reviewed by ${u.name}`, u.id);
    await audit(u.id, "review", "LabOrder", orderId, {}, ip, tx);
  });
  await notify([order.patient.accountId, order.patient.loginUserId], { type: "lab_review", title: "Doctor's review", body: note.slice(0, 140), data: { labOrderId: orderId }, ar: { title: "مراجعة الطبيب", body: note.slice(0, 140) } });
  publishLab(orderId, order.patient);
  return getLabOrder(u, orderId);
}

function publishLab(orderId: string, p: { accountId: string; loginUserId: string | null }) {
  emit([room.user(p.accountId), room.user(p.loginUserId), room.ops, room.role("LAB")], EV.labUpdated, { id: orderId });
  emit(room.ops, EV.kpi, { reason: "lab" });
}
