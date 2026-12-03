import { PrintPage, PrintPortal } from './PrintPortal';
import { usePrintSheet } from './IncentiveSheet';
import { SOTM_QUESTIONS } from './lib/sotmQuestions';
import { questionPlaces, shareOf, shortName, winners, type ReportRow } from './lib/sotmReport';

type Props = { branch: string; month: string; ballots: number; rows: ReportRow[]; onDone: () => void };
const cell = 'border border-black px-[2mm] py-[1.2mm] align-top';

// One question as a bar chart, drawn as a picture so the bars print without "background graphics".
function Chart({ question, rows, ballots }: { key?: string; question: number; rows: ReportRow[]; ballots: number }) {
  const [title, text] = SOTM_QUESTIONS[question];
  const top = Math.max(1, ...rows.map((row) => row.counts[question])), line = 18, left = 190, width = 360;
  return <div className="mb-[5mm] break-inside-avoid">
    <p className="text-[9.5pt]"><b>{question + 1}. {title}</b> - {text}</p>
    <svg viewBox={`0 0 640 ${rows.length * line + 4}`} className="mt-[1mm] w-full" role="img" aria-label={title}>
      <line x1={left} y1="0" x2={left} y2={rows.length * line + 4} stroke="#555" />
      {rows.map((row, index) => { const count = row.counts[question], long = (count / top) * width, y = index * line + 3; return <g key={row.id} fontSize="10.5" fill="#222">
        <text x={left - 6} y={y + 11} textAnchor="end">{shortName(row.name)}</text>
        <rect x={left} y={y + 1} width={long} height="13" fill="#9ca3af" />
        <text x={left + long + 6} y={y + 11}>{count} ({shareOf(count, ballots)}%)</text>
      </g>; })}
    </svg>
  </div>;
}

export default function SotmReport({ branch, month, ballots, rows, onDone }: Props) {
  const monthName = new Date(`${month}-01T00:00:00Z`).toLocaleDateString('ms-MY', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  usePrintSheet(true, `REPORT SOTM ${monthName.toUpperCase()} - ${branch}`, onDone);
  const byName = [...rows].sort((x, y) => x.name.localeCompare(y.name));
  const nameOf = (id: string) => shortName(rows.find((row) => row.id === id)?.name || '');
  const questions = SOTM_QUESTIONS.map((_, index) => index);
  const heading = <div className="text-center font-bold"><p className="text-[12pt]">SOTM CAWANGAN {branch.toUpperCase()}</p><p className="mt-[2mm]">{monthName}</p></div>;
  return <PrintPortal portrait margin={14}>
    <PrintPage><div className="cv-fit text-[10pt]">
      {heading}
      <p className="mt-[6mm] font-bold underline">Keputusan undian tertinggi setiap staf:</p>
      <table className="mt-[3mm] w-full border-collapse text-center"><thead><tr className="font-bold">{['Pemenang', 'Nama', '1st voting Skor (%)', '2nd voting Skor (%)', '3rd voting Skor (%)', 'Jumlah skor (%)'].map((item) => <th key={item} className={cell}>{item}</th>)}</tr></thead>
        <tbody>{winners(rows, SOTM_QUESTIONS.length, ballots).map((item) => <tr key={item.id}><td className={cell}>{item.rank}</td><td className={cell}>{nameOf(item.id)}</td>{item.places.map((value, index) => <td key={index} className={cell}>{value || ''}</td>)}<td className={`${cell} font-bold`}>{item.total}</td></tr>)}</tbody></table>
      <p className="mt-[6mm] font-bold underline">Keputusan undian tertinggi keseluruhan soalan:</p>
      <table className="mt-[3mm] w-full table-fixed border-collapse text-center text-[9pt]"><thead><tr className="font-bold">{['Question', '1st', 'Skor (%)', '2nd', 'Skor (%)', '3rd', 'Skor (%)'].map((item, index) => <th key={index} className={`${cell} ${index % 2 ? 'w-[21%]' : index ? 'w-[9%]' : 'w-[10%]'}`}>{item}</th>)}</tr></thead>
        <tbody>{questions.map((question) => { const places = questionPlaces(rows, question, ballots); return <tr key={question}><td className={cell}>{question + 1}</td>{[0, 1, 2].flatMap((place) => [<td key={`n${place}`} className={cell}>{places[place]?.ids.map(nameOf).join(' / ')}</td>, <td key={`s${place}`} className={cell}>{places[place]?.share}</td>])}</tr>; })}</tbody></table>
      <p className="mt-[3mm] text-[8.5pt]">Jumlah undi diterima: {ballots}.</p>
    </div></PrintPage>
    {[questions.slice(0, 4), questions.slice(4)].map((group) => <PrintPage key={group[0]}><div className="cv-fit">{group.map((question) => <Chart key={SOTM_QUESTIONS[question][0]} question={question} rows={byName} ballots={ballots} />)}</div></PrintPage>)}
  </PrintPortal>;
}
