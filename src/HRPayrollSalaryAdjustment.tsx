import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { officeFetch } from './lib/officeApi';
import { ADJUSTMENT_TYPES, NO_INPUTS, adjustmentTotals, calculatePayslip, finalPayValueDate, isFinalPay, leftInPeriod, payPeriod, proratedSalary, type Adjustment, type PayInputs, type PayStaff, type PayYtd, runMonths } from './lib/payrollRun';
import { card } from './AssessmentStaff';
import { PayFlag, payFlagOf } from './PayFlag';
import { FinalPay, LeaversReport } from './HRFinalPay';
import { ContributionDetails, contributionCalculation, contributionLines, type ContributionKind } from './ContributionDetails';

// Payroll > Salary adjustment: one person's pay for one month on a single screen, laid out like Infotech's Monthly Activity > Salary Adjustment
// (salary, additions and deductions, OT, unpaid, shift, rest day and public holiday, total wages, contributions). Everything is worked out live
// with the same calculation as Pay run; Update saves that person's draft, so Pay run, the payslip and the files follow it. A locked month is read only.
type Person = PayStaff & { nationality?: string; dateOfBirth?: string | null; earlierLocked?: boolean; id: string; company: string; employeeCode: string; fullName: string; status?: string; ytd: PayYtd; attendanceRestPh?: { restDays: number; phDays: number }; attendanceUnpaid?: number; attendanceOt?: { ot10?: number; ot15?: number; ot20?: number; ot30?: number }; payslip: { status: 'draft' | 'locked'; inputs: PayInputs; result?: Record<string, unknown> } | null };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const API = '/api/status?resource=hr';
const field = 'h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm';
const fmt = (value: number) => value.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (value: string) => value.split('-').reverse().join('-');

function Box({ title, children }: { title: string; children: ReactNode }) {
  return <div className="rounded-2xl border border-slate-200 p-4"><h3 className="mb-3 border-b border-slate-100 pb-2 text-base font-semibold text-[#14233b]">{title}</h3>{children}</div>;
}
function Row({ label, children, strong = false }: { label: string; children?: ReactNode; strong?: boolean }) {
  return <div className={`flex items-center justify-between gap-3 py-1.5 text-sm ${strong ? 'font-bold text-[#14233b]' : 'text-slate-600'}`}><span>{label}</span><span className="text-right tabular-nums">{children}</span></div>;
}

export function HRPayrollSalaryAdjustment({ onError }: { onError: (message: string) => void }) {
  const [{ year, month }, setPeriod] = useState({ year: 2026, month: 11 });
  const [staff, setStaff] = useState<Person[] | null>(null);
  const [id, setId] = useState('');
  const [inputs, setInputs] = useState<PayInputs>(NO_INPUTS);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [leaversOnly, setLeaversOnly] = useState(false);
  const [comparison, setComparison] = useState(false);
  const [note, setNote] = useState('');
  const [detail, setDetail] = useState<ContributionKind | null>(null);
  const load = async (keep = '') => {
    setStaff(null); setNote('');
    try {
      const data = await (await officeFetch(`${API}&action=payroll_month&year=${year}&month=${month}`)).json();
      if (data.error) throw new Error(data.error);
      setStaff(data.staff); setComparison(Boolean(data.comparison));
      const pick = data.staff.find((person: Person) => person.id === (keep || id)) || data.staff[0];
      if (pick) { setId(pick.id); setInputs({ ...NO_INPUTS, ...(pick.payslip?.inputs || {}) }); }
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to load the month.'); setStaff([]); }
  };
  useEffect(() => { void load(); }, [year, month]);
  const leavers = (staff || []).filter((person) => leftInPeriod(person.resignDate, year, month));
  // A leaver is done once their payslip for the month is locked (as final pay, or with the month).
  const waiting = leavers.filter((person) => person.payslip?.status !== 'locked').length;
  const list = useMemo(() => (staff || []).filter((person) => (!leaversOnly || leftInPeriod(person.resignDate, year, month)) && (!search || `${person.fullName} ${person.employeeCode}`.toLowerCase().includes(search.toLowerCase()))), [staff, search, leaversOnly, month]);
  const person = (staff || []).find((item) => item.id === id) || null;
  const choose = (next: Person | undefined) => { if (!next) return; setId(next.id); setInputs({ ...NO_INPUTS, ...(next.payslip?.inputs || {}) }); setNote(''); };
  // With only resigned staff listed, the person on screen is always one of them (also after changing month).
  useEffect(() => { if (leaversOnly && list.length && !list.some((item) => item.id === id)) choose(list[0]); }, [leaversOnly, list]);
  const step = (by: number) => { const at = list.findIndex((item) => item.id === id); choose(list[Math.min(list.length - 1, Math.max(0, at + by))]); };
  const locked = person?.payslip?.status === 'locked';
  const out = useMemo(() => {
    if (!person) return null;
    const fresh = calculatePayslip(person, locked ? NO_INPUTS : inputs, person.ytd, year, month);
    return locked && person.payslip?.result ? { ...fresh, ...person.payslip.result } as typeof fresh : fresh;
  }, [person, inputs, locked, year, month]);
  const dirty = person ? JSON.stringify({ ...NO_INPUTS, ...(person.payslip?.inputs || {}) }) !== JSON.stringify(inputs) : false;
  const set = (patch: Partial<PayInputs>) => setInputs((current) => ({ ...current, ...patch }));
  const num = (key: keyof PayInputs) => (event: ChangeEvent<HTMLInputElement>) => set({ [key]: Number(event.target.value) || 0 } as Partial<PayInputs>);
  const lines = inputs.adjustments || [];
  const editLines = (next: Adjustment[]) => set({ adjustments: next });
  const fill = () => {
    if (!person) return;
    const found = { ot10: person.attendanceOt?.ot10 || 0, ot15: person.attendanceOt?.ot15 || 0, ot20: person.attendanceOt?.ot20 || 0, ot30: person.attendanceOt?.ot30 || 0, restDays: person.attendanceRestPh?.restDays || 0, phDays: person.attendanceRestPh?.phDays || 0, unpaidDays: person.attendanceUnpaid || 0 };
    const changed = Object.entries(found).some(([key, value]) => (Number(inputs[key as keyof typeof found]) || 0) !== value);
    set(found);
    const range = payPeriod(year, month), span = `${dmy(range.from)} to ${dmy(range.to)}`;
    setNote(changed ? 'OT, rest and public holiday days and unpaid days filled from Attendance and Leave. Check them, then press Update.'
      : Object.values(found).some(Boolean) ? `The figures already match Attendance and Leave for ${span}. Nothing changed.`
      : `No approved OT, rest or public holiday days or unpaid leave for ${span}. Nothing to fill.`);
  };
  const update = async () => {
    if (!person) return;
    setBusy(true); setNote('');
    try {
      const body = { year, month, lock: false, items: [{ employeeId: person.id, inputs: { ...inputs, adjustments: lines.filter((item) => Number(item.amount) !== 0) } }] };
      const response = await officeFetch(`${API}&action=payroll_save`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Unable to save.');
      await load(person.id); setNote(`Updated ${person.fullName}. Pay run and the payslip now follow it.`);
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save.'); }
    setBusy(false);
  };
  const cash = (value: number) => show ? fmt(value) : '••••';
  const period = payPeriod(year, month);
  const earned = person ? proratedSalary(person.basicSalary, year, month, person.joinDate, person.resignDate, person.salaryChanges) : null;
  // Infotech shows the salary before a raise as Basic and the by-the-day share of the raise as Increment; a joiner or leaver's missing days are a separate line.
  // A raise on the first day of the period counts too (the whole raise is the increment).
  const raises = person ? (person.salaryChanges || []).filter((item) => item.date >= period.from && item.date <= period.to).sort((a, b) => a.date.localeCompare(b.date)) : [];
  const startSalary = person ? (raises.length ? raises[0].from : person.basicSalary) : 0;
  const wholePeriod = person && earned ? proratedSalary(person.basicSalary, year, month, null, null, person.salaryChanges).amount : 0;
  // The amounts as the pay run works them out (days before a raise use the old salary). A locked slip saved without them was worked out at the latest salary.
  const saved = locked ? person?.payslip?.result as { otByRate?: Record<string, number>; noPay?: number } | undefined : undefined;
  const worked = person ? calculatePayslip(locked ? { ...person, salaryChanges: [], workDays: [] } : person, inputs, person.ytd, year, month) : null;
  const otAmounts: Record<string, number> = saved?.otByRate || worked?.otByRate || {};
  const extra = adjustmentTotals(lines.map((item) => ({ ...item, amount: Number(item.amount) || 0 })));
  const unpaid = saved?.noPay ?? worked?.noPay ?? 0;
  // A locked month shows the basic pay that was actually paid (the saved slip), and the increment as what was paid above the salary before the raise; a draft
  // shows what the pay run will pay.
  const savedBasic = locked ? Number(person?.payslip?.result?.basic) || 0 : 0;
  const totalSalary = savedBasic ? Math.round((savedBasic + unpaid) * 100) / 100 : earned?.amount || 0;
  const wholeMonth = !!earned && earned.worked >= earned.total;
  const increment = !raises.length ? 0 : Math.round(((savedBasic && wholeMonth ? totalSalary : wholePeriod) - startSalary) * 100) / 100;
  const partial = earned ? Math.round((totalSalary - startSalary - increment) * 100) / 100 : 0;
  // Where the month was worked out again (payslip 2), Salary details shows the correct figures, with what was paid underneath.
  const again = locked ? person?.payslip?.result?.recalculated as { basic?: number; noPay?: number; net?: number } | undefined : undefined;
  const correctTotal = again ? Math.round(((Number(again.basic) || 0) + (Number(again.noPay) || 0)) * 100) / 100 : 0;
  const netDifference = again ? Math.round(((Number(person?.payslip?.result?.net) || 0) - (Number(again.net) || 0)) * 100) / 100 : 0;
  const otRows: [keyof PayInputs, string][] = [['ot10', '1.0'], ['ot15', '1.5'], ['ot20', '2.0'], ['ot30', '3.0']];
  const ro = locked || !show;

  return <section className={`${card} space-y-4`}>
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-[220px] flex-1"><h2 className="text-lg font-semibold">Salary adjustment</h2><p className="text-sm text-slate-500">One person's pay for the month on one screen, like Infotech. Change the figures and the totals follow; press <b>Update</b> to save. Press <b>Show amounts</b> first (the figures are private).</p></div>
      <label className="text-xs font-bold text-slate-600">Month<select aria-label="Month" value={`${year}-${String(month).padStart(2, '0')}`} onChange={(event) => { const [y, m] = event.target.value.split('-').map(Number); setPeriod({ year: y, month: m }); }} className={`${field} mt-1 block h-10`}>{runMonths().map((item) => <option key={item.key} value={item.key}>{MONTHS[item.month - 1]} {item.year}</option>)}</select></label>
      <button type="button" onClick={() => setShow(!show)} className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#0b587b]">{show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}{show ? 'Hide amounts' : 'Show amounts'}</button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" aria-label="Previous" onClick={() => step(-1)} className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-[#0b587b]"><ChevronLeft className="h-4 w-4" /></button>
      <button type="button" aria-label="Next" onClick={() => step(1)} className="grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-[#0b587b]"><ChevronRight className="h-4 w-4" /></button>
      <input aria-label="Search staff" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or code" className={`${field} h-10 w-48`} />
      <select aria-label="Staff" value={id} onChange={(event) => choose((staff || []).find((item) => item.id === event.target.value))} className={`${field} h-10 min-w-[260px] flex-1`}>{list.map((item) => <option key={item.id} value={item.id}>{leftInPeriod(item.resignDate, year, month) && item.payslip?.status === 'locked' ? '✓ ' : ''}{payFlagOf(item.payslip?.result) ? '⚑ ' : ''}{item.employeeCode} · {item.fullName}</option>)}</select>
      <button type="button" aria-pressed={leaversOnly} onClick={() => { const next = !leaversOnly; setLeaversOnly(next); if (next && leavers.length && !leavers.some((item) => item.id === id)) choose(leavers[0]); }} className={`h-10 rounded-xl border px-3 text-sm font-semibold ${leaversOnly ? 'border-rose-600 bg-rose-600 text-white' : 'border-slate-200 bg-white text-rose-700'}`}>Resigned this period ({leavers.length}){leavers.length > 0 && ` · ${waiting ? `${waiting} not locked` : 'all locked'}`}</button>
    </div>
    {leaversOnly && leavers.length > 0 && <LeaversReport key={`${year}-${month}-${leavers.map((item) => item.id).join()}`} year={year} month={month} monthName={MONTHS[month - 1]} shown={show} onError={onError} leavers={leavers.map((item) => {
      const isLocked = item.payslip?.status === 'locked' && Boolean(item.payslip.result);
      const saved = { ...NO_INPUTS, ...(item.payslip?.inputs || {}) };
      const fresh = item.payslip ? calculatePayslip(item, isLocked ? NO_INPUTS : saved, item.ytd, year, month) : null;
      const figures = fresh && isLocked ? { ...fresh, ...item.payslip!.result } as typeof fresh : fresh;
      return { id: item.id, fullName: item.fullName, employeeCode: item.employeeCode, locked: isLocked, report: figures ? { code: item.employeeCode, name: item.fullName, company: item.company, basicSalary: item.basicSalary, inputs: saved, out: figures } : null };
    })} />}
    {leaversOnly && staff && !leavers.length && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Nobody's last day falls in this pay period. Set the last day on the staff profile, or choose another month.</p>}
    {!staff ? <p className="text-sm text-slate-500">Loading…</p> : !person || !out || !earned ? <p className="text-sm text-slate-500">No staff found for this month.</p> : <>
      {leftInPeriod(person.resignDate, year, month) && <p className="rounded-xl bg-rose-50 p-3 text-center text-sm font-semibold text-rose-700">Resigned staff. Last day: {dmy(person.resignDate as string)}</p>}
      <div className="rounded-2xl bg-[#f4fafd] p-4">
        <p className="text-lg font-bold text-[#14233b]">{person.employeeCode} : {person.fullName} <span className="ml-2 text-xs font-semibold text-emerald-600">{person.status || 'Active'}{locked ? ' · locked' : ''}</span><PayFlag kind={payFlagOf(person.payslip?.result)} /></p>
        <div className="mt-2 grid gap-x-6 gap-y-1 text-sm text-slate-600 sm:grid-cols-2">
          <span>Company: <b>{person.company}</b></span>
          <span>Join date: <b>{person.joinDate ? dmy(person.joinDate) : '—'}</b>{person.resignDate && <> · Last day: <b>{dmy(person.resignDate)}</b></>}</span>
          <span>Pay group: <b>{String(person.settings.payGroup || '—')}</b></span>
          <span>EPF: <b>Staff {typeof person.settings.epfRate === 'number' ? person.settings.epfRate : 11}%</b></span>
          <span>Pay period: <b>{dmy(period.from)} to {dmy(period.to)}</b></span>
          <span>Working days: <b>{earned.worked}</b> of {earned.total} · Monthly salary: <b>{cash(person.basicSalary)}</b></span>
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Box title="Additions / Deductions">
          <p className="mb-2 text-xs text-slate-500">Use + to add to the pay and − to take off (back pay, bonus, advance, director fee, incentive). Back pay is contributed (KWSP, PERKESO, EIS) like salary; use Net correction for a nett difference whose contributions were already filed.</p>
          {!lines.length && <p className="py-2 text-sm text-slate-400">No information found</p>}
          {lines.map((item, index) => <div key={index} className="mb-2 flex flex-wrap items-center gap-2">
            <select aria-label="Type" disabled={ro} value={item.type} onChange={(event) => editLines(lines.map((row, at) => at === index ? { ...row, type: event.target.value } : row))} className={field}>{ADJUSTMENT_TYPES.map((name) => <option key={name}>{name}</option>)}</select>
            <input aria-label="Amount (+ add, - take off)" disabled={ro} type="number" step="0.01" value={show ? item.amount || '' : ''} placeholder={show ? 'Amount' : '••••'} onChange={(event) => editLines(lines.map((row, at) => at === index ? { ...row, amount: Number(event.target.value) || 0 } : row))} className={`${field} w-28 text-right`} />
            <input aria-label="Note" disabled={ro} maxLength={60} value={item.note} onChange={(event) => editLines(lines.map((row, at) => at === index ? { ...row, note: event.target.value } : row))} placeholder="Note (on the payslip)" className={`${field} min-w-[120px] flex-1`} />
            {!ro && <button type="button" aria-label="Remove line" onClick={() => editLines(lines.filter((_, at) => at !== index))} className="grid h-9 w-9 place-items-center rounded-lg text-rose-600 hover:bg-rose-50"><Trash2 className="h-4 w-4" /></button>}
          </div>)}
          {!ro && <button type="button" onClick={() => editLines([...lines, { type: 'Back pay', amount: 0, note: '' }])} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-[#0b587b]"><Plus className="h-3.5 w-3.5" />Add line</button>}
          {person.fixedAllowances.length > 0 && <div className="mt-3 border-t border-slate-100 pt-2"><p className="text-xs font-bold uppercase tracking-wider text-slate-400">Monthly allowances (from the profile)</p>{person.fixedAllowances.map((item) => <div key={item.name}><Row label={item.name}>{cash(item.amount)}</Row></div>)}</div>}
        </Box>
        <Box title="Overtime details">
          <div className="grid grid-cols-[3rem_1fr_1fr] items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400"><span /><span className="text-right">Hours</span><span className="text-right">Amount</span></div>
          {otRows.map(([key, label]) => <div key={key} className="grid grid-cols-[3rem_1fr_1fr] items-center gap-2 py-1 text-sm"><span className="font-semibold text-slate-600">{label}</span><input aria-label={`OT ${label} hours`} disabled={ro} type="number" step="0.25" min="0" value={show ? Number(inputs[key]) || '' : ''} placeholder={show ? '0' : '••••'} onChange={num(key)} className={`${field} text-right`} /><span className="text-right tabular-nums">{cash(otAmounts[key] || 0)}</span></div>)}
          <div className="grid grid-cols-[3rem_1fr_1fr] items-center gap-2 py-1 text-sm"><span className="font-semibold text-slate-600">RM</span><span className="text-right text-xs text-slate-400">typed amount</span><input aria-label="OT amount typed" disabled={ro} type="number" step="0.01" min="0" value={show ? inputs.ot || '' : ''} placeholder={show ? '0.00' : '••••'} onChange={num('ot')} className={`${field} text-right`} /></div>
          <Row label="Total OT amount" strong>{cash(out.ot)}</Row>
          <div className="mt-3 border-t border-slate-100 pt-2">
            <Row label="Rest days worked"><input aria-label="Rest days" disabled={ro} type="number" step="0.5" min="0" value={show ? inputs.restDays || '' : ''} placeholder={show ? '0' : '••••'} onChange={num('restDays')} className={`${field} w-24 text-right`} /></Row>
            <Row label="Public holidays worked"><input aria-label="Public holiday days" disabled={ro} type="number" step="0.5" min="0" value={show ? inputs.phDays || '' : ''} placeholder={show ? '0' : '••••'} onChange={num('phDays')} className={`${field} w-24 text-right`} /></Row>
            <Row label="Total rest day and public holiday amount" strong>{cash(out.restPh)}</Row>
          </div>
        </Box>
        <Box title="Unpaid, absent and lateness">
          <Row label="Unpaid leave (days)"><input aria-label="Unpaid days" disabled={ro} type="number" step="0.5" min="0" value={show ? inputs.unpaidDays || '' : ''} placeholder={show ? '0' : '••••'} onChange={num('unpaidDays')} className={`${field} w-24 text-right`} /></Row>
          <Row label="Unpaid amount (RM, typed)"><input aria-label="Unpaid amount typed" disabled={ro} type="number" step="0.01" min="0" value={show ? inputs.unpaidLeave || '' : ''} placeholder={show ? '0.00' : '••••'} onChange={num('unpaidLeave')} className={`${field} w-28 text-right`} /></Row>
          <Row label="Annual leave deduction (RM)"><input aria-label="Annual leave deduction" disabled={ro} type="number" step="0.01" min="0" value={show ? inputs.annualLeaveDeduction || '' : ''} placeholder={show ? '0.00' : '••••'} onChange={num('annualLeaveDeduction')} className={`${field} w-28 text-right`} /></Row>
          <Row label="Total deduction" strong>{cash(unpaid + (inputs.annualLeaveDeduction || 0))}</Row>
        </Box>
        <Box title="Shift allowance">
          <Row label="Shift allowance (RM)"><input aria-label="Shift allowance" disabled={ro} type="number" step="0.01" min="0" value={show ? inputs.shiftAllowance || '' : ''} placeholder={show ? '0.00' : '••••'} onChange={num('shiftAllowance')} className={`${field} w-28 text-right`} /></Row>
        </Box>
        <Box title="Salary details">
          {again ? <>
            <p className="mb-1 text-xs font-bold uppercase tracking-wider text-emerald-700">Correct (raise paid by the day)</p>
            <Row label="Basic salary">{cash(startSalary)}</Row>
            <Row label="Increment">{cash(Math.round((correctTotal - startSalary) * 100) / 100)}</Row>
            <Row label="Total salary" strong>{cash(correctTotal)}</Row>
            <Row label="Nett wages">{cash(Number(again.net) || 0)}</Row>
            <div className="mt-3 border-t border-slate-100 pt-2">
              <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">What was paid</p>
              <Row label="Total salary paid">{cash(totalSalary)}</Row>
              <Row label="Nett wages paid">{cash(Number(person.payslip?.result?.net) || 0)}</Row>
              <Row label={netDifference >= 0 ? 'Overpaid (nett)' : 'Underpaid (nett)'} strong>{cash(Math.abs(netDifference))}</Row>
            </div>
          </> : <>
            <Row label="Basic salary">{cash(startSalary)}</Row>
            <Row label="Increment">{cash(increment)}</Row>
            {partial !== 0 && <Row label={`Part month (${earned.worked} of ${earned.total} days)`}>{cash(partial)}</Row>}
            <Row label={locked ? 'Total salary paid' : 'Total salary'} strong>{cash(totalSalary)}</Row>
          </>}
        </Box>
        <Box title="Total wages details">
          <Row label="Allowance additions">{cash(extra.add + out.allowances.reduce((sum, item) => sum + item.amount, 0))}</Row>
          <Row label="Overtime">{cash(out.ot)}</Row>
          <Row label="Rest day and public holiday">{cash(out.restPh)}</Row>
          <Row label="Shift allowance">{cash(inputs.shiftAllowance)}</Row>
          <Row label="(−) Nonpay deductions">{cash(unpaid)}</Row>
          <Row label="Gross wages" strong>{cash(out.gross)}</Row>
          <Row label="(−) Other deductions">{cash(extra.less + inputs.otherDeduction + (inputs.annualLeaveDeduction || 0))}</Row>
          <Row label="(−) Employee contribution">{cash(out.kwspEmployee + out.socsoEmployee + out.eisEmployee + out.skbbk + out.pcb)}</Row>
          <Row label="Nett wages" strong>{cash(out.net)}</Row>
          <Row label="EPF wages">{cash(out.kwspWage)}</Row>
        </Box>
      </div>
      <Box title="Contribution details">
        <table className="no-stack w-full text-left text-sm"><thead><tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400"><th className="py-1.5" /><th className="text-right">Employee</th><th className="text-right">Employer</th></tr></thead><tbody>
          {([['EPF', out.kwspEmployee, out.kwspEmployer], ['EIS', out.eisEmployee, out.eisEmployer], ['SOCSO', out.socsoEmployee, out.socsoEmployer], ['SKBBK', out.skbbk, null], ['MTD/PCB', out.pcb, null], ['HRDF', null, out.hrdf]] as [string, number | null, number | null][]).map(([name, a, b]) => <tr key={name} className="border-t border-slate-100"><td className="py-1.5 font-semibold text-slate-600"><button type="button" aria-label={`${name} details`} title={show ? `${name} details` : 'Press Show amounts first'} disabled={!show} onClick={() => setDetail(name as ContributionKind)} className="mr-2 inline-grid h-7 w-7 place-items-center rounded-lg align-middle text-amber-600 hover:bg-amber-50 disabled:opacity-40"><Eye className="h-4 w-4" /></button>{name}</td><td className="text-right tabular-nums">{a === null ? '—' : cash(a)}</td><td className="text-right tabular-nums">{b === null ? '—' : cash(b)}</td></tr>)}
          <tr className="border-t border-slate-200 font-bold text-[#14233b]"><td className="py-1.5">Total</td><td className="text-right tabular-nums">{cash(out.kwspEmployee + out.eisEmployee + out.socsoEmployee + out.skbbk + out.pcb)}</td><td className="text-right tabular-nums">{cash(out.kwspEmployer + out.eisEmployer + out.socsoEmployer + out.hrdf)}</td></tr>
        </tbody></table>
      </Box>
      {detail && show && <ContributionDetails kind={detail} title={`${person.employeeCode} · ${person.fullName} · ${MONTHS[month - 1]} ${year}`} rows={contributionLines(detail, person, inputs, out, year, month)} calculation={contributionCalculation(detail, person, inputs, out, year, month)} onClose={() => setDetail(null)} />}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {locked && <span className="mr-auto text-sm text-slate-500">{isFinalPay(person.payslip?.result) ? 'This final pay is locked, so it can only be read. Unlock it below to change it.' : 'This month is locked, so it can only be read. Unlock it in Pay run to change it.'}</span>}
        {!locked && <button type="button" onClick={fill} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#0b587b]" title="Fills OT, rest and PH days and unpaid days from Attendance and Leave">Fill from Attendance</button>}
        {!locked && <button type="button" disabled={!dirty || busy} onClick={() => { setInputs({ ...NO_INPUTS, ...(person.payslip?.inputs || {}) }); setNote(''); }} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600 disabled:opacity-40">Cancel</button>}
        {!locked && <button type="button" disabled={(!dirty && Boolean(person.payslip)) || busy || !show} onClick={() => void update()} title={!show ? 'Press Show amounts first' : !dirty && person.payslip ? 'Saved already: there is no change to save' : ''} className="h-10 rounded-xl bg-[#0b587b] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Saving…' : 'Update'}</button>}
      </div>
      {note && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-right text-sm text-emerald-800">{note}</p>}
      {leftInPeriod(person.resignDate, year, month) && (!locked || isFinalPay(person.payslip?.result)) && <FinalPay key={`${person.id}-${year}-${month}`} year={year} month={month} monthName={MONTHS[month - 1]} person={person} report={{ code: person.employeeCode, name: person.fullName, company: person.company, basicSalary: person.basicSalary, inputs, out }} defaultValueDate={finalPayValueDate(person.resignDate as string)} locked={locked} shown={show} onIncentive={(found, message) => { editLines([...lines.filter((item) => item.source !== 'finalpay-incentive'), ...found]); setNote(message); }} onLeavePayment={(line, message) => { if (line) editLines([...lines.filter((item) => item.source !== 'finalpay-leave'), line]); setNote(message); }} publishedAt={(person.payslip?.result?.finalPay as { publishedAt?: string } | undefined)?.publishedAt} ready={show && !dirty && !busy && !comparison} saved={Boolean(person.payslip)} inputs={inputs} onDone={async (message) => { await load(person.id); setNote(message); }} onError={onError} />}
    </>}
  </section>;
}
