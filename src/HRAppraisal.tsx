import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Pencil, X } from 'lucide-react';
import { card } from './AssessmentStaff';
import { APPRAISAL_FORMS, type AppraisalForm } from './lib/appraisalForms';
import { officeFetch } from './lib/officeApi';
import { AppraisalRecord, type RecordData, type Role } from './HRAppraisalRecord';
import { Pager, usePaged } from './Pager';
import { dmy, reviewApi } from './lib/performanceReview';
import type { ReviewReminder } from './lib/reviewReminders';

// Office HR: assign an annual appraisal, pick every rater at that moment, follow the progress and do the HR part (also possible in the HR
// officer's Individual Sign In). The marks and the directors' signatures are given in Individual Sign In.
type Person = { id: string; fullName: string; employeeCode: string; designation: string; company: string };
type FormKey = keyof typeof APPRAISAL_FORMS;
type Draft = { id: string; staffId: string; form: FormKey; period: string; peers: string[]; superiors: string[] };
type Rater = { id: string; name: string; done: boolean };
type Item = { id: string; staffId: string; staffName: string; form: FormKey; period: string; stage: string; status: string; private: boolean; peers: Rater[]; superiors: Rater[] };
const call = (action: string, body?: unknown) => officeFetch(`/api/status?resource=appraisal&action=${action}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}).then((response) => response.json());
const message = (cause: unknown) => cause instanceof Error ? cause.message : 'Something went wrong. Please try again.';
const field = 'w-full rounded-xl border border-[#dce4ed] bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-[#0b587b] focus:ring-2 focus:ring-[#0b587b]/10';
const label = 'block text-sm font-semibold text-slate-600';
const small = 'grid h-9 w-9 place-items-center rounded-lg border border-[#dce4ed] text-slate-500 disabled:opacity-30';
const main = 'rounded-xl bg-[#0b587b] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40';
const plain = 'rounded-xl border border-[#dce4ed] px-4 py-2.5 text-sm font-semibold text-slate-600';
const blank = (): Draft => ({ id: '', staffId: '', form: 'pembantu', period: `Annual ${new Date().getFullYear()}`, peers: [], superiors: [] });
const formFor = (designation: string): FormKey => /CLINIC ASSISTANT/i.test(designation) ? 'pembantu' : /ADMIN CLINICAL/i.test(designation) ? 'adminKlinikal' : 'eksekutif';
// The usual first superior, only a suggestion HR can change: a clinic assistant's Admin Klinikal of the same branch; the COO for Admin Klinikal.
const suggested = (person: Person, form: FormKey, staff: Person[]) => {
  const boss = form === 'pembantu' ? staff.find((other) => /ADMIN CLINICAL/i.test(other.designation) && other.company === person.company) : form === 'adminKlinikal' ? staff.find((other) => /^COO\b/i.test(other.designation)) : undefined;
  return boss && boss.id !== person.id ? [boss.id] : [];
};

export default function HRAppraisal({ staff, reminders, onReminders }: { staff: Person[]; reminders: ReviewReminder[] | null; onReminders: () => Promise<void> }) {
  const [list, setList] = useState<Item[] | null>(null);
  const [draft, setDraft] = useState<Draft>(blank);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ record: RecordData; role: Role } | null>(null);
  useEffect(() => { call('list').then((result) => setList(result.items)).catch((cause) => { setList([]); setError(message(cause)); }); }, []);
  const person = (id: string) => staff.find((item) => item.id === id);
  const name = (id: string) => person(id)?.fullName || 'Not found';
  const form: AppraisalForm = APPRAISAL_FORMS[draft.form];
  // Admin Klinikal has two kinds of rater only: the clinic assistants under them (A) and the boss (B).
  const peerWord = draft.form === 'adminKlinikal' ? 'clinic assistant (subordinate)' : 'peer';
  const bossWord = draft.form === 'adminKlinikal' ? 'boss' : 'superior';
  const change = (next: Partial<Draft>) => { setDraft({ ...draft, ...next }); setChecking(false); };
  const choose = (staffId: string) => { const who = person(staffId); if (!who) return change({ staffId: '', peers: [], superiors: [] }); const key = formFor(who.designation); change({ staffId, form: key, peers: [], superiors: suggested(who, key, staff) }); };
  const chooseForm = (key: FormKey) => { const who = person(draft.staffId); change({ form: key, superiors: draft.superiors.length || !who ? draft.superiors : suggested(who, key, staff) }); };
  // Nobody rates themselves, and one name is used only once for the same staff member.
  const taken = [draft.staffId, ...draft.peers, ...draft.superiors];
  const free = (current: string) => staff.filter((item) => item.id === current || !taken.includes(item.id));
  const duplicate = (list || []).some((item) => item.id !== draft.id && item.staffId === draft.staffId && item.period.trim().toLowerCase() === draft.period.trim().toLowerCase());
  const problem = !draft.staffId ? 'Choose the staff member.' : !draft.period.trim() ? 'Enter the period.' : duplicate ? 'This staff member is already assigned for this period.' : !draft.peers.filter(Boolean).length ? `Add at least one ${peerWord} (Part A).` : !draft.superiors.filter(Boolean).length ? `Add at least one ${bossWord} (Part B).` : '';
  const move = (index: number, step: number) => { const next = [...draft.superiors]; [next[index], next[index + step]] = [next[index + step], next[index]]; change({ superiors: next }); };
  const assign = async () => {
    setBusy(true); setError('');
    try { const result = await call('assign', { ...draft, period: draft.period.trim(), peers: draft.peers.filter(Boolean), superiors: draft.superiors.filter(Boolean) }); setList(result.items); setDraft({ ...blank(), period: draft.period.trim() }); setChecking(false); void onReminders(); }
    catch (cause) { setError(message(cause)); }
    setBusy(false);
  };
  const edit = (item: Item) => { setDraft({ id: item.id, staffId: item.staffId, form: item.form, period: item.period, peers: item.peers.map((rater) => rater.id), superiors: item.superiors.map((rater) => rater.id) }); setChecking(false); window.scrollTo({ top: 0 }); };
  const remove = async (item: Item) => {
    if (!window.confirm(`Delete the appraisal of ${item.staffName} (${item.period})? All marks given are deleted too.`)) return;
    setBusy(true); setError('');
    try { setList((await call('delete', { id: item.id })).items); if (draft.id === item.id) setDraft(blank()); void onReminders(); }
    catch (cause) { setError(message(cause)); }
    setBusy(false);
  };
  const view = async (item: Item) => {
    setBusy(true); setError('');
    try { setOpen(await call(`get&id=${encodeURIComponent(item.id)}`)); window.scrollTo({ top: 0 }); }
    catch (cause) { setError(message(cause)); }
    setBusy(false);
  };
  const raters = (part: 'peers' | 'superiors') => <div className="space-y-2">
    {draft[part].map((id, index) => <div key={index} className="flex items-center gap-2">
      <span className="w-6 shrink-0 text-sm font-semibold text-slate-400">{index + 1}.</span>
      <select aria-label={`${part === 'peers' ? peerWord : bossWord} ${index + 1}`} value={id} onChange={(event) => change({ [part]: draft[part].map((old, at) => at === index ? event.target.value : old) })} className={field}><option value="">Choose a name…</option>{free(id).map((item) => <option key={item.id} value={item.id}>{item.fullName} · {item.designation} · {item.company}</option>)}</select>
      {part === 'superiors' && <><button type="button" aria-label="Move up" disabled={!index} onClick={() => move(index, -1)} className={small}><ArrowUp className="h-4 w-4" /></button><button type="button" aria-label="Move down" disabled={index === draft.superiors.length - 1} onClick={() => move(index, 1)} className={small}><ArrowDown className="h-4 w-4" /></button></>}
      <button type="button" aria-label="Remove" onClick={() => change({ [part]: draft[part].filter((_, at) => at !== index) })} className={small}><X className="h-4 w-4" /></button>
    </div>)}
    <button type="button" onClick={() => change({ [part]: [...draft[part], ''] })} className="text-sm font-semibold text-[#0b587b]">+ add {part === 'peers' ? peerWord : bossWord}</button>
  </div>;
  const questions = (part: 'A' | 'B') => <details className="rounded-xl border border-[#dce4ed] p-3"><summary className="cursor-pointer text-sm font-semibold">View Part {part} questions · {form.label} ({form[part].length} items, rated 4–1)</summary>
    <ol className="mt-2 space-y-2 text-sm">{form[part].map(([group, title, text], index) => <li key={`${group}${title}`}>
      {form[part][index - 1]?.[0] !== group && <p className={`mb-2 text-xs font-bold uppercase tracking-wider text-[#0b587b] ${index ? 'mt-4' : ''}`}>{group === 'ciri' ? 'Ciri-ciri Peribadi' : group === 'ilmu' ? 'Ilmu' : 'Prestasi Kerja'}</p>}
      <b>{index + 1}. {title}</b><br /><span className="text-slate-500">{text}</span></li>)}</ol></details>;

  const progress = (raters: Rater[], ordered = false) => <ul className="mt-0.5">{raters.map((rater, index) => <li key={rater.id}>{ordered ? `${index + 1}. ` : ''}{rater.name} <span className={rater.done ? 'font-semibold text-emerald-600' : 'text-slate-400'}>{rater.done ? '✓ Submitted' : '· waiting'}</span></li>)}</ul>;
  const act = async (action: string, body: Record<string, unknown>) => {
    if (!open) return false;
    setBusy(true); setError('');
    try { setOpen(await call(action, { ...body, id: open.record.id })); setBusy(false); return true; }
    catch (cause) { setError(message(cause)); setBusy(false); return false; }
  };
  const close = () => { setOpen(null); setError(''); window.scrollTo({ top: 0 }); call('list').then((result) => setList(result.items)).catch((cause) => setError(message(cause))); };
  // Whose yearly appraisal is coming (from the confirmation date, or a reminder HR added), until it is assigned here.
  const due = (reminders || []).filter((item) => ['overdue', 'due', 'upcoming'].includes(item.status) && item.daysUntil <= 90);
  const pages = usePaged(due, 10, '');
  const assignDue = (item: ReviewReminder) => { const who = person(item.employeeId); if (!who) return setError('This staff member is not in the staff list.'); setError(''); const key = formFor(who.designation); setDraft({ ...blank(), staffId: who.id, form: key, period: `Annual ${item.dueOn.slice(0, 4)}`, superiors: suggested(who, key, staff) }); setChecking(false); window.scrollTo({ top: 0 }); };
  const doneOutside = async (item: ReviewReminder) => {
    if (!window.confirm(`Mark the appraisal of ${item.fullName} (due ${dmy(item.dueOn)}) as done outside this page?`)) return;
    setBusy(true); setError('');
    try { await (item.source === 'automatic' ? reviewApi('action=hr_reminder_manual', { employeeId: item.employeeId, periodLabel: item.periodLabel, dueOn: item.dueOn }) : reviewApi('action=hr_reminder_state', { id: item.id, state: 'complete' })); await onReminders(); }
    catch (cause) { setError(message(cause)); }
    setBusy(false);
  };
  const alert = error && <p role="alert" className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>;
  if (open) return <div className="space-y-4">{alert}<AppraisalRecord key={`${open.record.id}:${open.record.stage}`} data={open.record} role={open.role} busy={busy} onAction={act} onClose={close} />{alert}</div>;

  return <div className="space-y-5">
    {alert}
    {due.length > 0 && <section className={card}>
      <h3 className="text-lg font-semibold">Due for appraisal ({due.length})</h3>
      <ul className="mt-2 divide-y divide-slate-100">{pages.rows.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
        <div className="min-w-0"><p className="font-semibold">{item.fullName}</p><p className="text-slate-500">{item.company} · {item.employeeCode} · due {dmy(item.dueOn)} <span className={item.daysUntil < 0 ? 'font-semibold text-rose-600' : ''}>· {item.daysUntil < 0 ? `${-item.daysUntil} days overdue` : item.daysUntil === 0 ? 'today' : `in ${item.daysUntil} days`}</span></p></div>
        <div className="flex gap-2"><button type="button" disabled={busy} onClick={() => assignDue(item)} className="rounded-lg bg-[#0b587b] px-3 py-2 text-xs font-semibold text-white">Assign</button><button type="button" disabled={busy} onClick={() => void doneOutside(item)} className="px-2 py-1 text-xs font-semibold text-emerald-700">Done manually</button></div>
      </li>)}</ul>
      <Pager page={pages.page} pages={pages.pages} total={pages.total} onPage={pages.setPage} />
    </section>}
    <section className={card}>
      <h3 className="text-lg font-semibold">{draft.id ? 'Edit appraisal' : 'Assign annual appraisal'}</h3>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <label className={`${label} lg:col-span-2`}>Staff to appraise<select value={draft.staffId} disabled={Boolean(draft.id)} onChange={(event) => choose(event.target.value)} className={`${field} mt-1.5`}><option value="">Choose staff…</option>{staff.map((item) => <option key={item.id} value={item.id}>{item.fullName} · {item.employeeCode} · {item.designation}</option>)}</select></label>
        <label className={label}>Form and questions<select value={draft.form} onChange={(event) => chooseForm(event.target.value as FormKey)} className={`${field} mt-1.5`}>{(['bukan', 'eksekutif'] as const).map((type) => <optgroup key={type} label={type === 'bukan' ? 'Non-Executive' : 'Executive'}>{(Object.keys(APPRAISAL_FORMS) as FormKey[]).filter((key) => APPRAISAL_FORMS[key].type === type).map((key) => <option key={key} value={key}>{APPRAISAL_FORMS[key].label}</option>)}</optgroup>)}</select></label>
        <label className={label}>Period<input value={draft.period} maxLength={60} onChange={(event) => change({ period: event.target.value })} className={`${field} mt-1.5`} /></label>
        <div className="space-y-3"><p className={label}>Part A · {peerWord} <span className="font-normal text-slate-400">(can rate at the same time)</span></p>{raters('peers')}{questions('A')}</div>
        <div className="space-y-3"><p className={label}>Part B · {bossWord} <span className="font-normal text-slate-400">(in order)</span></p>{raters('superiors')}{questions('B')}</div>
      </div>
      {checking && <div className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-7"><p><b>{name(draft.staffId)}</b> · {form.label} · {draft.period}</p><p>Part A: {draft.peers.filter(Boolean).map(name).join(', ')}</p><p>Part B: {draft.superiors.filter(Boolean).map((id, index) => `${index + 1}. ${name(id)}`).join('  →  ')}</p><p className="text-slate-500">No {bossWord} sees another {bossWord}'s ratings.</p></div>}
      <div className="mt-4 flex flex-wrap items-center gap-3">
        {checking ? <><button type="button" disabled={busy} onClick={() => void assign()} className={main}>{busy ? 'Saving…' : draft.id ? 'Save changes' : 'Assign'}</button><button type="button" onClick={() => setChecking(false)} className={plain}>Back</button></> : <button type="button" disabled={Boolean(problem)} onClick={() => setChecking(true)} className={main}>Review</button>}
        {draft.id && <button type="button" onClick={() => { setDraft(blank()); setChecking(false); }} className={plain}>Cancel edit</button>}
        {problem && <span className="text-sm text-slate-500">{problem}</span>}
      </div>
    </section>
    <section className={card}>
      <h3 className="text-lg font-semibold">Assigned ({list?.length ?? '…'})</h3>
      {list && !list.length && <p className="mt-2 text-sm text-slate-500">None yet.</p>}
      <div className="mt-3 space-y-3">{(list || []).map((item) => <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[#dce4ed] p-3 text-sm">
        <div className="min-w-0 leading-6"><p className="font-semibold">{item.staffName}</p><p className="text-slate-500">{APPRAISAL_FORMS[item.form]?.label} · {item.period}</p><p className="font-semibold text-[#0b587b]">{item.status}</p><p className="mt-2 font-semibold">Part A</p>{progress(item.peers)}<p className="mt-2 font-semibold">Part B</p>{progress(item.superiors, true)}
          {item.private ? <p className="mt-2 text-slate-500">HR officer’s own appraisal: opened in Individual Sign In only.</p> : <button type="button" disabled={busy} onClick={() => void view(item)} className={`${main} mt-3`}>{item.stage === 'hr' ? 'Do HR part' : 'View'}</button>}</div>
        <div className="flex gap-2"><button type="button" aria-label="Edit" disabled={busy || !['rating', 'hr'].includes(item.stage)} onClick={() => edit(item)} className={small}><Pencil className="h-4 w-4" /></button><button type="button" aria-label="Delete" disabled={busy || item.stage === 'completed'} onClick={() => void remove(item)} className={small}><X className="h-4 w-4" /></button></div>
      </div>)}</div>
    </section>
  </div>;
}
