// The Staff of the Month report figures, against HR's own October 2026 Kajang counts (7 ballots): npx tsx scripts/sotm-report.test.ts
import assert from 'node:assert';
import { questionPlaces, shortName, winners } from '../src/lib/sotmReport.js';

const row = (id: string, counts: number[]) => ({ id, name: id, counts });
const rows = [row('Ainina', [2, 3, 2, 3, 2, 2, 3, 2]), row('Amy', [1, 2, 2, 0, 3, 1, 1, 2]), row('Athirah', [1, 2, 2, 1, 1, 1, 1, 2]), row('Najwa', [2, 0, 1, 1, 1, 1, 2, 1]), row('Suhaila', [1, 3, 0, 1, 0, 1, 0, 0]), row('Dhiya', [0, 2, 0, 1, 0, 0, 0, 0]), row('Puteri', [0, 0, 0, 0, 0, 1, 0, 0]), row('Era', [0, 1, 0, 0, 0, 0, 0, 0])];
assert.deepEqual(questionPlaces(rows, 0, 7), [{ ids: ['Ainina', 'Najwa'], share: 28.6 }, { ids: ['Amy', 'Athirah', 'Suhaila'], share: 14.3 }]);
const top = winners(rows, 8, 7);
assert.deepEqual(top.map((item) => [item.rank, item.id, item.total]), [[1, 'Ainina', 271.7], [2, 'Amy', 171.6], [3, 'Athirah', 157.3]]);
assert.equal(shortName('NUR AININA AMANI BINTI MOHD ZAKI'), 'Nur Ainina Amani');
console.log('sotm report: OK');
