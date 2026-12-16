import { useEffect, useMemo, useState } from 'react';
import { Download, Eye, Save } from 'lucide-react';
import { card } from './AssessmentStaff';
import { officeFetch } from './lib/officeApi';
import { downloadBlob } from './lib/downloadBlob';
import { pdfPageImages } from './lib/pdfPages';
import { AMOUNT_COLUMNS, amount, branchRows, incentiveSummaryCsv, incentiveSummaryPdf, monthShort, salesCommissionPdf, totalsOf, type IncentiveSummaryRow } from './lib/incentiveSummaryPdf';

// Office HR > Incentive > Summary: the monthly Incentive Allowance sheet for each branch, in the layout HR uses. The amounts come from the approved claims
// (staff and doctor forms) and the approved AraCare claims; Bonus, Outstanding payment and Other deduction are typed here and kept for the month.
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 7);
const shiftMonth = (month: string, by: number) => { const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by; return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`; };
const months = () => { const list: string[] = []; for (let month = thisMonth(); month >= '2026-10'; month = shiftMonth(month, -1)) list.push(month); return list.length ? list : ['2026-10']; };
type Typed = Record<string, { bonus: string; outstanding: string; deduction: string; sales: string; override?: Record<string, string> }>;
// Amounts HR can type over (the calculated amount is replaced for that month): everything except the four typed boxes that are already free to type.
const OVERRIDE_KEYS = ['salesCommission', 'sotm', 'special', 'trainer', 'night', 'care', 'doctor', 'ca', 'other', 'total', 'nett'];

export function HRIncentiveSummary({ onError }: { onError: (message: string) => void }) {
  const [month, setMonth] = useState(() => (new Date().getDate() <= 10 ? shiftMonth(thisMonth(), -1) : thisMonth()) < '2026-10' ? '2026-10' : (new Date().getDate() <= 10 ? shiftMonth(thisMonth(), -1) : thisMonth()));
  const [rows, setRows] = useState<IncentiveSummaryRow[] | null>(null);
  const [typed, setTyped] = useState<Typed>({});
  const [dirty, setDirty] = useState(false);
  const [rate, setRate] = useState('3');
  const [minimums, setMinimums] = useState<Record<string, string>>({});
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [everyone, setEveryone] = useState<{ code: string; name: string; company: string }[]>([]);
  const [removedCodes, setRemovedCodes] = useState<string[]>([]);
  const [pickRemoved, setPickRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [sotmUnmatched, setSotmUnmatched] = useState<string[]>([]);
  const [preview, setPreview] = useState<{ pages: string[]; blob: Blob } | null>(null);
  const load = () => {
    setRows(null); setNotice(''); setDirty(false);
    officeFetch(`/api/status?resource=hr&action=incentive_summary&month=${month}`).then((response) => response.json()).then((result) => {
      if (result.error) throw new Error(result.error);
      setRows(result.rows); setEveryone(result.everyone || []); setRemovedCodes((result.removed || []).map((item: { code: string }) => item.code)); setPickRemoved((result.removed || []).map((item: { code: string }) => item.code)); setSotmUnmatched(result.sotmUnmatched || []); setRate(String(result.commissionRate ?? 3)); setMinimums(Object.fromEntries((result.rows as IncentiveSummaryRow[]).filter((row) => row.isDoctor).map((row) => [row.code, String(row.minimum ?? 15000)])));
      setTyped(Object.fromEntries((result.rows as IncentiveSummaryRow[]).map((row) => [row.code, { sales: row.salesTotal ? String(row.salesTotal) : '', bonus: row.bonus ? String(row.bonus) : '', outstanding: row.outstanding ? String(row.outstanding) : '', deduction: row.deduction ? String(row.deduction) : '', override: Object.fromEntries((row.override || []).map((key: string) => [key, String((row as any)[key])])) }])));
    }).catch((cause: Error) => { setRows([]); onError(cause.message); });
  };
  useEffect(load, [month]);
  // The sheet as it stands on screen: the typed amounts are added to the amounts from the claims, and the Total and Nett are worked out again.
  const live = useMemo<IncentiveSummaryRow[]>(() => (rows || []).map((row) => {
    const t = typed[row.code] || { bonus: '', outstanding: '', deduction: '', sales: '' }, n = (value: string) => Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
    const o = t.override || {}, ov = (key: string) => (o[key] !== undefined && o[key] !== '' ? n(o[key]) : undefined), calc = row.calc || {};
    const part = (key: 'sotm' | 'special' | 'trainer' | 'night' | 'care' | 'doctor' | 'ca' | 'other') => ov(key) ?? calc[key] ?? row[key];
    // Doctors: the commission is the rate of the typed sales when they reach the minimum; with no sales typed it stays the amount from the doctor's claim.
    const salesTotal = n(t.sales), minimum = n(minimums[row.code] ?? String(row.minimum ?? 0)), ratePct = Number(rate) > 0 ? Number(rate) : 3;
    const salesCommission = ov('salesCommission') ?? (salesTotal > 0 ? (salesTotal >= minimum ? Math.round(salesTotal * ratePct) / 100 : 0) : row.claimCommission ?? calc.salesCommission ?? row.salesCommission);
    const parts = { sotm: part('sotm'), special: part('special'), trainer: part('trainer'), night: part('night'), care: part('care'), doctor: part('doctor'), ca: part('ca'), other: part('other') };
    const total = ov('total') ?? Math.round((salesCommission + n(t.bonus) + n(t.outstanding) + Object.values(parts).reduce((sum, value) => sum + value, 0)) * 100) / 100;
    return { ...row, ...parts, salesCommission, salesTotal, minimum, bonus: n(t.bonus), outstanding: n(t.outstanding), deduction: n(t.deduction), total, nett: ov('nett') ?? Math.round((total - n(t.deduction)) * 100) / 100, override: Object.keys(o).filter((key) => o[key] !== '') };
  }), [rows, typed, minimums, rate]);
  const save = async () => {
    setBusy(true); setNotice('');
    try {
      const response = await officeFetch('/api/status?resource=hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'incentive_summary_save', month, extras: typed }) });
      const result = await response.json(); if (!response.ok || result.error) throw new Error(result.error || 'Unable to save.');
      setDirty(false); setNotice('Saved for this month.');
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save.'); } finally { setBusy(false); }
  };
  const saveRemoved = async () => {
    if (dirty && !window.confirm('You have typed amounts that are not saved. Saving the names reloads the sheet and they will be lost. Continue?')) return;
    setBusy(true); setNotice('');
    try {
      const response = await officeFetch('/api/status?resource=hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'incentive_summary_remove_save', month, codes: pickRemoved }) });
      const result = await response.json(); if (!response.ok || result.error) throw new Error(result.error || 'Unable to save.');
      setRemoveOpen(false); setNotice(pickRemoved.length ? `${pickRemoved.length} name(s) removed from ${monthShort(month)}.` : 'Everyone is back in the summary.'); load();
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save.'); } finally { setBusy(false); }
  };
  const saveSettings = async () => {
    setBusy(true); setNotice('');
    try {
      const response = await officeFetch('/api/status?resource=hr', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sales_commission_settings_save', rate: Number(rate), minimums: Object.fromEntries(Object.entries(minimums).map(([code, value]) => [code, Number(value) || 0])) }) });
      const result = await response.json(); if (!response.ok || result.error) throw new Error(result.error || 'Unable to save.');
      setNotice('Sales commission settings saved.');
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save.'); } finally { setBusy(false); }
  };
  const doctors = (rows || []).filter((row) => row.isDoctor);
  const openPreview = async () => { setBusy(true); try { const blob = await incentiveSummaryPdf(live, month); setPreview({ blob, pages: await pdfPageImages(blob) }); } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to make the preview.'); } finally { setBusy(false); } };
  const closePreview = () => { preview?.pages.forEach((url) => URL.revokeObjectURL(url)); setPreview(null); };
  const name = `Incentive Allowance ${monthShort(month)}`;
  const input = (code: string, key: 'sales' | 'bonus' | 'outstanding' | 'deduction', size = 'h-8 w-20 text-xs') => <input type="number" min="0" step="0.01" aria-label={`${key} for ${code}`} value={typed[code]?.[key] || ''} onChange={(event) => { setTyped({ ...typed, [code]: { ...(typed[code] || { bonus: '', outstanding: '', deduction: '', sales: '' }), [key]: event.target.value } }); setDirty(true); }} className={`${size} rounded-lg border border-slate-200 bg-white px-2 text-right`} />;
  // A cell HR can type over. The first change asks for confirmation; clearing the box goes back to the calculated amount.
  const labelOf = (key: string) => AMOUNT_COLUMNS.find((col) => col.key === key)?.label || key;
  const overBox = (row: IncentiveSummaryRow, key: string, size = 'h-8 w-20 text-xs') => {
    const o = typed[row.code]?.override || {}, changed = o[key] !== undefined, shown = changed ? o[key] : Number(row[key as keyof IncentiveSummaryRow]) ? String(row[key as keyof IncentiveSummaryRow]) : '';
    const set = (value: string | null) => { const base = typed[row.code] || { bonus: '', outstanding: '', deduction: '', sales: '' }, next = { ...(base.override || {}) }; if (value === null || value === '') delete next[key]; else next[key] = value; setTyped({ ...typed, [row.code]: { ...base, override: next } }); setDirty(true); };
    return <input type="number" min="0" step="0.01" placeholder="-" title={changed ? `Typed by HR (calculated: ${amount(row.calc?.[key] ?? 0)}). Clear the box to go back to the calculated amount.` : `${labelOf(key)}: calculated by the system. Type to replace it.`} aria-label={`${labelOf(key)} for ${row.code}`} value={shown}
      onChange={(event) => { if (!changed && event.target.value !== '' && !window.confirm(`Change ${labelOf(key)} for ${row.name}?\n\nWhat you type replaces the calculated amount (${amount(row.calc?.[key] ?? Number(row[key as keyof IncentiveSummaryRow]))}) for this month.`)) return; set(event.target.value); }}
      className={`${size} rounded-lg border px-2 text-right ${changed ? 'border-amber-400 bg-amber-50 font-semibold' : 'border-slate-200 bg-white'}`} />;
  };
  return <section className={`${card} space-y-4`}>
    <div className="flex flex-wrap items-center gap-3">
      <div className="mr-auto"><h3 className="text-lg font-semibold">Incentive allowance summary</h3><p className="text-sm text-slate-500">One sheet for each branch, like the monthly form. Amounts come from the approved claims and the approved AraCare claims; type each doctor's sales (Total Sales; the commission is worked out), Bonus, Outstanding payment and Other deduction yourself. Every other amount, including Total and Nett Payment, can be typed over too (it turns yellow and asks you to confirm).</p></div>
      <select aria-label="Month" value={month} onChange={(event) => setMonth(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold">{months().map((value) => <option key={value} value={value}>{monthShort(value)}</option>)}</select>
      <button type="button" disabled={busy || !dirty} onClick={() => void save()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-slate-800 px-4 text-sm font-bold text-white disabled:opacity-40"><Save className="h-4 w-4" />Save typed amounts</button>
      <button type="button" disabled={busy || !everyone.length} onClick={() => { setPickRemoved(removedCodes); setRemoveOpen(!removeOpen); }} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40">Remove names{removedCodes.length ? ` (${removedCodes.length})` : ''}</button>
      <button type="button" disabled={busy || !doctors.length} onClick={() => setSettingsOpen(!settingsOpen)} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40">Commission settings</button>
      <button type="button" disabled={busy || !rows?.length} onClick={async () => { if (!live.some((row) => row.isDoctor && Number(row.salesTotal) > 0)) { onError(doctors.length ? 'Type the Total Sales of at least one doctor in the Sales Commission column first.' : 'No doctor was found in this summary. Check the Designation in Staff Profiles (it must say Doctor or DR).'); return; } try { downloadBlob([await salesCommissionPdf(live, month)], `Komisyen Jualan Pekerja ${monthShort(month)}.pdf`, 'application/pdf'); } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to make the PDF.'); } }} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40"><Download className="h-4 w-4" />Sales commission PDF</button>
      <button type="button" disabled={busy || !rows?.length} onClick={() => void openPreview()} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40"><Eye className="h-4 w-4" />Preview</button>
      <button type="button" disabled={busy || !rows?.length} onClick={async () => { try { downloadBlob([await incentiveSummaryPdf(live, month)], `${name}.pdf`, 'application/pdf'); } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to make the PDF.'); } }} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40"><Download className="h-4 w-4" />PDF</button>
      <button type="button" disabled={busy || !rows?.length} onClick={() => downloadBlob([incentiveSummaryCsv(live, month)], `${name}.csv`, 'text/csv')} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-[#0b587b] disabled:opacity-40"><Download className="h-4 w-4" />CSV</button>
    </div>
    {removeOpen && <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="font-semibold text-slate-800">Would you like to remove anyone's name from this summary?</p>
      <p className="mt-1 text-xs text-slate-500">Tick the names to take out of {monthShort(month)}. They are left out of this sheet, the PDF and CSV, the incentive pay run and the bank file for this month only. Untick to put a name back.</p>
      <div className="mt-3 grid max-h-64 gap-1 overflow-y-auto sm:grid-cols-2">{everyone.map((person) => <label key={person.code} className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={pickRemoved.includes(person.code)} onChange={(event) => setPickRemoved(event.target.checked ? [...pickRemoved, person.code] : pickRemoved.filter((code) => code !== person.code))} /><span>{person.name} <span className="text-slate-400">· {person.code} · {person.company}</span></span></label>)}</div>
      <div className="mt-3 flex gap-2"><button type="button" disabled={busy} onClick={() => void saveRemoved()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-800 px-4 text-sm font-bold text-white disabled:opacity-40"><Save className="h-4 w-4" />Save names</button><button type="button" onClick={() => setRemoveOpen(false)} className="h-9 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-600">Cancel</button></div>
    </div>}
    {settingsOpen && <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
      <p className="font-semibold text-slate-800">Sales commission settings <span className="font-normal text-slate-500">· apply to every month. Commission = rate × the sales typed, and 0 when the sales are below the doctor's minimum.</span></p>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="text-xs font-bold text-slate-600">Rate (%)<input type="number" min="0" step="0.01" value={rate} onChange={(event) => setRate(event.target.value)} className="mt-1 block h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm" /></label>
        {doctors.map((row) => <label key={row.code} className="text-xs font-bold text-slate-600">{row.name.split(' ').slice(0, 3).join(' ')} · minimum<input type="number" min="0" step="0.01" value={minimums[row.code] ?? ''} onChange={(event) => setMinimums({ ...minimums, [row.code]: event.target.value })} className="mt-1 block h-9 w-32 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm" /></label>)}
        <button type="button" disabled={busy} onClick={() => void saveSettings()} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-slate-800 px-4 text-sm font-bold text-white disabled:opacity-40"><Save className="h-4 w-4" />Save settings</button>
      </div>
    </div>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {sotmUnmatched.length > 0 && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">The SOTM poster for {sotmUnmatched.join(', ')} could not be matched to a staff record, so no SOTM amount was added. Save the poster again from Miscellaneous &gt; SOTM, or ask me to check.</p>}
    {dirty && <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">You have typed amounts that are not saved yet. The preview and the downloads already include them.</p>}
    {rows === null ? <p className="text-sm text-slate-500">Loading…</p> : !rows.length ? <p className="text-sm text-slate-500">No staff to show for this month.</p> : ['KJ', 'SK'].map((company) => {
      const list = branchRows(live, company); if (!list.length) return null;
      const sums = totalsOf(list);
      return <div key={company} className="space-y-2">
        <h4 className="text-sm font-bold uppercase tracking-wide text-[#0b587b]">{company === 'KJ' ? 'Kajang' : 'Seri Kembangan'} · {list.length} staff · Nett {amount(sums.nett)}</h4>
        <div className="overflow-x-auto"><table className="no-stack w-full min-w-[1500px] text-left text-xs">
          <thead><tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400"><th className="sticky left-0 z-10 min-w-[170px] bg-white py-2 pr-3">Staff</th>{AMOUNT_COLUMNS.map((col) => <th key={col.key} className="pr-2 text-right">{col.label}</th>)}</tr></thead>
          <tbody>{list.map((row) => <tr key={row.code} className="border-t border-slate-100"><td className="sticky left-0 z-10 min-w-[170px] bg-white py-2 pr-3 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.12)]"><p className="font-semibold text-slate-800">{row.name}</p><p className="text-[10px] text-slate-400">{row.code}</p></td>
            {AMOUNT_COLUMNS.map((col) => <td key={col.key} className={`pr-2 text-right tabular-nums ${col.key === 'nett' ? 'font-bold text-[#0b587b]' : ''}`}>{col.key === 'salesCommission' && row.isDoctor ? <div className="flex flex-col items-end gap-1">{overBox(row, 'salesCommission')}<span className="flex items-center gap-1 text-[10px] text-slate-400">Total Sales{input(row.code, 'sales', 'h-6 w-20 text-[10px]')}</span></div> : col.key === 'bonus' || col.key === 'outstanding' || col.key === 'deduction' ? input(row.code, col.key) : OVERRIDE_KEYS.includes(col.key as string) ? overBox(row, col.key as string, col.key === 'nett' ? 'h-8 w-24 text-xs font-bold text-[#0b587b]' : col.key === 'total' ? 'h-8 w-24 text-xs font-semibold' : 'h-8 w-20 text-xs') : Number(row[col.key]) ? amount(Number(row[col.key])) : '-'}</td>)}</tr>)}
            <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold"><td className="sticky left-0 z-10 bg-slate-50 py-2 pr-3">TOTAL</td>{AMOUNT_COLUMNS.map((col) => <td key={col.key} className="pr-2 text-right tabular-nums">{sums[col.key as string] ? amount(sums[col.key as string]) : '-'}</td>)}</tr></tbody>
        </table></div>
      </div>;
    })}
    {preview && <div className="fixed inset-0 z-50 flex flex-col bg-slate-900/70 p-2 sm:p-6" onClick={closePreview}>
      <div role="dialog" aria-label="Incentive summary preview" onClick={(event) => event.stopPropagation()} className="mx-auto flex h-full w-full max-w-[1400px] flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3"><h3 className="mr-auto font-semibold">Incentive allowance · {monthShort(month)} <span className="ml-2 text-xs font-normal text-slate-400">preview</span></h3>
          <button type="button" onClick={() => downloadBlob([preview.blob], `${name}.pdf`, 'application/pdf')} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0b587b] px-3 text-sm font-bold text-white"><Download className="h-4 w-4" />Download PDF</button>
          <button type="button" onClick={closePreview} className="h-9 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600">Close</button></div>
        <div className="flex-1 space-y-4 overflow-auto bg-slate-100 p-3 sm:p-5">{preview.pages.map((src, index) => <img key={src} src={src} alt={`Page ${index + 1}`} className="mx-auto w-full max-w-[1300px] rounded-lg bg-white shadow" />)}</div>
      </div>
    </div>}
  </section>;
}
