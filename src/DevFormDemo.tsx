import { useEffect, useState } from 'react';
import { downloadBlob } from './lib/downloadBlob';
import { pdfPageImages } from './lib/pdfPages';
import { filledPdf } from './pdfForm/export';
import { FormBuilder } from './pdfForm/FormBuilder';
import { FormFill } from './pdfForm/FormFill';
import { FormSimple } from './pdfForm/FormSimple';
import { detectFields } from './pdfForm/detect';
import { pdfWords } from './pdfForm/pdfWords';
import { DEFAULT_ROLES, missing, type Answers, type PdfForm } from './pdfForm/model';

// Local trial only (npm run dev, never in the live build): add fields to a PDF and fill it. The PDF stays in this browser; only the placed fields are
// remembered here. Nothing is sent to AraOffice.
const blank = (title: string): PdfForm => ({ title, roles: DEFAULT_ROLES, fields: [] });
const SAMPLE: Record<string, string> = { name: 'Demo Staff', code: 'ARA0000', ic: '900101-14-0000', position: 'Clinic Assistant', department: 'Operation', company: 'HSO Healthcare Sdn Bhd', age: '30', gender: 'P', service: '2', resignDate: '31/12/2026', today: new Date().toLocaleDateString('en-GB') };
export default function DevFormDemo() {
  const [pages, setPages] = useState<string[]>([]);
  const [form, setForm] = useState<PdfForm | null>(null);
  const [mode, setMode] = useState<'build' | 'fill'>('build');
  const [who, setWho] = useState('staff');
  const [answers, setAnswers] = useState<Answers>({});
  const [busy, setBusy] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [original, setOriginal] = useState(false);
  const key = form ? `ara-form-demo:${form.title}` : '';
  useEffect(() => { if (form) try { localStorage.setItem(key, JSON.stringify(form)); } catch { /* storage not available */ } }, [form]);
  const open = async (file?: File) => {
    if (!file) return;
    setBusy('Reading the PDF…');
    try {
      if (file.size > 3 * 1024 * 1024) throw new Error('The PDF must be 3 MB or smaller.');
      setPages(await pdfPageImages(file, 2)); setFile(file);
      let saved: PdfForm | null = null; try { saved = JSON.parse(localStorage.getItem(`ara-form-demo:${file.name}`) || 'null'); } catch { /* nothing saved */ }
      setForm(saved || blank(file.name)); setAnswers({}); setMode('build'); setBusy('');
    } catch (cause) { setBusy(cause instanceof Error ? cause.message : 'Unable to read this PDF.'); }
  };
  const fill = () => { if (!form) return; setAnswers((current) => ({ ...Object.fromEntries(form.fields.filter((field) => field.source).map((field) => [field.id, SAMPLE[field.source!] || ''])), ...current })); setMode('fill'); };
  const download = async () => { if (!form) return; setBusy('Making the PDF…'); try { downloadBlob([await filledPdf(pages, form, answers)], `Filled ${form.title.replace(/\.pdf$/i, '')}.pdf`, 'application/pdf'); setBusy(''); } catch (cause) { setBusy(cause instanceof Error ? cause.message : 'Unable to make the PDF.'); } };
  const left = form ? missing(form, who, answers).length : 0;
  return <main className="min-h-screen bg-[#f5f5f7] p-3 text-[#14233b] sm:p-6">
    <div className="mx-auto max-w-[1200px] space-y-4">
      <p className="text-xs font-semibold text-slate-400">LOCALHOST · TRIAL (nothing is saved to AraOffice)</p>
      <section className="flex flex-wrap items-center gap-3 rounded-2xl bg-white p-4 shadow">
        <label className="inline-flex h-11 cursor-pointer items-center rounded-xl bg-[#0b587b] px-5 text-sm font-semibold text-white">Import PDF<input type="file" accept="application/pdf" className="hidden" onChange={(event) => { void open(event.target.files?.[0]); event.target.value = ''; }} /></label>
        {form && <><div className="inline-flex rounded-xl bg-slate-200 p-1 text-sm font-semibold"><button type="button" onClick={() => setMode('build')} className={`rounded-lg px-4 py-2 ${mode === 'build' ? 'bg-white text-[#0b587b]' : 'text-slate-500'}`}>1. Place fields</button><button type="button" onClick={fill} className={`rounded-lg px-4 py-2 ${mode === 'fill' ? 'bg-white text-[#0b587b]' : 'text-slate-500'}`}>2. Try filling</button></div>
          {mode === 'fill' && <><label className="text-sm">Fill as <select value={who} onChange={(event) => setWho(event.target.value)} className="h-10 rounded-xl border border-slate-200 px-2">{form.roles.map((role) => <option key={role.id} value={role.id}>{role.label}</option>)}</select></label><span className="text-sm text-slate-500">{left ? `${left} still to answer` : 'All answered'}</span><button type="button" onClick={() => void download()} className="h-11 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#0b587b]">Download filled PDF</button></>}
          {mode === 'build' && <button type="button" onClick={() => { if (file) void pdfWords(file).then((words) => setForm({ ...form, fields: words.flatMap((page, index) => detectFields(page, index)) })); }} className="h-11 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white">Place boxes for me</button>}
          {mode === 'fill' && <button type="button" onClick={() => setOriginal(!original)} className="h-11 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-[#0b587b]">{original ? 'Staff view' : 'Original form'}</button>}
          <span className="truncate text-sm text-slate-500">{form.title}</span></>}
        {busy && <span role="status" className="text-sm font-semibold text-amber-700">{busy}</span>}
      </section>
      {!form ? <p className="rounded-2xl bg-white p-6 text-sm text-slate-500 shadow">Press <b>Import PDF</b> and choose your form.</p> : mode === 'build' ? <FormBuilder pages={pages} form={form} onChange={setForm} /> : <div className={`mx-auto ${original ? 'max-w-[800px]' : 'max-w-[430px]'}`}>{original ? <FormFill pages={pages} form={form} who={who} answers={answers} onChange={setAnswers} /> : <FormSimple form={form} who={who} answers={answers} onChange={setAnswers} />}</div>}
    </div>
  </main>;
}
