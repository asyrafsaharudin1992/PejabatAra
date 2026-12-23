import assert from 'node:assert/strict';
import { applyEdits, editsOf, type NoticeText } from '../src/lib/taxNotices.ts';

const base: NoticeText[] = [[54, 581, 'NAME'], [180, 455, 'IG'], [90, 290, 'OFFICER']];
const typed: NoticeText[] = [[54, 581, 'NEW NAME'], [180, 455, ''], [90, 290, 'OFFICER'], [200.5, 100, 'ADDED']];
const edits = editsOf(base, typed);
assert.deepEqual(edits, { '54,581': 'NEW NAME', '180,455': '', '200.5,100': 'ADDED' });
assert.deepEqual(applyEdits(base, edits), [[54, 581, 'NEW NAME'], [90, 290, 'OFFICER'], [200.5, 100, 'ADDED']]);
// What was not typed over still follows the record.
assert.equal(applyEdits([[90, 290, 'ANOTHER OFFICER']], edits)[0][2], 'ANOTHER OFFICER');
// A saved page shown again and saved again keeps the same changes.
assert.deepEqual(editsOf(base, [...applyEdits(base, edits), [180, 455, '']]), edits);
console.log('Tax notice edit checks passed.');
