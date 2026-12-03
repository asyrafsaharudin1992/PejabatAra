// The annual appraisal flow against an in-memory database (nothing real is read or written): npx tsx scripts/appraisal-flow.test.ts
import assert from 'node:assert';
import { appraisalCounts, appraisalStaffAction } from '../api/_appraisal.js';
import { APPRAISAL_FORMS } from '../src/lib/appraisalForms.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const tables: Record<string, any[]> = {
  hr_employees: [[1, 'STAFF', 'CLINIC ASSISTANT'], [2, 'PEER', 'CLINIC ASSISTANT'], [3, 'BOSS1', 'ADMIN CLINICAL'], [4, 'BOSS2', 'DOCTOR'], [5, 'OFFICER', 'HR ADMINISTRATIVE OFFICER'], [6, 'LUQMAN', 'COO'], [7, 'SYAFIQ', 'CHRO'], [8, 'ASYRAF', 'CEO']]
    .map(([n, full_name, designation]) => ({ id: id(n as number), full_name, designation, status: 'Active', assessment_staff_id: `s${n}`, basic_salary: 2000, fixed_allowances: [{ name: 'Meal', amount: 100 }] })),
  hr_appraisals: [{ id: id(100), employee_id: id(1), staff_name: 'STAFF', employee_code: 'X', designation: 'CLINIC ASSISTANT', company: 'KJ', form_key: 'pembantu', questions: APPRAISAL_FORMS.pembantu, period: 'Annual', stage: 'rating', hr_officer_id: id(5), hr_part: {}, return_reason: '', returned_by: '' }],
  hr_appraisal_raters: [[201, 2, 'A', 1], [202, 3, 'B', 1], [203, 4, 'B', 2]].map(([n, who, part, seq]) => ({ id: id(n as number), appraisal_id: id(100), employee_id: id(who as number), rater_name: `R${who}`, job_title: '', part, seq, marks: [], submitted_at: null })),
  hr_appraisal_approvals: [],
};
let serial = 900;
const db = { from(name: string) {
  const tests: ((row: any) => boolean)[] = []; let op = 'select', values: any, one = false, joined = false, sort = '';
  const q: any = {
    select(columns = '') { joined = columns.includes('hr_appraisals!inner'); return q; },
    eq(k: string, v: unknown) { tests.push((r) => r[k] === v); return q; }, is(k: string, v: unknown) { tests.push((r) => (r[k] ?? null) === v); return q; }, in(k: string, v: unknown[]) { tests.push((r) => v.includes(r[k])); return q; },
    order(k: string) { sort ||= k; return q; }, limit() { return q; }, maybeSingle() { one = true; return q; },
    update(v: any) { op = 'update'; values = v; return q; }, insert(v: any) { op = 'insert'; values = v; return q; }, delete() { op = 'delete'; return q; },
    then(done: any, failed: any) {
      let rows = tables[name].filter((r) => tests.every((t) => t(r)));
      if (op === 'insert') rows = [values].flat().map((v: any) => { const row = { id: id(serial++), signed_at: null, comment: '', ...v }; tables[name].push(row); return row; });
      if (op === 'update') rows.forEach((r) => Object.assign(r, values));
      if (op === 'delete') tables[name] = tables[name].filter((r) => !rows.includes(r));
      if (sort) rows = [...rows].sort((a, b) => a[sort] > b[sort] ? 1 : a[sort] < b[sort] ? -1 : 0);
      const out = rows.map((r) => ({ ...r, ...(joined ? { hr_appraisals: { ...tables.hr_appraisals.find((a) => a.id === r.appraisal_id) } } : {}) }));
      return Promise.resolve({ data: one ? out[0] || null : out, error: null }).then(done, failed);
    },
  };
  return q;
} };
const run = async (who: number, action: string, body: any = {}, query: any = {}) => {
  let out: any; const res: any = { status: () => res, json: (v: unknown) => { out = v; return res; } };
  await appraisalStaffAction({ method: ['appraisal_sheets', 'appraisal_desk', 'appraisal_get'].includes(action) ? 'GET' : 'POST', query }, res, db, { id: `s${who}` }, action, body);
  return out;
};
const refused = (promise: Promise<unknown>, status: number) => assert.rejects(promise, (error: any) => error.status === status);
const form = APPRAISAL_FORMS.pembantu, full = (part: 'A' | 'B') => form[part].map(() => 4);

(async () => {
  // Part B has no order: the second superior has the sheet before the first has submitted.
  assert.deepEqual((await appraisalCounts(db, id(4))), { a: 0, b: 1, hasB: true, desk: 0, hasDesk: false });
  assert.equal((await appraisalCounts(db, id(3))).b, 1);
  assert.equal((await run(4, 'appraisal_sheets', {}, { part: 'B' })).sheets.length, 1);
  await refused(run(2, 'appraisal_marks', { id: id(202), marks: full('B') }), 404);
  await refused(run(2, 'appraisal_marks', { id: id(201), marks: [4], submit: true }), 400);
  await run(2, 'appraisal_marks', { id: id(201), marks: [4] });
  assert.deepEqual((await run(5, 'appraisal_get', {}, { id: id(100) })).record.marks, {});
  await refused(run(1, 'appraisal_get', {}, { id: id(100) }), 403);
  await refused(run(6, 'appraisal_get', {}, { id: id(100) }), 403);
  await run(2, 'appraisal_marks', { id: id(201), marks: full('A'), submit: true });
  await run(3, 'appraisal_marks', { id: id(202), marks: full('B'), submit: true });
  assert.equal((await appraisalCounts(db, id(4))).b, 1);
  await refused(run(5, 'appraisal_send', { id: id(100), hr: { position: 3 } }), 409);
  await run(4, 'appraisal_marks', { id: id(203), marks: full('B'), submit: true });
  assert.equal(tables.hr_appraisals[0].stage, 'hr');
  assert.equal((await appraisalCounts(db, id(5))).desk, 1);
  const hrView = await run(5, 'appraisal_get', {}, { id: id(100) });
  assert.equal(hrView.role, 'hr'); assert.deepEqual(hrView.record.payNow, { 'Basic salary': '2000.00', 'Meal allowance': '100.00' });
  await run(5, 'appraisal_send', { id: id(100), hr: { position: 3, demerit: '10', training: ['x'] } });
  assert.equal(tables.hr_appraisals[0].result.total, 100); assert.equal(tables.hr_appraisals[0].result.increment, 140);
  assert.deepEqual(tables.hr_appraisal_approvals.map((r) => r.director_name), ['LUQMAN', 'SYAFIQ', 'ASYRAF']);
  await refused(run(2, 'appraisal_marks', { id: id(201), marks: full('A') }), 409);
  assert.equal((await appraisalCounts(db, id(7))).desk, 0);
  await refused(run(7, 'appraisal_sign', { id: id(100), signature: 'data:image/png;base64,AAAA' }), 409);
  await run(6, 'appraisal_sign', { id: id(100), signature: 'data:image/png;base64,AAAA' });
  await refused(run(7, 'appraisal_return', { id: id(100) }), 400);
  assert.deepEqual(await run(7, 'appraisal_return', { id: id(100), comment: 'check' }), { returned: true });
  assert.equal(tables.hr_appraisals[0].stage, 'hr'); assert.equal(tables.hr_appraisal_approvals.length, 0);
  await run(5, 'appraisal_send', { id: id(100), hr: { position: 3 } });
  for (const who of [6, 7, 8]) { assert.equal((await run(who, 'appraisal_desk')).items[0].waiting, true); await run(who, 'appraisal_sign', { id: id(100), signature: 'data:image/png;base64,AAAA' }); }
  assert.equal(tables.hr_appraisals[0].stage, 'completed');
  assert.equal((await run(8, 'appraisal_get', {}, { id: id(100) })).record.approvals.length, 3);
  console.log('appraisal flow: OK');
})();
