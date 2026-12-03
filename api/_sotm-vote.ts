import { branchId } from './_office-db.js';
import { SOTM_QUESTIONS } from '../src/lib/sotmQuestions.js';

// Staff of the Month voting. HR keeps, for each month, the closing date and time (Malaysia) and the staff who can be chosen at each branch; staff vote once
// (and may change it until the closing date) from Announcements, for their own branch; the directors, the office staff and Quality
// Control vote for both branches. Who chose whom is never returned to anyone:
// HR sees who has voted, and the counts per name (while voting is open, only from a branch's third ballot, so one choice cannot be read off).
const BRANCH = 'AraOffice HR Private', KEY = 'sotm_vote', SHOWN_FROM = 3;
type Company = 'KJ' | 'SK';
const COMPANIES: Company[] = ['KJ', 'SK'];
type Month = { closes: string; candidates: Record<Company, string[]> };
const NAMES: Record<Company, string> = { KJ: 'Kajang', SK: 'Seri Kembangan' };
const BOTH = /^\s*(CEO|CHRO|COO|CPO)\b|^\s*(ADMIN ASSISTANT|FINANCE ADMINISTRATIVE OFFICER|HR ADMINISTRATIVE OFFICER|QUALITY CONTROL OFFICER)\s*$/i;
const branchesOf = (person: { company: Company; designation?: string | null }): Company[] => BOTH.test(String(person.designation || '')) ? COMPANIES : [person.company];
// A ballot row holds a list of answers for the voter's own branch, or {KJ, SK} for someone who votes in both.
type Ballot = Partial<Record<Company, string[]>>;
const ballotOf = (row: { company: Company; answers: any } | null | undefined): Ballot => !row ? {} : Array.isArray(row.answers) ? { [row.company]: row.answers } : row.answers || {};

const fail = (message: string, status = 400) => Object.assign(new Error(message), { status });
const nowMy = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 16);
const isOpen = (closes: string) => closes > nowMy();
const missingTable = (error: any) => ['42P01', 'PGRST205'].includes(error?.code);
const notSetUp = () => fail('Voting is not set up yet. System Admin needs to run the latest database migration first.', 503);

async function loadMonths(db: any): Promise<Record<string, Month>> {
  const branch = await branchId(db, BRANCH, false);
  if (!branch) return {};
  const { data, error } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', KEY).maybeSingle();
  if (error) throw error;
  return data?.payload?.months || {};
}

// The staff of a voting month: those still active, and those who left during or after that month (they can be chosen, not vote).
async function monthStaff(db: any, month: string) {
  const { data, error } = await db.from('hr_employees').select('id,full_name,company,designation,assessment_staff_id,status,resign_date').in('company', COMPANIES).order('full_name');
  if (error) throw error;
  return ((data || []) as { id: string; full_name: string; company: Company; designation: string; assessment_staff_id: string | null; status: string; resign_date: string | null }[]).filter((item) => item.status === 'Active' || String(item.resign_date || '') >= `${month}-01`);
}

// ---- Office HR
export async function voteForHr(db: any, asked: string) {
  const months = await loadMonths(db);
  const month = /^\d{4}-\d{2}$/.test(asked) ? asked : Object.keys(months).sort().pop() || nowMy().slice(0, 7);
  const config = months[month] || null;
  const staff = await monthStaff(db, month);
  const { data, error } = await db.from('hr_sotm_votes').select('employee_id,company,answers').eq('month', month).limit(500);
  if (error && !missingTable(error)) throw error;
  const ballots = ((data || []) as { employee_id: string; company: Company; answers: any }[]).map((item) => ({ employee_id: item.employee_id, ballot: ballotOf(item) }));
  const voted = new Map(ballots.map((item) => [item.employee_id, COMPANIES.filter((company) => item.ballot[company])]));
  const closed = Boolean(config && !isOpen(config.closes));
  const name = new Map(staff.map((item) => [item.id, item.full_name]));
  const results = config ? Object.fromEntries(COMPANIES.map((company) => {
    const mine = ballots.flatMap((item) => item.ballot[company] ? [item.ballot[company]!] : []);
    if (!closed && mine.length < SHOWN_FROM) return [company, null];
    const rows = config.candidates[company].map((id) => {
      const counts = SOTM_QUESTIONS.map((_, index) => mine.filter((answers) => answers[index] === id).length);
      return { id, name: name.get(id) || 'Former staff', counts, total: counts.reduce((sum, count) => sum + count, 0) };
    });
    return [company, { ballots: mine.length, rows: rows.sort((x, y) => y.total - x.total || y.counts[y.counts.length - 1] - x.counts[x.counts.length - 1] || x.name.localeCompare(y.name)) }];
  })) : null;
  return {
    setUp: !error, month, config, closed, results,
    staff: staff.map((item) => ({ id: item.id, name: item.full_name, company: item.company, designation: item.designation || '', canVote: item.status === 'Active' && Boolean(item.assessment_staff_id), votesIn: branchesOf(item), voted: voted.get(item.id) || [] })),
  };
}

export async function saveVote(db: any, body: any, userId: string) {
  const month = String(body.month || ''), closes = String(body.closes || '');
  if (!/^\d{4}-\d{2}$/.test(month)) throw fail('Choose the month.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(closes)) throw fail('Choose the closing date and time.');
  const staff = await monthStaff(db, month);
  const candidates = Object.fromEntries(COMPANIES.map((company) => [company, [...new Set<string>((Array.isArray(body.candidates?.[company]) ? body.candidates[company] : []).map(String))].filter((id) => staff.some((item) => item.id === id && item.company === company))])) as Month['candidates'];
  if (COMPANIES.some((company) => candidates[company].length === 1)) throw fail('Choose at least two names for a branch, or none.');
  if (COMPANIES.every((company) => !candidates[company].length)) throw fail('Choose the staff who can be voted for.');
  const months = { ...(await loadMonths(db)), [month]: { closes, candidates } };
  const branch = await branchId(db, BRANCH, true);
  const { error } = await db.from('portal_state').upsert({ branch_id: branch, state_key: KEY, payload: { months }, updated_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'branch_id,state_key' });
  if (error) throw error;
  return await voteForHr(db, month);
}

// ---- Individual Sign In
// The vote open to this person now: the latest month still open that has names for a branch they vote in.
async function openVote(db: any, staffId: string) {
  const open = Object.entries(await loadMonths(db)).filter(([, item]) => isOpen(item.closes)).sort(([x], [y]) => y.localeCompare(x));
  if (!open.length) return null;
  const { data: me, error } = await db.from('hr_employees').select('id,company,designation,status').eq('assessment_staff_id', staffId).maybeSingle();
  if (error) throw error;
  if (!me || me.status !== 'Active' || !COMPANIES.includes(me.company)) return null;
  const mine = branchesOf(me);
  const found = open.find(([, item]) => mine.some((company) => item.candidates[company]?.length));
  if (!found) return null;
  const [month, config] = found;
  return { month, closes: config.closes, company: me.company as Company, me: me.id as string, branches: mine.filter((company) => config.candidates[company]?.length).map((company) => ({ company, ids: config.candidates[company].filter((id) => id !== me.id) })) };
}

async function myRow(db: any, month: string, employee: string) {
  const { data, error } = await db.from('hr_sotm_votes').select('company,answers').eq('month', month).eq('employee_id', employee).maybeSingle();
  if (error) throw error;
  return data as { company: Company; answers: any } | null;
}

// For the red number on Announcements: voting is open to this person and a branch of theirs is still to be voted. One small read when no voting is open.
export async function voteWaiting(db: any, staffId: string) {
  const vote = await openVote(db, staffId);
  if (!vote) return false;
  const ballot = ballotOf(await myRow(db, vote.month, vote.me));
  return vote.branches.some((item) => !ballot[item.company]);
}

export async function voteFor(db: any, staffId: string) {
  const vote = await openVote(db, staffId);
  if (!vote) return { votes: [] };
  let row: Awaited<ReturnType<typeof myRow>>;
  try { row = await myRow(db, vote.month, vote.me); } catch (error) { if (missingTable(error)) return { votes: [] }; throw error; }
  const ballot = ballotOf(row);
  const { data: people, error } = await db.from('hr_employees').select('id,full_name').in('id', vote.branches.flatMap((item) => item.ids)).order('full_name');
  if (error) throw error;
  return { votes: vote.branches.map((item) => ({ month: vote.month, closes: vote.closes, company: item.company, branch: NAMES[item.company], candidates: (people || []).filter((person: any) => item.ids.includes(person.id)).map((person: any) => ({ id: person.id, name: person.full_name })), answers: ballot[item.company] || null })) };
}

export async function castVote(db: any, staffId: string, body: any) {
  const vote = await openVote(db, staffId);
  const chosen = vote?.branches.find((item) => item.company === (body.company || vote.company));
  if (!vote || vote.month !== body.month || !chosen) throw fail('Voting has closed.', 409);
  const answers: string[] = SOTM_QUESTIONS.map((_, index) => String(body.answers?.[index] || ''));
  if (!answers.every((id) => chosen.ids.includes(id))) throw fail('Choose one name for every question.');
  const ballot: Ballot = { ...ballotOf(await myRow(db, vote.month, vote.me)), [chosen.company]: answers };
  const alone = Object.keys(ballot).length === 1 && ballot[vote.company];
  const { error } = await db.from('hr_sotm_votes').upsert({ month: vote.month, employee_id: vote.me, company: vote.company, answers: alone || ballot, updated_at: new Date().toISOString() }, { onConflict: 'month,employee_id' });
  if (missingTable(error)) throw notSetUp();
  if (error) throw error;
  return await voteFor(db, staffId);
}
