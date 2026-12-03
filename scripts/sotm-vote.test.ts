// Staff of the Month voting against an in-memory database (nothing real is read or written): npx tsx scripts/sotm-vote.test.ts
import assert from 'node:assert';
import { castVote, saveVote, voteFor, voteForHr, voteWaiting } from '../api/_sotm-vote.js';
import { SOTM_QUESTIONS } from '../src/lib/sotmQuestions.js';

const person = (n: number, company: string) => ({ id: `e${n}`, full_name: `P${n}`, company, designation: 'CLINIC ASSISTANT', assessment_staff_id: `s${n}`, status: 'Active' });
const tables: Record<string, any[]> = { branches: [{ id: 'b', name: 'AraOffice HR Private' }], portal_state: [], hr_sotm_votes: [], hr_employees: [person(1, 'KJ'), person(2, 'KJ'), person(3, 'KJ'), person(4, 'SK'), person(5, 'SK')] };
const db: any = { from(name: string) {
  const tests: ((row: any) => boolean)[] = []; let one = false, written: any = null;
  let head = false;
  const q: any = { select: (_columns?: string, options?: { head?: boolean }) => { head = Boolean(options?.head); return q; }, order: () => q, limit: () => q, eq(k: string, v: unknown) { tests.push((r) => r[k] === v); return q; }, in(k: string, v: unknown[]) { tests.push((r) => v.includes(r[k])); return q; }, maybeSingle() { one = true; return q; },
    upsert(value: any, options: { onConflict: string }) { written = value; const keys = options.onConflict.split(','); const at = tables[name].findIndex((r) => keys.every((k) => r[k] === value[k])); if (at < 0) tables[name].push({ ...value }); else Object.assign(tables[name][at], value); return q; },
    then(done: any, failed: any) { const rows = tables[name].filter((r) => tests.every((test) => test(r))); return Promise.resolve({ count: head ? rows.length : null, data: written ? null : one ? rows[0] || null : rows, error: null }).then(done, failed); } };
  return q;
} };
const all = (id: string) => SOTM_QUESTIONS.map(() => id);
const refused = async (work: Promise<unknown>) => { await assert.rejects(work); };

(async () => {
  assert.equal((await voteFor(db, 's1')).votes.length, 0);
  await saveVote(db, { month: '2026-11', closes: '2999-01-01T10:00', candidates: { KJ: ['e1', 'e2', 'e4'], SK: ['e4', 'e5'] } }, 'u');
  // Own branch only, never oneself; a name from the other branch is dropped.
  assert.deepEqual((await voteFor(db, 's1')).votes[0].candidates.map((c: any) => c.id), ['e2']);
  assert.deepEqual((await voteFor(db, 's3')).votes[0].candidates.map((c: any) => c.id), ['e1', 'e2']);
  await refused(castVote(db, 's1', { month: '2026-11', answers: all('e1') }));
  await refused(castVote(db, 's3', { month: '2026-11', answers: all('e4') }));
  await refused(castVote(db, 's3', { month: '2026-11', answers: ['e1'] }));
  assert.equal(await voteWaiting(db, 's3'), true);
  await castVote(db, 's3', { month: '2026-11', answers: all('e1') });
  assert.equal(await voteWaiting(db, 's3'), false);
  await castVote(db, 's3', { month: '2026-11', answers: all('e2') });
  assert.equal(tables.hr_sotm_votes.length, 1);
  // While open HR sees who has voted; the counts only from a branch's third ballot.
  const during = await voteForHr(db, '');
  assert.equal((during.results as any).KJ, null);
  tables.hr_sotm_votes.push({ month: '2026-11', employee_id: 'x1', company: 'KJ', answers: all('e1') }, { month: '2026-11', employee_id: 'x2', company: 'KJ', answers: all('e1') });
  assert.equal(((await voteForHr(db, '')).results as any).KJ.rows[0].id, 'e1');
  tables.hr_sotm_votes.splice(1);
  assert.deepEqual(during.staff.filter((s) => s.voted.length).map((s) => s.id), ['e3']);
  // A director votes in both branches, one at a time; the badge stays until both are done.
  tables.hr_employees.push({ ...person(9, 'KJ'), designation: 'CEO - CFO - DR RESIDENT' });
  assert.deepEqual((await voteFor(db, 's9')).votes.map((v: any) => v.company), ['KJ', 'SK']);
  await castVote(db, 's9', { month: '2026-11', company: 'SK', answers: all('e5') });
  assert.equal(await voteWaiting(db, 's9'), true);
  await castVote(db, 's9', { month: '2026-11', company: 'KJ', answers: all('e2') });
  assert.equal(await voteWaiting(db, 's9'), false);
  assert.deepEqual((await voteForHr(db, '')).staff.find((s) => s.id === 'e9')!.voted, ['KJ', 'SK']);
  await refused(castVote(db, 's3', { month: '2026-11', company: 'SK', answers: all('e5') }));
  const after = await saveVote(db, { month: '2026-11', closes: '2020-01-01T10:00', candidates: during.config!.candidates }, 'u');
  assert.equal((after.results as any).KJ.rows[0].id, 'e2');
  assert.equal((after.results as any).KJ.rows[0].total, SOTM_QUESTIONS.length * 2);
  assert.equal((after.results as any).SK.rows[0].total, SOTM_QUESTIONS.length);
  assert.ok(!JSON.stringify(after).includes('answers'));
  await refused(castVote(db, 's3', { month: '2026-11', answers: all('e1') }));
  console.log('sotm vote: OK');
})();
