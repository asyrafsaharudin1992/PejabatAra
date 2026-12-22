import assert from 'node:assert/strict';
import { calculatePayslip, leavePayment, NO_INPUTS, type PayStaff, type PayYtd } from '../src/lib/payrollRun.js';

// Infotech: 3 days at 2300 = 88.46 x 3 = 265.38; 1 day at 1700 = 65.38 (Al-Hada's slip).
assert.equal(leavePayment(2300, 3), 265.38);
assert.equal(leavePayment(1700, 1), 65.38);
assert.equal(leavePayment(2300, 0), 0);
assert.equal(leavePayment(2300, -2), 0);

// The line is an addition: it is in the gross and not in KWSP, PERKESO or EIS (Al-Hada's slip: contributions on salary and OT only).
const staff = { basicSalary: 1700, fixedAllowances: [], maritalStatus: 'Single', spouseWorking: true, children: [], settings: {}, joinDate: '2026-09-01', resignDate: '2026-10-12', salaryChanges: [] } as unknown as PayStaff;
const ytd: PayYtd = { wages: 0, kwspRelief: 0, pcbPaid: 0, zakatPaid: 0 };
const without = calculatePayslip(staff, NO_INPUTS, ytd, 2026, 10);
const withLine = calculatePayslip(staff, { ...NO_INPUTS, adjustments: [{ type: 'Annual leave payment', amount: 65.38, note: 'Annual leave payment 1 day (2026)', source: 'finalpay-leave' }] }, ytd, 2026, 10);
assert.equal(Math.round((withLine.gross - without.gross) * 100) / 100, 65.38);
assert.equal(withLine.kwspEmployee, without.kwspEmployee);
assert.equal(withLine.socsoEmployee, without.socsoEmployee);
assert.equal(withLine.eisEmployee, without.eisEmployee);
// Not taxed for PCB either (Infotech ALPAY: PCB no): the PCB is the same with or without the line, and it is not in the taxable wages of the year.
assert.equal(withLine.pcb, without.pcb);
assert.equal(withLine.nonTaxable, 65.38);
assert.equal(withLine.ytdAfter.wages, without.ytdAfter.wages);
console.log('Annual leave payment checks passed.');
