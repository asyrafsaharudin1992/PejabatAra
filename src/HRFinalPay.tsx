import { useEffect, useRef, useState } from 'react';
import { Download, Eye, Lock } from 'lucide-react';
import { officeFetch } from './lib/officeApi';
import { downloadBlob } from './lib/downloadBlob';
import { payrollSummaryPdf, type SummaryRow } from './lib/payrollSummaryPdf';
import { MaybankPreview } from './HRIncentiveFinance';
import type { Adjustment, PayInputs } from './lib/payrollRun';

// Final pay for someone who left in the pay period: lock their payslip alone, then make a Maybank file for them only.
// The month's pay run and its salary file go on without them; KWSP, PERKESO / EIS and ePCB are still filed for the month with everyone.
const API = '/api/status?resource=hr';
type BankFile = { company: string; file: string; csv: string; count: number; total: number; problems: string[] };
type Props = {
  key?: string;
  year: number; month: number; monthName: string; person: { id: string; fullName: string; company: string; earlierLocked?: boolean };
  report: SummaryRow; defaultValueDate: string; locked: boolean; publishedAt?: string; shown: boolean; ready: boolean; saved: boolean; inputs: PayInputs;
  onIncentive: (lines: Adjustment[], message: string) => void; onLeavePayment: (line: Adjustment | null, message: string) => void; onDone: (message: string) => Promise<void>; onError: (message: string) => void;
};

export function FinalPay({ year, month, monthName, person, report, defaultValueDate, locked, publishedAt, shown, ready, saved, inputs, onIncentive, onLeavePayment, onDone, onError }: Props) {
  const [valueDate, setValueDate] = useState(defaultValueDate);
  const [busy, setBusy] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [reason, setReason] = useState('');
  const [preview, setPreview] = useState<BankFile | null>(null);
  const post = async (action: string, body: object, message: string) => {
    setBusy(true);
    try {
      const response = await officeFetch(`${API}&action=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Unable to save.');
      await onDone(message);
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save.'); }
    setBusy(false);
  };
  const lock = () => {
    if (!window.confirm(`Lock the final pay of ${person.fullName} for ${monthName} ${year}? OT or clocks in this pay period can then no longer be changed. ${person.fullName} does not see the payslip until you press Publish.`)) return;
    void post('payroll_save', { year, month, lock: true, finalPay: true, items: [{ employeeId: person.id, inputs }] }, `Final pay of ${person.fullName} is locked and not yet shown to them. Make the Maybank file below; publish the payslip after it is paid.`);
  };
  const publish = () => {
    if (!window.confirm(`Publish the ${monthName} ${year} final payslip to ${person.fullName}? Do this after the payment is made. ${person.fullName} can then see it.`)) return;
    void post('payroll_publish', { year, month, employeeId: person.id }, `The final payslip is now published to ${person.fullName}.`);
  };
  // This person's salary for the month, for checking and for Finance, in the Payroll Summary layout.
  const salaryReport = async () => {
    setBusy(true);
    try { downloadBlob([await payrollSummaryPdf([report], year, month)], `Final pay ${monthName} ${year} ${report.code}${locked ? '' : ' DRAFT'}.pdf`, 'application/pdf'); }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to make the report.'); }
    setBusy(false);
  };
  // The approved incentive not yet run, as lines on this payslip. The incentive Maybank file leaves it out once this payslip is locked.
  const getIncentive = async () => {
    setBusy(true);
    try {
      const response = await officeFetch(`${API}&action=payroll_leaver_incentive&year=${year}&month=${month}&employeeId=${person.id}`);
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Unable to read the incentive.');
      const name = (value: string) => new Date(`${value}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
      const found = data.items as { claimMonth: string; amount: number; alreadyPaid: boolean }[];
      const lines: Adjustment[] = found.filter((item) => item.amount > 0).map((item) => ({ type: 'Incentive', amount: item.amount, note: `Incentive ${name(item.claimMonth)}`, source: 'finalpay-incentive', claimMonth: item.claimMonth }));
      const notes = [lines.length ? 'Approved incentive added under Additions / Deductions. Press Update.' : found.length ? 'No approved incentive to add.' : 'The incentive run for this period has already passed.',
        ...found.filter((item) => item.alreadyPaid).map((item) => `${name(item.claimMonth)} is already marked as paid.`), data.waiting ? `${data.waiting} claim entries are not approved yet and are not included.` : ''];
      onIncentive(lines, notes.filter(Boolean).join(' '));
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to read the incentive.'); }
    setBusy(false);
  };
  // The annual leave left is paid when someone leaves (Infotech: ANNUAL LEAVE PAYMENT, salary / 26 per day). It is put under Additions by itself once when
  // this box opens on a payslip that is not locked and has no such line; the button works it out again (it replaces that line). Press Update to save.
  const leaveLine = async (automatic: boolean) => {
    if (!automatic) setBusy(true);
    try {
      const response = await officeFetch(`${API}&action=payroll_leaver_leave_payment&year=${year}&month=${month}&employeeId=${person.id}`);
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Unable to read the annual leave.');
      if (!(data.amount > 0)) { if (!automatic) onLeavePayment(null, data.salary > 0 ? 'No annual leave left to pay.' : 'There is no basic salary on the profile, so the annual leave payment cannot be worked out.'); }
      else onLeavePayment({ type: 'Annual leave payment', amount: data.amount, note: `Annual leave payment ${data.days} day${data.days === 1 ? '' : 's'} (${data.year})`, source: 'finalpay-leave' }, `Annual leave payment RM${Number(data.amount).toFixed(2)} (${data.days} day${data.days === 1 ? '' : 's'}) added under Additions / Deductions. Press Update.`);
    } catch (cause) { if (!automatic) onError(cause instanceof Error ? cause.message : 'Unable to read the annual leave.'); }
    if (!automatic) setBusy(false);
  };
  const tried = useRef(false);
  useEffect(() => {
    if (tried.current || locked || !shown) return;
    tried.current = true;
    if ((inputs.adjustments || []).some((item) => item.source === 'finalpay-leave' || item.type === 'Annual leave payment')) return;
    void leaveLine(true);
  }, [locked, shown]);
  const bank = async (show: boolean) => {
    setBusy(true);
    try {
      const response = await officeFetch(`${API}&action=payroll_bank&year=${year}&month=${month}&company=${person.company}&valueDate=${valueDate}&employeeId=${person.id}`);
      const data = await response.json();
      if (!response.ok || data.error) throw new Error(data.error || 'Unable to make the file.');
      if (show) setPreview({ ...data, company: person.company });
      else downloadBlob([data.csv], data.file, 'text/plain');
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to make the file.'); }
    setBusy(false);
  };
  return <div className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/50 p-4">
    <div><h3 className="font-semibold text-[#14233b]">Final pay (paid on its own, before the month)</h3>
      <p className="text-sm text-slate-600">1. Check the figures and press <b>Update</b>. 2. <b>Lock final pay</b>. 3. Make the <b>Maybank</b> file for this person and send it to Finance. 4. After it is paid, <b>Publish payslip</b>; until then the staff member does not see it. The monthly salary file leaves this person out. KWSP, PERKESO / EIS and ePCB are filed with the month as usual.</p></div>
    {!locked && <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={busy || !shown} onClick={() => void leaveLine(false)} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40">Annual leave payment</button><button type="button" disabled={busy || !shown} onClick={() => void getIncentive()} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40">Get incentive</button><span className="text-xs text-slate-500">{shown ? 'Only if the incentive is to be paid now. Once locked, the incentive Maybank file leaves it out.' : 'Press Show amounts first.'}</span></div>}
    {!locked ? <div className="flex flex-wrap items-center gap-3">
      <button type="button" disabled={busy || !ready || !saved || !person.earlierLocked} onClick={lock} className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-800 px-4 text-sm font-bold text-white disabled:opacity-40"><Lock className="h-4 w-4" />{busy ? 'Locking…' : 'Lock final pay'}</button>
      <span className="text-xs text-slate-500">{!person.earlierLocked ? 'Lock the earlier month first.' : !saved ? 'Press Update first to save the figures.' : !ready ? 'Press Show amounts, and Update if you changed anything.' : ''}</span>
    </div> : <div className="flex flex-wrap items-end gap-2">
      <label className="text-xs font-semibold text-slate-600">Maybank value date<input type="date" value={valueDate} onChange={(event) => setValueDate(event.target.value)} className="mt-1 block h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal text-slate-800" /></label>
      <button type="button" disabled={busy || !valueDate} onClick={() => void bank(false)} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0b587b] px-4 text-sm font-bold text-white disabled:opacity-40"><Download className="h-4 w-4" />Maybank</button>
      <button type="button" disabled={busy || !valueDate} onClick={() => void bank(true)} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40"><Eye className="h-4 w-4" />Preview Maybank</button>
      {!unlocking && <button type="button" disabled={busy} onClick={() => setUnlocking(true)} className="ml-auto h-10 rounded-xl border border-rose-200 bg-white px-4 text-sm font-bold text-rose-700">Unlock final pay</button>}
    </div>}
    <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-slate-700">Salary report{locked ? '' : ' (draft)'}:</span>
      <button type="button" disabled={busy || !ready || !saved} onClick={() => void salaryReport()} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40"><Download className="h-4 w-4" />PDF</button>
      {(!ready || !saved) && <span className="text-xs text-slate-500">Press Show amounts, and Update if you changed anything.</span>}</div>
    {locked && (publishedAt ? <p className="text-sm font-semibold text-emerald-700">Payslip published on {new Date(publishedAt).toLocaleDateString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })}. The staff member can see it.</p>
      : <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={busy} onClick={publish} className="h-10 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white disabled:opacity-40">Publish payslip</button><span className="text-sm text-slate-600">Not published: the staff member does not see this payslip yet.</span></div>)}
    {locked && unlocking && <div className="space-y-2">
      <p className="text-sm text-rose-800">If the bank file was already uploaded, this person has been paid. This is written to the audit record.</p>
      <label className="block text-sm font-semibold text-slate-700">Reason (required)<input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal" /></label>
      <div className="flex gap-2"><button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void post('payroll_unlock', { year, month, employeeId: person.id, reason: reason.trim() }, `Final pay of ${person.fullName} is unlocked.`)} className="h-10 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white disabled:opacity-50">Yes, unlock</button><button type="button" onClick={() => setUnlocking(false)} className="h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600">No, keep it locked</button></div>
    </div>}
    {preview && <MaybankPreview preview={preview} title={`Maybank final pay file ${preview.company} · ${person.fullName}`} onClose={() => setPreview(null)} />}
  </div>;
}

// Salary report for several resigned staff at once: tick the names, one PDF in the Payroll Summary layout (a row each), from each person's saved payslip.
type Leaver = { id: string; fullName: string; employeeCode: string; report: SummaryRow | null; locked: boolean };
export function LeaversReport({ year, month, monthName, leavers, shown, onError }: { key?: string; year: number; month: number; monthName: string; leavers: Leaver[]; shown: boolean; onError: (message: string) => void }) {
  const [ticked, setTicked] = useState<string[]>(() => leavers.filter((item) => item.report).map((item) => item.id));
  const [busy, setBusy] = useState(false);
  const chosen = leavers.filter((item) => item.report && ticked.includes(item.id));
  const ready = leavers.filter((item) => item.report);
  const toggle = (id: string) => setTicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  const make = async () => {
    setBusy(true);
    try {
      const draft = chosen.some((item) => !item.locked);
      downloadBlob([await payrollSummaryPdf(chosen.map((item) => item.report as SummaryRow), year, month)], `Final pay ${monthName} ${year} ${chosen.length} staff${draft ? ' DRAFT' : ''}.pdf`, 'application/pdf');
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to make the report.'); }
    setBusy(false);
  };
  return <div className="space-y-2 rounded-2xl border border-rose-200 bg-white p-4">
    <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-semibold text-[#14233b]">Salary report for resigned staff (tick names)</h3>
      <button type="button" onClick={() => setTicked(ticked.length === ready.length ? [] : ready.map((item) => item.id))} className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-[#0b587b]">{ticked.length === ready.length ? 'Untick all' : 'Tick all'}</button>
      <button type="button" disabled={busy || !shown || !chosen.length} onClick={() => void make()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0b587b] px-4 text-sm font-bold text-white disabled:opacity-40"><Download className="h-4 w-4" />PDF ({chosen.length})</button></div>
    <div className="grid gap-1 sm:grid-cols-2">{leavers.map((item) => <label key={item.id} className={`flex items-center gap-2 text-sm ${item.report ? 'text-slate-700' : 'text-slate-400'}`}>
      <input type="checkbox" disabled={!item.report} checked={Boolean(item.report) && ticked.includes(item.id)} onChange={() => toggle(item.id)} />
      {item.employeeCode} · {item.fullName}<span className="text-xs text-slate-500">{!item.report ? '(press Update first)' : item.locked ? '(locked)' : '(draft)'}</span></label>)}</div>
    <p className="text-xs text-slate-500">{shown ? 'Uses each person\'s saved figures. If you changed someone, press Update first. A draft is marked DRAFT in the file name.' : 'Press Show amounts first.'}</p>
  </div>;
}
