// What happens to an appraisal after the marks: HR does Bahagian 3 only; each of the three directors fills Bahagian 4, 6 and 7 on their own turn and confirms (Bahagian 8). A director sees only their own part; the last director also sees the others, and the last director's part is the final one.
// Bahagian 5 (employee feedback) is not used.
export type HrPart = { position?: number; demerit?: string; training: string[]; career: string[]; proposals: string[]; newTitle: string; reason: string; now: Record<string, string>; next: Record<string, string> };
export type Approval = { id: string; comment: string; at: string; signature?: string };
export const blankHr = (): HrPart => ({ training: ['', '', ''], career: [], proposals: [], newTitle: '', reason: '', now: {}, next: {} });
export const CAREER = ['Needs demotion / replacement in the position', 'Has not mastered the position: needs training and observation, or further consideration', 'Ready for promotion (see Part 7)'];
export const PROPOSALS = ['Salary increment', 'Salary adjustment', 'Confirmation', 'Promotion'];
export const PAY_ROWS = ['Basic salary', 'Position allowance', 'Work / petrol allowance', 'Phone allowance', 'Shift allowance', 'Meal allowance', 'Special allowance', 'Other allowance', 'Director fee'];
// The paper form's wording, in the same order. The lists above are what is saved; these are what is shown and printed.
export const CAREER_MS = ['Perlukan demosi penggantian jawatan', 'Tidak menguasai jawatan, perlu menjalani latihan dan pemerhatian atau sama ada untuk pertimbangan', 'Bersedia untuk kenaikan pangkat ( Rujuk Bahagian 7 )'];
export const PROPOSALS_MS = ['Kenaikan gaji', 'Penyelarasan gaji', '* Pengesahan', '* Kenaikan pangkat'];
export const PAY_MS = ['GAJI POKOK', '- JAWATAN', '- KERJA / PETROL', '- TELEFON', '- SHIFT', '- MAKANAN', '- KHAS', '- LAIN-LAIN', 'FI PENGARAH'];
export const OFFICE_MS: Record<string, string> = { Operations: 'Jabatan Operasi', 'Human Resources': 'Jabatan Sumber Manusia', Finance: 'Jabatan Kewangan' };
// The pay table filled from the staff record: basic salary, and each monthly allowance in the row its name fits ("Other" when none does).
export function currentPay(basic: number, allowances: { name: string; amount: number }[]) {
  const rows: Record<string, string> = basic > 0 ? { 'Basic salary': basic.toFixed(2) } : {};
  const match: [RegExp, string][] = [[/director|pengarah/i, 'Director fee'], [/position|jawatan/i, 'Position allowance'], [/petrol|travel|work|kerja/i, 'Work / petrol allowance'], [/phone|telefon/i, 'Phone allowance'], [/shift/i, 'Shift allowance'], [/meal|makan|food/i, 'Meal allowance'], [/special|khas/i, 'Special allowance']];
  for (const item of allowances) { const row = match.find(([name]) => name.test(item.name))?.[1] || 'Other allowance'; if (item.amount > 0) rows[row] = ((Number(rows[row]) || 0) + item.amount).toFixed(2); }
  return rows;
}
export const payTotal = (values: Record<string, string>) => PAY_ROWS.reduce((sum, row) => sum + (Number(values[row]) || 0), 0);
// The order the directors confirm in, found by their designation.
export const DIRECTORS: [RegExp, string][] = [[/^COO\b/i, 'Operations'], [/^CHRO\b/i, 'Human Resources'], [/^CEO\b/i, 'Finance']];
