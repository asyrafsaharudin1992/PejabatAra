import assert from 'node:assert/strict';
import { cp22aIncome } from '../src/lib/payrollRun';

// Infotech slip: the leave line is inside the gross, it moves from row 1 to row 2, once.
assert.deepEqual(cp22aIncome([{ figures: { source: 'Infotech', gross: 1000, allowances: [{ name: 'Annual Leave Payment', amount: 65.38 }] } }]), { salary: 934.62, leave: 65.38 });
// The Final Pay addition is not in the taxable gross: row 1 is not reduced.
assert.deepEqual(cp22aIncome([{ figures: { gross: 1200, nonTaxable: 200 }, inputs: { adjustments: [{ type: 'Annual leave payment', amount: 200, note: 'Annual leave payment 3 days' }] } }]), { salary: 1000, leave: 200 });
// Typed by HR as back pay: in the gross, so it is treated like the Infotech line. Other back pay stays in row 1.
assert.deepEqual(cp22aIncome([{ figures: { gross: 2000 }, inputs: { adjustments: [{ type: 'Back pay', amount: 207.69, note: 'Annual Leave Pay (3 days)' }, { type: 'Back pay', amount: 100, note: 'Salary arrears' }] } }]), { salary: 1792.31, leave: 207.69 });
// A leave deduction is a negative row 2.
assert.deepEqual(cp22aIncome([{ figures: { gross: 900 }, inputs: { annualLeaveDeduction: 62 } }]), { salary: 900, leave: -62 });
console.log('cp22a income ok');
