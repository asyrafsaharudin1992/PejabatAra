import { branchId } from './_office-db.js';
import { SOTM_QUESTIONS } from '../src/lib/sotmQuestions.js';

// Staff of the Month voting. HR keeps, for each month, the closing date and time (Malaysia) and the staff who can be chosen at each branch; staff vote once
// (and may change it until the closing date) from Announcements, for their own branch. Who chose whom is never returned to anyone:
// HR sees who has voted, and the counts per name (while voting is open, only from a branch's third ballot, so one choice cannot be read off).
const BRANCH = 'AraOffice HR Private', KEY = 'sotm_vote', SHOWN_FROM = 3;
type Company = 'KJ' | 'SK';
const COMPANIES: Company[] = ['KJ', 'SK'];
type Month = { closes: string; candidates: Record<Company, string[]> };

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
  const ballots = (data || []) as { employee_id: string; company: Company; answers: string[] }[];
  const voted = new Set(ballots.map((item) => item.employee_id));
  const closed = Boolean(config && !isOpen(config.closes));
  const name = new Map(staff.map((item) => [item.id, item.full_name]));
  const results = config ? Object.fromEntries(COMPANIES.map((company) => {
    const mine = ballots.filter((item) => item.company === company);
    if (!closed && mine.length < SHOWN_FROM) return [company, null];
    const rows = config.candidates[company].map((id) => {
      const counts = SOTM_QUESTIONS.map((_, index) => mine.filter((item) => item.answers?.[index] === id).length);
      return { id, name: name.get(id) || 'Former staff', counts, total: counts.reduce((sum, count) => sum + count, 0) };
    });
    return [company, { ballots: mine.length, rows: rows.sort((x, y) => y.total - x.total || y.counts[y.counts.length - 1] - x.counts[x.counts.length - 1] || x.name.localeCompare(y.name)) }];
  })) : null;
  return {
    setUp: !error, month, config, closed, results,
    staff: staff.map((item) => ({ id: item.id, name: item.full_name, company: item.company, designation: item.designation || '', canVote: item.status === 'Active' && Boolean(item.assessment_staff_id), voted: voted.has(item.id) })),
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
// The vote open to this person now: the latest month still open that has names for their branch.
async function openVote(db: any, staffId: string) {
  const open = Object.entries(await loadMonths(db)).filter(([, item]) => isOpen(item.closes)).sort(([x], [y]) => y.localeCompare(x));
  if (!open.length) return null;
  const { data: me, error } = await db.from('hr_employees').select('id,company,status').eq('assessment_staff_id', staffId).maybeSingle();
  if (error) throw error;
  if (!me || me.status !== 'Active' || !COMPANIES.includes(me.company)) return null;
  const company = me.company as Company;
  const found = open.find(([, item]) => item.candidates[company]?.length);
  return found ? { month: found[0], closes: found[1].closes, company, me: me.id as string, ids: found[1].candidates[company].filter((id) => id !== me.id) } : null;
}

// For the red number on Announcements: voting is open to this person and they have not voted. One small read when no voting is open.
export async function voteWaiting(db: any, staffId: string) {
  const vote = await openVote(db, staffId);
  if (!vote) return false;
  const { count, error } = await db.from('hr_sotm_votes').select('month', { count: 'exact', head: true }).eq('month', vote.month).eq('employee_id', vote.me);
  if (error) throw error;
  return !count;
}

export async function voteFor(db: any, staffId: string) {
  const vote = await openVote(db, staffId);
  if (!vote) return { vote: null };
  const { data: ballot, error } = await db.from('hr_sotm_votes').select('answers').eq('month', vote.month).eq('employee_id', vote.me).maybeSingle();
  if (missingTable(error)) return { vote: null };
  if (error) throw error;
  const { data: people, error: peopleError } = await db.from('hr_employees').select('id,full_name').in('id', vote.ids).order('full_name');
  if (peopleError) throw peopleError;
  return { vote: { month: vote.month, closes: vote.closes, candidates: (people || []).map((item: any) => ({ id: item.id, name: item.full_name })), answers: ballot?.answers || null } };
}

export async function castVote(db: any, staffId: string, body: any) {
  const vote = await openVote(db, staffId);
  if (!vote || vote.month !== body.month) throw fail('Voting has closed.', 409);
  const answers: string[] = SOTM_QUESTIONS.map((_, index) => String(body.answers?.[index] || ''));
  if (!answers.every((id) => vote.ids.includes(id))) throw fail('Choose one name for every question.');
  const { error } = await db.from('hr_sotm_votes').upsert({ month: vote.month, employee_id: vote.me, company: vote.company, answers, updated_at: new Date().toISOString() }, { onConflict: 'month,employee_id' });
  if (missingTable(error)) throw notSetUp();
  if (error) throw error;
  return await voteFor(db, staffId);
}
