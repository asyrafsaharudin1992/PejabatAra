import { useEffect, useState, type FormEvent } from 'react';
import { officeFetch } from './lib/officeApi';
import { card } from './AssessmentStaff';
import { SOTM_QUESTIONS } from './lib/sotmQuestions';
import SotmReport from './SotmReport';

type Company = 'KJ' | 'SK';
const BRANCHES: [Company, string][] = [['KJ', 'Kajang'], ['SK', 'Seri Kembangan']];
type Staff = { id: string; name: string; company: Company; designation: string; canVote: boolean; votesIn: Company[]; voted: Company[] };
type Row = { id: string; name: string; counts: number[]; total: number };
type Data = { setUp: boolean; month: string; config: { closes: string; candidates: Record<Company, string[]> } | null; closed: boolean; results: Record<Company, { ballots: number; rows: Row[] } | null> | null; staff: Staff[] };

const nowMy = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16);
// A list, not a month box: Safari on a computer has no month picker, and a half-typed month reloaded the page's data.
const monthName = (value: string) => new Date(`${value}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthChoices = (shown: string) => {
  const now = new Date(Date.now() + 8 * 3600000), months = new Set([shown]);
  for (let by = 3; by >= -11; by -= 1) months.add(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + by, 1)).toISOString().slice(0, 7));
  return [...months].sort().reverse();
};
const field = 'mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm';
const label = 'block text-xs font-semibold text-slate-500';

async function call(query: string, body?: unknown) {
  const response = await officeFetch(`/api/status?resource=hr&${query}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const result = await response.json();
  if (!response.ok || result.error) throw new Error(result.error || 'Something went wrong. Please try again.');
  return result;
}

// Bars of the votes each name has: the long bar is all eight questions, the gold figure the overall "Staff of the Month" choice.
function Chart({ rows }: { rows: Row[] }) {
  const top = Math.max(1, ...rows.map((row) => row.total)), voted = rows.filter((row) => row.total);
  return <ul className="space-y-2.5">{voted.map((row) => <li key={row.id} className="text-sm">
    <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 truncate font-semibold text-[#14233b]">{row.name}</span><span className="shrink-0 tabular-nums text-slate-500"><b className="text-[#14233b]">{row.total}</b> votes · <b className="text-[#b57a00]">{row.counts[row.counts.length - 1]}</b> SOTM</span></div>
    <div className="mt-1 h-3 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#0b587b]" style={{ width: `${(row.total / top) * 100}%` }} /></div>
  </li>)}{rows.length > voted.length && <li className="text-xs text-slate-500">No votes yet: {rows.filter((row) => !row.total).map((row) => row.name).join(', ')}</li>}</ul>;
}

// HR > Miscellaneous > SOTM > Voting: the names staff choose from, the closing date, who has voted, and the counts.
export default function HRSotmVote({ onError }: { onError: (message: string) => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [closes, setCloses] = useState('');
  const [chosen, setChosen] = useState<Record<Company, string[]>>({ KJ: [], SK: [] });
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const [report, setReport] = useState<Company | ''>('');
  const fail = (cause: unknown) => onError(cause instanceof Error ? cause.message : 'Unable to load voting.');
  // A new month starts with the names of the month before, or every clinic assistant.
  const show = (result: Data, keep?: Record<Company, string[]>) => {
    setData(result); setCloses(result.config?.closes || '');
    const assistants = (company: Company) => result.staff.filter((item) => item.company === company && /^\s*CLINIC ASSISTANT\s*$/i.test(item.designation)).map((item) => item.id);
    setChosen(result.config?.candidates || (keep && (keep.KJ.length || keep.SK.length) ? keep : { KJ: assistants('KJ'), SK: assistants('SK') }));
  };
  const load = (month: string) => { setBusy(true); setNotice(''); call(`action=sotm_vote&month=${month}`).then((result: Data) => show(result, chosen)).catch(fail).finally(() => setBusy(false)); };
  useEffect(() => { load(''); }, []);
  const save = async (date: string, done: string) => {
    if (!data) return;
    setBusy(true); setNotice('');
    try { show(await call('action=sotm_vote_save', { action: 'sotm_vote_save', month: data.month, closes: date, candidates: chosen })); setNotice(done); }
    catch (cause) { fail(cause); }
    setBusy(false);
  };
  const submit = (event: FormEvent) => { event.preventDefault(); void save(closes, 'Saved. Staff vote under Announcements until the closing time.'); };
  if (!data) return <p role="status" className="text-sm text-slate-500">{busy ? 'Loading…' : 'Unable to load voting.'}</p>;
  const running = Boolean(data.config && !data.closed);
  const toggle = (company: Company, id: string) => setChosen((current) => ({ ...current, [company]: current[company].includes(id) ? current[company].filter((item) => item !== id) : [...current[company], id] }));
  return <div className="space-y-4">
    {!data.setUp && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Voting is not set up yet. System Admin needs to run the latest database migration first.</p>}
    <form onSubmit={submit} className={`${card} space-y-4`}>
      <div><h3 className="text-lg font-semibold">Staff of the Month voting</h3><p className="mt-1 text-sm text-slate-500">Every staff member, doctors included, votes once under Announcements for their own branch (directors, office staff and Quality Control vote for both), and cannot choose themselves. Nobody sees who chose whom.</p>
        {data.config && <p className={`mt-2 text-sm font-semibold ${running ? 'text-emerald-600' : 'text-slate-500'}`}>{running ? 'Voting is open.' : 'Voting is closed.'}</p>}</div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Month<select value={data.month} disabled={busy} onChange={(event) => load(event.target.value)} className={field}>{monthChoices(data.month).map((item) => <option key={item} value={item}>{monthName(item)}</option>)}</select></label>
        <label className={label}>Voting closes (date and time)<input type="datetime-local" required value={closes} onChange={(event) => setCloses(event.target.value)} className={field} /></label>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">{BRANCHES.map(([company, name]) => <details key={company} className="rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-semibold">Names to choose from · {name} ({chosen[company].length})</summary>
        <ul className="mt-2 max-h-72 space-y-1 overflow-y-auto">{data.staff.filter((item) => item.company === company).map((item) => <li key={item.id}><label className="flex items-start gap-2 py-1 text-sm"><input type="checkbox" checked={chosen[company].includes(item.id)} onChange={() => toggle(company, item.id)} className="mt-1" /><span>{item.name}<span className="block text-xs text-slate-400">{item.designation}</span></span></label></li>)}</ul></details>)}</div>
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-700">{notice}</p>}
      <div className="flex flex-wrap gap-2">{data.config && <button type="button" disabled={busy} onClick={() => load(data.month)} className="order-last h-11 rounded-xl border border-slate-200 px-5 text-sm font-semibold text-[#0b587b]">Refresh</button>}<button type="submit" disabled={busy || !data.setUp} className="h-11 rounded-xl bg-[#0b587b] px-5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Please wait…' : 'Save'}</button>
        {running && <button type="button" disabled={busy} onClick={() => { if (window.confirm('Close voting now? Staff can no longer vote.')) void save(nowMy(), 'Voting is closed.'); }} className="h-11 rounded-xl border border-rose-200 px-5 text-sm font-semibold text-rose-700">Close voting now</button>}</div>
    </form>
    {data.config && BRANCHES.map(([company, name]) => {
      const voters = data.staff.filter((item) => item.votesIn.includes(company) && item.canVote), done = voters.filter((item) => item.voted.includes(company)).length, result = data.results?.[company];
      if (!data.config!.candidates[company].length) return null;
      return <section key={company} className={`${card} space-y-3`}>
        <h3 className="text-base font-semibold">{name} · {done} of {voters.length} have voted</h3>
        {voters.length > done && <details className="text-sm"><summary className="cursor-pointer text-slate-600">Not voted yet ({voters.length - done})</summary><p className="mt-1 text-slate-500">{voters.filter((item) => !item.voted.includes(company)).map((item) => item.name).join(', ')}</p></details>}
        {!result ? <p className="text-sm text-slate-500">The chart appears from the third vote, so that nobody’s choice can be worked out.</p> : <><p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{data.closed ? 'Final result' : 'So far'} · {result.ballots} ballots</p><Chart rows={result.rows} />{data.closed && result.ballots > 0 && <button type="button" onClick={() => setReport(company)} className="h-11 rounded-xl bg-[#0b587b] px-5 text-sm font-bold text-white">Report (PDF)</button>}{report === company && <SotmReport branch={name} month={data.month} ballots={result.ballots} rows={result.rows} onDone={() => setReport('')} />}<details className="text-sm"><summary className="cursor-pointer text-slate-600">Count by question</summary><div className="mt-2 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
          <thead className="text-xs uppercase text-slate-400"><tr><th className="py-2 pr-3">Staff</th>{SOTM_QUESTIONS.map(([title], index) => <th key={title} title={title} className="px-1.5 text-right">{index === SOTM_QUESTIONS.length - 1 ? 'SOTM' : `Q${index + 1}`}</th>)}<th className="pl-3 text-right">Total</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{result.rows.map((row, at) => <tr key={row.id} className={at === 0 && row.total ? 'bg-amber-50 font-semibold' : ''}><td className="py-2 pr-3">{row.name}</td>{row.counts.map((count, index) => <td key={index} className="px-1.5 text-right tabular-nums">{count}</td>)}<td className="pl-3 text-right font-bold tabular-nums">{row.total}</td></tr>)}</tbody></table>
          <p className="mt-2 text-xs text-slate-500">{SOTM_QUESTIONS.slice(0, -1).map(([title], index) => `Q${index + 1} ${title}`).join(' · ')} · SOTM: overall choice</p></div></details></>}
      </section>;
    })}
  </div>;
}
