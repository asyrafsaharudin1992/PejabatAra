import type { AppraisalForm, AppraisalGroup } from './appraisalForms';

// HR's scoring page ("Bahagian 3"), exactly as printed: in each group, all raters' marks / (fixed full mark × number of raters) × weight.
// A is out of 30, B out of 70. Each row: group, label on the form, full mark for one rater, weight.
type Row = [AppraisalGroup, string, number, number];
const HR_PAGE: Record<'A' | 'B', Row[]> = {
  A: [['prestasi', 'A) Performance', 24, 20], ['ciri', 'B) Personal qualities', 20, 10]],
  B: [['prestasi', 'A) Performance', 16, 40], ['ilmu', 'B) Knowledge', 12, 15], ['ciri', 'C) Personal qualities', 24, 15]],
};
// Two forms differ from that page: the executive form prints its own Bahagian 3 with Prestasi in A out of 12; and a clinic assistant's superior has
// only 5 personal-quality items, so that group is out of 20 (decided 30 Nov 2026) so full marks still give 100%.
export const rowsFor = (form: AppraisalForm, part: 'A' | 'B') => HR_PAGE[part].map(([group, label, full, weight]): Row => [group, label, form.type === 'eksekutif' && part === 'A' && group === 'prestasi' ? 12 : form.label === 'Clinic Assistant' && part === 'B' && group === 'ciri' ? 20 : full, weight]);
export const complete = (form: AppraisalForm, part: 'A' | 'B', marks?: number[]) => form[part].every((_, index) => [1, 2, 3, 4].includes(marks?.[index] as number));
export function partScore(form: AppraisalForm, part: 'A' | 'B', raters: number[][]) {
  const rows = rowsFor(form, part).map(([group, label, full, weight]) => {
    const wanted = form[part].map((item, index) => item[0] === group ? index : -1).filter((index) => index >= 0);
    const got = raters.reduce((sum, marks) => sum + wanted.reduce((total, index) => total + marks[index], 0), 0);
    return { label, full, weight, got, raters: raters.length, short: wanted.length * 4 < full, score: raters.length ? got / (full * raters.length) * weight : 0 };
  });
  return { rows, total: rows.reduce((sum, row) => sum + row.score, 0) };
}
export const band = (percent: number) => percent > 80 ? 'Exceeds work standards' : percent > 60 ? 'Meets work standards' : percent > 50 ? 'Needs improvement' : percent > 20 ? 'Less than satisfactory' : 'Unsatisfactory';
// Yearly increment rate and salary ceiling by position (HR page, 18/2/25). The head of department has no ceiling.
export const RATES = [{ label: 'Head of Department', rate: 400, ceiling: 0 }, { label: 'Resident', rate: 250, ceiling: 12000 }, { label: 'Admin', rate: 200, ceiling: 4000 }, { label: 'Clinic Assistant', rate: 150, ceiling: 2500 }];
export const increment = (percent: number, rate: number, demerit: number) => Math.max(0, Math.round((percent / 100 * rate - demerit) * 100) / 100);
