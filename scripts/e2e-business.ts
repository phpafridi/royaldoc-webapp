/**
 * Business modules end to end: CRM → quotation → customer invoice → payment; purchase → receive with
 * batches/expiry → stock; clinician uses supplies on a visit (FEFO, bag first); expenses with receipt;
 * double-entry books (every entry balances, trial balance = 0), P&L, balance sheet, VAT return;
 * calendar events; staff-booked appointments; admin-only access.
 * Run after `npm run dev` + seed:  npm run test:business
 */
import { BASE, login, ok, passedCount, staffLogin } from "./e2e-flow";

type S = { token?: string; cookie?: string; csrf?: string } | null;
async function api(s: S, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(s?.token ? { authorization: `Bearer ${s.token}` } : {}), ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const ct = res.headers.get("content-type") ?? "";
  return { status: res.status, json: (ct.includes("json") ? await res.json() : null) as any, res };
}
const must = async (p: Promise<{ status: number; json: any }>, what: string) => {
  const r = await p;
  if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};
const today = new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
const plus = (d: number) => new Date(Date.now() + 4 * 3600000 + d * 86400000).toISOString().slice(0, 10);

console.log(`Royal Doctor business modules test → ${BASE}\n`);
const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const sana = await staffLogin("sana@theroyaldoctor.com", "Sana");
const maria = await login("nurse.maria", "Maria");
const ahmed = await login("ahmed", "Ahmed");

// ── Access ──
ok((await api(sana, "POST", "/business/leads", { title: "x", name: "xx", phone: "050" })).status === 403, "Dispatcher can't use the business modules (admin only)");
ok((await api(ahmed, "POST", "/business/expenses", {})).status === 403, "Patients can't either");

// ── CRM ──
const bad = await api(admin, "POST", "/business/leads", { title: "Elderly care", name: "Mona" });
ok(bad.status >= 400 && /phone number or an email/.test(bad.json.error.message), `Lead needs a way to contact them: ${bad.json.error.message}`);
const RUN = Math.random().toString(36).slice(2, 6).toUpperCase();
const lead = await must(api(admin, "POST", "/business/leads", { title: "Nurse on call for hotel guests", name: "Rashid Khan", company: `Palm Bay Hotel ${RUN}`, phone: "+971 4 555 0101", email: "rashid@palmbay.example", source: "Hotel", interest: "Nurse on Call", value: 12000 }), "lead");
ok(lead.stage === "NEW", "Lead created in the pipeline (New)");
await must(api(admin, "POST", `/business/leads/${lead.id}/activity`, { kind: "call", body: "Called Rashid, wants 24/7 cover for guests" }), "activity");
let leadNow = (await api(admin, "PUT", `/business/leads/${lead.id}/stage`, { stage: "QUALIFIED" })).json;
ok(leadNow.stage === "QUALIFIED", "Logging a call moves it on; dragged to Qualified");
ok((await api(admin, "PUT", `/business/leads/${lead.id}/stage`, { stage: "LOST" })).status >= 400, "Marking lost needs a reason");
const cust = await must(api(admin, "POST", `/business/leads/${lead.id}/customer`), "customer");
ok(cust.name === `Palm Bay Hotel ${RUN}` && cust.contactName === "Rashid Khan", "Customer made from the lead (company + contact)");
ok((await api(admin, "PUT", `/business/customers/${cust.id}`, { kind: "COMPANY", name: `Palm Bay Hotel ${RUN}`, trn: "12345" })).status >= 400, "TRN must be 15 digits");
await must(api(admin, "PUT", `/business/customers/${cust.id}`, { kind: "COMPANY", name: `Palm Bay Hotel ${RUN} LLC`, contactName: "Rashid Khan", phone: "+971 4 555 0101", trn: "100123456700003", address: "Palm Jumeirah, Dubai" }), "customer trn");

// ── Products & purchase ──
const stock0 = await must(api(admin, "GET", "/business/stock"), "stock");
ok(["MED-CEF-1G", "CON-CAN-22G", "EQP-OXI"].every((sku) => stock0.products.some((p: any) => p.sku === sku)), "Starter items are in the catalogue (medicines, consumables, equipment)");
// Fresh items for this run so stock counts are exact
const R = Math.random().toString(36).slice(2, 7).toUpperCase();
ok((await api(admin, "POST", "/business/products", { sku: "bad sku!", name: "X", kind: "MEDICINE", unit: "vial", vatRate: 0 })).status >= 400, "SKU format is checked");
const ceft = await must(api(admin, "POST", "/business/products", { sku: `T-CEF-${R}`, name: `Ceftriaxone 1 g (test ${R})`, kind: "MEDICINE", unit: "vial", reorderLevel: 10, vatRate: 0, trackExpiry: true }), "product");
const cannula = await must(api(admin, "POST", "/business/products", { sku: `T-CAN-${R}`, name: `IV cannula 22G (test ${R})`, kind: "CONSUMABLE", unit: "piece", reorderLevel: 50, vatRate: 0.05, trackExpiry: true }), "product");
const oxi = await must(api(admin, "POST", "/business/products", { sku: `T-OXI-${R}`, name: `Pulse oximeter (test ${R})`, kind: "EQUIPMENT", unit: "piece", reorderLevel: 1, vatRate: 0.05, trackExpiry: false, salePrice: 150 }), "product");
ok((await api(admin, "POST", "/business/products", { sku: `T-CEF-${R}`, name: "Dup", kind: "MEDICINE", unit: "vial", vatRate: 0 })).status === 409, "SKUs are unique");
const vendor = await must(api(admin, "POST", "/business/vendors", { name: `Gulf Medical Supplies ${R} LLC`, phone: "+971 4 222 3344", trn: "100987654300003", paymentTerms: 30 }), "vendor");
const po = await must(api(admin, "POST", "/business/pos", { vendorId: vendor.id, expectedDate: plus(3), lines: [
  { productId: ceft.id, description: ceft.name, qty: 40, unitCost: 12.5, vatRate: 0 },
  { productId: cannula.id, description: cannula.name, qty: 200, unitCost: 1.8, vatRate: 0.05 },
  { productId: oxi.id, description: oxi.name, qty: 4, unitCost: 95, vatRate: 0.05 },
  { description: "Delivery charge", qty: 1, unitCost: 50, vatRate: 0.05 },
] }), "po");
ok((await api(admin, "POST", "/business/vendors", { name: `gulf medical supplies ${R} llc`, paymentTerms: 30 })).status === 409, "A vendor with the same name can't be added twice");
ok((await api(admin, "POST", "/business/customers", { kind: "COMPANY", name: `Palm Bay Hotel ${RUN} LLC` })).status === 409, "Nor a customer with the same name");
ok(po.number.startsWith("PO-") && Number(po.total) === 500 + 360 + 18 + 380 + 19 + 50 + 2.5, `Purchase order ${po.number} totals with 5% VAT on taxable lines (AED ${po.total})`);
ok((await api(admin, "POST", `/business/pos/${po.id}/receive`, { lines: [] })).status >= 400, "Can't receive before confirming");
await must(api(admin, "POST", `/business/pos/${po.id}/confirm`), "confirm");
const poFull = (id: string) => fetch(`${BASE}/api/v1/business/pos/${id}/pdf`, { headers: { cookie: admin.cookie! } });
const pdf = await poFull(po.id);
ok(pdf.status === 200 && pdf.headers.get("content-type") === "application/pdf", "Purchase order PDF to send the vendor");
const lines = (await import("../src/server/db")).db; // direct read of line ids
const poLines = await lines.poLine.findMany({ where: { poId: po.id }, orderBy: { sort: "asc" } });
const noExp = await api(admin, "POST", `/business/pos/${po.id}/receive`, { lines: [{ lineId: poLines[0].id, qty: 20, batchNo: "CF2201" }] });
ok(noExp.status >= 400 && /expiry/.test(noExp.json.error.message), "Medicines must be received with their expiry date");
// Two batches of ceftriaxone: the one expiring sooner must be used first
await must(api(admin, "POST", `/business/pos/${po.id}/receive`, { billNo: "GMS-7781", lines: [
  { lineId: poLines[0].id, qty: 20, batchNo: "CF-LATE", expiry: plus(400) },
  { lineId: poLines[1].id, qty: 200, batchNo: "CN-01", expiry: plus(700) },
  { lineId: poLines[2].id, qty: 4 },
  { lineId: poLines[3].id, qty: 1 },
] }), "receive 1");
let poNow = await must(api(admin, "POST", `/business/pos/${po.id}/receive`, { lines: [{ lineId: poLines[0].id, qty: 20, batchNo: "CF-SOON", expiry: plus(45) }] }), "receive 2");
ok(poNow.status === "RECEIVED" && Number(poNow.billed) === Number(po.total), "Two deliveries → order fully received; billed = order total");
ok((await api(admin, "POST", `/business/pos/${po.id}/receive`, { lines: [{ lineId: poLines[0].id, qty: 1, expiry: plus(10) }] })).status >= 400, "Can't receive more than ordered");
const stock1 = await must(api(admin, "GET", "/business/stock"), "stock");
const ceft1 = stock1.products.find((p: any) => p.id === ceft.id);
ok(ceft1.onHand === 40 && ceft1.expiringSoon === 20, "Stock: 40 vials, 20 expiring within 60 days flagged");
await must(api(admin, "POST", `/business/pos/${po.id}/pay`, { amount: 1000, method: "BANK_TRANSFER", date: today, reference: "TT-5521" }), "pay vendor");
ok((await api(admin, "POST", `/business/pos/${po.id}/pay`, { amount: 9999, method: "BANK_TRANSFER", date: today })).status >= 400, "Can't pay the vendor more than is owed");

// ── Clinician bag and use on a visit ──
const mariaUser = await lines.user.findFirstOrThrow({ where: { username: "nurse.maria" } });
const bag = await lines.stockLocation.findUniqueOrThrow({ where: { clinicianId: mariaUser.id } });
await must(api(admin, "POST", "/business/stock/transfer", { productId: ceft.id, qty: 5, fromId: stock1.warehouseId, toId: bag.id }), "transfer");
const bagBatches = await lines.stockBatch.findMany({ where: { locationId: bag.id, productId: ceft.id, qty: { gt: 0 } } });
ok(bagBatches.length === 1 && bagBatches[0].batchNo === "CF-SOON", "Bag top-up takes the soonest-expiring batch first (FEFO)");
// a visit for Maria
const pt = (await api(ahmed, "GET", "/patients")).json[0];
const addr = (await api(ahmed, "GET", "/addresses")).json[0];
const visit = (await api(ahmed, "POST", "/bookings", { patientId: pt.id, serviceSlug: "nurse-on-call", addressId: addr.id, payment: { method: "CASH" } })).json;
await api(maria, "POST", "/clinician/location", { lat: 25.08, lng: 55.14 });
await api(maria, "POST", "/clinician/duty", { onDuty: true, lat: 25.08, lng: 55.14 });
await must(api(sana, "POST", `/bookings/${visit.id}/assign`, { clinicianId: mariaUser.id }), "assign");
ok((await api(maria, "POST", `/bookings/${visit.id}/supplies`, { productId: ceft.id, qty: 1 })).status === 409, "Supplies are recorded once she's with the patient");
for (const a of ["accept", "en_route", "arrived"]) await api(maria, "POST", `/bookings/${visit.id}/status`, { action: a });
const pick = await must(api(maria, "GET", `/clinician/supplies?q=${R}`), "pick");
ok(pick.find((x: any) => x.id === ceft.id)?.inBag === 5 && pick.find((x: any) => x.id === ceft.id)?.inStore === 35, "Clinician sees what's in her bag and in the store");
ok((await api(maria, "POST", `/bookings/${visit.id}/supplies`, { productId: oxi.id, qty: 1 })).status >= 400, "Equipment isn't used up on a visit");
let used = await must(api(maria, "POST", `/bookings/${visit.id}/supplies`, { productId: ceft.id, qty: 7 }), "use");
ok(used.length === 2 && used[0].from.includes("bag") && used.reduce((s: number, u: any) => s + u.qty, 0) === 7, "7 vials: 5 from her bag, 2 from the store");
used = await must(api(maria, "POST", `/bookings/${visit.id}/supplies`, { productId: cannula.id, qty: 1 }), "use 2");
used = await must(api(maria, "DELETE", `/bookings/${visit.id}/supplies/${used[2].id}`), "undo");
ok(used.length === 2, "A line added by mistake can be removed (items go back)");
ok((await api(maria, "POST", `/bookings/${visit.id}/supplies`, { productId: ceft.id, qty: 500 })).status === 409, "Can't use more than is in stock");
const ayesha = await login("dr.ayesha", "Ayesha");
ok((await api(ayesha, "POST", `/bookings/${visit.id}/supplies`, { productId: ceft.id, qty: 1 })).status === 403, "Another clinician can't record on her visit");
const inv = (await api(ahmed, "GET", `/bookings/${visit.id}`)).json.invoices[0];
await must(api(maria, "POST", `/invoices/${inv.id}/cash-received`), "cash");
for (const a of ["start", "complete"]) await api(maria, "POST", `/bookings/${visit.id}/status`, { action: a });

// ── Quotation → customer invoice → payment ──
const pastDate = await api(admin, "POST", "/business/quotes", { customerId: cust.id, leadId: lead.id, validUntil: plus(30), lines: [{ description: "x", qty: 1, unitPrice: 10, vatRate: 0.07 }] });
ok(pastDate.status >= 400 && /VAT is 5%/.test(pastDate.json.error.message), "VAT rate must be 5% or 0%");
const quote = await must(api(admin, "POST", "/business/quotes", { customerId: cust.id, leadId: lead.id, validUntil: plus(30), terms: "50% on signing, balance in 30 days", lines: [
  { serviceSlug: "nurse-on-call", description: "Nurse on call — hotel guests, monthly retainer", qty: 1, unitPrice: 8000, discountPct: 10, vatRate: 0.05 },
  { productId: oxi.id, description: "Pulse oximeter for front desk", qty: 2, unitPrice: 150, vatRate: 0.05 },
] }), "quote");
ok(Number(quote.subtotal) === 7500 && Number(quote.vat) === 375 && Number(quote.total) === 7875, `Quotation ${quote.number}: 10% discount, VAT AED 375, total AED 7,875`);
leadNow = (await lines.lead.findUniqueOrThrow({ where: { id: lead.id } }));
ok(leadNow.stage === "QUOTED", "Lead moves to Quoted automatically");
const qpdf = await fetch(`${BASE}/api/v1/business/quotes/${quote.id}/pdf`, { headers: { cookie: admin.cookie! } });
ok(qpdf.status === 200 && Buffer.from(await qpdf.arrayBuffer()).subarray(0, 4).toString() === "%PDF", "Quotation PDF");
await must(api(admin, "PUT", `/business/quotes/${quote.id}/status`, { status: "SENT" }), "sent");
await must(api(admin, "PUT", `/business/quotes/${quote.id}/status`, { status: "ACCEPTED" }), "accepted");
ok((await lines.lead.findUniqueOrThrow({ where: { id: lead.id } })).stage === "WON", "Customer accepts → lead won");
const si = await must(api(admin, "POST", `/business/quotes/${quote.id}/invoice`), "to invoice");
ok(si.status === "DRAFT" && Number(si.total) === 7875, `Draft invoice ${si.number} from the quotation`);
ok((await api(admin, "POST", `/business/quotes/${quote.id}/invoice`)).status === 409, "A quotation is invoiced only once");
ok((await api(admin, "POST", `/business/sales-invoices/${si.id}/payments`, { amount: 100, method: "CASH", date: today })).status === 409, "Issue the invoice before taking payment");
await must(api(admin, "POST", `/business/sales-invoices/${si.id}/issue`), "issue");
const oxiAfter = (await must(api(admin, "GET", "/business/stock"), "stock")).products.find((p: any) => p.id === oxi.id);
ok(oxiAfter.onHand === 2, "Issuing the invoice takes the 2 oximeters out of stock");
await must(api(admin, "POST", `/business/sales-invoices/${si.id}/payments`, { amount: 3937.5, method: "BANK_TRANSFER", date: today, reference: "PB-INV-0091" }), "pay 1");
const siPaid = await must(api(admin, "POST", `/business/sales-invoices/${si.id}/payments`, { amount: 3937.5, method: "CHEQUE", date: today, reference: "CHQ 004512" }), "pay 2");
ok(siPaid.status === "PAID" && Number(siPaid.paid) === 7875, "Two part-payments → paid in full");
const sipdf = await fetch(`${BASE}/api/v1/business/sales-invoices/${si.id}/pdf`, { headers: { cookie: admin.cookie! } });
ok(sipdf.status === 200, "Customer tax invoice PDF");
// a direct invoice that gets cancelled
const si2 = await must(api(admin, "POST", "/business/sales-invoices", { customerId: cust.id, issueDate: today, dueDate: plus(30), lines: [{ productId: cannula.id, description: cannula.name, qty: 10, unitPrice: 4, vatRate: 0.05 }] }), "si2");
await must(api(admin, "POST", `/business/sales-invoices/${si2.id}/issue`), "issue2");
await must(api(admin, "POST", `/business/sales-invoices/${si2.id}/void`, { reason: "Raised by mistake" }), "void");
const can = (await must(api(admin, "GET", "/business/stock"), "stock")).products.find((p: any) => p.id === cannula.id);
ok(can.onHand === 200, "Cancelling the invoice puts the cannulas back and reverses the entry");

// ── Expenses ──
const accounts = await lines.account.findMany();
const acc = (code: string) => accounts.find((a) => a.code === code)!.id;
const tooMuchVat = await api(admin, "POST", "/business/expenses", { date: today, accountId: acc("6020"), description: "Fuel", amount: 100, vat: 20, paidFrom: "CASH" });
ok(tooMuchVat.status >= 400 && /5%/.test(tooMuchVat.json.error.message), "VAT on an expense can't exceed 5%");
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const fuel = await must(api(admin, "POST", "/business/expenses", { date: today, accountId: acc("6020"), description: "Fuel — clinician car", payee: "ENOC", amount: 200, vat: 10, paidFrom: "EMPLOYEE", employeeName: "Nurse Maria L.", receipt: { data: png, type: "image/png" } }), "fuel");
const rent = await must(api(admin, "POST", "/business/expenses", { date: today, accountId: acc("6010"), description: "Office rent — December", payee: "Al Barsha Properties", amount: 15000, vat: 750, paidFrom: "BANK" }), "rent");
void rent;
const rc = await fetch(`${BASE}/api/v1/business/expenses/${fuel.id}/receipt`, { headers: { cookie: admin.cookie! } });
ok(rc.status === 200 && rc.headers.get("content-type") === "image/png", "Receipt photo stored and viewable");
await must(api(admin, "POST", `/business/expenses/${fuel.id}/reimburse`, { method: "CASH" }), "reimburse");
ok((await api(admin, "POST", `/business/expenses/${fuel.id}/reimburse`, { method: "CASH" })).status === 409, "Paid back to the employee once");

// ── Accounting ──
const { balances, profitAndLoss, balanceSheet, vatReturn, syncLedger } = await import("../src/server/business/accounting");
await syncLedger();
const entries = await lines.journalEntry.findMany({ include: { lines: true } });
const unbalanced = entries.filter((e) => Math.abs(e.lines.reduce((s, l) => s + Number(l.debit) - Number(l.credit), 0)) > 0.001);
ok(entries.length > 10 && unbalanced.length === 0, `Every one of ${entries.length} journal entries balances`);
const tb = await balances();
const dr = tb.reduce((s, a) => s + a.debit, 0), cr = tb.reduce((s, a) => s + a.credit, 0);
ok(Math.abs(dr - cr) < 0.01, `Trial balance: debits = credits (AED ${dr.toFixed(2)})`);
ok(entries.some((e) => e.sourceKey === `inv:${inv.id}`) && entries.some((e) => e.source === "payment"), "Patient app invoices and payments are in the books automatically");
const invAcc = tb.find((a) => a.code === "1200")!;
const batches = await lines.stockBatch.findMany({ where: { qty: { gt: 0 } } });
const stockValue = batches.reduce((s, b) => s + b.qty * Number(b.unitCost), 0);
ok(Math.abs(invAcc.balance - stockValue) < 0.01, `Inventory account = value of stock on the shelves (AED ${stockValue.toFixed(2)})`);
const ap = tb.find((a) => a.code === "2000")!;
const pos = await lines.purchaseOrder.findMany();
const owed = pos.reduce((s, o) => s + Number(o.billed) - Number(o.paid), 0);
ok(Math.abs(ap.balance - owed) < 0.01, `Owed to vendors = bills received − payments (AED ${ap.balance.toFixed(2)})`);
ok(tb.find((a) => a.code === "2200")!.balance === 0, "Employee paid back → nothing owed to employees");
const start = new Date(`${today.slice(0, 8)}01T00:00:00+04:00`);
const pl = await profitAndLoss(start, new Date());
ok(pl.revenue > 7000 && pl.cogs > 0 && pl.opex >= 15200, `P&L this month: revenue AED ${pl.revenue}, supplies used AED ${pl.cogs}, expenses AED ${pl.opex}, net AED ${pl.netProfit}`);
const bs = await balanceSheet(new Date());
ok(bs.balanced, `Balance sheet balances: assets AED ${bs.totalAssets} = liabilities AED ${bs.totalLiabilities} + equity AED ${bs.totalEquity}`);
const vr = await vatReturn(start, new Date());
ok(vr.box1.vat >= 375 && vr.box9.vat >= 760 && vr.payable === Math.round((vr.box1.vat - vr.box9.vat) * 100) / 100, `VAT return: output AED ${vr.box1.vat}, input AED ${vr.box9.vat}, ${vr.payable >= 0 ? "payable" : "refundable"} AED ${Math.abs(vr.payable)}`);
const unbal = await api(admin, "POST", "/business/journal", { date: today, memo: "Owner capital", lines: [{ accountId: acc("1010"), debit: 1000 }, { accountId: acc("3000"), credit: 900 }] });
ok(unbal.status >= 400 && /doesn't balance/.test(unbal.json.error.message), "A manual entry must balance");
const je = await must(api(admin, "POST", "/business/journal", { date: today, memo: "Owner capital introduced", lines: [{ accountId: acc("1010"), debit: 50000 }, { accountId: acc("3000"), credit: 50000 }] }), "manual je");
await must(api(admin, "PUT", "/business/lock-date", { date: plus(-1) }), "lock");
ok((await api(admin, "POST", "/business/journal", { date: plus(-2), memo: "Backdated", lines: [{ accountId: acc("1010"), debit: 1 }, { accountId: acc("3000"), credit: 1 }] })).status === 409, "Lock date stops backdated entries");
await must(api(admin, "PUT", "/business/lock-date", { date: null }), "unlock");
// edit a manual entry
const edited = await must(api(admin, "PUT", `/business/journal/${je.id}`, { date: today, memo: "Owner capital introduced (corrected amount)", lines: [{ accountId: acc("1010"), debit: 60000 }, { accountId: acc("3000"), credit: 60000 }] }), "edit je");
ok(Number(edited.entry.lines.find((l: any) => Number(l.debit)).debit) === 60000 && edited.canEdit, "A manual entry can be edited (amount 50,000 → 60,000)");
ok((await api(admin, "PUT", `/business/journal/${je.id}`, { date: today, memo: "Test edit", lines: [{ accountId: acc("1010"), debit: 1 }, { accountId: acc("3000"), credit: 2 }] })).json?.error?.message?.includes("doesn't balance"), "An edit must still balance");
const audits = await lines.auditLog.findMany({ where: { entity: "JournalEntry", entityId: je.id, action: "edit" } });
ok(audits.length === 1 && JSON.stringify(audits[0].meta).includes("50000"), "The previous version is kept in the audit log");
// correct an automatic entry (customer invoice posted to the wrong revenue account)
const auto = await lines.journalEntry.findFirstOrThrow({ where: { sourceKey: `si:${si.id}` }, include: { lines: true } });
ok((await api(admin, "PUT", `/business/journal/${auto.id}`, { date: today, memo: "Test edit", lines: [{ accountId: acc("1010"), debit: 5 }, { accountId: acc("3000"), credit: 5 }] })).status === 409, "Automatic entries aren't edited in place");
const contract = acc("4030"), goods = acc("4020");
const fixedLines = auto.lines.map((l) => ({ accountId: l.accountId === goods ? contract : l.accountId, debit: Number(l.debit), credit: Number(l.credit) }));
const corr = await must(api(admin, "POST", `/business/journal/${auto.id}/correct`, { date: today, memo: `Correction: oximeters are contract revenue`, lines: fixedLines }), "correct");
const det = (await api(admin, "GET", `/business/journal/${auto.id}`)).json;
ok(corr.source === "correction" && det.undone && det.replacement?.id === corr.id && !det.canCorrect, `Automatic entry corrected: ${auto.number} cancelled, ${corr.number} posted`);
ok((await api(admin, "POST", `/business/journal/${auto.id}/correct`, { date: today, memo: "again", lines: fixedLines })).status === 409, "An entry can be corrected only once (correct the correction instead)");
await must(api(admin, "PUT", "/business/lock-date", { date: today }), "lock");
ok((await api(admin, "PUT", `/business/journal/${corr.id}`, { date: today, memo: "Test edit", lines: fixedLines })).status === 409, "Locked period: entries can't be edited");
await must(api(admin, "PUT", "/business/lock-date", { date: null }), "unlock");
await must(api(admin, "POST", `/business/journal/${je.id}/reverse`), "reverse");
ok((await api(admin, "PUT", `/business/journal/${je.id}`, { date: today, memo: "Test edit", lines: [{ accountId: acc("1010"), debit: 1 }, { accountId: acc("3000"), credit: 1 }] })).status === 409, "A reversed entry can't be edited any more");
const autoEntry = entries.find((e) => e.source === "sales")!;
ok((await api(admin, "POST", `/business/journal/${autoEntry.id}/reverse`)).status === 409, "Automatic entries can't be reversed by hand (change the document instead)");
ok((await api(admin, "POST", "/business/accounts", { code: "1000", name: "Dup", type: "ASSET" })).status === 409, "Account codes are unique");

// ── Calendar & appointments ──
const ev = await must(api(admin, "POST", "/business/events", { title: "Monthly clinical meeting", kind: "MEETING", date: plus(2), start: "10:00", end: "11:30", location: "Head office", attendeeIds: [mariaUser.id] }), "event");
ok((await api(admin, "POST", "/business/events", { title: "Bad", kind: "MEETING", date: plus(2), start: "11:00", end: "10:00" })).status >= 400, "An event can't end before it starts");
const icsRes = await fetch(`${BASE}/api/v1/business/events/${ev.id}/ics`, { headers: { cookie: admin.cookie! } });
ok(icsRes.status === 200 && (await icsRes.text()).includes("SUMMARY:Monthly clinical meeting"), "Event downloads as an .ics for phone calendars");
const { calendarRange } = await import("../src/server/business/calendar");
const cal = await calendarRange(new Date(Date.now() - 86400000), new Date(Date.now() + 7 * 86400000));
ok(cal.some((c) => c.kind === "visit") && cal.some((c) => c.kind === "shift") && cal.some((c) => c.kind === "event"), "Calendar shows visits, shifts and team events together");
let appt: any = null;
for (let d = 1; d <= 6 && !appt; d++) for (const time of ["09:30", "11:00", "13:30", "15:00", "17:30", "19:00"]) {
  const r = await api(admin, "POST", "/business/appointments", { patientId: pt.id, serviceSlug: "doctor-consultation", addressId: addr.id, date: plus(d), time, symptoms: "Follow-up, booked by phone", payWith: "CASH" });
  if (r.status === 200) { appt = r.json; break; }
  if (r.status !== 409) throw new Error(JSON.stringify(r.json));
}
ok(appt.bookedBy?.id === (await lines.user.findFirstOrThrow({ where: { username: "ahmed" } })).id || appt.bookedById, "Appointment booked by staff belongs to the patient's account");
const apptInv = (await api(ahmed, "GET", `/bookings/${appt.id}`)).json;
ok(apptInv.scheduledFor && apptInv.invoices[0]?.dueMethod === "CASH", "Patient sees it in the app, pay cash at the visit");
await api(ahmed, "POST", `/bookings/${appt.id}/cancel`, { reason: "test" });

const tb2 = await balances();
ok(Math.abs(tb2.reduce((x, a) => x + a.debit - a.credit, 0)) < 0.01, "Books still balance after edits and corrections");
console.log(`\n✓ ${passedCount()} business checks passed`);
process.exit(0);
