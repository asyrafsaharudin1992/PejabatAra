// The Staff of the Month report, worked out as HR has always done it: each name's share of the ballots for every question, the top three
// shares of each question (names with the same share stand together), then each name's shares added up by the place they were won in.
export type ReportRow = { id: string; name: string; counts: number[] };
export type Place = { ids: string[]; share: number };
export type Score = { id: string; places: [number, number, number]; total: number; rank: number };

const one = (value: number) => Math.round(value * 10) / 10;

export const shareOf = (count: number, ballots: number) => ballots ? one((count / ballots) * 100) : 0;

export function questionPlaces(rows: ReportRow[], question: number, ballots: number): Place[] {
  const counts = [...new Set(rows.map((row) => row.counts[question]).filter((count) => count > 0))].sort((x, y) => y - x).slice(0, 3);
  return counts.map((count) => ({ ids: rows.filter((row) => row.counts[question] === count).map((row) => row.id), share: shareOf(count, ballots) }));
}

// Everyone ranked in the first three by total; names with the same total share a rank.
export function winners(rows: ReportRow[], questions: number, ballots: number): Score[] {
  const places = Array.from({ length: questions }, (_, index) => questionPlaces(rows, index, ballots));
  const scores = rows.map((row) => {
    const sums = [0, 1, 2].map((place) => one(places.reduce((sum, question) => sum + (question[place]?.ids.includes(row.id) ? question[place].share : 0), 0))) as [number, number, number];
    return { id: row.id, places: sums, total: one(sums[0] + sums[1] + sums[2]) };
  }).filter((item) => item.total > 0).sort((x, y) => y.total - x.total);
  return scores.map((item) => ({ ...item, rank: 1 + scores.filter((other) => other.total > item.total).length })).filter((item) => item.rank <= 3);
}

// "NUR AININA AMANI BINTI MOHD ZAKI" is written "Nur Ainina Amani" in the tables.
export const shortName = (name: string) => name.split(/\s+(?:binti|bin|bt|bte)\s+/i)[0].toLowerCase().replace(/(^|[\s'(-])([a-z])/g, (_all, lead: string, letter: string) => lead + letter.toUpperCase());
