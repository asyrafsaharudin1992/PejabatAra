// The year someone joins: the same completed-month rule, from the join date to 31 December. A staff member who joined in an
// earlier year has the whole entitlement (null). A last working day in that year is handled by resignationEarned instead.
export function joinYearEarned(eligible: number, year: number, joinDate?: string | null): number | null {
  if (!joinDate || joinDate.slice(0, 4) !== String(year)) return null;
  return resignationEarned(eligible, year, joinDate, `${year}-12-31`);
}
// Resignation uses completed months in the balance year, including the last working day.
// null means the existing annual leave rules still apply; zero is a real entitlement.
export function resignationEarned(eligible: number, year: number, joinDate?: string | null, resignDate?: string | null): number | null {
  if (!resignDate || !year || resignDate > `${year}-12-31`) return null;
  const start = joinDate && joinDate > `${year}-01-01` ? joinDate : `${year}-01-01`;
  if (resignDate < start) return 0;
  const from = new Date(`${start}T00:00:00Z`);
  const end = new Date(`${resignDate}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const months = Math.max(0, Math.min(12, (end.getUTCFullYear() - from.getUTCFullYear()) * 12 + end.getUTCMonth() - from.getUTCMonth() - (end.getUTCDate() < from.getUTCDate() ? 1 : 0)));
  return Math.round(eligible * months / 12);
}

// The annual leave days counted in a balance's total: the amount earned so far, or the whole entitlement once nothing more is being earned
// (earn 0). In the year someone joins the prorated figure counts instead, which can be a real 0 (fewer than one completed month by 31 December).
export function annualLeaveCounted(earn: number, eligible: number, year: number, joinDate?: string | null): number {
  if (earn > 0) return earn;
  const first = joinYearEarned(eligible, year, joinDate);
  return first ?? eligible;
}
