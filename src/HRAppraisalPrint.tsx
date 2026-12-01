import type { AppraisalForm } from './lib/appraisalForms';
import { RATES, increment, partScore, rowsFor } from './lib/appraisalScore';
import { CAREER, PAY_ROWS, PROPOSALS, payTotal, type Approval, type HrPart } from './lib/appraisalFlow';

// The printed appraisal (Print > Save as PDF), laid out like HR's paper form: Bahagian 1, 2 (one sheet per rater), 3, 4, 6, 7 and 8, in the form's own Malay wording.
const CAREER_MS = ['Perlukan demosi penggantian jawatan', 'Tidak menguasai jawatan, perlu menjalani latihan dan pemerhatian atau sama ada untuk pertimbangan', 'Bersedia untuk kenaikan pangkat ( Rujuk Bahagian 7 )'];
const PROPOSALS_MS = ['Kenaikan gaji', 'Penyelarasan gaji', '* Pengesahan', '* Kenaikan pangkat'];
const PAY_MS = ['GAJI POKOK', '- JAWATAN', '- KERJA / PETROL', '- TELEFON', '- SHIFT', '- MAKANAN', '- KHAS', '- LAIN-LAIN', 'FI PENGARAH'];
const LABEL: Record<string, string> = { prestasi: 'PRESTASI', ilmu: 'ILMU', ciri: 'CIRI-CIRI PERIBADI' };
const BANDS: [string, string, number, number][] = [['Melebihi piawaian kerja', '100 - 81%', 80, 101], ['Menepati Piawaian Kerja', '80 - 61%', 60, 80], ['Perlu Penambahbaikan', '60 - 51%', 50, 60], ['Prestasi kurang memuaskan', '50 - 21%', 20, 50], ['Prestasi yang tidak memuaskan', '20 - 0%', -1, 20]];
const FORM_TITLE: Record<string, string> = { 'Clinic Assistant': 'BUKAN EKSEKUTIF (PEMBANTU KLINIK)', 'Admin Clinical': 'BUKAN EKSEKUTIF (ADMIN KLINIKAL)' };
const OFFICES = ['Jabatan Operasi', 'Jabatan Sumber Manusia', 'Jabatan Kewangan'];
const money = (value: number) => value.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const CSS = `
.ap-sheet{font-family:Arial,Helvetica,sans-serif;color:#000;font-size:9.5pt;line-height:1.35}
.ap-sheet .ap-title{text-align:center;font-weight:700;font-size:12pt;margin:0 0 3mm}
.ap-sheet .ap-bar{background:#000;color:#fff;font-weight:700;padding:1.2mm 2mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.ap-sheet .ap-box{border:1px solid #000;border-top:0;padding:2mm;margin:0 0 3mm;break-inside:avoid}
.ap-sheet table{border-collapse:collapse;width:100%}
.ap-sheet .ap-grid td,.ap-sheet .ap-grid th{border:1px solid #000;padding:.8mm 1.5mm;vertical-align:top}
.ap-sheet .ap-two{display:grid;grid-template-columns:1.5fr 1fr;gap:3mm;align-items:start}
.ap-sheet .ap-side{border:1px solid #000;padding:1.5mm;margin-bottom:2mm;font-size:8.5pt}
.ap-sheet .ap-line{border-bottom:1px solid #000;min-height:5.5mm;padding-top:1mm}
.ap-sheet .ap-totals{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin-top:2mm;text-align:center}
.ap-sheet .ap-totals div{border:1px solid #000;padding:1.5mm}
.ap-sheet .ap-totals b{display:block;font-size:13pt}
.ap-sheet .ap-sign{display:grid;grid-template-columns:repeat(3,1fr);gap:4mm;margin-top:3mm}
.ap-sheet .ap-new{break-before:page}
.ap-sheet .ap-marks{font-size:8.5pt}
.ap-sheet .ap-marks th{font-size:8pt}
.ap-sheet .ap-marks tr{break-inside:avoid}
.ap-sheet .ap-num,.ap-sheet .ap-ring{display:inline-block;width:6.5mm;height:6.5mm;line-height:6mm;border:.5mm solid transparent;border-radius:50%}
.ap-sheet .ap-ring{border-color:#000;font-weight:700}
`;

export type PrintData = { staffName: string; code: string; designation: string; company: string; period: string; scoreA: ReturnType<typeof partScore>; scoreB: ReturnType<typeof partScore>; hr: HrPart; approvals: Approval[]; directors: { id: string; designation: string }[]; position: number; peers: string[]; superiors: string[]; marks: Record<string, number[]> };

export function AppraisalDocument({ form, data, name, jobTitle }: { form: AppraisalForm; data: PrintData; name: (id: string) => string; jobTitle: (id: string) => string }) {
  const raters = (['A', 'B'] as const).flatMap((part) => (part === 'A' ? data.peers : data.superiors).map((id) => ({ part, id, marks: data.marks[`${part}:${id}`] || [] })));
  const { scoreA, scoreB, hr } = data, total = scoreA.total + scoreB.total, rounded = Math.round(total * 100) / 100;
  const { rate } = RATES[data.position], demerit = Number(hr.demerit) || 0;
  const rows = (part: 'A' | 'B', score: typeof scoreA) => <table><tbody>{rowsFor(form, part).map(([group, , full, weight], index) => { const row = score.rows[index]; return <tr key={group}><td style={{ width: '42%' }}>{String.fromCharCode(65 + index)}) {LABEL[group]}</td><td>({row.got}) / ({full} x {row.raters}) X {weight}</td><td style={{ textAlign: 'right' }}>= {money(row.score)} %</td></tr>; })}</tbody></table>;
  return <div className="ap-sheet"><style>{CSS}</style>
    <p className="ap-title">PENILAIAN PRESTASI<br />{FORM_TITLE[form.label] || 'EKSEKUTIF (ADMIN EKSEKUTIF/PEGAWAI/PENGURUS)'}</p>
    <div className="ap-bar">BAHAGIAN 1: MAKLUMAT PEKERJA</div>
    <div className="ap-box"><table><tbody><tr><td>Nama: <b>{data.staffName}</b></td><td>No. Pekerja: <b>{data.code}</b></td></tr><tr><td>Cawangan: {data.company === 'SK' ? 'Seri Kembangan' : data.company === 'KJ' ? 'Kajang' : data.company}</td><td>Jawatan: {data.designation}</td></tr><tr><td>Tempoh penilaian: {data.period}</td><td /></tr></tbody></table></div>
    {raters.map(({ part, id, marks }, at) => <div key={`${part}:${id}`} className={at ? 'ap-new' : undefined}>
      <div className="ap-bar">BAHAGIAN 2: MAKLUMAT PENILAI &amp; PENILAIAN PRESTASI (BAHAGIAN {part})</div>
      <div className="ap-box" style={{ breakInside: 'auto' }}><p style={{ margin: '0 0 1.5mm' }}>Nama penilai: <b>{name(id)}</b><br />Jawatan: {jobTitle(id)}</p>
        <table className="ap-grid ap-marks"><thead><tr><th style={{ textAlign: 'left' }}>FAKTOR DINILAI</th><th>Cemerlang</th><th>Baik</th><th>Memuaskan</th><th>Kurang Memuaskan</th></tr></thead><tbody>
          {form[part].flatMap(([group, title, text], index) => [...(form[part][index - 1]?.[0] !== group ? [<tr key={`g${index}`}><td colSpan={5}><b>{group === 'prestasi' ? 'PRESTASI KERJA' : LABEL[group]}</b></td></tr>] : []),
            <tr key={index}><td><b>({index + 1}) {title}</b><br />{text}</td>{[4, 3, 2, 1].map((value) => <td key={value} style={{ textAlign: 'center', verticalAlign: 'middle', width: '17mm' }}><span className={marks[index] === value ? 'ap-ring' : 'ap-num'}>{value}</span></td>)}</tr>])}
        </tbody></table></div></div>)}
    <div className="ap-new ap-bar">BAHAGIAN 3: PERATUS PRESTASI KESELURUHAN (%)</div>
    <div className="ap-box"><div className="ap-two"><div>
      <b>Jika bahagian A diisi:</b>{rows('A', scoreA)}<br /><b>Jika bahagian B diisi:</b>{rows('B', scoreB)}<br />
      <b>PERATUS JULAT PENCAPAIAN :</b><table><tbody>{BANDS.map(([text, range, low, high]) => <tr key={text}><td>{text}</td><td>: {range}</td><td>( {rounded > low && rounded <= high ? '✓' : '  '} )</td></tr>)}</tbody></table>
    </div><div>
      <div className="ap-side"><b><u>Kadar kenaikan tahunan mengikut jawatan: (18/2/25)</u></b><br />1. Ketua Jabatan - RM400.00<br />2. Residen - RM250.00<br />3. Admin - RM200.00<br />4. Pembantu klinik - RM150.00</div>
      <div className="ap-side"><b><u>Kadar syiling gaji mengikut jawatan: (18/2/25)</u></b><br />1. Ketua Jabatan - tidak ditetapkan<br />2. Residen - RM12,000.00<br />3. Admin - RM4,000.00<br />4. Pembantu klinik - RM2,500.00</div>
      <div className="ap-side"><b><u>Pengiraan jumlah kenaikan gaji:</u></b><br />(Jumlah Purata Bahagian A+B x jumlah kenaikan mengikut jawatan) – Jumlah dimerit = Nilai kenaikan gaji<br /><br />({money(total)}% x RM{money(rate)}) – RM{money(demerit)}<br /><b style={{ fontSize: '11pt' }}>= RM{money(increment(total, rate, demerit))}</b></div>
    </div></div>
      <div className="ap-totals">{([['Jumlah Purata Bahagian A (%)', scoreA.total, 30], ['Jumlah Purata Bahagian B (%)', scoreB.total, 70], ['Jumlah Purata Bahagian A+B (%)', total, 100]] as const).map(([text, value, max]) => <div key={text}>{text}<b>{money(value)} / {max}</b></div>)}</div></div>
    <div className="ap-bar">BAHAGIAN 4 : PROGRAM PEMBANGUNAN PERIBADI</div>
    <div className="ap-box">Terangkan secara ringkas jenis latihan yang diperlukan untuk meningkatkan pengetahuan dan kemahiran pekerja yang diperlukan untuk perkembangan kerjayanya jika ada, dan / atau jenis latihan yang diperlukan untuk memperbaiki kelemahannya.{[0, 1, 2].map((index) => <div key={index} className="ap-line">{index + 1}) {hr.training[index]}</div>)}</div>
    <div className="ap-new ap-bar">BAHAGIAN 6 : PENILAIAN PERANCANGAN KERJAYA / PENGGANTIAN</div>
    <div className="ap-box">{CAREER_MS.map((text, index) => <p key={text} style={{ margin: '1mm 0' }}>{hr.career.includes(CAREER[index]) ? '☒' : '☐'} {text}</p>)}</div>
    <div className="ap-bar">BAHAGIAN 7 : CADANGAN</div>
    <div className="ap-box"><div className="ap-two"><div>{PROPOSALS_MS.map((text, index) => <p key={text} style={{ margin: '1mm 0' }}>{hr.proposals.includes(PROPOSALS[index]) ? '☒' : '☐'} {text}</p>)}</div><div>* Tetapkan yang berikut:<br />Nama jawatan baru: {hr.newTitle}<br />Justifikasi cadangan: {hr.reason}</div></div>
      <table className="ap-grid" style={{ marginTop: '2mm' }}><thead><tr><th /><th>SEMASA (RM)</th><th>CADANGAN (RM)</th></tr></thead><tbody>
        {PAY_ROWS.flatMap((row, index) => [...(index === 1 ? [<tr key="fixed"><td>ELAUN TETAP</td><td /><td /></tr>] : []), <tr key={row}><td>{PAY_MS[index]}</td>{[hr.now, hr.next].map((values, at) => <td key={at} style={{ textAlign: 'right' }}>{values[row] ? money(Number(values[row])) : ''}</td>)}</tr>])}
        <tr><td><b>JUMLAH</b></td>{[hr.now, hr.next].map((values, at) => <td key={at} style={{ textAlign: 'right' }}><b>{payTotal(values) ? money(payTotal(values)) : ''}</b></td>)}</tr></tbody></table></div>
    <div className="ap-bar">BAHAGIAN 8 : DISAHKAN OLEH KETUA JABATAN, PENGURUS BESAR DAN KOMEN SUMBER MANUSIA</div>
    <div className="ap-box">Komen :{data.directors.map((director, index) => <div key={director.id} className="ap-line">{data.approvals[index]?.comment ? `${name(director.id)}: ${data.approvals[index].comment}` : ' '}</div>)}
      <div className="ap-sign">{data.directors.map((director, index) => <div key={director.id}>{OFFICES[index]}<div style={{ borderBottom: '1px dotted #000', height: '18mm', display: 'flex', alignItems: 'flex-end', marginBottom: '1.5mm' }}>{data.approvals[index]?.signature && <img src={data.approvals[index].signature} alt="" style={{ maxHeight: '17mm', maxWidth: '100%' }} />}</div>Nama: {name(director.id)}<br />Jawatan: {director.designation}<br />Tarikh: {data.approvals[index]?.at}</div>)}</div></div>
  </div>;
}
