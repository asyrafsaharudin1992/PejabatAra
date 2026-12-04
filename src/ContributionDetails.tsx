import { X } from 'lucide-react';
import { adjustmentTotals, backPay, calculatePayslip, payPeriod, type PayInputs, type PayStaff, type PayYtd } from './lib/payrollRun';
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
  add('Nationality', (person.nationality || '—').toUpperCase());
  // The EPF table, line for line as Infotech's Contribution Details.
  if (kind === 'EPF') {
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
  add('Age', age);
  // The parts of a wage are listed only when they add up to the wage on the payslip.
  const wage = (label: string, saved: number, parts: [string, number][]) => {
    if (Math.abs(parts.reduce((sum, [, value]) => sum + value, 0) - saved) < 0.015) for (const [name, value] of parts) { if (value || name === parts[0][0]) add(name, value); }
    else add('Make-up of the wage', 'As saved on the payslip');
    add(label, saved);
  };
  if (kind === 'SOCSO' || kind === 'EIS' || kind === 'SKBBK') {
    const applies = kind === 'SOCSO' ? on('socsoEmployed', true) : kind === 'EIS' ? on('eis', true) : on('skbbk', false);
    if (!applies) add(`${kind} for this staff`, 'Not applied (payroll settings on the profile)');
    wage(`${kind} wages`, out.socsoWage, [['Gross wages', out.gross], ['(−) Allowances not counted', -total(fixed.filter((item) => !item.type?.perkeso))], ['(−) Additions not counted (not back pay)', -cents((inputs.otherAllowance || 0) + extra - back)], ['(−) Annual leave deduction', -leaveCut]]);
    if (out.socsoWage > 200) { add('Wage ceiling', 6000); add('Middle of the RM100 wage band', Math.ceil(Math.min(out.socsoWage, 6000) / 100 - 1e-9) * 100 - 50); }
    add('Rate on the band middle', kind === 'SOCSO' ? 'Employer 1.75%, employee 0.5%' : kind === 'EIS' ? '0.2% each' : 'Employee 0.75%');
    if (kind === 'SKBBK') add('Employee SKBBK', out.skbbk);
    else { add(`Employee ${kind}`, kind === 'SOCSO' ? out.socsoEmployee : out.eisEmployee); add(`Employer ${kind}`, kind === 'SOCSO' ? out.socsoEmployer : out.eisEmployer); }
  } else if (kind === 'HRDF') {
    if (!on('hrdf', false)) add('HRDF for this staff', 'Not applied (payroll settings on the profile)');
    add('Basic salary after unpaid leave', out.basic); add('Rate (employer only)', '1%'); add('Employer HRDF', out.hrdf);
  } else {
    if (!on('pcbApplied', true) || !on('taxResident', true)) add('PCB for this staff', 'Not applied (payroll settings on the profile)');
    add('Gross wages', out.gross); add('(−) Not taxed (incentive and exempt allowances)', -(out.nonTaxable || 0)); add('Taxable wages this month', cents(out.gross - (out.nonTaxable || 0)));
    add('Wages earlier this year', person.ytd.wages); add('EPF relief used earlier (limit 4,000)', person.ytd.kwspRelief); add('EPF this month', out.kwspEmployee);
    add('PCB paid earlier this year', person.ytd.pcbPaid); add('Zakat this year', person.ytd.zakatPaid); add('Months after this one', String(12 - month));
    add('Marital status', person.maritalStatus || '—'); add('Spouse working', person.spouseWorking == null ? '—' : person.spouseWorking ? 'Yes' : 'No'); add('Children on the profile', String(person.children.length));
    add('Projected chargeable income for the year', out.chargeable || 0); add('MTD/PCB this month', out.pcb);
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
