import assert from 'node:assert/strict';
import { AL_PLAN_NOTE, overlayLeave, uploadNote, type RosterDay } from '../src/lib/rosterLeave.ts';
import { leaveDays } from '../api/_assessment.ts';

assert.equal(uploadNote('AL', false), AL_PLAN_NOTE);
assert.equal(uploadNote('AL', true), 'AL');
assert.equal(uploadNote('ML', false), 'ML');
assert.equal(uploadNote('AM-9', false), '');
// A planned AL day still counts as a working day when the staff member applies (rosterFor marks leave codes as working).
assert.equal(leaveDays('2027-01-05', '2027-01-05', null, [], { '2027-01-05': true }), 1);
const day: RosterDay = { id: 'a', date: '2027-01-05', shift: 'AL', works: false, note: AL_PLAN_NOTE };
const show = (status?: string) => overlayLeave([day], status ? [{ employee_id: 'a', leave_type: 'AL', start_date: day.date, end_date: day.date, status }] : [], new Map(), '2027-01-01', '2027-01-31')[0];
assert.equal(show().note, AL_PLAN_NOTE);
assert.equal(show('pending').pending, true);
assert.equal(show('approved').note, 'Approved leave');
assert.equal(show('rejected').note, AL_PLAN_NOTE);
console.log('Roster AL plan checks passed.');
