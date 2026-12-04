import assert from 'node:assert/strict';
import { finalPayValueDate, incentiveStillDue, isFinalPay, leaverClaimMonths, leftInPeriod, payslipHeld, proratedSalary } from '../src/lib/payrollRun.ts';
import { cleanAdjustments } from '../api/_payslip-sheet.ts';

// December 2026 is paid for 20/11 to 19/12: a last day of 25/11 is 6 of 30 days.
assert.equal(leftInPeriod('2026-11-25', 2026, 12), true);
assert.equal(leftInPeriod('2026-11-25', 2026, 11), false);
assert.equal(leftInPeriod('2026-12-19', 2026, 12), true);
assert.equal(leftInPeriod('2026-12-20', 2026, 12), false);
assert.equal(leftInPeriod(null, 2026, 12), false);
const pay = proratedSalary(1800, 2026, 12, null, '2026-11-25');
assert.deepEqual([pay.worked, pay.total, pay.amount], [6, 30, 360]);
// Infotech: last day 02/10 in the period to 19/10 is 13 days of 30, RM1,841 giving RM797.77.
const infotech = proratedSalary(1841, 2026, 10, null, '2026-10-02');
assert.deepEqual([infotech.worked, infotech.total, infotech.amount], [13, 30, 797.77]);
assert.equal(finalPayValueDate('2026-11-29'), '2026-12-02');
assert.equal(isFinalPay({ finalPay: { lastDay: '2026-11-25' } }), true);
assert.equal(isFinalPay({ net: 1 }), false);
assert.equal(isFinalPay(null), false);
// Held from the staff member until HR publishes it; monthly payslips are never held.
assert.equal(payslipHeld({ finalPay: { lastDay: '2026-11-25' } }), true);
assert.equal(payslipHeld({ finalPay: { lastDay: '2026-11-25', publishedAt: '2026-11-28T00:00:00Z' } }), false);
assert.equal(payslipHeld({ net: 1 }), false);
assert.equal(payslipHeld(null), false);
console.log('Final pay checks passed.');

// A leaver's incentive on the final pay: only claim months whose 16th has not come; the incentive run pays what is left.
assert.deepEqual(leaverClaimMonths('2026-11-25', '2026-12-04'), ['2026-11']);
assert.deepEqual(leaverClaimMonths('2026-12-05', '2026-12-08'), ['2026-11', '2026-12']);
assert.deepEqual(leaverClaimMonths('2027-01-03', '2027-01-05'), ['2026-12', '2027-01']);
assert.deepEqual(leaverClaimMonths('2026-11-25', '2026-12-16'), []);
assert.deepEqual([incentiveStillDue(150, 100), incentiveStillDue(100, 100), incentiveStillDue(80, 100)], [50, 0, 0]);
assert.deepEqual(cleanAdjustments([{ type: 'Incentive', amount: 100, note: 'x', source: 'finalpay-incentive', claimMonth: '2026-11' }])[0], { type: 'Incentive', amount: 100, note: 'x', source: 'finalpay-incentive', claimMonth: '2026-11' });
assert.equal('source' in cleanAdjustments([{ type: 'Other', amount: 100, note: 'x', source: 'finalpay-incentive', claimMonth: '2026-11' }])[0], false);
console.log('Leaver incentive checks passed.');
