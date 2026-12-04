import assert from 'node:assert/strict';
import { calculatePayslip, NO_INPUTS, type Adjustment } from '../src/lib/payrollRun.ts';
import { summaryLine } from '../src/lib/payrollSummaryPdf.ts';

// Additions / Deductions lines must show in the report, and the columns must add up to the gross.
const staff = { basicSalary: 1800, fixedAllowances: [], maritalStatus: 'Single', spouseWorking: null, children: [], settings: {}, joinDate: null, resignDate: '2026-11-25' };
const adjustments: Adjustment[] = [{ type: 'Back pay', amount: 98.54, note: '' }, { type: 'Bonus', amount: 100, note: '' }, { type: 'Advance', amount: -50, note: '' }];
const inputs = { ...NO_INPUTS, adjustments };
const out = calculatePayslip(staff, inputs, { wages: 0, kwspRelief: 0, pcbPaid: 0, zakatPaid: 0 }, 2026, 12);
const line = summaryLine({ code: 'X', name: 'X', company: 'KJ', basicSalary: 1800, inputs, out });
assert.deepEqual([line.totSal, line.allow, line.bonus, line.ded], [360, 98.54, 100, -50]);
assert.equal(Math.round((line.totSal + line.ot + line.shift + line.restPh + line.allow + line.noPay + line.bonus) * 100) / 100, line.gross);
console.log('Payroll summary line checks passed.');
