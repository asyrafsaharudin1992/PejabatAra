import { card } from './AssessmentStaff';
import type { AppraisalForm } from './lib/appraisalForms';

// The screen where one rater gives marks (opened from Announcements for Part A, Performance Review for Part B).
const main = 'rounded-xl bg-[#0b587b] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40';
const plain = 'rounded-xl border border-[#dce4ed] px-4 py-2.5 text-sm font-semibold text-slate-600 disabled:opacity-40';
const LEVELS = [[4, 'Excellent'], [3, 'Good'], [2, 'Satisfactory'], [1, 'Poor']] as const;
const GROUPS = { prestasi: 'Work performance', ilmu: 'Knowledge', ciri: 'Personal qualities' };

export function AppraisalFill({ form, part, staffName, raterName, period, marks, done, busy, error, onMarks, onSave, onSubmit, onClose }: { form: AppraisalForm; part: 'A' | 'B'; staffName: string; raterName: string; period: string; marks: number[]; done: boolean; busy: boolean; error: string; onMarks: (marks: number[]) => void; onSave: () => void; onSubmit: () => void; onClose: () => void }) {
  const left = form[part].filter((_, index) => !marks[index]).length;
  return <section className={card}>
    <h3 className="text-lg font-semibold">Annual appraisal · Part {part} · {form.label === 'Admin Clinical' ? (part === 'A' ? 'Rated by clinic assistants (subordinates)' : 'Rated by boss') : part === 'A' ? 'Peer rating' : 'Superior rating'}</h3>
    <p className="text-sm leading-6 text-slate-500">Staff: <b>{staffName}</b> · Rater: <b>{raterName}</b> · {form.label} · {period}</p>
    <div className="mt-4 space-y-3">{form[part].map(([group, title, text], index) => <div key={index}>
      {form[part][index - 1]?.[0] !== group && <p className="mb-2 mt-4 text-xs font-bold uppercase tracking-wider text-[#0b587b]">{GROUPS[group]}</p>}
      <fieldset disabled={busy} className="rounded-xl border border-[#dce4ed] p-3 text-sm"><legend className="sr-only">{title}</legend><p className="font-semibold">{index + 1}. {title}</p><p className="text-slate-500">{text}</p>
        <div className="mt-2 grid grid-cols-4 gap-1.5">{LEVELS.map(([value, word]) => <button key={value} type="button" aria-pressed={marks[index] === value} onClick={() => onMarks(form[part].map((_, at) => at === index ? value : marks[at] || 0))} className={`rounded-lg border px-1 py-2 text-center ${marks[index] === value ? 'border-[#0b587b] bg-[#0b587b] text-white' : 'border-[#dce4ed] text-slate-600'}`}><b className="block text-base">{value}</b><span className="text-[11px]">{word}</span></button>)}</div></fieldset>
    </div>)}</div>
    {error && <p role="alert" className="mt-4 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <p className="mt-4 text-sm text-slate-500">{left ? `${left} items not rated yet` : done ? 'All items rated' : 'All items rated. Press Submit to send your marks.'}</p>
    <div className="mt-2 flex flex-wrap items-center gap-3">
      <button type="button" disabled={busy || left > 0} onClick={onSubmit} className={main}>{busy ? 'Saving…' : done ? 'Save changes' : 'Submit'}</button>
      {!done && <button type="button" disabled={busy} onClick={onSave} className={plain}>Save and finish later</button>}
      <button type="button" disabled={busy} onClick={onClose} className={plain}>Back</button>
    </div>
  </section>;
}
