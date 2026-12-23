/** Unit tests for the pure business rules (no database needed):  npm run test:unit */
import { test } from "node:test";
import assert from "node:assert/strict";
import { doseSchedule } from "../src/server/services/prescriptions";
import { autoFlag } from "../src/server/services/labs";
import { normalizePhone } from "../src/server/services/auth";
import { money, totals } from "../src/server/services/billing";
import { distanceKm, etaMinutes } from "../src/server/services/geo";
import { localMidnight } from "../src/server/services/shifts";
import { checkPassword } from "../src/server/services/staff";

const dubai = (iso: string) => new Date(`${iso}+04:00`);

test("dose schedule: 3× daily for 5 days = 15 doses at Dubai clock times", () => {
  const d = doseSchedule({ times: ["08:00", "14:00", "20:00"], weekdays: [], durationDays: 5, startDate: dubai("2026-12-08T00:00:00"), asNeeded: false });
  assert.equal(d.length, 15);
  assert.equal(d[0].toISOString(), dubai("2026-12-08T08:00:00").toISOString());
  assert.equal(d[14].toISOString(), dubai("2026-12-12T20:00:00").toISOString());
});

test("dose schedule: weekly on Fridays for 8 weeks = 8 doses, all Fridays", () => {
  const d = doseSchedule({ times: ["09:00"], weekdays: [5], durationDays: 56, startDate: dubai("2026-12-08T00:00:00"), asNeeded: false });
  assert.equal(d.length, 8);
  for (const x of d) assert.equal(new Date(x.getTime() + 4 * 3600000).getUTCDay(), 5);
});

test("dose schedule: as-needed medicines have no alarms", () => {
  assert.equal(doseSchedule({ times: [], weekdays: [], durationDays: 3, startDate: new Date(), asNeeded: true }).length, 0);
});

test("lab flags follow the reference range", () => {
  assert.equal(autoFlag(13.4, 4, 11), "HIGH");
  assert.equal(autoFlag(14, 20, 45), "LOW");
  assert.equal(autoFlag(12.6, 12, 15.5), "NORMAL");
  assert.equal(autoFlag(24, null, 5), "HIGH");
  assert.equal(autoFlag(41, 50, null), "LOW");
  assert.equal(autoFlag(null, 1, 2), "NORMAL");
});

test("UAE phone numbers normalise to E.164", () => {
  for (const raw of ["0501234567", "501234567", "971501234567", "+971 50 123 4567", "00971501234567"]) assert.equal(normalizePhone(raw), "+971501234567");
  assert.throws(() => normalizePhone("12"));
});

test("invoice totals and VAT", () => {
  assert.deepEqual(totals([{ unitPrice: 100, qty: 1 }, { unitPrice: 80, qty: 1 }]), { subtotal: 180, vat: 0, total: 180, vatRate: 0 });
});

test("balance with partial insurance cover, co-pay and refunds", () => {
  const base = { total: 340, payments: [] as { status: string; amount: number }[], refunds: [] as { status: string; amount: number }[], claims: [] as { status: string; approvedAmount: number | null }[] };
  assert.equal(money(base).balance, 340);
  const partial = { ...base, claims: [{ status: "PARTIAL", approvedAmount: 272 }] };
  assert.equal(money(partial).balance, 68);
  const paidShare = { ...partial, payments: [{ status: "SUCCEEDED", amount: 68 }] };
  assert.equal(money(paidShare).balance, 0);
  const insurerPaid = { ...base, claims: [{ status: "PAID", approvedAmount: 272 }], payments: [{ status: "SUCCEEDED", amount: 68 }, { status: "SUCCEEDED", amount: 272 }] };
  assert.equal(money(insurerPaid).balance, 0);
  assert.equal(money(insurerPaid).refundable, 340);
  const refunded = { ...base, total: 199, payments: [{ status: "SUCCEEDED", amount: 199 }], refunds: [{ status: "COMPLETED", amount: 50 }, { status: "PENDING", amount: 20 }] };
  assert.equal(money(refunded).refundable, 129);
  assert.equal(money({ ...base, claims: [{ status: "SUBMITTED", approvedAmount: null }] }).claimOpen, true);
});

test("distance and ETA (Dubai Marina → Al Barsha)", () => {
  const km = distanceKm(25.0805, 55.1403, 25.0941, 55.2003);
  assert.ok(km > 5.5 && km < 7, `km=${km}`);
  assert.ok(etaMinutes(25.0805, 55.1403, 25.0941, 55.2003) >= 12);
  assert.equal(etaMinutes(25.1, 55.2, 25.1, 55.2), 1);
});

test("shift dates use Dubai midnight", () => {
  assert.equal(localMidnight("2026-12-09").toISOString(), "2026-12-08T20:00:00.000Z");
});

test("staff password policy", () => {
  assert.throws(() => checkPassword("short1"));
  assert.throws(() => checkPassword("onlyletterslong"));
  assert.doesNotThrow(() => checkPassword("Pearl-Harbour-88"));
});
