import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { assessmentFetch } from './AssessmentRoom';
import { card } from './AssessmentStaff';
import { AppraisalFill } from './HRAppraisalSheets';
import { AppraisalRecord, type RecordData, type Role } from './HRAppraisalRecord';
import type { AppraisalForm } from './lib/appraisalForms';

// Annual appraisal tasks inside Individual Sign In.
type Sheet = { id: string; part: 'A' | 'B'; staffName: string; designation: string; period: string; form: AppraisalForm; marks: number[]; done: boolean; raterName: string };
const post = (action: string, body: unknown) => assessmentFetch(`action=${action}`, { method: 'POST', body: JSON.stringify(body) });
const message = (cause: unknown) => cause instanceof Error ? cause.message : 'Something went wrong. Please try again.';

// A whole page of its own: the rest of the app is hidden meanwhile, so it scrolls like any normal page on every phone and computer.
// (A floating box with its own scrolling could not be scrolled to the bottom.)
function FullPage({ children }: { children: ReactNode }) {
  useLayoutEffect(() => {
    const app = document.getElementById('root'), at = window.scrollY;
    if (app) app.style.display = 'none';
    window.scrollTo({ top: 0 });
    return () => { if (app) app.style.display = ''; window.scrollTo({ top: at }); };
  }, []);
  return createPortal(<div className="min-h-screen bg-[#f5f7fa] px-4 pb-[calc(3rem+env(safe-area-inset-bottom))] pt-[max(env(safe-area-inset-top),16px)] text-[#1d1d1f]">{children}</div>, document.body);
}

// Part A raters see this in Announcements, Part B superiors in Performance Review. Nothing is shown to a person with no sheet.
export function AppraisalRaterTasks({ part, onCount }: { part: 'A' | 'B'; onCount: (waiting: number) => void }) {
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [open, setOpen] = useState('');
  const [marks, setMarks] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const show = (list: Sheet[]) => { setSheets(list); onCount(list.filter((item) => !item.done).length); };
  useEffect(() => { assessmentFetch(`action=appraisal_sheets&part=${part}`).then((result) => show(result.sheets)).catch((cause) => setError(message(cause))); }, [part]);
  const sheet = sheets.find((item) => item.id === open);
  const close = () => { setOpen(''); setError(''); };
  const send = async (submit: boolean) => {
    setBusy(true); setError('');
    try { show((await post('appraisal_marks', { id: open, marks, submit })).sheets); close(); }
    catch (cause) { setError(message(cause)); }
    setBusy(false);
  };
  // The sheet takes the whole screen, so the rest of the page does not distract from it.
  if (sheet) return <FullPage><div className="mx-auto max-w-2xl">
    <AppraisalFill form={sheet.form} part={sheet.part} staffName={sheet.staffName} raterName={sheet.raterName} period={sheet.period} marks={marks} done={sheet.done} busy={busy} error={error} onMarks={setMarks} onSave={() => void send(false)} onSubmit={() => void send(true)} onClose={close} />
  </div></FullPage>;
  if (!sheets.length) return error ? <p className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">Annual appraisal: {error}</p> : null;
  return <section className={`${card} space-y-2`}><h3 className="text-base font-semibold">Annual appraisal to rate</h3>
    {sheets.map((item) => <div key={item.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm ${item.done ? 'border-[#dce4ed]' : 'border-rose-300'}`}>
      <div className="min-w-0"><p className="font-semibold">{item.staffName}</p><p className="text-slate-500">{item.designation} · {item.period} · Part {item.part}</p>{item.done && <p className="font-semibold text-emerald-600">✓ Submitted</p>}</div>
      <button type="button" onClick={() => { setMarks(item.marks); setError(''); setOpen(item.id); }} className="rounded-lg border border-[#0b587b] px-3 py-1.5 text-xs font-semibold text-[#0b587b]">{item.done ? 'Edit' : 'Rate'}</button>
    </div>)}
  </section>;
}

type DeskItem = { id: string; role: 'hr' | 'director'; staffName: string; designation: string; period: string; status: string; waiting: boolean };

// The HR officer and the directors, inside Performance Review: their list, then one appraisal.
export default function AppraisalDesk({ onCount }: { onCount: (waiting: number) => void }) {
  const [items, setItems] = useState<DeskItem[] | null>(null);
  const [open, setOpen] = useState<{ record: RecordData; role: Role } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = () => assessmentFetch('action=appraisal_desk').then((result) => { setItems(result.items); onCount(result.items.filter((item: DeskItem) => item.waiting).length); }).catch((cause) => { setItems([]); setError(message(cause)); });
  useEffect(() => { void load(); }, []);
  const view = async (id: string) => {
    setBusy(true); setError('');
    try { setOpen(await assessmentFetch(`action=appraisal_get&id=${encodeURIComponent(id)}`)); }
    catch (cause) { setError(message(cause)); }
    setBusy(false);
  };
  const close = () => { setOpen(null); setError(''); void load(); };
  const act = async (action: string, body: Record<string, unknown>) => {
    if (!open) return false;
    setBusy(true); setError('');
    try {
      const result = await post(action, { ...body, id: open.record.id });
      if (result.returned) close(); else { setOpen(result); void load(); }
      setBusy(false); return true;
    } catch (cause) { setError(message(cause)); setBusy(false); return false; }
  };
  const alert = error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>;
  // Opened as its own page, as this list sits above the person's other reviews.
  if (open) return <FullPage><div className="mx-auto max-w-3xl space-y-4">{alert}<AppraisalRecord key={`${open.record.id}:${open.record.stage}`} data={open.record} role={open.role} busy={busy} onAction={act} onClose={close} />{alert}</div></FullPage>;
  if (!items) return <p role="status" className="text-sm text-slate-500">Loading…</p>;
  return <div className="space-y-3"><h3 className="text-base font-semibold">Annual appraisal · HR and director</h3>{alert}
    {!items.length && <p className="rounded-2xl bg-white p-5 text-sm text-slate-600 shadow-sm">Nothing here yet.</p>}
    {items.map((item) => <button key={`${item.role}:${item.id}`} type="button" disabled={busy} onClick={() => void view(item.id)} className={`block w-full rounded-2xl border bg-white p-4 text-left text-sm shadow-sm ${item.waiting ? 'border-rose-300' : 'border-transparent'}`}>
      <span className="block font-semibold">{item.staffName}</span><span className="block text-slate-500">{item.designation} · {item.period} · You: {item.role === 'hr' ? 'HR' : 'Director'}</span><span className={`block font-semibold ${item.waiting ? 'text-rose-600' : 'text-[#0b587b]'}`}>{item.status}</span>
    </button>)}
  </div>;
}
