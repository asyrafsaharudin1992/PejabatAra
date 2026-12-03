import { useEffect, useState, type FormEvent } from 'react';
import { Check, Trophy } from 'lucide-react';
import { assessmentFetch } from './AssessmentRoom';
import { SOTM_INTRO, SOTM_QUESTIONS } from './lib/sotmQuestions';

type Vote = { month: string; closes: string; company: string; branch: string; candidates: { id: string; name: string }[]; answers: string[] | null };

// Staff of the Month voting at the top of Announcements, one card for each branch the person votes in. Drawn by the app, so no picture is downloaded.
export default function SotmVoteCards({ onWaiting }: { onWaiting: (waiting: number) => void }) {
  const [votes, setVotes] = useState<Vote[]>([]);
  useEffect(() => { assessmentFetch('action=sotm_vote').then((result) => setVotes(result.votes || [])).catch(() => setVotes([])); }, []);
  useEffect(() => { if (votes.length) onWaiting(votes.some((item) => !item.answers) ? 1 : 0); }, [votes]);
  return <>{votes.map((vote) => <VoteCard key={`${vote.month}:${vote.company}`} vote={vote} onVotes={setVotes} />)}</>;
}

function VoteCard({ vote, onVotes }: { key?: string; vote: Vote; onVotes: (votes: Vote[]) => void }) {
  const [open, setOpen] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The closing time is kept as Malaysia time, so it is read and shown without shifting.
  const at = (value: string, options: Intl.DateTimeFormatOptions) => new Date(`${value}Z`).toLocaleString('en-GB', { ...options, timeZone: 'UTC' });
  const start = () => { setAnswers(SOTM_QUESTIONS.map((_, index) => { const kept = vote.answers?.[index] || ''; return vote.candidates.some((item) => item.id === kept) ? kept : ''; })); setError(''); setOpen(true); };
  const send = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { const result = await assessmentFetch('action=sotm_vote_cast', { method: 'POST', body: JSON.stringify({ month: vote.month, company: vote.company, answers }) }); onVotes(result.votes); setOpen(false); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to send. Please try again.'); }
    setBusy(false);
  };
  return <section className="overflow-hidden rounded-2xl bg-white shadow-[0_8px_25px_rgba(20,35,59,0.12)]">
    <div className="bg-gradient-to-br from-[#14233b] to-[#0b587b] p-5 text-white">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#ffd166]"><Trophy className="h-4 w-4" />Staff of the Month · {vote.branch}</p>
      <h2 className="mt-2 text-xl font-semibold">{at(`${vote.month}-01T00:00`, { month: 'long', year: 'numeric' })} · Let’s vote!</h2>
      <p className="mt-1 text-sm text-white/75">Voting closes on {at(vote.closes, { day: 'numeric', month: 'long' })} at {at(vote.closes, { hour: 'numeric', minute: '2-digit', hour12: true })}. Your choices are secret.</p>
      {vote.answers && !open && <p className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-emerald-300"><Check className="h-4 w-4" />You have voted</p>}
      {!open && <button type="button" onClick={start} className="mt-3 min-h-11 w-full rounded-xl bg-[#ffd166] px-4 py-2.5 text-sm font-bold text-[#14233b]">{vote.answers ? 'Change my vote' : 'Vote now'}</button>}
    </div>
    {open && <form onSubmit={(event) => void send(event)} className="space-y-4 p-5">
      <p className="text-sm text-slate-600">{SOTM_INTRO}</p>
      {SOTM_QUESTIONS.map(([title, text], index) => <label key={title} className="block text-sm"><span className="block font-semibold text-[#14233b]">{index + 1}. {title}</span><span className="block text-slate-500">{text}</span>
        <select required value={answers[index] || ''} onChange={(event) => setAnswers((current) => current.map((value, at) => at === index ? event.target.value : value))} className="mt-1.5 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm"><option value="">Choose a name…</option>{vote.candidates.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>)}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      <div className="flex gap-2"><button type="submit" disabled={busy} className="min-h-11 flex-1 rounded-xl bg-[#0b587b] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Sending…' : 'Send my vote'}</button><button type="button" disabled={busy} onClick={() => setOpen(false)} className="min-h-11 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-600">Cancel</button></div>
    </form>}
  </section>;
}
