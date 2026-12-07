import assert from 'node:assert/strict';
import { withRecalculation } from '../src/lib/payrollRun.js';

// Payslip 1 is what was paid, payslip 2 what it should have been; reports let HR choose, and only a locked slip that was worked out again changes.
const paid = { gross: 2600, net: 2296.15, kwspEmployee: 286 };
const locked = { status: 'locked', result: { ...paid, recalculated: { gross: 2548.39, net: 2248.54, kwspEmployee: 282 } } };

assert.equal(withRecalculation(paid, locked).gross, 2548.39, 'payslip 2 by default');
assert.equal(withRecalculation(paid, locked, true).kwspEmployee, 282);
assert.equal(withRecalculation(paid, locked, false).gross, 2600, 'payslip 1 keeps what was paid');
assert.equal(withRecalculation(paid, { status: 'draft', result: locked.result }).gross, 2600, 'a draft slip is not changed');
assert.equal(withRecalculation(paid, { status: 'locked', result: paid }).gross, 2600, 'no recalculation saved: unchanged');
assert.equal(withRecalculation(paid, null).net, 2296.15);
console.log('Payslip 1 / payslip 2 choice checks passed.');
