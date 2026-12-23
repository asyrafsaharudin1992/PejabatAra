import { useEffect, useRef, useState } from 'react';
import { Download, Eye, FileText, Printer, X } from 'lucide-react';
import { card } from './AssessmentStaff';
import { officeFetch } from './lib/officeApi';
import { savePagesAsPdf } from './lib/savePdf';
import { Cp8dPreview, Cp8dPrint, EaPreview, EaPrint, cp8dCsv, usePrintDocument, type Employer, type FormRow } from './HRTaxForms';

// Borang EA and CP8D, laid out like the other forms (and Infotech's Submissions): year and staff, then Generate shows them, with PDF, Print and Close.
const field = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm';
const button = 'inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-40';
const plain = `${button} border border-slate-200 bg-white text-[#0b587b] hover:bg-slate-50`;

export function HRTaxYearForms({ kind, onError }: { key?: string; kind: 'ea' | 'cp8d'; onError: (message: string) => void }) {
  // The forms are for a finished year.
  const [year, setYear] = useState(() => new Date().getFullYear() - 1);
  const [company, setCompany] = useState('');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<{ rows: FormRow[]; employer: Employer } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [generated, setGenerated] = useState<FormRow[] | null>(null);
  const [printing, setPrinting] = useState(false);
  const [saving, setSaving] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setData(null); setPicked([]); setGenerated(null);
    officeFetch(`/api/status?resource=hr&action=tax_forms&year=${year}`).then((response) => response.json()).then((result) => { if (result.error) throw new Error(result.error); if (live) setData(result); })
      .catch((cause: Error) => { if (live) { setData({ rows: [], employer: null }); onError(cause.message); } });
    return () => { live = false; };
  }, [year]);
  const title = `${kind === 'ea' ? 'Borang EA' : 'CP8D'} ${year}`;
  usePrintDocument(printing, title, () => setPrinting(false));
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (data?.rows || []).filter((row) => (!company || row.company === company) && words.every((word) => `${row.name} ${row.code}`.toLowerCase().includes(word)));
  const chosen = shown.filter((row) => picked.includes(row.id));
  const all = shown.length > 0 && chosen.length === shown.length;
  const savePdf = async () => {
    if (!preview.current) return;
    setSaving(true);
    try { await savePagesAsPdf(preview.current, title, kind === 'cp8d'); } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save the PDF.'); }
    setSaving(false);
  };
  return <section className={`${card} overflow-x-auto`}>
    <h3 className="flex items-center gap-2 text-lg font-semibold"><FileText className="h-5 w-5 text-[#0b587b]" />{kind === 'ea' ? 'EA Form' : 'CP8D Form'}</h3>
    <p className="mt-1 text-sm text-slate-500">{kind === 'ea' ? 'The yearly statement of pay, given to each staff member by the end of February.' : 'The yearly list of staff and pay that goes to LHDNM with Borang E.'}</p>
    {generated && data ? <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-sm text-slate-500">{generated.length} staff</span>
        <button type="button" onClick={() => void savePdf()} disabled={saving} className={`${button} ml-auto bg-[#0b587b] text-white`}><Download className="h-4 w-4" />{saving ? 'Saving…' : 'PDF'}</button>
        {kind === 'cp8d' && <button type="button" onClick={() => cp8dCsv(generated, year)} className={plain}><Download className="h-4 w-4" />CSV</button>}
        <button type="button" onClick={() => setPrinting(true)} className={plain}><Printer className="h-4 w-4" />Print</button>
        <button type="button" onClick={() => setGenerated(null)} className={plain}><X className="h-4 w-4" />Close</button>
      </div>
      <div ref={preview} className="mt-3 max-h-[80vh] space-y-3 overflow-auto rounded-xl bg-slate-200 p-3">
        {kind === 'ea' ? generated.map((row) => <div key={row.id} data-pdf-page className="mx-auto shadow" style={{ width: '210mm', padding: '10mm', background: '#fff' }}><EaPreview row={row} year={year} employer={data.employer} /></div>)
          : <div data-pdf-page className="mx-auto shadow" style={{ width: '297mm', padding: '10mm', background: '#fff' }}><Cp8dPreview rows={generated} year={year} employer={data.employer} /></div>}
      </div>
    </> : <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Year" className={field}>{Array.from({ length: new Date().getFullYear() - 2024 }, (_, index) => new Date().getFullYear() - 1 - index).map((item) => <option key={item} value={item}>{item}</option>)}</select>
        <select value={company} onChange={(event) => setCompany(event.target.value)} aria-label="Company" className={field}><option value="">KJ and SK</option><option value="KJ">KJ</option><option value="SK">SK</option></select>
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or staff code" aria-label="Search staff" className={`${field} min-w-[200px] flex-1`} />
      </div>
      {!data ? <p className="mt-3 text-sm text-slate-500">Loading…</p> : !shown.length ? <p className="mt-3 text-sm text-slate-500">No Borang EA figures for {year} among these staff.</p> : <table className="mt-3 w-full min-w-[520px] text-left text-sm">
        <thead><tr className="border-b border-slate-200 text-slate-500"><th className="w-8 py-2"><input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : shown.map((row) => row.id))} aria-label="Choose all" /></th><th>Code</th><th>Name</th><th>Company</th><th /></tr></thead>
        <tbody>{shown.map((row) => <tr key={row.id} className="border-b border-slate-100"><td className="py-2"><input type="checkbox" checked={picked.includes(row.id)} onChange={() => setPicked(picked.includes(row.id) ? picked.filter((id) => id !== row.id) : [...picked, row.id])} aria-label={`Choose ${row.name}`} /></td><td>{row.code}</td><td>{row.name}</td><td>{row.company}</td><td className="text-right"><button type="button" onClick={() => setGenerated([row])} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-[#0b587b] hover:bg-slate-50"><Eye className="h-3.5 w-3.5" />Preview</button></td></tr>)}</tbody>
      </table>}
      <div className="mt-3 flex justify-end"><button type="button" onClick={() => setGenerated(chosen)} disabled={!chosen.length} className={`${button} bg-[#0b587b] text-white hover:bg-[#0a4b69]`}>Generate</button></div>
    </>}
    {printing && generated && data && (kind === 'ea' ? <EaPrint rows={generated} year={year} employer={data.employer} /> : <Cp8dPrint rows={generated} year={year} employer={data.employer} />)}
  </section>;
}
