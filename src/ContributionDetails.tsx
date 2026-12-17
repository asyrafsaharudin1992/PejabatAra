import { X } from 'lucide-react';
import { adjustmentTotals, backPay, calculatePayslip, payPeriod, pcbInputOf, type PayInputs, type PayStaff, type PayYtd } from './lib/payrollRun';
import { pcbWorking, taxBand } from './lib/payrollStatutory';
import { allowanceType } from './lib/payrollAllowances';

// The eye beside a contribution in Salary adjustment (as in Infotech's Contribution Details): the wage it was worked on, how that wage is made up,
// the rate or band, and the amounts. A locked payslip whose saved wage differs from today's make-up shows the saved figures only.
export type ContributionKind = 'EPF' | 'EIS' | 'SOCSO' | 'SKBBK' | 'MTD/PCB' | 'HRDF';
type Out = ReturnType<typeof calculatePayslip>;
const fmt = (value: number) => value.toFixed(2);
const cents = (value: number) => Math.round(value * 100) / 100;

type Person = PayStaff & { ytd: PayYtd; nationality?: string; dateOfBirth?: string | null };
// Age as Infotech writes it, years.months (29 years 7 months is 29.07), at the end of the pay period.
export function ageAt(born: string | null | undefined, date: string) {
  if (!born) return '—';
  const months = (Number(date.slice(0, 4)) - Number(born.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(born.slice(5, 7)) - (date.slice(8, 10) < born.slice(8, 10) ? 1 : 0);
  return `${Math.floor(months / 12)}.${String(months % 12).padStart(2, '0')}`;
}

export function contributionLines(kind: ContributionKind, person: Person, inputs: PayInputs, out: Out, year: number, month: number) {
  const s = person.settings as Record<string, unknown>;
  const on = (key: string, fallback: boolean) => typeof s[key] === 'boolean' ? s[key] as boolean : fallback;
  const rows: [string, string][] = [];
  const add = (label: string, value: number | string) => rows.push([label, typeof value === 'number' ? fmt(value) : value]);
  const fixed = person.fixedAllowances.map((item) => ({ ...item, type: allowanceType(item.name) }));
  const total = (list: { amount: number }[]) => cents(list.reduce((sum, item) => sum + item.amount, 0));
  const leaveCut = inputs.annualLeaveDeduction || 0, back = backPay(inputs.adjustments), extra = adjustmentTotals(inputs.adjustments).add;
  const age = ageAt(person.dateOfBirth, payPeriod(year, month).to), rate = typeof s.epfRate === 'number' ? s.epfRate : 11;
  // The EPF table, line for line as Infotech's Contribution Details.
  if (kind === 'EPF') {
    add('Nationality', (person.nationality || '—').toUpperCase());
    const local = /^malaysia/i.test(person.nationality || ''), employer = out.kwspWage <= 5000 ? 13 : 12;
    add('EPF Group', local && rate === 11 && Number(age) < 60 ? 'Group1 Phase1' : '—'); add('Age', age);
    add('Employee EPF %', rate.toFixed(2)); add('Employer EPF %', employer.toFixed(2));
    add('Total Salary - ((NPL Days) + (NPL Hours))', out.basic); add('Total Rest & PH Day Amount', out.restPh);
    // Back pay and shift pay count for EPF, so they sit with the EPF allowances. Taken from the saved wage, so a locked slip adds up too.
    const allowance = cents(Math.max(0, out.kwspWage - out.basic - out.restPh + Math.min(leaveCut, out.basic)));
    add('EPF Allowance Total', allowance);
    if (leaveCut) add('(−) Annual Leave Deduction', leaveCut);
    add('EPF Bonus Total', 0); add('Bonus', adjustmentTotals((inputs.adjustments || []).filter((item) => item.type === 'Bonus')).add); add('Fixed Rate', 0);
    add('Normal Remuneration EPF Wages(K1 Wages)', out.kwspWage); add('Additional Remuneration EPF Wages(KT Wages)', 0);
    add('Employee Voluntary %', 0); add('Employer Voluntary %', 0);
    add('Current Employee EPF Amount', out.kwspEmployee); add('Current Employer EPF Amount', out.kwspEmployer);
    return rows;
  }
  // The parts of a wage are listed only when they add up to the wage on the payslip.
  const wage = (label: string, saved: number, parts: [string, number][]) => {
    if (Math.abs(parts.reduce((sum, [, value]) => sum + value, 0) - saved) < 0.015) for (const [name, value] of parts) { if (value || name === parts[0][0]) add(name, value); }
    else add('Make-up of the wage', 'As saved on the payslip');
    add(label, saved);
  };
  const yesNo = (value: boolean) => value ? 'YES' : 'NO';
  const socsoParts: [string, number][] = [['Gross wages', out.gross], ['(−) Allowances not counted', -total(fixed.filter((item) => !item.type?.perkeso))], ['(−) Additions not counted (not back pay)', -cents((inputs.otherAllowance || 0) + extra - back)], ['(−) Annual leave deduction', -leaveCut]];
  if (kind === 'EIS') {
    add('EIS Enabled', yesNo(on('eis', true))); add('Age', age);
    wage('Salary Component (Total Salary − (Unpaid Days + Unpaid Hours) + OT + Allowance (EIS) + (Total Rest & PH Day))', out.socsoWage, socsoParts);
    add('Current Period Employee Contribution', out.eisEmployee); add('Current Period Employer Contribution', out.eisEmployer);
    // One pay period a month, so nothing was paid in earlier periods of the same month.
    add('Total Employee Contribution (Current Period + Previous Periods Total)', out.eisEmployee); add('Total Employer Contribution (Current Period + Previous Periods Total)', out.eisEmployer);
  } else if (kind === 'SOCSO' || kind === 'SKBBK') {
    const label = `${kind} Wages (Total Salary + OT Amount + SOCSO Allowances + (Total Rest & PH Day) − (NPL Days + NPL Hours))`;
    if (kind === 'SKBBK') add('SKBBK Enabled', yesNo(on('skbbk', false))); else add('SOCSO Enabled', yesNo(on('socsoEmployed', true)));
    wage(label, out.socsoWage, socsoParts);
    if (kind === 'SOCSO') add('SOCSO Capping Amount', Math.min(out.socsoWage, 6000));
    add('SOCSO Category', Number(age) < 60 ? 'Employment Injury Scheme and Invalidity Scheme' : 'Employment Injury Scheme only (the amounts are not yet adjusted for age 60 and above)'); add('Age', age);
    if (kind === 'SOCSO') {
      add('Total Salary after unpaid leave', out.basic); add('Total OT Amount', out.ot); add('SOCSO Allowance Amount', total(fixed.filter((item) => item.type?.perkeso)));
      add('Nation Code', /^malaysia/i.test(person.nationality || '') ? 'MAL' : (person.nationality || '—').toUpperCase());
      add('Employee SOCSO Amount', out.socsoEmployee); add('Employer SOCSO Amount', out.socsoEmployer);
    } else { add('SOCSO Allowance Amount', total(fixed.filter((item) => item.type?.perkeso))); add('Employee SKBBK Amount', out.skbbk); }
  } else if (kind === 'HRDF') {
    add('HRDF Enabled', yesNo(on('hrdf', false))); add('Wages used for HRDF Calculation (basic salary after unpaid leave)', out.basic); add('HRDF Percentage', '1.00'); add('Employer HRDF Amount', out.hrdf);
  } else if (kind === 'MTD/PCB') {
    // Every figure of the LHDN formula for this month, from the same working that sets the PCB on the payslip.
    const applied = on('pcbApplied', true) && on('taxResident', true), married = person.maritalStatus === 'Married';
    const taxable = cents(out.gross - (out.nonTaxable || 0)), input = pcbInputOf(person, person.ytd, taxable, out.kwspEmployee, year, month), w = pcbWorking(input), band = taxBand(Math.max(0, w.chargeable));
    const left = input.monthsLeft, k2 = left ? cents(w.k2Total / left) : 0, child = input.children || 0;
    add('Resident', yesNo(on('taxResident', true))); add('Resident Type', 'Normal Remuneration');
    add('Emp MTD Category Type', !married ? '1 (SINGLE)' : person.spouseWorking === false ? '2 (MARRIED AND NON-WORKING SPOUSE)' : '3 (MARRIED AND WORKING SPOUSE)');
    if (!applied) add('PCB for this staff', 'Not applied (payroll settings on the profile)');
    add('Qualified EPF Exemption', 4000); add('Balance Month', String(left)); add('Individual Rebate', input.individual ?? 9000); add('Spouse Rebate', input.spouse ?? 0); add('No of qualified child', String(child));
    add('Eligible TP1 Total Deduction amount for this month', 0); add('Lp Current Month', 0);
    add('Y Total accumulated Wages', input.earnedBefore); add('K Total Contributed KWSP (counted up to 4,000)', w.kBefore); add('Y1 Current Month Ordinary Wages', input.thisMonth); add('K1 Current Month Contributed KWSP', w.k1);
    add('Y2 Estimate Following Month Ordinary Wages', left ? input.nextMonth : 0); add('K2 Estimate Remaining Qualified KWSP (per month)', k2); add('Yt Additional Remuneration', 0); add('Kt Estimated Remaining Qualified KWSP', 0);
    add('N Balance Month', String(left)); add('D Individual Rebate', input.individual ?? 9000); add('S Spouse Rebate', input.spouse ?? 0); add('Q Qualified Child Rebate', input.perChild ?? 2000); add('C No of qualified Child', String(child));
    add('Lp Accumulated Tax Relief', 0); add('Lp1 Current Month Tax Relief', 0); add('Z (Accumulated Zakat Contribution)', person.ytd.zakatPaid); add('X (PCB paid earlier this year)', person.ytd.pcbPaid);
    add('Find (P)', w.chargeable); add('Rate (R)', band.r.toFixed(4)); add('First Charge (M)', band.m); add('Tax Rate (B)', band.b);
    add('Net MTD', applied ? out.pcb : 0);
  }
  return rows;
}

// How the EPF amounts come from the wage: the band, then the rate on the top of the band.
export function epfCalculation(out: Out, settings: Record<string, unknown>) {
  if (out.kwspWage <= 0) return [];
  const step = out.kwspWage <= 5000 ? 20 : 100, band = Math.ceil(out.kwspWage / step - 1e-9) * step;
  const rate = typeof settings.epfRate === 'number' ? settings.epfRate : 11, employer = out.kwspWage <= 5000 ? 13 : 12;
  return [`Wages ${fmt(out.kwspWage)} falls in the RM${step} band up to ${fmt(band)}.`, `Employee: ${rate}% × ${fmt(band)} = ${fmt(band * rate / 100)}, rounded up to ${fmt(out.kwspEmployee)}.`, `Employer: ${employer}% × ${fmt(band)} = ${fmt(band * employer / 100)}, rounded up to ${fmt(out.kwspEmployer)}.`];
}

// The "Calculation" lines under the table for EIS, SOCSO, SKBBK, HRDF and PCB: what rate is applied to what, and how the amount shown comes out.
export function contributionCalculation(kind: ContributionKind, person: Person, inputs: PayInputs, out: Out, year: number, month: number) {
  const s = person.settings as Record<string, unknown>, on = (key: string, fallback: boolean) => typeof s[key] === 'boolean' ? s[key] as boolean : fallback;
  if (kind === 'EPF') return epfCalculation(out, s);
  if (kind === 'EIS' || kind === 'SOCSO' || kind === 'SKBBK') {
    if (!(kind === 'EIS' ? on('eis', true) : kind === 'SOCSO' ? on('socsoEmployed', true) : on('skbbk', false)) || out.socsoWage <= 0) return [];
    const counted = Math.min(out.socsoWage, 6000);
    if (counted <= 200) return [`Wages ${fmt(out.socsoWage)} are in the lowest part of the official table, where each band has its own listed amount.`];
    const middle = Math.ceil(counted / 100 - 1e-9) * 100 - 50;
    const note = out.socsoWage > 6000 ? ` (wages above 6,000.00 count as 6,000.00)` : '';
    if (kind === 'EIS') return [`Wages ${fmt(out.socsoWage)}${note} fall in the RM100 band whose middle is ${fmt(middle)}.`, `Employee: 0.2% × ${fmt(middle)} = ${fmt(middle * 0.002)}, taken as ${fmt(out.eisEmployee)}. Employer: the same, ${fmt(out.eisEmployer)}.`];
    if (kind === 'SOCSO') return [`Wages ${fmt(out.socsoWage)}${note} fall in the RM100 band whose middle is ${fmt(middle)}.`, `Employee: 0.5% × ${fmt(middle)} = ${fmt(middle * 0.005)}, taken as ${fmt(out.socsoEmployee)}. Employer: 1.75% × ${fmt(middle)} = ${fmt(middle * 0.0175)}, taken as ${fmt(out.socsoEmployer)} (to the nearest 5 sen).`];
    return [`Wages ${fmt(out.socsoWage)}${note} fall in the RM100 band whose middle is ${fmt(middle)}.`, `Employee: 0.75% × ${fmt(middle)} = ${fmt(middle * 0.0075)}, taken as ${fmt(out.skbbk)} (to the nearest 5 sen). The employer pays nothing.`];
  }
  if (kind === 'HRDF') return on('hrdf', false) ? [`Wages used for HRDF: ${fmt(out.basic)}.`, `HRDF Percentage: 1.00, include HRDF contribution: YES.`, `HRDF Amount = ${fmt(out.basic)} × 1.00 / 100 = ${fmt(out.hrdf)}, paid by the employer only.`] : [];
  if (!on('pcbApplied', true) || !on('taxResident', true)) return [];
  const taxable = cents(out.gross - (out.nonTaxable || 0)), input = pcbInputOf(person, person.ytd, taxable, out.kwspEmployee, year, month), w = pcbWorking(input), band = taxBand(Math.max(0, w.chargeable)), n = input.monthsLeft;
  return [
    'P = [∑(Y − K) + (Y1 − K1) + (Y2 − K2) × n + (Yt − Kt)] − [D + S + Q × C + (∑Lp + Lp1)]',
    `P = [${fmt(input.earnedBefore - w.kBefore)} + ${fmt(input.thisMonth - w.k1)} + ${fmt(input.nextMonth * n - w.k2Total)} + 0.00] − ${fmt(w.relief)} = ${fmt(w.chargeable)}`,
    'MTD = [(P − M) × R + B − (Z + X)] / (n + 1)',
    `Tax on P = (${fmt(Math.max(0, w.chargeable))} − ${fmt(band.m)}) × ${band.r} + ${fmt(band.b)} = ${fmt((Math.max(0, w.chargeable) - band.m) * band.r + band.b)}${w.tax === 0 ? ', so the tax is 0.00' : ''}`,
    `MTD = [${fmt(w.tax)} − (${fmt(person.ytd.zakatPaid)} + ${fmt(person.ytd.pcbPaid)})] / ${n + 1} = ${fmt(w.left / (n + 1))}, taken to the next 5 sen: ${fmt(w.pcb)}`,
    ...(Math.abs(w.pcb - out.pcb) >= 0.05 ? [`This month was paid ${fmt(out.pcb)} in Infotech: it estimated the wages of the coming months differently from this month's wages, so its figure is not the same as this working.`] : []),
  ];
}

export function ContributionDetails({ kind, title, rows, calculation = [], onClose }: { kind: ContributionKind; title: string; rows: [string, string][]; calculation?: string[]; onClose: () => void }) {
  return <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-900/60 p-3" onClick={onClose}>
    <div role="dialog" aria-label={`${kind} contribution details`} onClick={(event) => event.stopPropagation()} className="flex max-h-full w-full max-w-[1050px] flex-col overflow-hidden rounded-lg bg-white shadow-xl">
      <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3"><h3 className="mr-auto text-lg font-semibold text-slate-800">Contribution Details <span className="block text-xs font-normal text-slate-400">{kind} · {title}</span></h3><button type="button" aria-label="Close" onClick={onClose} className="grid h-9 w-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button></div>
      <div className="overflow-auto p-2"><table className="no-stack w-full border border-slate-800 text-left text-[13px] text-slate-700"><thead><tr className="font-bold text-slate-900"><th className="px-3 py-2">Description</th><th className="w-[26%] px-3 py-2">Value</th></tr></thead>
        <tbody>{rows.map(([label, value]) => <tr key={label} className="border-b border-slate-200"><td className="px-3 py-2">{label}</td><td className="px-3 py-2 tabular-nums">{value}</td></tr>)}</tbody></table>
        {calculation.length > 0 && <div className="px-1 py-3 text-[13px] text-slate-600"><h4 className="mb-1 text-base text-slate-500">{kind} Calculation:</h4>{calculation.map((text) => <p key={text}>{text}</p>)}</div>}</div>
      <div className="flex justify-end border-t border-slate-200 p-3"><button type="button" onClick={onClose} className="h-9 rounded-md bg-[#1f3864] px-6 text-sm font-bold text-white">OK</button></div>
    </div>
  </div>;
}
