import { useState } from 'react';
import { HRTax } from './HRTax';
import { HRTaxNotices } from './HRTaxNotices';
import { HRTaxYearForms } from './HRTaxYearForms';

// Office HR > Tax: the yearly summary and the LHDNM forms, each on its own page as under Submissions in Infotech. Every form works the same way:
// choose, Generate, then PDF, Print or Close. CP22 and CP22A are for HR only.
const PAGES = [['summary', 'Tax summary'], ['ea', 'EA Form'], ['cp8d', 'CP8D Form'], ['cp22', 'CP22 Form'], ['cp22a', 'CP22A Form']] as const;

export function HRTaxPage({ finance, onError }: { finance: boolean; onError: (message: string) => void }) {
  const [page, setPage] = useState<(typeof PAGES)[number][0]>('summary');
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-2">{PAGES.filter(([id]) => !finance || !id.startsWith('cp22')).map(([id, label]) => <button key={id} type="button" onClick={() => setPage(id)} aria-current={page === id ? 'page' : undefined} className={`h-10 rounded-xl px-4 text-sm font-semibold ${page === id ? 'bg-[#0b587b] text-white' : 'border border-slate-200 bg-white text-[#0b587b]'}`}>{label}</button>)}</div>
    {page === 'summary' ? <HRTax onError={onError} /> : page === 'ea' || page === 'cp8d' ? <HRTaxYearForms key={page} kind={page} onError={onError} /> : <HRTaxNotices key={page} kind={page} onError={onError} />}
  </div>;
}
