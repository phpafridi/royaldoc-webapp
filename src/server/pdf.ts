import path from "node:path";
import { existsSync } from "node:fs";
import PDFDocument from "pdfkit";
import { db } from "./db";
import { S } from "./settings";
import { notFound } from "./errors";
import { invoiceInclude, money } from "./services/billing";

const NAVY = "#1B2245";
const GOLD = "#9A7B3A";
const MUTED = "#6B7085";
const LINE = "#E6E8EF";
const fmt = (n: number) => `AED ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-GB", { timeZone: "Asia/Dubai", day: "2-digit", month: "short", year: "numeric" }) : "—");

/** Tax invoice / receipt PDF for one invoice (visit or lab), A4. */
export async function renderInvoicePdf(invoiceId: string): Promise<Buffer> {
  const inv = await db.invoice.findUnique({
    where: { id: invoiceId },
    include: { ...invoiceInclude, patient: true, billedTo: true, booking: { include: { service: true, address: true } }, labOrder: true },
  });
  if (!inv) throw notFound("Invoice");
  const m = money(inv);
  const company = S().company;
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `${inv.number} · ${company.name}`, Author: company.name } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width - 96;

  // Header
  const logo = path.join(process.cwd(), "public/brand/logo.png");
  if (existsSync(logo)) doc.image(logo, 48, 40, { width: 190 });
  doc.font("Helvetica-Bold").fontSize(20).fillColor(NAVY).text(company.trn ? "TAX INVOICE" : "INVOICE", 48, 46, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(inv.kind === "LAB" ? "Lab tests" : "Home visit", 48, 70, { width: W, align: "right" });
  doc.moveTo(48, 108).lineTo(48 + W, 108).strokeColor(GOLD).lineWidth(1.5).stroke();

  // Seller / invoice meta
  let y = 122;
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(company.name, 48, y);
  doc.font("Helvetica").fontSize(9).fillColor("#3A3F55")
    .text(company.address, 48, y + 14)
    .text(`${company.phone} · ${company.email}`, 48, y + 26);
  if (company.trn) doc.text(`TRN ${company.trn}`, 48, y + 38);
  if (company.license) doc.text(`DHA licence ${company.license}`, 48, y + (company.trn ? 50 : 38));
  const meta: [string, string][] = [
    ["Invoice no.", inv.number],
    ["Issue date", date(inv.issuedAt)],
    ["Status", inv.status === "PAID" ? `Paid ${date(inv.paidAt)}` : inv.status === "REFUNDED" ? "Refunded" : inv.status === "VOID" ? "Cancelled" : "Due"],
    ["Visit", inv.booking?.code ?? "—"],
  ];
  meta.forEach(([k, v], i) => {
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(k, 330, y + i * 14, { width: 90 });
    doc.font("Helvetica-Bold").fillColor(NAVY).text(v, 420, y + i * 14, { width: 48 + W - 420, align: "right" });
  });

  // Bill to / patient
  y = 200;
  doc.roundedRect(48, y, W, 62, 8).fillColor("#F6F7FB").fill();
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text("BILL TO", 62, y + 10).text("PATIENT", 300, y + 10);
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(inv.billedTo.name, 62, y + 22).text(inv.patient.name, 300, y + 22);
  doc.font("Helvetica").fontSize(9).fillColor("#3A3F55")
    .text([inv.billedTo.phone, inv.billedTo.email].filter(Boolean).join(" · ") || "—", 62, y + 37, { width: 220 })
    .text(inv.booking ? `${inv.booking.service.name} · ${inv.booking.address.area}` : "", 300, y + 37, { width: 230 });
  if (inv.patient.insurer) doc.text(`Insurance: ${inv.patient.insurer} · ${inv.patient.insuranceNo ?? ""}`, 300, y + 49, { width: 230 });

  // Items
  y = 282;
  doc.font("Helvetica-Bold").fontSize(8).fillColor(MUTED);
  doc.text("CODE", 48, y).text("DESCRIPTION", 120, y).text("QTY", 380, y, { width: 30, align: "right" }).text("UNIT", 420, y, { width: 60, align: "right" }).text("AMOUNT", 48 + W - 80, y, { width: 80, align: "right" });
  y += 14;
  doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).lineWidth(1).stroke();
  for (const it of inv.items) {
    y += 8;
    doc.font("Helvetica").fontSize(9.5).fillColor("#1A1D2B");
    doc.text(inv.kind === "LAB" ? it.code ?? "" : "", 48, y, { width: 66 })
      .text(inv.kind === "LAB" ? it.description.replace(/^[A-Z0-9]+ · /, "") : it.description, 120, y, { width: 250 })
      .text(String(it.qty), 380, y, { width: 30, align: "right" })
      .text(fmt(Number(it.unitPrice)).replace("AED ", ""), 420, y, { width: 60, align: "right" })
      .text(fmt(Number(it.total)), 48 + W - 80, y, { width: 80, align: "right" });
    y += 16;
    doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).stroke();
  }
  if (inv.kind === "LAB") {
    y += 8;
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text("Home sample collection", 120, y).text("Included", 48 + W - 80, y, { width: 80, align: "right" });
    y += 16;
  }

  // Totals
  y += 10;
  const line = (label: string, value: string, bold = false, color = "#1A1D2B") => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9.5).fillColor(color).text(label, 280, y, { width: 48 + W - 120 - 280 - 10, lineBreak: false }).text(value, 48 + W - 120, y, { width: 120, align: "right" });
    y += bold ? 20 : 15;
  };
  line("Subtotal", fmt(Number(inv.subtotal)));
  line(`VAT ${Math.round(Number(inv.vatRate) * 100)}%`, fmt(Number(inv.vat)));
  line("Total", fmt(m.total), true, NAVY);
  if (m.paid) line("Paid", `- ${fmt(m.paid)}`, false, "#1F7A45");
  if (m.covered) line("Covered by insurance (approved)", `- ${fmt(m.covered)}`, false, "#1F7A45");
  if (m.refunded) line("Refunded", fmt(m.refunded), false, "#B42318");
  line("Balance due", fmt(m.balance), true, m.balance > 0 ? "#B7791F" : NAVY);

  // Payments
  if (inv.payments.length || inv.claims.length) {
    y += 8;
    doc.font("Helvetica-Bold").fontSize(8).fillColor(MUTED).text("PAYMENTS & CLAIMS", 48, y);
    y += 13;
    doc.font("Helvetica").fontSize(9).fillColor("#3A3F55");
    for (const p of inv.payments.filter((x) => x.status === "SUCCEEDED")) {
      doc.text(`${date(p.createdAt)} · ${p.method.replace("_", " ").toLowerCase()}${p.providerRef ? ` · ref ${p.providerRef}` : ""}`, 48, y).text(fmt(Number(p.amount)), 48 + W - 120, y, { width: 120, align: "right" });
      y += 13;
    }
    for (const c of inv.claims) {
      doc.text(`${date(c.submittedAt)} · claim to ${c.insurer} (${c.memberNo}) · ${c.status.toLowerCase()}`, 48, y).text(c.approvedAmount ? fmt(Number(c.approvedAmount)) : fmt(Number(c.claimedAmount)), 48 + W - 120, y, { width: 120, align: "right" });
      y += 13;
    }
  }

  // Footer
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(
    `${company.name} · DHA-licensed home healthcare\n${company.phone} · ${company.email}\n` +
      (inv.kind === "LAB" ? "Lab tests are billed separately from the visit fee. " : "") +
      "This document is computer generated and valid without a signature.",
    48, doc.page.height - 80, { width: W, align: "center" },
  );
  doc.end();
  return done;
}

const age = (dob: Date | null) => {
  if (!dob) return "—";
  const n = new Date();
  return String(n.getUTCFullYear() - dob.getUTCFullYear() - (n.getUTCMonth() < dob.getUTCMonth() || (n.getUTCMonth() === dob.getUTCMonth() && n.getUTCDate() < dob.getUTCDate()) ? 1 : 0));
};

/**
 * Insurance claim form PDF: provider, member, visit (date, clinician + licence, diagnosis), itemised charges,
 * claimed / approved amounts and status. Made when a bill is sent to insurance; downloadable by the team and the patient.
 */
export async function renderClaimPdf(claimId: string): Promise<Buffer> {
  const claim = await db.insuranceClaim.findUnique({
    where: { id: claimId },
    include: {
      decidedBy: { select: { name: true } },
      invoice: {
        include: {
          items: true,
          patient: true,
          billedTo: true,
          booking: { include: { service: true, address: true, visitNote: true, clinician: { include: { user: { select: { name: true } } } } } },
          labOrder: { include: { orderedBy: { select: { name: true } } } },
        },
      },
    },
  });
  if (!claim) throw notFound("Claim");
  const inv = claim.invoice;
  const company = S().company;
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `Insurance claim ${inv.number} · ${company.name}`, Author: company.name } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width - 96;

  const logo = path.join(process.cwd(), "public/brand/logo.png");
  if (existsSync(logo)) doc.image(logo, 48, 40, { width: 190 });
  doc.font("Helvetica-Bold").fontSize(18).fillColor(NAVY).text("INSURANCE CLAIM", 48, 46, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(`Claim for ${inv.number} · ${claim.status.toLowerCase()}`, 48, 70, { width: W, align: "right" });
  doc.moveTo(48, 108).lineTo(48 + W, 108).strokeColor(GOLD).lineWidth(1.5).stroke();

  let y = 120;
  const box = (title: string, rows: [string, string][], x: number, w: number) => {
    const h = 22 + rows.length * 14;
    doc.roundedRect(x, y, w, h, 8).fillColor("#F6F7FB").fill();
    doc.font("Helvetica-Bold").fontSize(8).fillColor(MUTED).text(title, x + 12, y + 9);
    rows.forEach(([k, v], i) => {
      doc.font("Helvetica").fontSize(8.5).fillColor(MUTED).text(k, x + 12, y + 22 + i * 14, { width: 90 });
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#1A1D2B").text(v || "—", x + 102, y + 22 + i * 14, { width: w - 114 });
    });
    return h;
  };
  const half = (W - 12) / 2;
  const h1 = box("PROVIDER", [["Name", company.name], ["DHA licence", company.license], ["TRN", company.trn], ["Phone", company.phone], ["Email", company.email]], 48, half);
  const h2 = box("MEMBER", [["Insurer", claim.insurer], ["Member no.", claim.memberNo], ["Patient", inv.patient.name], ["Date of birth", inv.patient.dob ? date(inv.patient.dob) : "—"], ["Age · sex", `${age(inv.patient.dob)} · ${inv.patient.gender ?? "—"}`]], 48 + half + 12, half);
  y += Math.max(h1, h2) + 12;

  const b = inv.booking;
  const visit: [string, string][] = [
    ["Service", b ? b.service.name : inv.kind === "LAB" ? "Lab tests (home sample collection)" : "—"],
    ["Date of service", date(b?.completedAt ?? b?.scheduledFor ?? b?.createdAt ?? inv.issuedAt)],
    ["Clinician", b?.clinician ? `${b.clinician.user.name} · ${b.clinician.licenseNo}` : inv.labOrder?.orderedBy?.name ?? "—"],
    ["Place", b ? `${b.address.line1}, ${b.address.area}, ${b.address.emirate} (home visit)` : "—"],
    ["Diagnosis", b?.visitNote?.diagnosis ?? "As recorded in the visit notes"],
    ["Invoice · visit", `${inv.number} · ${b?.code ?? "—"}`],
  ];
  y += box("SERVICE", visit, 48, W) + 14;

  doc.font("Helvetica-Bold").fontSize(8).fillColor(MUTED);
  doc.text("CODE", 48, y).text("DESCRIPTION", 120, y).text("QTY", 380, y, { width: 30, align: "right" }).text("AMOUNT", 48 + W - 90, y, { width: 90, align: "right" });
  y += 14;
  doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).lineWidth(1).stroke();
  for (const it of inv.items) {
    y += 7;
    doc.font("Helvetica").fontSize(9).fillColor("#1A1D2B")
      .text(it.code ?? "", 48, y, { width: 66 })
      .text(it.description.replace(/^[A-Z0-9]+ · /, ""), 120, y, { width: 250 })
      .text(String(it.qty), 380, y, { width: 30, align: "right" })
      .text(fmt(Number(it.total)), 48 + W - 90, y, { width: 90, align: "right" });
    y += 15;
    doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).stroke();
  }
  y += 12;
  const line = (label: string, value: string, bold = false, color = "#1A1D2B") => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9.5).fillColor(color).text(label, 260, y, { width: 48 + W - 130 - 260 - 10, lineBreak: false }).text(value, 48 + W - 130, y, { width: 130, align: "right" });
    y += bold ? 20 : 15;
  };
  line("Invoice total", fmt(Number(inv.total)));
  line("Amount claimed", fmt(Number(claim.claimedAmount)), true, NAVY);
  if (claim.approvedAmount != null) line("Approved by insurer", fmt(Number(claim.approvedAmount)), true, "#1F7A45");
  if (claim.status === "PARTIAL" && claim.approvedAmount != null) line("Patient co-pay", fmt(Number(claim.claimedAmount) - Number(claim.approvedAmount)), false, "#B7791F");
  y += 6;
  doc.font("Helvetica").fontSize(9).fillColor("#3A3F55").text(
    `Status: ${claim.status.toLowerCase()} · submitted ${date(claim.submittedAt)}${claim.decidedAt ? ` · decided ${date(claim.decidedAt)}${claim.decidedBy ? ` by ${claim.decidedBy.name}` : ""}` : ""}${claim.reference ? ` · insurer ref ${claim.reference}` : ""}`,
    48, y, { width: W },
  );
  if (claim.note) doc.text(`Note: ${claim.note}`, 48, doc.y + 4, { width: W });

  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(
    `${company.name} · DHA-licensed home healthcare · ${company.phone}\nPrepared for ${claim.insurer}. Contains health information — handle confidentially. Computer generated, valid without a signature.`,
    48, doc.page.height - 74, { width: W, align: "center" },
  );
  doc.end();
  return done;
}
