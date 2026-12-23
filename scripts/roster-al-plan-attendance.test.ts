import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDaysFrom } from '../api/_attendance.ts';

const person: any = { id: 'a', company: 'SK', designation: 'CLINIC ASSISTANT', join_date: '2020-01-01', work_days: [1, 2, 3, 4, 5], clock_required: 'full' };
const rules: any = { lateGrace: 5, policyFor: () => ({ minMinutes: 60 }) };
const planned = { employee_id: 'a', work_date: '2026-12-01', shift: 'AL', works: false, note: 'AL plan' };
const run = (leave: any[] = [], waiting: any[] = [], clocks: any[] = [], date = planned.work_date) =>
  buildDaysFrom({ roster: [{ ...planned, work_date: date }], clocks, leave, waiting, holidays: [], ot: [], credit: [], clockRequests: [] } as any, [person], date, date, rules).get('a')![0];
const applied = [{ employee_id: 'a', leave_type: 'AL', start_date: '2026-12-01', end_date: '2026-12-01' }];
assert.equal(run().status, 'absent');
assert.equal(run(applied).status, 'leave');
assert.equal(run([], applied).status, 'leave-pending');
assert.equal(run([], [], [{ employee_id: 'a', kind: 'in', clock_at: '2026-12-01T09:00:00+08:00' }]).status, 'no-times');
assert.equal(run([], [], [], '2099-01-05').status, 'upcoming');
console.log('AL plan attendance checks passed.');
