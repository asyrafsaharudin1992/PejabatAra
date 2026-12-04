import assert from 'node:assert/strict';
import { calculatePayslip, NO_INPUTS, type Adjustment } from '../src/lib/payrollRun.ts';

const staff = { basicSalary: 1800, fixedAllowances: [], maritalStatus: 'Single', spouseWorking: null, children: [], settings: { skbbk: true, hrdf: true }, joinDate: null, resignDate: null };
const run = (adjustments: Adjustment[]) => calculatePayslip(staff, { ...NO_INPUTS, adjustments }, { wages: 0, kwspRelief: 0, pcbPaid: 0, zakatPaid: 0 }, 2026, 12);
const plain = run([]), back = run([{ type: 'Back pay', amount: 200, note: '' }]), net = run([{ type: 'Net correction', amount: 200, note: '' }]), other = run([{ type: 'Other', amount: 200, note: '' }]);
// Back pay is a wage for KWSP and PERKESO, as in Infotech; HRDF stays on the basic salary.
assert.deepEqual([back.gross, back.kwspWage, back.socsoWage, back.hrdf], [2000, 2000, 2000, plain.hrdf]);
assert.ok(back.kwspEmployee > plain.kwspEmployee && back.socsoEmployee >= plain.socsoEmployee && back.net < net.net);
// A nett correction and other additions carry no contributions.
for (const out of [net, other]) assert.deepEqual([out.gross, out.kwspWage, out.socsoWage, out.kwspEmployee], [2000, plain.kwspWage, plain.socsoWage, plain.kwspEmployee]);
assert.equal(net.net, Math.round((plain.net + 200) * 100) / 100);
// Back pay taken off is a deduction and does not lower the wage.
assert.equal(run([{ type: 'Back pay', amount: -100, note: '' }]).kwspWage, plain.kwspWage);
console.log('Back pay checks passed.');
