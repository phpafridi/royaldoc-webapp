/** Quotation, customer tax invoice and purchase order PDFs (A4, same look as the visit invoices). */
import path from "node:path";
import { existsSync } from "node:fs";
import PDFDocument from "pdfkit";
import { db } from "../db";
import { S } from "../settings";
import { notFound } from "../errors";
import { num } from "./accounting";

const NAVY = "#1B2245";
const GOLD = "#9A7B3A";
const MUTED = "#6B7085";
const LINE = "#E6E8EF";
const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = (d: Date | null | undefined) => (d ? d.toLocaleDateString("en-GB", { timeZone: "Asia/Dubai", day: "2-digit", month: "short", year: "numeric" }) : "—");

type Doc = {
  title: string;
  subtitle: string;
  meta: [string, string][];
  partyLabel: string;
  party: { name: string; lines: string[] };
  lines: { description: string; qty: number; unit: number; discount?: number; vatRate: number; net: number }[];
  subtotal: number;
  vat: number;
  total: number;
  extra?: [string, string, string?][];
  notes?: string | null;
  footer: string;
};

function render(d: Doc): Promise<Buffer> {
  const company = S().company;
  const doc = new PDFDocument({ size: "A4", margin: 48, info: { Title: `${d.title} · ${company.name}`, Author: company.name } });
  const chunks: Buffer[] = [];
  doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const W = doc.page.width - 96;

  const logo = path.join(process.cwd(), "public/brand/logo.png");
  if (existsSync(logo)) doc.image(logo, 48, 40, { width: 190 });
  doc.font("Helvetica-Bold").fontSize(20).fillColor(NAVY).text(d.title, 48, 46, { width: W, align: "right" });
  doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(d.subtitle, 48, 70, { width: W, align: "right" });
  doc.moveTo(48, 108).lineTo(48 + W, 108).strokeColor(GOLD).lineWidth(1.5).stroke();

  let y = 122;
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(company.name, 48, y);
  doc.font("Helvetica").fontSize(9).fillColor("#3A3F55").text(company.address, 48, y + 14, { width: 260 }).text(`${company.phone} · ${company.email}`, 48, y + 26);
  if (company.trn) doc.text(`TRN ${company.trn}`, 48, y + 38);
  d.meta.forEach(([k, v], i) => {
    doc.font("Helvetica").fontSize(9).fillColor(MUTED).text(k, 330, y + i * 14, { width: 90 });
    doc.font("Helvetica-Bold").fillColor(NAVY).text(v, 420, y + i * 14, { width: 48 + W - 420, align: "right" });
  });

  y = 200;
  const ph = 26 + d.party.lines.length * 12;
  doc.roundedRect(48, y, W, ph + 10, 8).fillColor("#F6F7FB").fill();
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(d.partyLabel, 62, y + 10);
  doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(d.party.name, 62, y + 22);
  doc.font("Helvetica").fontSize(9).fillColor("#3A3F55");
  d.party.lines.forEach((l, i) => doc.text(l, 62, y + 36 + i * 12, { width: W - 28 }));

  y += ph + 26;
  const hasDisc = d.lines.some((l) => l.discount);
  const cols = { desc: 48, qty: 300, unit: 345, disc: 405, vat: 445, amt: 48 + W - 80 };
  doc.font("Helvetica-Bold").fontSize(8).fillColor(MUTED);
  doc.text("DESCRIPTION", cols.desc, y).text("QTY", cols.qty, y, { width: 38, align: "right" }).text("UNIT PRICE", cols.unit, y, { width: 55, align: "right" });
  if (hasDisc) doc.text("DISC.", cols.disc, y, { width: 36, align: "right" });
  doc.text("VAT", cols.vat, y, { width: 30, align: "right" }).text("AMOUNT (AED)", cols.amt - 10, y, { width: 90, align: "right" });
  y += 14;
  doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).lineWidth(1).stroke();
  for (const l of d.lines) {
    if (y > doc.page.height - 200) { doc.addPage(); y = 60; }
    y += 8;
    doc.font("Helvetica").fontSize(9.5).fillColor("#1A1D2B");
    const h = Math.max(12, doc.heightOfString(l.description, { width: 245 }));
    doc.text(l.description, cols.desc, y, { width: 245 })
      .text(String(l.qty), cols.qty, y, { width: 38, align: "right" })
      .text(fmt(l.unit), cols.unit, y, { width: 55, align: "right" });
    if (hasDisc) doc.text(l.discount ? `${l.discount}%` : "", cols.disc, y, { width: 36, align: "right" });
    doc.text(`${Math.round(l.vatRate * 100)}%`, cols.vat, y, { width: 30, align: "right" }).text(fmt(l.net), cols.amt, y, { width: 80, align: "right" });
    y += h + 6;
    doc.moveTo(48, y).lineTo(48 + W, y).strokeColor(LINE).stroke();
  }

  y += 10;
  const row = (label: string, value: string, bold = false, color = "#1A1D2B") => {
    doc.font(bold ? "Helvetica-Bold" : "Helvetica").fontSize(bold ? 11 : 9.5).fillColor(color).text(label, 280, y, { width: 48 + W - 120 - 290, lineBreak: false }).text(value, 48 + W - 120, y, { width: 120, align: "right" });
    y += bold ? 20 : 15;
  };
  row("Subtotal (excl. VAT)", fmt(d.subtotal));
  row("VAT", fmt(d.vat));
  row("Total (AED)", fmt(d.total), true, NAVY);
  for (const [l, v, c] of d.extra ?? []) row(l, v, l.startsWith("Balance"), c ?? "#1A1D2B");

  if (d.notes) {
    y += 10;
    doc.font("Helvetica-Bold").fontSize(8).fillColor(MUTED).text("NOTES", 48, y);
    doc.font("Helvetica").fontSize(9).fillColor("#3A3F55").text(d.notes, 48, y + 12, { width: W });
  }
  doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(`${company.name} · ${company.phone} · ${company.email}\n${d.footer}`, 48, doc.page.height - 70, { width: W, align: "center" });
  doc.end();
  return done;
}

const partyLines = (c: { contactName?: string | null; phone?: string | null; email?: string | null; address?: string | null; trn?: string | null }) =>
  [c.contactName ? `Attn: ${c.contactName}` : "", [c.phone, c.email].filter(Boolean).join(" · "), c.address ?? "", c.trn ? `TRN ${c.trn}` : ""].filter(Boolean);

const lineOut = (l: { description: string; qty: unknown; unitPrice: unknown; discountPct: unknown; vatRate: unknown; net: unknown }) => ({ description: l.description, qty: num(l.qty), unit: num(l.unitPrice), discount: num(l.discountPct), vatRate: num(l.vatRate), net: num(l.net) });

export async function quotePdf(id: string) {
  const q = await db.quotation.findUnique({ where: { id }, include: { customer: true, lines: { orderBy: { sort: "asc" } }, createdBy: { select: { name: true } } } });
  if (!q) throw notFound("Quotation");
  return {
    name: `${q.number}.pdf`,
    data: await render({
      title: "QUOTATION", subtitle: "Home healthcare services", partyLabel: "PREPARED FOR",
      meta: [["Quotation no.", q.number], ["Date", date(q.issueDate)], ["Valid until", date(q.validUntil)], ["Prepared by", q.createdBy?.name ?? "—"]],
      party: { name: q.customer.name, lines: partyLines(q.customer) },
      lines: q.lines.map(lineOut), subtotal: num(q.subtotal), vat: num(q.vat), total: num(q.total),
      notes: [q.notes, q.terms ? `Terms: ${q.terms}` : null].filter(Boolean).join("\n\n") || null,
      footer: "Prices in UAE dirhams. This quotation is not a tax invoice.",
    }),
  };
}

export async function salesInvoicePdf(id: string) {
  const inv = await db.salesInvoice.findUnique({ where: { id }, include: { customer: true, lines: { orderBy: { sort: "asc" } }, payments: { orderBy: { date: "asc" } }, quotation: { select: { number: true } } } });
  if (!inv) throw notFound("Invoice");
  const company = S().company;
  const balance = num(inv.total) - num(inv.paid);
  return {
    name: `${inv.number}.pdf`,
    data: await render({
      title: inv.status === "VOID" ? "CANCELLED INVOICE" : company.trn ? "TAX INVOICE" : "INVOICE", subtitle: inv.status === "DRAFT" ? "DRAFT — not yet issued" : "Customer invoice", partyLabel: "BILL TO",
      meta: [["Invoice no.", inv.number], ["Invoice date", date(inv.issueDate)], ["Due date", date(inv.dueDate)], ["Reference", inv.quotation?.number ?? "—"]],
      party: { name: inv.customer.name, lines: partyLines(inv.customer) },
      lines: inv.lines.map(lineOut), subtotal: num(inv.subtotal), vat: num(inv.vat), total: num(inv.total),
      extra: [...inv.payments.map((p) => [`Paid ${date(p.date)} · ${p.method.replace("_", " ").toLowerCase()}`, `- ${fmt(num(p.amount))}`, "#1F7A45"] as [string, string, string]), ["Balance due (AED)", fmt(balance), balance > 0 ? "#B7791F" : NAVY]],
      notes: inv.notes,
      footer: `Please pay by the due date quoting ${inv.number}. Computer generated — valid without a signature.`,
    }),
  };
}

export async function poPdf(id: string) {
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { vendor: true, lines: { orderBy: { sort: "asc" } } } });
  if (!po) throw notFound("Purchase order");
  return {
    name: `${po.number}.pdf`,
    data: await render({
      title: "PURCHASE ORDER", subtitle: po.status === "DRAFT" ? "DRAFT" : "Please supply the following", partyLabel: "VENDOR",
      meta: [["PO no.", po.number], ["Order date", date(po.orderDate)], ["Deliver by", date(po.expectedDate)], ["Payment terms", `${po.vendor.paymentTerms} days`]],
      party: { name: po.vendor.name, lines: partyLines(po.vendor) },
      lines: po.lines.map((l) => ({ description: l.description, qty: l.qty, unit: num(l.unitCost), vatRate: num(l.vatRate), net: num(l.net) })),
      subtotal: num(po.subtotal), vat: num(po.vat), total: num(po.total),
      notes: [po.notes, "Medicines: please include batch numbers and expiry dates on the delivery note. Minimum 12 months shelf life unless agreed."].filter(Boolean).join("\n\n"),
      footer: `Quote ${po.number} on your delivery note and invoice.`,
    }),
  };
}
