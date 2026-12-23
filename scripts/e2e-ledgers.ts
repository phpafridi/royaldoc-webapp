/**
 * Ledgers: every receivable / payable line belongs to a supplier, customer, employee or insurer,
 * party balances add up to the control accounts, and hand-made entries land in the right ledger.
 * Run against a running server:  npm run test:ledgers
 */
import { BASE, ok, staffLogin } from "./e2e-flow";

type S = { token?: string; cookie?: string; csrf?: string } | null;
async function api(s: S, method: string, path: string, body?: unknown) {
  const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { "content-type": "application/json", origin: BASE, ...(s?.cookie ? { cookie: s.cookie, "x-csrf-token": s.csrf ?? "" } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const { db } = await import("../src/server/db");
const { partySummaries, partyStatement, openDocuments } = await import("../src/server/business/ledgers");
const { balances, syncLedger } = await import("../src/server/business/accounting");

const admin = await staffLogin("admin@theroyaldoctor.com", "Admin");
const lab = await staffLogin("lab@theroyaldoctor.com", "Lab");
await syncLedger();
const all = { from: new Date("2000-01-01T00:00:00+04:00"), to: new Date(Date.now() + 86400000) };
const byKey = async (key: string) => (await db.account.findUnique({ where: { key } }))!;
const balOf = async (key: string) => { const a = await byKey(key); return (await balances(undefined, all.to)).find((b) => b.id === a.id)?.balance ?? 0; };

// 1. Nothing on a receivable / payable account is left without its party
const control = ["ar", "ins_ar", "ap", "emp_payable", "salaries_payable", "emp_advance"];
const orphans = await db.journalLine.count({ where: { partyType: null, account: { key: { in: control } } } });
ok(orphans === 0, `Every receivable / payable line is linked to a supplier, customer, employee or insurer (${orphans} unlinked)`);

// 2. Party ledgers add up to the accounts
const close = (a: number, b: number) => Math.abs(a - b) < 0.01;
const v = await partySummaries("VENDOR", all);
ok(close(v.total.balance, await balOf("ap")), `Suppliers' balances (${v.total.balance}) = Accounts payable (${await balOf("ap")})`);
const c = await partySummaries("CUSTOMER", all);
ok(close(c.total.balance, await balOf("ar")), `Customers' balances (${c.total.balance}) = Accounts receivable (${await balOf("ar")})`);
const i = await partySummaries("INSURER", all);
ok(close(i.total.balance, await balOf("ins_ar")), `Insurers' balances (${i.total.balance}) = Insurance receivable (${await balOf("ins_ar")})`);
const e = await partySummaries("EMPLOYEE", all);
const empAccts = (await balOf("emp_payable")) + (await balOf("salaries_payable")) - (await balOf("emp_advance"));
ok(close(e.total.balance, empAccts), `Employees' balances (${e.total.balance}) = owed to staff + salaries payable − advances (${empAccts})`);

// 3. A supplier statement: running balance ends at what's owed, open bills match purchase orders
const top = v.rows.find((r) => r.balance > 0) ?? v.rows[0];
const st = await partyStatement("VENDOR", top.id, undefined, all.to);
ok(close(st.closing, top.balance) && close(st.rows.at(-1)?.running ?? 0, st.closing), `${top.name}: statement closes at ${st.closing}, same as the list`);
const docs = await openDocuments("VENDOR", top.id);
const poOpen = (await db.purchaseOrder.findMany({ where: { vendorId: top.id, status: { not: "CANCELLED" } } })).reduce((s, p) => s + Number(p.billed) - Number(p.paid), 0);
ok(close(docs.reduce((s, d) => s + d.open, 0), poOpen), `Open bills for ${top.name} = unpaid purchase orders (${poOpen.toFixed(2)})`);
const mid = new Date((st.rows[0]?.date.getTime() ?? Date.now()) + 1000);
const part = await partyStatement("VENDOR", top.id, mid, all.to);
ok(close(part.opening + part.up - part.down, st.closing), "A statement from a later date carries the earlier lines as its opening balance");

// 4. A hand-made entry with a supplier picked shows in their ledger; reversing it takes it out
const ap = await byKey("ap"), capital = await db.account.findFirst({ where: { code: "3000" } });
const before = top.balance;
const posted = await api(admin, "POST", "/business/journal", { date: new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10), memo: "Opening balance owed to supplier (test)", lines: [{ accountId: capital!.id, debit: 250, credit: 0 }, { accountId: ap.id, debit: 0, credit: 250, partner: top.name, partyType: "VENDOR", partyId: top.id }] });
ok(posted.status === 200 || posted.status === 201, `Manual entry with a supplier picked is posted (${posted.status})`);
const after = (await partySummaries("VENDOR", { ...all, q: top.name })).rows.find((r) => r.id === top.id)!;
ok(close(after.balance, before + 250), `${top.name} now shows ${after.balance} (was ${before})`);
ok((await api(admin, "POST", `/business/journal/${posted.json.id}/reverse`)).status < 300, "The manual entry is reversed");
const back = (await partySummaries("VENDOR", { ...all, q: top.name })).rows.find((r) => r.id === top.id)!;
ok(close(back.balance, before), `…and the supplier's balance is back to ${before}`);

// 5. Search, and who may see it
const s = await partySummaries("VENDOR", { ...all, q: top.name.slice(0, 5) });
ok(s.rows.some((r) => r.id === top.id), `Searching "${top.name.slice(0, 5)}" finds the supplier`);
const page = await fetch(`${BASE}/admin/accounting/party/vendor/${top.id}`, { headers: { cookie: lab.cookie ?? "" }, redirect: "manual" });
ok(page.status !== 200 || !(await page.text()).includes("Supplier ledger"), "Non-admin staff can't open ledgers");

console.log("\nAll ledger checks passed ✓");
process.exit(0);
