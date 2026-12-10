import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from 'lucide-react';
import { useReviewPrint } from './ReviewSheet';
import { AppraisalDocument } from './HRAppraisalPrint';
import { SignaturePad } from './pdfForm/SignaturePad';
import { card } from './AssessmentStaff';
import type { AppraisalForm } from './lib/appraisalForms';
import { RATES, band, complete, increment, partScore } from './lib/appraisalScore';
import { CAREER, CAREER_MS, OFFICE_MS, PAY_MS, PAY_ROWS, PROPOSALS, PROPOSALS_MS, blankHr, payTotal, type Approval, type HrPart } from './lib/appraisalFlow';

// One appraisal: HR's calculation, then the directors' confirmation. The HR officer edits at the HR stage, a director signs on their turn;
// everyone else only reads.
const field = 'w-full rounded-xl border border-[#dce4ed] bg-white px-3.5 py-2.5 text-sm outline-none focus:border-[#0b587b] disabled:bg-slate-50';
const main = 'rounded-xl bg-[#0b587b] px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-40';
const plain = 'rounded-xl border border-[#dce4ed] px-4 py-2.5 text-sm font-semibold text-slate-600 disabled:opacity-40';
const head = 'text-sm font-bold uppercase tracking-wider text-[#0b587b]';
const two = (value: number) => value.toFixed(2);
export type Role = 'hr' | 'director' | 'view';
export type RecordData = {
  id: string; staffName: string; code: string; designation: string; company: string; period: string; stage: 'rating' | 'hr' | 'director' | 'completed'; form: AppraisalForm;
  peers: string[]; superiors: string[]; marks: Record<string, number[]>; submitted: string[]; people: Record<string, { name: string; title: string }>; hr: Partial<HrPart>; myPart?: Partial<HrPart> | null; others?: { id: string; part: Partial<HrPart> }[]; payNow: Record<string, string> | null;
  returned: { by: string; reason: string } | null; directors: { id: string; office: string; designation: string }[]; approvals: Approval[];
};

export function AppraisalRecord({ data: record, role, busy, onAction, onClose }: { key?: string; data: RecordData; role: Role; busy: boolean; onAction: (action: string, body: Record<string, unknown>) => Promise<boolean>; onClose: () => void }) {
  const { form, staffName, code, company, designation, directors } = record;
  const name = (id: string) => record.people[id]?.name || 'Not found';
  const jobTitle = (id: string) => record.people[id]?.title || '';
  const [comment, setComment] = useState('');
  const [printing, setPrinting] = useState(false);
  const [signing, setSigning] = useState(false);
  const [signature, setSignature] = useState(''); // drawn, waiting for the director to confirm
  const [saved, setSaved] = useState(false);
  useReviewPrint(printing, `Annual Appraisal - ${staffName} - ${record.period}`, () => setPrinting(false));
  const marks = record.marks;
  const [hr, setHr] = useState<HrPart>(() => ({ ...blankHr(), ...record.hr }));
  const set = (next: Partial<HrPart>) => { setHr({ ...hr, ...next }); setSaved(false); };
  // Bahagian 4, 6 and 7 are filled by each director on their own turn. A director sees only their own; the last director also sees the others'.
  const [part, setPartState] = useState<HrPart>(() => ({ ...blankHr(), ...record.hr, ...record.myPart }));
  const [draftSaved, setDraftSaved] = useState(false);
  const setPart = (next: Partial<HrPart>) => { setPartState({ ...part, ...next }); setDraftSaved(false); };
  const stage = record.stage, locked = !(role === 'hr' && stage === 'hr'), partOpen = role === 'director' && stage === 'director';
  const done = (part: 'A' | 'B', ids: string[]) => ids.filter((id) => record.submitted.includes(`${part}:${id}`) && complete(form, part, marks[`${part}:${id}`]));
  const a = done('A', record.peers), b = done('B', record.superiors), all = a.length === record.peers.length && b.length === record.superiors.length;
  const scoreA = partScore(form, 'A', a.map((id) => marks[`A:${id}`])), scoreB = partScore(form, 'B', b.map((id) => marks[`B:${id}`])), total = scoreA.total + scoreB.total;
  const position = hr.position ?? (/CLINIC ASSISTANT/i.test(designation) ? 3 : /RESIDENT/i.test(designation) ? 1 : 2);
  // Pay now comes from the staff record; the proposed pay is the same with the increment added to the basic salary. HR can type over any figure,
  // and what is on screen is kept when the appraisal goes to the directors.
  const now: Record<string, string> = !partOpen ? part.now : { ...record.payNow, ...part.now };
  const basicNow = Number(now['Basic salary']) || 0;
  const next: Record<string, string> = !partOpen ? part.next : { ...now, ...(all && basicNow ? { 'Basic salary': (basicNow + increment(total, RATES[position].rate, Number(hr.demerit) || 0)).toFixed(2) } : {}), ...part.next };
  const pay = { now, next };
  const { rate, ceiling } = RATES[position], raise = increment(total, rate, Number(hr.demerit) || 0), salary = basicNow, over = Boolean(ceiling && salary && salary + raise > ceiling);
  const approvals = record.approvals, turn = directors[approvals.length];
  // Only what HR typed is saved as a draft, so the suggested figures keep following the staff record.
  const save = async () => setSaved(await onAction('appraisal_hr_save', { hr: { ...hr, position } }));
  const mineFilled = Boolean(record.myPart) || partOpen;
  const table = (part: 'A' | 'B', score: typeof scoreA, ids: string[], count: number) => <div>
    <p className="text-sm font-semibold">Jika bahagian {part} diisi{locked ? '' : ` · ${ids.length}/${count} raters done${ids.length ? `: ${ids.map(name).join(', ')}` : ''}`}</p>
    <div className="mt-1 overflow-x-auto"><table className="w-full text-sm"><tbody>{score.rows.map((row) => <tr key={row.label} className="border-b border-slate-100"><td className="py-1.5">{row.label}</td><td className="px-2 text-right text-slate-500">({row.got}) / ({row.full} × {row.raters}) × {row.weight}</td><td className="w-20 text-right font-semibold">{two(row.score)}%</td></tr>)}<tr><td className="py-1.5 font-semibold">Jumlah Purata Bahagian {part} (%)</td><td /><td className="text-right font-bold">{two(score.total)} / {part === 'A' ? 30 : 70}</td></tr></tbody></table></div></div>;
  const result = <div className="rounded-xl bg-slate-50 p-4"><p className="text-sm text-slate-500">Jumlah Purata Bahagian A+B (%)</p><p className="text-3xl font-bold text-[#0b587b]">{two(total)}%</p>{all && <p className="text-sm font-semibold">{band(total)}</p>}</div>;
  const raiseLine = all ? <p className="text-sm leading-7">Pengiraan jumlah kenaikan gaji: ({two(total)}% × RM{rate}) − RM{two(Number(hr.demerit) || 0)} = <b className="text-lg">RM{two(raise)}</b>{ceiling ? <span className="block text-slate-500">Kadar syiling gaji mengikut jawatan: RM{ceiling.toLocaleString('en-MY')}</span> : null}{over ? <span className="block font-semibold text-rose-600">New salary RM{two(salary + raise)} is above the ceiling. HR to check.</span> : null}</p> : <p className="text-sm text-slate-500">The increment is calculated after all raters are done.</p>;
  const ticks = (key: 'career' | 'proposals', options: string[], shown: string[]) => <div className="space-y-1.5">{options.map((option, index) => <label key={option} className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" disabled={!partOpen} checked={part[key].includes(option)} onChange={(event) => setPart({ [key]: event.target.checked ? [...part[key], option] : part[key].filter((item) => item !== option) })} />{shown[index]}</label>)}</div>;

  return <div className="space-y-5">
    <section className={`${card} space-y-2`}><h3 className="text-lg font-semibold">{staffName}</h3><p className="text-sm text-slate-500">{form.label} · {record.period}</p>
      <p className="flex flex-wrap gap-2 text-xs font-semibold">{[['rating', '1. Raters'], ['hr', '2. HR'], ['director', '3. Directors'], ['completed', 'Completed']].map(([id, text]) => <span key={id} className={`rounded-full px-3 py-1 ${stage === id ? 'bg-[#0b587b] text-white' : 'bg-slate-100 text-slate-500'}`}>{text}</span>)}</p>
      <button type="button" onClick={onClose} className={plain}>Back to list</button></section>

    {stage === 'completed' && <section className="rounded-2xl bg-emerald-50 p-4 text-emerald-800"><p className="text-lg font-bold">Completed ✓</p><p className="text-sm">Confirmed by all {directors.length} directors.</p><button type="button" onClick={() => setPrinting(true)} className={`${main} mt-3 inline-flex items-center gap-2`}><Printer className="h-4 w-4" />Print / Save as PDF</button></section>}
    {printing && createPortal(<div className="rv-print"><style>{'@page{size:A4;margin:10mm}'}</style><AppraisalDocument form={form} name={name} jobTitle={jobTitle} data={{ peers: record.peers, superiors: record.superiors, marks, staffName, code, company, designation, period: record.period, scoreA, scoreB, hr, approvals, directors, position }} /></div>, document.body)}

    <section className={`${card} space-y-1 text-sm`}><p className={head}>Bahagian 1 · Maklumat Pekerja</p><p>Nama: <b>{staffName}</b></p><p>No. Pekerja: {code}</p><p>Cawangan: {company === 'SK' ? 'Seri Kembangan' : company === 'KJ' ? 'Kajang' : company}</p><p>Jawatan: {designation}</p></section>

    <section className={`${card} space-y-2`}><p className={head}>Bahagian 2 · Maklumat Penilai &amp; Penilaian Prestasi</p>
      {(['A', 'B'] as const).flatMap((part) => (part === 'A' ? record.peers : record.superiors).map((id) => { const given = marks[`${part}:${id}`] || []; return <details key={`${part}:${id}`} className="rounded-xl border border-[#dce4ed] p-3 text-sm"><summary className="cursor-pointer"><b>Bahagian {part}</b> · {name(id)} <span className="text-slate-500">· {jobTitle(id)} · {record.submitted.includes(`${part}:${id}`) ? `${given.reduce((sum, mark) => sum + mark, 0)} / ${form[part].length * 4}` : 'not done'}</span></summary>
        <ol className="mt-2 space-y-1.5">{form[part].map(([, title, text], index) => <li key={index} className="flex items-start justify-between gap-3 border-t border-slate-100 pt-1.5"><span><b>{index + 1}. {title}</b><span className="block text-slate-500">{text}</span></span><span className="shrink-0 text-lg font-bold text-[#0b587b]">{given[index] || '–'}</span></li>)}</ol></details>; }))}
    </section>

    {record.returned && stage === 'hr' && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">Returned by <b>{record.returned.by}</b>: {record.returned.reason}. Correct and send again; the directors confirm from the start.</p>}

    <section className={`${card} space-y-4`}>
      <p className={head}>Bahagian 3 · Peratus Prestasi Keseluruhan (%)</p>
      {!all && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">Not all raters are done. The figures below are provisional.</p>}
      {table('A', scoreA, a, record.peers.length)}{table('B', scoreB, b, record.superiors.length)}{result}
      {!locked && <div className="grid gap-3 text-sm font-semibold text-slate-600 sm:grid-cols-2">
        <label>Kadar kenaikan mengikut jawatan<select value={position} onChange={(event) => set({ position: Number(event.target.value) })} className={`${field} mt-1.5`}>{RATES.map((item, index) => <option key={item.label} value={index}>{item.label} · RM{item.rate}</option>)}</select></label>
        <label>Jumlah dimerit (RM)<input type="number" min="0" value={hr.demerit || ''} onChange={(event) => set({ demerit: event.target.value })} placeholder="0" className={`${field} mt-1.5`} /></label></div>}
      {raiseLine}
      {!locked && <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={busy || !all} onClick={() => { void onAction('appraisal_send', { hr: { ...hr, position } }).then((ok) => { if (ok) window.scrollTo({ top: 0 }); }); }} className={main}>Send to directors</button><button type="button" disabled={busy} onClick={() => void save()} className={plain}>Save draft</button>{!all ? <span className="text-sm text-slate-500">All raters must finish first.</span> : saved ? <span className="text-sm text-emerald-600">Draft saved ✓</span> : null}</div>}
    </section>

    {(mineFilled || stage === 'completed') && <section className={`${card} space-y-4`}>
      <p className={head}>Bahagian 4 · Program Pembangunan Peribadi</p>
      <p className="text-sm text-slate-600">Terangkan secara ringkas jenis latihan yang diperlukan untuk meningkatkan pengetahuan dan kemahiran pekerja yang diperlukan untuk perkembangan kerjayanya jika ada, dan / atau jenis latihan yang diperlukan untuk memperbaiki kelemahannya.</p>
      {part.training.map((line, index) => <input key={index} aria-label={`Training ${index + 1}`} disabled={!partOpen} value={line} maxLength={200} placeholder={`${index + 1})`} onChange={(event) => setPart({ training: part.training.map((old, at) => at === index ? event.target.value : old) })} className={field} />)}
      <p className={head}>Bahagian 6 · Penilaian Perancangan Kerjaya / Penggantian</p>{ticks('career', CAREER, CAREER_MS)}
      <p className={head}>Bahagian 7 · Cadangan</p>{ticks('proposals', PROPOSALS, PROPOSALS_MS)}
      <label className="block text-sm font-semibold text-slate-600">Nama jawatan baru<input disabled={!partOpen} value={part.newTitle} onChange={(event) => setPart({ newTitle: event.target.value })} className={`${field} mt-1.5`} /></label>
      <label className="block text-sm font-semibold text-slate-600">Justifikasi cadangan<textarea disabled={!partOpen} rows={2} value={part.reason} onChange={(event) => setPart({ reason: event.target.value })} className={`${field} mt-1.5`} /></label>
      {partOpen && <p className="text-xs text-slate-500">Current pay comes from the staff record. Proposed basic salary = current + increment (after all raters are done). You can type over any figure.</p>}
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="py-1">RM</th><th className="px-1">SEMASA</th><th className="px-1">CADANGAN</th></tr></thead><tbody>{PAY_ROWS.map((row, index) => <tr key={row}><td className="py-1 pr-2">{PAY_MS[index]}</td>{(['now', 'next'] as const).map((key) => <td key={key} className="px-1"><input type="number" min="0" aria-label={`${row} ${key === 'now' ? 'current' : 'proposed'}`} disabled={!partOpen} value={pay[key][row] || ''} onChange={(event) => setPart({ [key]: { ...part[key], [row]: event.target.value } })} className={`${field} min-w-24 py-1.5`} /></td>)}</tr>)}<tr className="font-bold"><td className="py-1.5">JUMLAH</td><td className="px-2">{two(payTotal(now))}</td><td className="px-2">{two(payTotal(next))}</td></tr></tbody></table></div>
      {partOpen && <div className="flex flex-wrap items-center gap-3"><button type="button" disabled={busy} onClick={() => void onAction('appraisal_dir_save', { part: { ...part, now, next } }).then((ok) => setDraftSaved(ok))} className={plain}>Save draft</button>{draftSaved && <span className="text-sm text-emerald-600">Draft saved ✓</span>}</div>}
    </section>}
    {role === 'hr' && stage === 'hr' && <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Bahagian 4, 6 dan 7 diisi oleh setiap pengarah pada giliran mereka. HR mengisi Bahagian 3 sahaja.</p>}
    {(record.others || []).map((other) => <section key={other.id} className={`${card} space-y-2 text-sm`}><p className={head}>Maklum balas {name(other.id)} · Bahagian 4, 6 dan 7</p>
      {other.part.training?.some(Boolean) && <div><p className="font-semibold">Program Pembangunan Peribadi</p><ol className="list-decimal pl-5">{other.part.training.filter(Boolean).map((line, index) => <li key={index}>{line}</li>)}</ol></div>}
      {Boolean(other.part.career?.length) && <div><p className="font-semibold">Perancangan Kerjaya / Penggantian</p><ul className="list-disc pl-5">{other.part.career!.map((item) => <li key={item}>{CAREER_MS[CAREER.indexOf(item)] || item}</li>)}</ul></div>}
      {Boolean(other.part.proposals?.length) && <div><p className="font-semibold">Cadangan</p><ul className="list-disc pl-5">{other.part.proposals!.map((item) => <li key={item}>{PROPOSALS_MS[PROPOSALS.indexOf(item)] || item}</li>)}</ul></div>}
      {other.part.newTitle && <p>Nama jawatan baru: <b>{other.part.newTitle}</b></p>}{other.part.reason && <p>Justifikasi: {other.part.reason}</p>}
      {PAY_ROWS.some((row) => other.part.now?.[row] || other.part.next?.[row]) && <table className="w-full"><thead><tr className="text-left text-slate-500"><th className="py-1">RM</th><th>SEMASA</th><th>CADANGAN</th></tr></thead><tbody>{PAY_ROWS.map((row, index) => (other.part.now?.[row] || other.part.next?.[row]) ? <tr key={row}><td className="py-1">{PAY_MS[index]}</td><td>{other.part.now?.[row] || ''}</td><td>{other.part.next?.[row] || ''}</td></tr> : null)}<tr className="font-bold"><td className="py-1">JUMLAH</td><td>{two(payTotal(other.part.now || {}))}</td><td>{two(payTotal(other.part.next || {}))}</td></tr></tbody></table>}
    </section>)}
    {(stage === 'director' || stage === 'completed') && <section className={`${card} space-y-3`}>
      <p className={head}>Bahagian 8 · Disahkan oleh Ketua Jabatan, Pengurus Besar dan Komen Sumber Manusia</p>
      {directors.map((director, index) => { const approval = approvals[index]; return <div key={director.id} className="rounded-xl border border-[#dce4ed] p-3 text-sm"><p className="font-semibold">{index + 1}. {name(director.id)} <span className="font-normal text-slate-500">· {OFFICE_MS[director.office] || director.office}</span></p><p className="text-slate-500">{approval ? `Signed and confirmed ${approval.at}${approval.comment ? ` · Komen: ${approval.comment}` : ''}` : stage === 'director' && index === approvals.length ? 'Their turn now' : 'Waiting'}</p>{approval?.signature && <img src={approval.signature} alt={`Signature of ${name(director.id)}`} className="mt-1 h-14" />}</div>; })}
      {role === 'director' && stage === 'director' && turn && <div className="space-y-2 rounded-xl bg-slate-50 p-4"><p className="text-sm">Your turn, <b>{name(turn.id)}</b></p>
        <textarea aria-label="Director comment" rows={2} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Komen (required to return)" className={field} />
        <div className="flex flex-wrap gap-3"><button type="button" disabled={busy} onClick={() => setSigning(true)} className={main}>Sign and confirm</button>
          <button type="button" disabled={busy || !comment.trim()} onClick={() => void onAction('appraisal_return', { comment: comment.trim() })} className={plain}>Return to HR</button></div></div>}
    </section>}
    {signing && turn && <SignaturePad title={`Signature · ${name(turn.id)}`} onClose={() => setSigning(false)} onDone={(picture) => { setSigning(false); setSignature(picture); }} />}
    {signature && turn && <div role="dialog" aria-modal="true" aria-label="Confirm signature" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/60 p-4">
      <div className="max-h-full w-full max-w-lg space-y-3 overflow-y-auto rounded-3xl bg-white p-4 shadow-2xl">
        <h3 className="font-semibold">Confirm your signature</h3>
        <p className="text-sm text-slate-500">{name(turn.id)} · {staffName} · {record.period}</p>
        <img src={signature} alt="Your signature" className="w-full rounded-2xl border-2 border-dashed border-[#dce4ed]" />
        {comment.trim() && <p className="text-sm">Komen: {comment.trim()}</p>}
        <p className="text-sm text-slate-500">Check it first. It cannot be changed after you confirm.</p>
        <button type="button" disabled={busy} onClick={() => { const picture = signature; setSignature(''); void onAction('appraisal_sign', { comment: comment.trim(), signature: picture, part: { ...part, now, next } }).then((ok) => { if (ok) setComment(''); }); }} className={`${main} w-full`}>Confirm and submit</button>
        <div className="flex gap-3"><button type="button" onClick={() => { setSignature(''); setSigning(true); }} className={`${plain} flex-1`}>Sign again</button><button type="button" onClick={() => setSignature('')} className={`${plain} flex-1`}>Cancel</button></div>
      </div>
    </div>}
  </div>;
}
