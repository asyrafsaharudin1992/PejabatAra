import assert from 'node:assert/strict';
import { leaveApplied, overlayLeave, type RosterDay } from '../src/lib/rosterLeave.js';

const L = (leave_type: string, status: string, half_day: string | null = null, start = '2026-12-01', end = start) => ({ employee_id: 'a', leave_type, status, half_day, start_date: start, end_date: end });
const day = (shift: string, works: boolean): RosterDay => ({ id: 'a', date: '2026-12-01', shift, works, note: '' });
const run = (days: RosterDay[], leaves: ReturnType<typeof L>[]) => overlayLeave(days, leaves, new Map([['a', [1, 2, 3, 4, 5]]]), '2026-12-01', '2026-12-31');

assert.equal(run([day('PM', true)], [L('UL', 'approved')])[0].shift, 'UL');
assert.equal(run([day('UPL', false)], [L('ULEL', 'approved')])[0].shift, 'ULEL'); // an older UPL takes the applied code
assert.equal(run([day('PM', true)], [L('AL', 'pending')])[0].pending, true);
assert.equal(run([day('REST', false)], [L('AL', 'approved')])[0].shift, 'REST');
assert.equal(run([day('PM', true)], [L('AL', 'rejected')])[0].shift, 'PM');
const half = run([day('PM', true)], [L('AL', 'approved', 'AM')])[0];
assert.deepEqual([half.shift, half.half], ['PM', 'AL']);
assert.equal(run([], [L('AL', 'approved', null, '2026-12-05', '2026-12-07')]).length, 1); // the weekend is skipped
assert.equal(run([day('PM', true)], [L('AL', 'pending'), L('EL', 'approved')])[0].shift, 'EL'); // approved wins

assert.ok(leaveApplied([L('ULEL', 'pending')], 'a', '2026-12-01', 'ULEL'));
assert.ok(!leaveApplied([L('ULEL', 'approved')], 'a', '2026-12-01', 'UL'));
assert.ok(leaveApplied([L('ML', 'approved')], 'a', '2026-12-01', 'MC'));
assert.ok(!leaveApplied([L('AL', 'approved')], 'a', '2026-12-01', 'UPL'));
assert.ok(!leaveApplied([L('AL', 'cancelled')], 'a', '2026-12-01', 'AL'));
console.log('Roster leave tests passed.');
