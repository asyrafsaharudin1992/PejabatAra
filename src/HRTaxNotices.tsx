import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, Eye, Pencil, Printer, RotateCcw, Save, UserMinus, UserPlus, X } from 'lucide-react';
import { card } from './AssessmentStaff';
import { officeFetch } from './lib/officeApi';
import { usePrintDocument } from './HRTaxForms';
import { savePagesAsPdf } from './lib/savePdf';
import { cp22Pages, cp22aPages, applyEdits, editsOf, type NoticeEdits, type NoticeEmployer, type NoticeOfficer, type NoticePage, type NoticeStaff, type NoticeText } from './lib/taxNotices';

// Office HR > Tax: CP22 (new staff) and CP22A (staff who stop working), printed on the LHDNM forms with the same boxes filled as Infotech fills.
const field = 'h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
type Kind = 'cp22' | 'cp22a';

// The page size is that of the Infotech PDF, so every value sits on its box; the printer fits it to A4. The same pages are previewed, printed and saved as PDF.
const style = (width: number) => `
@page { size: ${width}pt 792pt; margin: 0; }
.tax-print { display: none; }
.notice-page { color: #000; background: #fff; font-family: Arial, Helvetica, sans-serif; }
body.tax-printing > *:not(.tax-print) { display: none !important; }
body.tax-printing .tax-print { display: block; }
html:has(body.tax-printing), body.tax-printing { background: #fff !important; margin: 0; }
.notice-page { position: relative; width: ${width}pt; height: 791pt; overflow: hidden; break-after: page; }
.notice-page:last-child { break-after: auto; }
.notice-page img { position: absolute; max-width: none; }
.notice-page span { position: absolute; font-size: 7pt; line-height: 7pt; white-space: nowrap; }
.notice-page span[contenteditable="true"] { min-width: 6pt; min-height: 7pt; background: #fff3bf; outline: 1px solid #f59f00; cursor: text; }
`;

// With onChange the values can be typed over, and a click on an empty spot of the form starts a new one.
function Page({ page, width = 612, onChange }: { key?: number; page: NoticePage; width?: number; onChange?: (change: (text: NoticeText[]) => NoticeText[]) => void }) {
  const added = useRef(false);
  const add = (event: MouseEvent<HTMLDivElement>) => {
    if (!onChange || (event.target as HTMLElement).tagName === 'SPAN') return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * width, top = ((event.clientY - rect.top) / rect.height) * 791;
    added.current = true;
    onChange((text) => [...text, [Math.round(x * 10) / 10, Math.round((789.5 - top) * 10) / 10, '']]);
  };
  return <div className="notice-page" data-pdf-page onClick={add}>
    <img src={page.image} alt="" style={{ left: `${page.box.left}pt`, top: `${page.box.top}pt`, width: `${page.box.width}pt`, height: `${page.box.height}pt` }} />
    {page.text.map(([x, y, value], index) => <span key={index} style={{ left: `${x}pt`, top: `${792 - y - 6}pt` }} contentEditable={Boolean(onChange)} suppressContentEditableWarning spellCheck={false}
      ref={(node) => { if (node && added.current && index === page.text.length - 1) { added.current = false; node.focus(); } }}
      onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
      onBlur={onChange && ((event) => { const next = event.currentTarget.textContent || ''; if (next !== value) onChange((text) => text.map((item, at) => (at === index ? [item[0], item[1], next] : item))); })}>{value}</span>)}
  </div>;
}

// Laid out as in Infotech (Submissions > CP22 Form / CP22A Form): year, month and the staff, then Generate shows the forms, with PDF, Print and Close.
export function HRTaxNotices({ kind, onError }: { key?: string; kind: Kind; onError: (message: string) => void }) {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(0);
  const [data, setData] = useState<{ staff: NoticeStaff[]; employer: NoticeEmployer; officer: NoticeOfficer } | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [signed, setSigned] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [salaries, setSalaries] = useState<Record<string, string>>({});
  // Who signs: filled from the HR officer's profile, and HR can type someone else for this printing.
  const [signer, setSigner] = useState<Partial<NoticeOfficer>>({});
  const [pages, setPages] = useState<NoticePage[] | null>(null);
  const [printing, setPrinting] = useState(false);
  const [saving, setSaving] = useState(false);
  const preview = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  // The pages as filled from the records, and whose each page is, to tell what HR changed.
  const [source, setSource] = useState<{ id: string; page: number; base: NoticePage }[]>([]);
  const [changed, setChanged] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    let live = true;
    setData(null);
    officeFetch(`/api/status?resource=hr&action=tax_notices&year=${year}`).then((response) => response.json()).then((result) => { if (result.error) throw new Error(result.error); if (live) setData(result); })
      .catch((cause: Error) => { if (live) { setData({ staff: [], employer: { eNo: '' }, officer: { name: '', ic: '', designation: '' } }); onError(cause.message); } });
    return () => { live = false; };
  }, [year]);
  useEffect(() => { setPicked([]); setPages(null); setEditing(false); }, [year, month, kind]);
  const [search, setSearch] = useState('');
  // The forms Infotech printed, for the staff who have one; HR can upload more.
  const [infotech, setInfotech] = useState<string[] | null>(null);
  const [busy, setBusy] = useState('');
  const api = async (query: string, body?: unknown) => {
    const response = await officeFetch(`/api/status?resource=hr&${query}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const result = await response.json();
    if (result.error) throw new Error(result.error);
    return result;
  };
  useEffect(() => {
    let live = true;
    setInfotech(null);
    api(`action=infotech_forms&kind=${kind}&year=${year}`).then((result) => { if (live) setInfotech(result.ids); }).catch(() => { if (live) setInfotech(null); });
    return () => { live = false; };
  }, [year, kind]);
  const openInfotech = async (id: string) => {
    // The tab is opened on the click itself, or the browser blocks it.
    const tab = window.open('', '_blank');
    try { const { url } = await api(`action=infotech_form_link&kind=${kind}&year=${year}&employeeId=${id}`); if (tab) tab.location.href = url; else window.location.href = url; }
    catch (cause) { tab?.close(); onError(cause instanceof Error ? cause.message : 'Unable to open the Infotech form.'); }
  };
  const upload = async (id: string, file?: File) => {
    if (!file) return;
    setBusy(id);
    try {
      const data = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Unable to read the file.')); reader.readAsDataURL(file); });
      await api('action=infotech_form_upload', { kind, year, employeeId: id, data });
      setInfotech((current) => [...new Set([...(current || []), id])]);
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to upload the file.'); }
    setBusy('');
  };
  // When each person's form was last saved or printed; previewing does not count.
  const [log, setLog] = useState<Record<string, { at: string; by: string }>>({});
  const [made, setMade] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    setLog({});
    api(`action=tax_form_log&kind=${kind}&year=${year}`).then((result) => { if (live) setLog(result.log || {}); }).catch((cause: Error) => { if (live) onError(cause.message); });
    return () => { live = false; };
  }, [year, kind]);
  const record = () => { api('action=tax_form_log', { kind, year, ids: made }).then((result) => setLog(result.log || {})).catch((cause: Error) => onError(cause.message)); };
  const date = (row: NoticeStaff) => (kind === 'cp22' ? row.joined : row.left) || '';
  const shown = (data?.staff || []).filter((row) => date(row).startsWith(`${year}-${month ? String(month).padStart(2, '0') : ''}`) && `${row.name} ${row.code}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => date(a).localeCompare(date(b)));
  const all = shown.length > 0 && shown.every((row) => picked.includes(row.id));
  const title = `${kind === 'cp22' ? 'CP22' : 'CP22A'} Form`;
  usePrintDocument(printing, title, () => setPrinting(false));
  const savePdf = async () => {
    if (!preview.current) return;
    setSaving(true);
    try { await savePagesAsPdf(preview.current, title, false); record(); } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save the PDF.'); }
    setSaving(false);
  };
  // Generate shows the ticked staff; Preview on a line shows that one person.
  const generate = async (only?: string) => {
    const rows = shown.filter((row) => (only ? row.id === only : picked.includes(row.id))).map((row) => ({ ...row, salary: Number(salaries[row.id] ?? row.salary) || 0 }));
    let saved: Record<string, NoticeEdits[]> = {};
    try { saved = (await api(`action=tax_notice_edits&kind=${kind}&year=${year}`)).people || {}; }
    catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to read the saved changes.'); return; }
    const made = rows.flatMap((row) => (kind === 'cp22' ? cp22Pages : cp22aPages)(row, data!.employer, { ...data!.officer, ...signer }, signed).map((base, page) => ({ id: row.id, page, base })));
    const next = made.map(({ id, page, base }) => ({ ...base, text: applyEdits(base.text, saved[id]?.[page]) }));
    // The blank forms must be loaded before the print window opens.
    await Promise.all([...new Set<string>(next.map((page) => page.image))].map((source) => { const image = new Image(); image.src = source; return image.decode().catch(() => undefined); }));
    setMade(rows.map((row) => row.id));
    setEditing(false);
    setSource(made);
    setChanged(false);
    setNote(made.some(({ id }) => saved[id]) ? 'Saved changes are shown. Reset goes back to the recorded details.' : '');
    setPages(next);
  };
  // Save keeps what differs from the records for each person shown; Reset drops it.
  const keep = async (reset: boolean) => {
    if (!pages) return;
    setKeeping(true);
    const people: Record<string, NoticeEdits[]> = {};
    source.forEach(({ id, page, base }, index) => { (people[id] ||= [])[page] = reset ? {} : editsOf(base.text, pages[index].text); });
    try {
      await api('action=tax_notice_edits', { kind, year, people });
      if (reset) { setPages(source.map(({ base }) => base)); setEditing(false); }
      setChanged(false);
      setNote(reset ? 'Back to the recorded details.' : 'Changes saved.');
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to save the changes.'); }
    setKeeping(false);
  };
  const button = 'inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold disabled:opacity-40';
  const plain = `${button} border border-slate-200 bg-white text-[#0b587b] hover:bg-slate-50`;
  return <section className={`${card} overflow-x-auto`}>
    <style>{style(kind === 'cp22' ? 612 : 570)}</style>
    <h3 className="flex items-center gap-2 text-lg font-semibold">{kind === 'cp22' ? <UserPlus className="h-5 w-5 text-[#0b587b]" /> : <UserMinus className="h-5 w-5 text-[#0b587b]" />}{title}</h3>
    <p className="mt-1 text-sm text-slate-500">{kind === 'cp22' ? 'For new staff. It goes to LHDNM within 30 days after the person starts.' : 'For staff who stop working. It goes to LHDNM at least 30 days before the last day.'}</p>
    {pages ? <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <span className="text-sm text-slate-500">{pages.length} pages</span>
        <button type="button" onClick={() => setEditing(!editing)} aria-pressed={editing} className={`${plain} ml-auto`}>{editing ? <Check className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}{editing ? 'Done' : 'Edit'}</button>
        <button type="button" onClick={() => void keep(false)} disabled={keeping || (!changed && !editing)} className={plain}><Save className="h-4 w-4" />{keeping ? 'Saving…' : 'Save'}</button>
        <button type="button" onClick={() => void keep(true)} disabled={keeping} className={plain}><RotateCcw className="h-4 w-4" />Reset</button>
        <button type="button" onClick={() => void savePdf()} disabled={saving || editing} className={`${button} bg-[#0b587b] text-white`}><Download className="h-4 w-4" />{saving ? 'Saving…' : 'PDF'}</button>
        <button type="button" onClick={() => { setPrinting(true); record(); }} disabled={editing} className={plain}><Printer className="h-4 w-4" />Print</button>
        <button type="button" onClick={() => { setPages(null); setEditing(false); }} className={plain}><X className="h-4 w-4" />Close</button>
      </div>
      {editing && <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Click a yellow value to change it, or click an empty spot on the form to add text. Press Done, then PDF or Print. Press Save to keep the changes.</p>}
      {note && <p role="status" className="mt-2 text-sm text-emerald-700">{note}</p>}
      <div ref={preview} className="mt-3 flex max-h-[80vh] flex-col items-center gap-3 overflow-auto rounded-xl bg-slate-200 p-3">{pages.map((page, index) => <div key={index} className="shrink-0 shadow"><Page page={page} width={kind === 'cp22' ? 612 : 570} onChange={editing ? (change) => { setChanged(true); setNote(''); setPages((current) => current && current.map((item, at) => (at === index ? { ...item, text: change(item.text) } : item))); } : undefined} /></div>)}</div>
    </> : <>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <select value={year} onChange={(event) => setYear(Number(event.target.value))} aria-label="Year" className={field}>{Array.from({ length: new Date().getFullYear() - 2024 }, (_, index) => new Date().getFullYear() + 1 - index).map((item) => <option key={item} value={item}>{item}</option>)}</select>
        <select value={month} onChange={(event) => setMonth(Number(event.target.value))} aria-label="Month" className={field}><option value={0}>All months</option>{MONTHS.map((name, index) => <option key={name} value={index + 1}>{name}</option>)}</select>
        <label className="flex items-center gap-2 text-sm text-slate-600">Date signed<input type="date" value={signed} onChange={(event) => setSigned(event.target.value)} className={field} /></label>
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name or staff code" aria-label="Search staff" className={`${field} min-w-[200px] flex-1`} />
      </div>
      {data && <div className="mt-2 flex flex-wrap items-center gap-3">
        {([['name', 'Signed by', 'min-w-[260px] flex-1'], ['designation', 'Position', 'min-w-[220px]'], ...(kind === 'cp22' ? [['ic', 'IC number', 'w-40']] : [])] as [keyof NoticeOfficer, string, string][]).map(([key, label, width]) => <label key={key} className={`flex items-center gap-2 text-sm text-slate-600 ${width}`}>{label}<input value={signer[key] ?? data.officer[key]} onChange={(event) => setSigner({ ...signer, [key]: event.target.value })} className={`${field} min-w-0 flex-1`} /></label>)}
      </div>}
      {!data ? <p className="mt-3 text-sm text-slate-500">Loading…</p> : !shown.length ? <p className="mt-3 text-sm text-slate-500">No staff {kind === 'cp22' ? 'joined' : 'stopped working'} in this period.</p> : <table className="mt-3 w-full min-w-[560px] text-left text-sm">
        <thead><tr className="border-b border-slate-200 text-slate-500"><th className="w-8 py-2"><input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : shown.map((row) => row.id))} aria-label="Choose all" /></th><th>Code</th><th>Name</th><th>Company</th><th>{kind === 'cp22' ? 'Joined' : 'Left'}</th><th>Tax number</th>{kind === 'cp22' && <th>Monthly salary at joining (RM)</th>}{infotech && <th>Infotech form</th>}<th>Generated</th><th /></tr></thead>
        <tbody>{shown.map((row) => <tr key={row.id} className="border-b border-slate-100"><td className="py-2"><input type="checkbox" checked={picked.includes(row.id)} onChange={() => setPicked(picked.includes(row.id) ? picked.filter((id) => id !== row.id) : [...picked, row.id])} aria-label={`Choose ${row.name}`} /></td><td>{row.code}</td><td>{row.name}</td><td>{row.company}</td><td>{date(row).split('-').reverse().join('/')}</td><td>{row.tin || <span className="text-amber-700">Not recorded</span>}</td>{kind === 'cp22' && <td><input type="number" min="0" step="0.01" value={salaries[row.id] ?? (row.salary || '')} onChange={(event) => setSalaries({ ...salaries, [row.id]: event.target.value })} aria-label={`Salary of ${row.name}`} placeholder="Type the salary" className="h-9 w-36 rounded-lg border border-slate-200 px-2 text-sm" /></td>}{infotech && <td className="whitespace-nowrap">{infotech.includes(row.id) && <button type="button" onClick={() => void openInfotech(row.id)} className="mr-2 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-[#0b587b] hover:bg-slate-50">Infotech</button>}<label className="cursor-pointer text-xs text-slate-400 hover:text-[#0b587b]">{busy === row.id ? 'Uploading…' : infotech.includes(row.id) ? 'Replace' : 'Upload'}<input type="file" accept="application/pdf" className="hidden" onChange={(event) => { void upload(row.id, event.target.files?.[0]); event.target.value = ''; }} /></label></td>}<td className="whitespace-nowrap pr-2 text-xs">{log[row.id] ? <span className="text-emerald-700">{new Date(log[row.id].at).toLocaleDateString('en-GB')}{log[row.id].by ? ` · ${log[row.id].by}` : ''}</span> : <span className="text-slate-400">Not yet</span>}</td><td className="text-right"><button type="button" onClick={() => void generate(row.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-[#0b587b] hover:bg-slate-50"><Eye className="h-3.5 w-3.5" />Preview</button></td></tr>)}</tbody>
      </table>}
      <div className="mt-3 flex justify-end"><button type="button" onClick={() => void generate()} disabled={!shown.some((row) => picked.includes(row.id))} className={`${button} bg-[#0b587b] text-white hover:bg-[#0a4b69]`}>Generate</button></div>
    </>}
    {printing && pages && createPortal(<div className="tax-print">{pages.map((page, index) => <Page key={index} page={{ ...page, text: page.text.filter(([, , value]) => value !== '') }} />)}</div>, document.body)}
  </section>;
}
