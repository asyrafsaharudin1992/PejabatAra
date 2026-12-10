import type { ReactNode } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Employee } from './HRProfiles';
import { card, input } from './AssessmentStaff';
import { AMOUNT_KEYS, emptyPreviousEmployment, emptyTaxDetails, type PreviousEmployment } from './lib/hrTaxDetails';

const AMOUNT_LABELS: Record<typeof AMOUNT_KEYS[number], string> = { totalSalary: 'Total Salary Paid', totalEpf: 'Total EPF Paid', totalPcb: 'Total MTD/PCB Paid', totalSocso: 'Total SOCSO Paid', totalEis: 'Total EIS Paid', totalSkbbk: 'Total SKBBK Paid', totalZakat: 'Total Zakat Paid' };

const dateLabel = (date?: string | null) => date ? date.split('-').reverse().join('/') : '—';
const yesNo = (value: boolean) => value ? 'YES' : 'NO';
// Same lists as Infotech's Tax Details tab.
const RESIDENT_TYPES = ['None', 'Normal Remuneration', 'Returning Expert Program', 'Knowledge Worker At Specific Region(Iskandar)', 'Position C-Suites'];
const EMPLOYEE_STATUSES: [string, string][] = [['Management of the organization', 'Management of the organization'], ['Permanent', 'Permanent'], ['Contract', 'Contract'], ['Part-time', 'Part time'], ['Intern', 'Interns'], ['Others', 'Others']];
const CHILD_CATEGORIES = ['NONE', 'Under 18 or In Education', 'Over 18 - In Education (Included Certificate/Matriculation)', 'Over 18 - In Education Diploma Level onwards (Malaysia) / Degree level onwards (outside Malaysia)', 'Disabled', 'Disabled – In Higher Education', 'Other'];
const SPOUSE_LABELS = { single: 'Single', working: 'Married with working spouse,divorce,widowed,single with adopted child', nonworking: 'Married with not-working Spouse' } as const;
const spouseKey = (e: Employee): keyof typeof SPOUSE_LABELS => e.maritalStatus === 'Married' && e.spouseWorking === false ? 'nonworking' : e.maritalStatus === 'Single' || !e.maritalStatus ? 'single' : 'working';

export function HRTaxDetails({ employee: e, onChange, reveal = false }: { employee: Employee; onChange?: (employee: Employee) => void; reveal?: boolean }) {
  const details = e.taxDetails || emptyTaxDetails();
  const payroll = e.payroll || {};
  const setPayroll = (key: string, value: string | boolean) => onChange?.({ ...e, payroll: { ...payroll, [key]: value } });
  const setDetails = (patch: Partial<typeof details>) => onChange?.({ ...e, taxDetails: { ...details, ...patch } });
  const field = (label: string, value: string, control?: ReactNode) => <div><span className="mb-1.5 block text-xs font-bold text-slate-700">{label}</span>{control || <p className="text-sm text-slate-700">{value || '—'}</p>}</div>;
  const bool = (label: string, value: boolean, change: (next: boolean) => void) => field(label, yesNo(value), onChange ? <select aria-label={label} className={input} value={String(value)} onChange={(event) => change(event.target.value === 'true')}><option value="false">NO</option><option value="true">YES</option></select> : undefined);
  const previous = details.previousEmployment || emptyPreviousEmployment();
  const setPrevious = (patch: Partial<PreviousEmployment>) => setDetails({ previousEmployment: { ...previous, ...patch } });
  const none = { category: 'NONE', percentage: null as number | null };
  const rows = details.childExemptions.length || !onChange ? details.childExemptions : [none];
  const updateRows = (next: typeof rows) => setDetails({ childExemptions: next });
  const patchRow = (index: number, patch: Partial<typeof none>) => updateRows(rows.map((row, at) => at === index ? { ...row, ...patch } : row));
  const residentType = String(payroll.taxType ?? 'Normal Remuneration');
  const status = EMPLOYEE_STATUSES.some(([value]) => value === e.employmentType) ? EMPLOYEE_STATUSES : [...EMPLOYEE_STATUSES, [e.employmentType, e.employmentType] as [string, string]];
  return <section className={`${card} lg:col-span-2`}>
    <h3 className="font-semibold">Tax Details</h3>
    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {field('PCB No.', reveal || onChange ? e.taxNo : e.taxNo ? '••••' : '—', onChange ? <input aria-label="PCB No." className={input} value={e.taxNo} onChange={(event) => onChange({ ...e, taxNo: event.target.value })} /> : undefined)}
      {bool('Resident Status', payroll.taxResident !== false, (next) => setPayroll('taxResident', next))}
      {field('Resident Type', residentType, onChange ? <select aria-label="Resident Type" className={input} value={residentType} onChange={(event) => setPayroll('taxType', event.target.value)}>{[...RESIDENT_TYPES, ...(RESIDENT_TYPES.includes(residentType) ? [] : [residentType])].map((value) => <option key={value}>{value}</option>)}</select> : undefined)}
      {bool('Tax Disable Person', details.disabled === true, (next) => setDetails({ disabled: next }))}
      {field('Tax Spouse Status', SPOUSE_LABELS[spouseKey(e)], onChange ? <select aria-label="Tax Spouse Status" className={input} value={spouseKey(e)} onChange={(event) => { const value = event.target.value as keyof typeof SPOUSE_LABELS; if (value === 'single') onChange({ ...e, maritalStatus: 'Single', spouseWorking: null }); else if (value === 'nonworking') onChange({ ...e, maritalStatus: 'Married', spouseWorking: false }); else onChange({ ...e, maritalStatus: e.maritalStatus === 'Divorced' || e.maritalStatus === 'Widowed' ? e.maritalStatus : 'Married', spouseWorking: e.maritalStatus === 'Divorced' || e.maritalStatus === 'Widowed' ? null : true }); }}><option value="single">{SPOUSE_LABELS.single}</option><option value="working">{SPOUSE_LABELS.working}</option><option value="nonworking">{SPOUSE_LABELS.nonworking}</option></select> : undefined)}
      {bool('Tax Spouse Disabled', details.spouseDisabled === true, (next) => setDetails({ spouseDisabled: next }))}
      {field('Employee Status', status.find(([value]) => value === e.employmentType)?.[1] || e.employmentType, onChange ? <select aria-label="Employee Status" className={input} value={e.employmentType} onChange={(event) => onChange({ ...e, employmentType: event.target.value })}>{status.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select> : undefined)}
      {field('Date of Retirement / End of Contract', dateLabel(e.retirementDate), onChange ? <input aria-label="Date of Retirement / End of Contract" type="date" className={input} value={e.retirementDate || ''} onChange={(event) => onChange({ ...e, retirementDate: event.target.value || null })} /> : undefined)}
    </div>
    {onChange ? <label className="mt-4 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={typeof payroll.pcbApplied === 'boolean' ? payroll.pcbApplied : true} onChange={(event) => setPayroll('pcbApplied', event.target.checked)} />Apply MTD/PCB in salary</label> : <p className="mt-4 text-sm text-slate-700">Apply MTD/PCB in salary: {yesNo(typeof payroll.pcbApplied === 'boolean' ? payroll.pcbApplied : true)}</p>}
    {(() => {
      const flag = (key: string, label: string, fallback: boolean) => onChange ? <label className="mt-3 flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={typeof payroll[key] === 'boolean' ? Boolean(payroll[key]) : fallback} onChange={(event) => setPayroll(key, event.target.checked)} />{label}</label> : <p className="mt-3 text-sm text-slate-700">{label}: {yesNo(typeof payroll[key] === 'boolean' ? Boolean(payroll[key]) : fallback)}</p>;
      return <div className="mt-2">{flag('socsoInPcb', 'Include SOCSO into PCB', false)}{flag('zakatInsteadOfPcb', 'Pay ZAKAT instead of PCB', false)}<div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{field('Zakat Acc No', String(payroll.zakatAccNo || ''), onChange ? <input aria-label="Zakat Acc No" className={input} value={String(payroll.zakatAccNo || '')} onChange={(event) => setPayroll('zakatAccNo', event.target.value)} /> : undefined)}{field('LHDN EmployeeCode', String(payroll.lhdnEmployeeCode || ''), onChange ? <input aria-label="LHDN EmployeeCode" className={input} value={String(payroll.lhdnEmployeeCode || '')} onChange={(event) => setPayroll('lhdnEmployeeCode', event.target.value)} /> : undefined)}</div></div>;
    })()}
    <div className="mt-6 border-t border-slate-100 pt-4">
      <h4 className="text-sm font-semibold">Child Details for Tax Exemption</h4>
      <p className="mt-1 text-xs text-slate-500">Categories and percentages are kept for HR reference. Payroll child relief uses the children recorded under Family.</p>
      <div className="mt-3 overflow-x-auto"><table className="no-stack w-full text-left text-sm"><thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="p-2">Category</th><th className="p-2">Percentage</th>{onChange && <><th className="p-2 text-center">Add</th><th className="p-2 text-center">Delete</th></>}</tr></thead><tbody>
        {!rows.length && <tr><td className="p-2">NONE</td><td className="p-2">NONE</td></tr>}
        {rows.map((child, index) => <tr key={index}><td className="min-w-[240px] p-2">{onChange ? <select aria-label={`Child tax category ${index + 1}`} className={input} value={child.category} onChange={(event) => { const category = event.target.value; patchRow(index, category.toUpperCase() === 'NONE' ? { category, percentage: null } : { category, percentage: child.percentage ?? 100 }); }}>{[...CHILD_CATEGORIES, ...(CHILD_CATEGORIES.includes(child.category) ? [] : [child.category])].map((value) => <option key={value}>{value}</option>)}</select> : child.category}</td><td className="min-w-[150px] p-2">{onChange ? <select aria-label={`Child tax percentage ${index + 1}`} className={input} value={child.percentage ?? ''} disabled={child.category.toUpperCase() === 'NONE'} onChange={(event) => patchRow(index, { percentage: event.target.value === '' ? null : Number(event.target.value) })}><option value="">NONE</option><option value="0">0%</option><option value="50">50%</option><option value="100">100%</option></select> : child.percentage === null ? 'NONE' : `${child.percentage}%`}</td>{onChange && <><td className="p-2 text-center"><button type="button" aria-label={`Add child tax exemption after ${index + 1}`} disabled={rows.length >= 20} className="rounded-lg p-2 text-[#0b587b] hover:bg-slate-50 disabled:opacity-40" onClick={() => updateRows([...rows.slice(0, index + 1), { ...none }, ...rows.slice(index + 1)])}><Plus className="h-4 w-4" /></button></td><td className="p-2 text-center"><button type="button" aria-label={`Delete child tax exemption ${index + 1}`} className="rounded-lg p-2 text-rose-500 hover:bg-rose-50" onClick={() => updateRows(rows.filter((_, at) => at !== index))}><Trash2 className="h-4 w-4" /></button></td></>}</tr>)}
      </tbody></table></div>
    </div>
    <div className="mt-6 border-t border-slate-100 pt-4">
      <h4 className="text-sm font-semibold">Previous Employment Details</h4>
      <p className="mt-1 text-xs text-slate-500">Income and deductions from an earlier employer in the same year. Previous employment TP1 deduction details are kept under MTD/PCB → TP1 Form.</p>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {([['companyName', 'Previous Company Name'], ['companyAddress', 'Previous Company Address'], ['employerNumber', 'Previous Company Employer Number'], ['financialYear', 'Financial Year'], ['incomeTaxNumber', 'Previous Company Income Tax Number']] as [keyof PreviousEmployment, string][]).map(([key, label]) => field(label, String(previous[key] || ''), onChange ? <input aria-label={label} className={input} inputMode={key === 'financialYear' ? 'numeric' : undefined} value={String(previous[key] ?? '')} onChange={(event) => setPrevious({ [key]: key === 'financialYear' ? Number(event.target.value.replace(/\D/g, '').slice(0, 4)) || 0 : event.target.value } as Partial<PreviousEmployment>)} /> : undefined))}
        {AMOUNT_KEYS.map((key) => field(AMOUNT_LABELS[key], previous[key].toFixed(2), onChange ? <input aria-label={AMOUNT_LABELS[key]} className={input} inputMode="decimal" value={previous[key]} onChange={(event) => setPrevious({ [key]: Number(event.target.value.replace(/[^0-9.]/g, '')) || 0 } as Partial<PreviousEmployment>)} /> : undefined))}
      </div>
    </div>
  </section>;
}
