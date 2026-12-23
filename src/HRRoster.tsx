import { ChangeEvent, ReactNode, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Upload, Printer } from 'lucide-react';
import { RosterPdfImport } from './RosterPdfImport';
import { RosterNotesBox } from './RosterNotesBox';
import { noteLines, type RosterNotes } from './lib/rosterNotes';
import { parseRosterText } from './lib/rosterTextRead';
import { readRosterPdf, type RosterPdfResult } from './lib/rosterPdfRead';
import { officeFetch } from './lib/officeApi';
import { card } from './AssessmentStaff';
import { newCode } from './lib/shiftCodes';
import { ROSTER_NOTICE, showsRosterNotice } from './lib/rosterNotice';
import { Pager, usePaged } from './Pager';
import { PrintPage, PrintPortal } from './PrintPortal';
import { usePrintSheet } from './IncentiveSheet';
import { HRRosterDraft } from './HRRosterDraft';
import { ROSTER_LEAVE_CODES, skippedLeaveNote, AL_PLAN_NOTE } from './lib/rosterLeave';

// Office HR: the duty roster by month, for staff and for doctors, as a table (one row per person and one column per day)
// or as a calendar. Leave is counted on the days marked as working here; a date with no roster falls back to the
// person's usual working weekdays.
const API = '/api/status?resource=hr';
type Person = { id: string; company: string; code: string; name: string; short?: string; designation: string; department?: string; joinDate?: string | null; confirmDate?: string | null; resignDate?: string | null };
type Day = { id: string; date: string; shift: string; works: boolean; note: string; auto?: boolean; pending?: boolean; half?: string };

async function api(query: string, body?: unknown) {
  const response = await officeFetch(`${API}&${query}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  return response.json();
}
const monthOf = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
const shiftMonth = (month: string, by: number) => { const [year, number] = month.split('-').map(Number); return monthOf(new Date(year, number - 1 + by, 1)); };
const monthName = (month: string) => new Date(`${month}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const WEEKDAY = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const isDoctor = (person: Person) => /\b(DR|DOCTOR)\b/i.test(person.designation);
// Clinic assistants and clinical admins share one roster group, including clinical admins in the Admin department.
const isOperation = (person: Person) => /^OPERATION$|^OPR\b/i.test((person.department || '').trim());
const CLINICAL_ADMIN_CODES = new Set(['ARA0041', 'ARASK0060']); // Izzah and Amirah Dayana.
const isClinicAssistant = (person: Person) => isOperation(person) || CLINICAL_ADMIN_CODES.has(person.code) || /CLINIC ASSISTANT|ADMIN CLINICAL|CLINICAL ADMIN|ADMIN KLINIKAL/i.test(person.designation || '');
// The colour of a name. Probation runs from the join date until the confirmation date. If there is no confirmation after 3 months it is an extended probation. A last day that has not passed is a pending resign.
const todayIso = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const addMonthsIso = (iso: string, months: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + months); return d.toISOString().slice(0, 10); };
const staffState = (person: Person): { label: string; bar: string; tag: string } | null => {
  const today = todayIso();
  if (person.resignDate && person.resignDate >= today) return { label: `Resigns ${person.resignDate.slice(8)}/${person.resignDate.slice(5, 7)}`, bar: 'border-l-4 border-l-rose-500', tag: 'bg-rose-50 text-rose-700' };
  const confirmed = Boolean(person.confirmDate) && (person.confirmDate as string) <= today;
  if (!confirmed && person.joinDate) {
    if (today > addMonthsIso(person.joinDate, 3)) return { label: 'Extended probation', bar: 'border-l-4 border-l-amber-500', tag: 'bg-amber-50 text-amber-700' };
    return { label: 'Probation', bar: 'border-l-4 border-l-violet-500', tag: 'bg-violet-50 text-violet-700' };
  }
  return { label: 'Permanent', bar: 'border-l-4 border-l-emerald-500', tag: 'bg-emerald-50 text-emerald-700' };
};
// "AHMAD SYAFIQ BIN SO'IB" becomes "Syafiq": the first name that is not a common first word.
export const guessName = (name: string) => { const words = name.split(/\s+/).filter(Boolean); const word = words.find((item) => !/^(AHMAD|MOHAMAD|MUHAMAD|MUHAMMAD|MOHD|NUR|NURUL|SITI)$/i.test(item)) || words[0] || ''; return word.charAt(0) + word.slice(1).toLowerCase(); };
const isLeave = (day: Day) => !day.works && ROSTER_LEAVE_CODES.has(day.shift);
// The small line under a code: a leave still waiting for approval, or a half day of leave on a working shift.
const leaveMark = (day?: Day) => day?.half ? `½ ${day.half}${day.pending ? ' pending' : ''}` : day?.pending ? 'pending' : day?.note === AL_PLAN_NOTE ? 'plan' : '';
const isOffice = (shift: string) => ['OH', 'AM-6', 'AM-5'].includes(shift);
// Colour by what the day is: a day shift, a night shift, office hours, a rest day, leave, a public holiday, or not yet scheduled.
const shiftTone = (shift: string) => shift === 'PM' ? 'bg-amber-100 text-amber-900' : isOffice(shift) ? 'bg-sky-100 text-sky-900' : 'bg-emerald-100 text-emerald-900';
const cellTone = (day?: Day) => !day ? 'bg-white text-slate-300' : day.works ? shiftTone(day.shift) : isLeave(day) ? 'bg-rose-100 text-rose-800' : day.shift === 'PH' ? 'bg-violet-100 text-violet-800' : 'bg-slate-100 text-slate-400';
const SHIFT_ORDER = ['AM', 'AM-9', 'AM-12', 'OH', 'AM-6', 'AM-5', 'PM'];

// A CSV with the columns company, code, date and shift (the date as 2026-12-01 or 01/12/2026). The server
// saves the KJ names for the SK spellings of clinic assistant shifts.
function parseCsv(text: string) {
  const rows: { company: string; code: string; date: string; shift: string }[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, ''));
    if (cells.length < 4 || /^company$/i.test(cells[0])) continue;
    const date = /^\d{2}\/\d{2}\/\d{4}$/.test(cells[2]) ? cells[2].split('/').reverse().join('-') : cells[2];
    rows.push({ company: cells[0].toUpperCase(), code: cells[1].toUpperCase(), date, shift: cells[3] });
  }
  return rows;
}

// What each code on the roster means. The KJ names are the standard for staff; doctors use AM, PM and OH.
const STAFF_CODES: [string, string][] = [['AM-9', '9AM – 9PM'], ['AM-12', '12PM – 9PM'], ['PM', '9PM – 9AM (night)'], ['AM-6', '9AM – 6PM'], ['AM-5', 'Office hours, 8AM – 5PM'], ['OFF', 'Off day'], ['REST', 'Rest day']];
const DOCTOR_CODES: [string, string][] = [['AM', 'Day shift'], ['PM', 'Night shift'], ['OH', 'Office hours, 9AM – 6PM'], ['OFF', 'Off day'], ['AL', 'Annual leave']];
const OTHER_CODES: [string, string][] = [['PH', 'Public holiday (admin staff)'], ['NA', 'Not working yet / not applicable'], ['RESIGN', 'Resigned (no schedule after)'], ['AL', 'Annual Leave'], ['EL', 'Emergency Leave'], ['ML', 'Medical Leave'], ['HOSP', 'Hospitalization Leave'], ['MARRG', 'Marriage Leave'], ['HAJUMR', 'Haji / Umrah Leave'], ['UL', 'Unpaid Leave'], ['ULEL', 'Unpaid Leave (Emergency)']];
const OLD_CODES: [string, string][] = [['ASCL1', 'AM-9 (9AM – 9PM)'], ['ASCL2', 'AM-12 (12PM – 9PM)'], ['ASCL3', 'PM (9PM – 9AM, night)'], ['ASCL4', 'AM-6 (9AM – 6PM)'], ['MNG1', 'AM-5 (Pembantu Tadbir, 8AM – 5PM)'], ['MNG2', 'AM-6 (Pembantu Tadbir, 9AM – 6PM)'], ['KJADMN', 'AM-5 (Admin Klinikal KJ, 8AM – 5PM)'], ['OD', 'OFF (off day)'], ['RD', 'REST (rest day)'], ['DOCRSD', 'AM (doctor day shift)'], ['DOCRS2', 'PM (doctor night shift)'], ['DR96', 'OH (doctor office hours)']];

const MONDAY_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// A row of choices where one is lit, like a segmented control.
function Choice<T extends string>({ value, onChange, options, label }: { value: T; onChange: (next: T) => void; options: [T, ReactNode][]; label: string }) {
  return <div role="group" aria-label={label} className="inline-flex rounded-xl bg-slate-100 p-0.5 sm:p-1">{options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)} className={`h-7 rounded-lg px-2.5 text-xs font-semibold transition sm:h-8 sm:px-3.5 sm:text-sm ${value === key ? 'bg-white text-[#0b587b] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>{text}</button>)}</div>;
}

// `canEdit`: with `readOnly`, a day can still be changed, in the table (press a cell) or on the calendar (pick a person, press a day), and the table view is available (the Clinical Admin office). No upload, no trial draft.
// `readOnly`: the COO looks at the roster but cannot change it (no editing, no upload, no upload). A trial pattern draft can be allowed with `canDraft`: it only calculates on screen and saves nothing.
export function HRRoster({ onError, readOnly = false, canEdit = false, defaultView = 'table', hideCodes = [], canDraft = false }: { onError: (message: string) => void; readOnly?: boolean; canEdit?: boolean; defaultView?: 'table' | 'calendar'; hideCodes?: string[]; canDraft?: boolean }) {
  const [month, setMonth] = useState(() => monthOf(new Date()));
  const [printing, setPrinting] = useState(false);
  const [drafting, setDrafting] = useState(false);
  usePrintSheet(printing, `Roster - ${month}`, () => setPrinting(false));
  // The calendar view shows one clinic at a time, so it starts on KJ.
  const [company, setCompany] = useState(defaultView === 'calendar' ? 'KJ' : '');
  // Who: Clinic Assistants, Office (every other staff member) or Doctors. `group` keeps the old two-way split the rest of the page uses.
  const [who, setWho] = useState<'ca' | 'office' | 'doctors'>('ca');
  const group: 'staff' | 'doctors' = who === 'doctors' ? 'doctors' : 'staff';
  const [view, setView] = useState<'table' | 'calendar'>(defaultView);
  const [personId, setPersonId] = useState('');
  const [picked, setPicked] = useState('');
  // The grid shows AraOffice's codes; HR can switch to the codes as they were imported from Infotech.
  const [codes, setCodes] = useState<'new' | 'original'>('new');
  // On a phone, and for anyone who can only look at the roster (COO, CEO), the roster is the calendar with AraOffice's codes: no Codes or Table / Calendar choice.
  const [phone, setPhone] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 639px)').matches);
  useEffect(() => { const query = window.matchMedia('(max-width: 639px)'); const change = () => setPhone(query.matches); query.addEventListener('change', change); return () => query.removeEventListener('change', change); }, []);
  const calendarOnly = phone || (readOnly && !canEdit);
  useEffect(() => { if (calendarOnly) { setView('calendar'); setCompany((current) => current || 'KJ'); } if (phone) setCodes('new'); }, [calendarOnly, phone]);
  const shown = (shift: string) => codes === 'new' ? newCode(shift) : shift;
  const [data, setData] = useState<{ people: Person[]; days: Day[]; edit?: { company: string } } | null>(null);
  const [warning, setWarning] = useState('');
  const [notice, setNotice] = useState('');
  type Change = { at: string; by: string; name: string; company: string; code: string; date: string; from: string; to: string; reason: string };
  const [log, setLog] = useState<Change[]>([]);
  // One save (a paste, an upload or a fill) is one line for each staff member; its days open underneath.
  const logGroups = [...log.reduce((map, item) => { const key = [item.at, item.by, item.company, item.code, item.reason].join('|'); map.set(key, [...(map.get(key) || []), item]); return map; }, new Map<string, Change[]>()).values()].map((items) => [...items].sort((a, b) => a.date.localeCompare(b.date)));
  const logPage = usePaged<Change[]>(logGroups, 10, month);
  const [showLog, setShowLog] = useState(false);
  // The day being changed on screen, with the new code and the optional reason.
  const [edit, setEdit] = useState<{ person: Person; date: string; day?: Day; shift: string; reason: string; saving: boolean } | null>(null);
  const load = () => { setData(null); api(`action=roster&month=${month}`).then((result) => { if (result.error) throw new Error(result.error); setData(result); }).catch((cause: Error) => { setData({ people: [], days: [] }); onError(cause.message); }); };
  useEffect(load, [month]);
  useEffect(() => { if (!data) return; api(`action=roster_log&month=${month}`).then((result) => setLog(result.log || [])).catch(() => setLog([])); }, [month, data]);
  useEffect(() => { setPersonId(''); setPicked(''); }, [group, company, month]);

  const [notesReload, setNotesReload] = useState(0);
  const [printNotes, setPrintNotes] = useState<Record<string, RosterNotes>>({});
  // Printing: the notes of the clinic(s) on screen are read first, so they are printed under the table.
  const startPrint = async () => {
    const found: Record<string, RosterNotes> = {};
    for (const place of company ? [company] : ['KJ', 'SK']) { try { const result = await api(`action=roster_notes&company=${place}&month=${month}`); if (result.request || result.remarks) found[place] = { request: result.request || '', remarks: result.remarks || '' }; } catch { /* no access to the notes of that clinic: print without them */ } }
    setPrintNotes(found); setPrinting(true);
  };
  const [pdfImport, setPdfImport] = useState<{ fileName: string; result: RosterPdfResult; source?: 'pdf' | 'text' } | null>(null);
  const [pasting, setPasting] = useState(false), [pasted, setPasted] = useState('');
  const readPasted = () => { const result = parseRosterText(pasted); if (!result.columns.length) { onError('No days found. Write the name, then one line per day, for example: Mon- 23/11/2026 - 9am-9pm'); return; } onError(''); setNotice(''); setPdfImport({ fileName: 'Pasted schedule', result, source: 'text' }); setPasting(false); setPasted(''); };
  const upload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    setNotice('');
    try {
      // A PDF roster is read and shown for checking first (its columns have short names); a CSV is imported at once.
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') { setPdfImport({ fileName: file.name, result: await readRosterPdf(file) }); return; }
      const rows = parseCsv(await file.text());
      if (!rows.length) throw new Error('No roster rows found. Use the columns: company, code, date, shift.');
      const result = await api('action=roster_import', { rows });
      if (result.error) throw new Error(result.error);
      setNotice((result.saved ? `Roster uploaded: ${result.added} new day${result.added === 1 ? '' : 's'}, ${result.changed} changed, ${result.same} already the same.${result.changed ? ' The changed days are in the change log below.' : ''}` : result.skippedLeave?.length ? 'Nothing was saved.' : `Nothing to change: all ${result.same} days in the file are already the same.`) + skippedLeaveNote(result.skippedLeave)); load();
    } catch (cause) { onError(cause instanceof Error ? cause.message : 'Unable to import the roster.'); }
  };

  // A Clinical Admin account changes only clinic assistants and clinical admin of its own branch; anything else shows a warning (the server refuses it too).
  const allowed = (person: Person) => !(readOnly && canEdit) || data?.edit?.company === '' || (!isDoctor(person) && /CLINIC ASSISTANT|ADMIN CLINICAL|CLINICAL ADMIN/i.test(person.designation) && (!data?.edit?.company || person.company === data.edit.company));
  const startEdit = (person: Person, date: string, day?: Day) => readOnly && !canEdit ? undefined : person.code.startsWith('LOCUM-') ? setWarning(`${person.name} is a locum doctor shown by name only: her days follow a fixed weekly pattern and cannot be changed here.`) : !allowed(person) ? setWarning("You're not authorized to change this roster.") : (setWarning(''), setEdit({ person, date, day, shift: day ? newCode(day.shift) : '', reason: '', saving: false }));
  const saveEdit = async () => {
    if (!edit) return;
    setEdit({ ...edit, saving: true });
    try {
      const result = await api('action=roster_set', { employeeId: edit.person.id, date: edit.date, shift: edit.shift, reason: edit.reason });
      if (result.error) throw new Error(result.error);
      setNotice(`${edit.person.name}, ${edit.date}: ${edit.day ? newCode(edit.day.shift) : 'no schedule'} → ${edit.shift || 'no schedule'}. Recorded in the change log.`);
      setEdit(null); load();
    } catch (cause) { setEdit((current) => current && { ...current, saving: false }); onError(cause instanceof Error ? cause.message : 'Unable to change the roster.'); }
  };

  const count = Number(month.slice(5)), year = Number(month.slice(0, 4));
  const dates = Array.from({ length: new Date(year, count, 0).getDate() }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
  const people = (data?.people || []).filter((person) => !hideCodes.includes(person.code)).filter((person) => (group === 'doctors') === isDoctor(person)).filter((person) => who === 'doctors' || (who === 'ca') === isClinicAssistant(person)).filter((person) => !company || person.company === company).sort((a, b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name));
  const byPerson = new Map<string, Map<string, Day>>();
  for (const day of data?.days || []) { if (!byPerson.has(day.id)) byPerson.set(day.id, new Map()); byPerson.get(day.id)!.set(day.date, day); }
  const selected = people.find((person) => person.id === personId);
  const empty = group === 'doctors' ? `No doctor roster for ${monthName(month)} yet. Upload a CSV with the columns company, code, date, shift (AM, PM, OH or OFF).` : `No roster for ${monthName(month)} yet. Upload a CSV with the columns company, code, date, shift (for example KJ, ARA0048, 2026-12-01, PM).`;

  // Calendar: who works which shift on a date (leave listed apart), for everyone shown or one chosen person.
  const onDate = (date: string) => {
    const shifts = new Map<string, Person[]>(); const leave: Person[] = [];
    for (const person of people) {
      const day = byPerson.get(person.id)?.get(date);
      if (!day) continue;
      if (day.works) shifts.set(shown(day.shift), [...(shifts.get(shown(day.shift)) || []), person]); else if (isLeave(day)) leave.push(person);
    }
    const rank = (shift: string) => SHIFT_ORDER.includes(shift) ? SHIFT_ORDER.indexOf(shift) : 99;
    return { shifts: [...shifts.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])), leave };
  };
  // The name each person signs in with; a guess from the full name only if they have no sign-in yet.
  const shortName = (person: Person) => person.short || guessName(person.name);
  // The COO sees short names on screen (HR keeps the full names).
  const label = (person: Person) => readOnly ? shortName(person) : person.name;
  const lead = (new Date(`${month}-01T00:00:00`).getDay() + 6) % 7;
  const detail = picked ? onDate(picked) : null;
  const today = new Date().toLocaleDateString('en-CA');
  const nav = 'grid h-10 w-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50';
  const field = 'h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-700 sm:h-10 sm:text-sm';

  const printPeople = view === 'calendar' && selected ? [selected] : people;
  const printPages = Array.from({ length: Math.ceil(printPeople.length / 10) }, (_, index) => printPeople.slice(index * 10, (index + 1) * 10));
  return <div className="mx-auto max-w-[1500px] space-y-5">
    {printing && <PrintPortal margin={8}>{printPages.map((page, index) => <PrintPage key={index}><div className="cv-fit roster-print">
      <header><img src="/ara-logo.png" alt="Klinik ARA 24 Jam" /><div><p>KLINIK ARA 24 JAM · HUMAN RESOURCES</p><h1>Duty Roster · {monthName(month)}</h1><p>{company || 'KJ and SK'} · {group === 'doctors' ? 'Doctors' : 'Staff'} · {codes === 'new' ? 'AraOffice codes' : 'Infotech codes'} · Page {index + 1} of {printPages.length}</p></div></header>
      <table className="no-stack"><colgroup><col style={{ width: '42mm' }} />{dates.map((date) => <col key={date} />)}</colgroup><thead><tr><th>Staff</th>{dates.map((date) => <th key={date}>{WEEKDAY[new Date(`${date}T00:00:00`).getDay()]}<br />{Number(date.slice(8))}</th>)}</tr></thead><tbody>{page.map((person) => <tr key={person.id}><th>{person.name}<small>{person.company} · {person.code}</small></th>{dates.map((date) => { const day = byPerson.get(person.id)?.get(date); return <td key={date} className={cellTone(day && { ...day, shift: shown(day.shift) })}>{day ? shown(day.shift) : '·'}{leaveMark(day) && <small>{leaveMark(day)}</small>}</td>; })}</tr>)}</tbody></table>
      {index === printPages.length - 1 && Object.keys(printNotes).length > 0 && <div className="roster-notes">{(Object.entries(printNotes) as [string, RosterNotes][]).map(([place, notes]) => <div key={place}>
        {noteLines(notes.request).length > 0 && <><b>REQUEST STAFF {monthName(month).toUpperCase()}{Object.keys(printNotes).length > 1 ? ` (${place})` : ''}</b>{noteLines(notes.request).map((line, at) => <span key={at}>{line}</span>)}</>}
        {noteLines(notes.remarks).length > 0 && <><b>REMARKS{Object.keys(printNotes).length > 1 ? ` (${place})` : ''}</b>{noteLines(notes.remarks).map((line, at) => <span key={at}>{line}</span>)}</>}
      </div>)}</div>}
      <footer>{(codes === 'original' ? OLD_CODES : [...(group === 'doctors' ? DOCTOR_CODES : STAFF_CODES), ...OTHER_CODES]).map(([code, label]) => <span key={`${code}-${label}`}><b>{code}</b>: {label}</span>)}<span>· = No roster</span></footer>
    </div></PrintPage>)}</PrintPortal>}

    {showsRosterNotice(month) && <p className="rounded-2xl bg-amber-50 p-3 text-sm leading-6 text-amber-900">{ROSTER_NOTICE}</p>}
    <section className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month" className={nav}><ChevronLeft className="h-4 w-4" /></button>
          <h2 className="min-w-[170px] text-center text-xl font-semibold tracking-tight">{monthName(month)}</h2>
          <button onClick={() => setMonth(shiftMonth(month, 1))} aria-label="Next month" className={nav}><ChevronRight className="h-4 w-4" /></button>
          {month !== monthOf(new Date()) && <button onClick={() => setMonth(monthOf(new Date()))} className="ml-1 text-sm font-semibold text-[#0b587b] hover:underline">This month</button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{(!readOnly || canDraft) && <button type="button" onClick={() => setDrafting((open) => !open)} className="h-9 rounded-xl border border-[#0b587b]/30 bg-sky-50 px-3 text-xs font-semibold text-[#0b587b] sm:h-10 sm:px-4 sm:text-sm">Pattern draft · Trial</button>}<button type="button" disabled={!data || !people.length} onClick={() => void startPrint()} className="inline-flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-[#0b587b] sm:h-10 sm:px-4 sm:text-sm hover:bg-slate-50 disabled:opacity-50"><Printer className="h-4 w-4" />Print / PDF</button>
        {(!readOnly || canEdit) && <button type="button" onClick={() => setPasting((open) => !open)} className="h-10 rounded-xl border border-[#0b587b]/30 bg-white px-4 text-sm font-semibold text-[#0b587b] hover:bg-sky-50">Key in schedule</button>}
        {(!readOnly || canEdit) && <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#0b587b] px-4 text-sm font-semibold text-white hover:bg-[#0a4c6a]"><Upload className="h-4 w-4" />Upload roster (CSV or PDF)<input type="file" accept=".csv,text/csv,.pdf,application/pdf" onChange={(event) => void upload(event)} className="hidden" /></label>}</div>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-t border-slate-100 pt-3 sm:gap-x-5 sm:gap-y-3 sm:pt-4">
        <Choice label="Who" value={who} onChange={setWho} options={[['ca', 'CA + Admin Klinikal'], ['office', 'Office'], ['doctors', 'Doctors']]} />
        <Choice label="Clinic" value={company} onChange={setCompany} options={[...(view === 'table' ? [['', 'KJ and SK'] as [string, string]] : []), ['KJ', 'KJ'], ['SK', 'SK']]} />
        {!readOnly && !phone && <Choice label="Codes" value={codes} onChange={setCodes} options={[['new', 'New codes'], ['original', 'Infotech codes']]} />}
        {!calendarOnly && <Choice label="View" value={view} onChange={(next) => { setView(next); if (next === 'calendar' && !company) setCompany('KJ'); }} options={[['table', 'Table'], ['calendar', 'Calendar']]} />}
        {view === 'calendar' && <select value={personId} onChange={(event) => { setPersonId(event.target.value); setPicked(''); }} aria-label="Person" className={`${field} max-w-[130px] sm:max-w-none`}><option value="">Everyone</option>{people.map((person) => <option key={person.id} value={person.id}>{label(person)}</option>)}</select>}
      </div>
    </section>
    {drafting && <HRRosterDraft key={`${group}:${company}`} initialMonth={month} group={group} company={company} hideCodes={hideCodes} onClose={() => setDrafting(false)} />}
    {warning && <p role="alert" className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 p-3 text-sm font-semibold text-rose-700"><span>{warning}</span><button type="button" onClick={() => setWarning('')} className="text-xs underline">Close</button></p>}
    {notice && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}
    {pasting && <section aria-label="Key in schedule" className="space-y-2 rounded-2xl border border-sky-200 bg-sky-50 p-4">
      <p className="text-sm font-semibold text-[#14233b]">Key in a schedule (for a staff who joins in the middle of the month)</p>
      <p className="text-xs text-slate-600">Paste or type the name, then one line per day. Nothing is saved until you have checked it on the next screen.</p>
      <textarea rows={9} value={pasted} onChange={(event) => setPasted(event.target.value)} placeholder={'Qasdina\nMon- 23/11/2026 - 9am-9pm\nTue- 24/11/2026 - 9am-9pm\nWed- 25/11/2026 - OFF\nSun- 29/11/2026 - REST'} className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-sm" />
      <div className="flex justify-end gap-2"><button type="button" onClick={() => { setPasting(false); setPasted(''); }} className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-600">Cancel</button><button type="button" disabled={!pasted.trim()} onClick={readPasted} className="min-h-10 rounded-xl bg-[#0b587b] px-5 text-sm font-semibold text-white disabled:opacity-50">Read schedule</button></div>
    </section>}
    {pdfImport && <RosterPdfImport fileName={pdfImport.fileName} source={pdfImport.source} result={pdfImport.result} api={api} fixedCompany={readOnly && canEdit ? data?.edit?.company || '' : ''} onClose={() => setPdfImport(null)} onError={onError} onDone={(message) => { setPdfImport(null); setNotice(message); load(); setNotesReload((n) => n + 1); }} />}
    {!(readOnly && !canEdit) && <RosterNotesBox api={api} month={month} monthLabel={monthName(month)} fixedCompany={readOnly && canEdit ? data?.edit?.company || '' : ''} defaultCompany={company} reload={notesReload} onError={onError} />}
    {group !== 'doctors' && <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-slate-500"><span className="inline-flex items-center gap-1.5"><i className="h-3 w-1 rounded bg-emerald-500" />Permanent</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-1 rounded bg-violet-500" />Probation</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-1 rounded bg-amber-500" />Extended probation</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-1 rounded bg-rose-500" />Pending resign</span></p>}
    {group === 'doctors' && <p className="px-1 text-xs text-slate-500">Doctors are shown by shift. Locums are not listed because they are not staff.</p>}
    <section className={`${card} overflow-x-auto`}>
      {!data ? <p className="text-sm text-slate-500">Loading…</p> : !people.length ? <p className="text-sm text-slate-500">{empty}</p> : view === 'table' ?
        <table className="no-stack border-separate border-spacing-0 text-xs">
          <thead><tr><th className="sticky left-0 z-10 min-w-[110px] bg-white px-3 py-2 text-left sm:min-w-[210px] text-[11px] font-semibold uppercase tracking-wider text-slate-400">{group === 'doctors' ? 'Doctor' : 'Staff'}</th>{dates.map((date) => { const day = new Date(`${date}T00:00:00`).getDay(); return <th key={date} className={`min-w-[46px] rounded-t-lg px-1 py-2 text-center font-semibold ${date === today ? 'bg-[#0b587b] text-white' : day === 0 || day === 6 ? 'bg-slate-50 text-[#0b587b]' : 'text-slate-500'}`}>{WEEKDAY[day]}<br />{Number(date.slice(8))}</th>; })}</tr></thead>
          <tbody>{people.map((person) => <tr key={person.id}>
            <td className={`sticky left-0 z-10 border-t border-slate-100 bg-white px-3 py-2 ${group === 'doctors' ? '' : staffState(person)?.bar || ''}`}><p className="max-w-[200px] truncate text-[13px] font-semibold text-slate-800" title={person.name}>{label(person)}</p><p className="text-[10px] text-slate-400">{person.company} · {person.code}{group !== 'doctors' && (() => { const state = staffState(person); return state && state.label !== 'Permanent' ? <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${state.tag}`}>{state.label}</span> : null; })()}</p></td>
            {dates.map((date) => { const day = byPerson.get(person.id)?.get(date); return <td key={date} className="border-t border-slate-100 p-0.5"><button type="button" onClick={() => startEdit(person, date, day)} title={day ? `${person.name} · ${date} · ${shown(day.shift)}${shown(day.shift) !== day.shift ? ` (Infotech ${day.shift})` : ''}${day.works ? '' : ' (not a working day)'}${day.auto ? ' · from the profile (not saved in the roster)' : ''}${day.pending !== undefined ? ` · ${day.note}` : ''}` : 'No roster'} className={`grid h-9 w-full cursor-pointer place-items-center rounded-md px-0.5 text-[11px] font-bold transition hover:ring-2 hover:ring-[#0b587b]/40 ${cellTone(day && { ...day, shift: shown(day.shift) })}${day?.auto ? ' opacity-60' : ''}`}>{day ? <span className="leading-none">{shown(day.shift)}{leaveMark(day) && <small className="block text-[8px] font-semibold">{leaveMark(day)}</small>}</span> : '·'}</button></td>; })}
          </tr>)}</tbody>
        </table> :
        <div className="sm:min-w-[760px]">
          {/* Phone: square day tiles with coloured dots on a dark card, like AraLocum; the details of the chosen day show below. */}
          <div className="rounded-[24px] bg-gradient-to-br from-[#082f49] via-[#0a3b5d] to-[#0d5078] p-3 text-white shadow-[0_12px_30px_rgba(8,47,73,0.14)] sm:hidden">
            <div className="mb-1 grid grid-cols-7 gap-1 text-center">{MONDAY_FIRST.map((name, index) => <span key={name} className={`py-1 text-[10px] font-bold uppercase tracking-wider ${index > 4 ? 'text-rose-200' : 'text-slate-300'}`}>{name}</span>)}</div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: lead }, (_, index) => <div key={`pl-${index}`} className="aspect-square rounded-xl bg-white/5" />)}
              {dates.map((date) => {
                const here = onDate(date); const own = selected ? byPerson.get(selected.id)?.get(date) : undefined;
                const chosen = picked === date; const total = here.shifts.reduce((sum, [, who]) => sum + who.length, 0) + here.leave.length;
                return <button key={date} type="button" onClick={() => selected ? startEdit(selected, date, own) : setPicked(picked === date ? '' : date)} aria-pressed={chosen} aria-label={`${date}, ${total} on the roster`} className={`relative flex aspect-square flex-col items-center justify-between rounded-2xl border p-1.5 text-xs transition active:scale-95 ${chosen ? 'border-[#001F3F] bg-[#001F3F] font-bold text-white shadow-md ring-2 ring-sky-300' : date === today ? 'border-sky-300 bg-white text-slate-800' : 'border-slate-100 bg-white text-slate-800'}`}>
                  <span className="self-start text-[11px] font-medium leading-none">{Number(date.slice(8))}</span>
                  {selected ? <span className={`mb-0.5 rounded px-1 text-[9px] font-bold leading-4 ${own ? cellTone({ ...own, shift: shown(own.shift) }) : 'text-slate-300'}`}>{own ? `${shown(own.shift)}${leaveMark(own) ? '*' : ''}` : '·'}</span>
                    : total > 0 && <span className="flex items-center justify-center gap-0.5">{here.shifts.slice(0, 3).map(([shift]) => <i key={shift} className={`h-1.5 w-1.5 rounded-full ${shift === 'PM' ? 'bg-amber-400' : isOffice(shift) ? 'bg-sky-400' : 'bg-emerald-400'}`} />)}{here.leave.length > 0 && <i className="h-1.5 w-1.5 rounded-full bg-rose-400" />}<b className="ml-0.5 text-[8px] font-mono opacity-70">{total}</b></span>}
                </button>;
              })}
            </div>
          </div>
          <div className="hidden grid-cols-7 text-center text-xs font-semibold text-slate-500 sm:grid">{MONDAY_FIRST.map((name) => <p key={name} className="py-1">{name}</p>)}</div>
          <div className="hidden grid-cols-7 overflow-hidden rounded-xl border-l border-t border-slate-200 sm:grid">
            {Array.from({ length: lead }, (_, index) => <div key={`lead-${index}`} className="min-h-[88px] border-b border-r border-slate-200 bg-slate-50" />)}
            {dates.map((date) => {
              const here = onDate(date); const own = selected ? byPerson.get(selected.id)?.get(date) : undefined; const weekend = [0, 6].includes(new Date(`${date}T00:00:00`).getDay());
              return <button key={date} onClick={() => selected ? startEdit(selected, date, own) : setPicked(picked === date ? '' : date)} title={selected && (!readOnly || canEdit) ? 'Click to change this day' : undefined} className={`flex min-h-[88px] flex-col items-stretch justify-start break-words border-b border-r border-slate-200 p-1 text-left align-top ${picked === date ? 'bg-sky-50 ring-2 ring-inset ring-[#0b587b]' : weekend ? 'bg-slate-50 hover:bg-slate-100' : 'bg-white hover:bg-slate-50'}`}>
                <span className={`mb-0.5 inline-grid h-5 w-5 place-items-center rounded-full text-xs font-semibold ${date === today ? 'bg-[#0b587b] text-white' : 'text-slate-600'}`}>{Number(date.slice(8))}</span>
                {selected ? <p className={`mt-1 grid h-9 place-items-center rounded-lg text-sm font-bold ${cellTone(own && { ...own, shift: shown(own.shift) })}`}>{own ? `${shown(own.shift)}${leaveMark(own) ? ` (${leaveMark(own)})` : ''}` : '·'}</p> : <div className="space-y-0.5">
                  {here.shifts.map(([shift, who]) => <p key={shift} className={`truncate rounded px-1 py-0.5 text-[10px] font-semibold leading-tight ${shiftTone(shift)}`}><span className="font-bold">{shift}</span> {who.map((person) => shortName(person)).join(', ')}</p>)}
                  {here.leave.length > 0 && <p className="truncate rounded bg-rose-100 px-1 py-0.5 text-[10px] font-semibold leading-tight text-rose-800"><span className="font-bold">Leave</span> {here.leave.map((person) => `${shortName(person)}${byPerson.get(person.id)?.get(date)?.pending ? ' (pending)' : byPerson.get(person.id)?.get(date)?.note === AL_PLAN_NOTE ? ' (plan)' : ''}`).join(', ')}</p>}
                </div>}
              </button>;
            })}
          </div>
          {detail && !selected && <div className="mt-5 rounded-2xl bg-slate-50 p-5 text-sm">
            <p className="font-semibold">{new Date(`${picked}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}<span className="ml-2 text-xs font-normal text-slate-400">Click a name to change that person's day</span></p>
            {!detail.shifts.length && !detail.leave.length ? <p className="mt-1 text-slate-500">Nobody on the roster.</p> : <ul className="mt-3 space-y-2">
              {detail.shifts.map(([shift, who]) => <li key={shift} className="flex items-baseline gap-3"><span className={`w-14 shrink-0 rounded-md px-1 py-0.5 text-center text-xs font-bold ${shiftTone(shift)}`}>{shift}</span><span className="flex flex-wrap gap-1.5">{who.map((person) => <button key={person.id} type="button" onClick={() => startEdit(person, picked, byPerson.get(person.id)?.get(picked))} title="Click to change this day" className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 transition hover:bg-[#e9f6fb] hover:ring-[#0b587b]/40">{label(person)}</button>)}</span></li>)}
              {detail.leave.length > 0 && <li className="flex items-baseline gap-3"><span className="w-14 shrink-0 rounded-md bg-rose-100 px-1 py-0.5 text-center text-xs font-bold text-rose-800">Leave</span><span className="flex flex-wrap gap-1.5">{detail.leave.map((person) => <button key={person.id} type="button" onClick={() => startEdit(person, picked, byPerson.get(person.id)?.get(picked))} title="Click to change this day" className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 transition hover:bg-[#e9f6fb] hover:ring-[#0b587b]/40">{label(person)} <small className="text-slate-400">{byPerson.get(person.id)?.get(picked)?.shift}{byPerson.get(person.id)?.get(picked)?.pending ? ' · pending' : byPerson.get(person.id)?.get(picked)?.note === AL_PLAN_NOTE ? ' · plan' : ''}</small></button>)}</span></li>}
            </ul>}
          </div>}
        </div>}
    </section>
    {edit && <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm" onClick={() => !edit.saving && setEdit(null)}>
      <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-[22px] bg-white p-6 shadow-2xl" onClick={(event) => event.stopPropagation()}>
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#0b9aca]">Change roster</p>
        <h3 className="mt-1 text-lg font-semibold">{edit.person.name}</h3>
        <p className="text-sm text-slate-500">{new Date(`${edit.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · now {edit.day ? `${newCode(edit.day.shift)}${newCode(edit.day.shift) !== edit.day.shift ? ` (Infotech ${edit.day.shift})` : ''}` : 'no schedule'}</p>
        <label className="mt-4 block text-sm font-semibold text-slate-600">New code<select value={edit.shift} onChange={(event) => setEdit({ ...edit, shift: event.target.value })} className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
          <option value="">No schedule (usual working weekdays)</option>
          {[...(group === 'doctors' ? DOCTOR_CODES : STAFF_CODES), ...OTHER_CODES.filter(([code]) => !['AL'].includes(code) || group !== 'doctors')].filter(([code], index, all) => all.findIndex(([other]) => other === code) === index).map(([code, meaning]) => <option key={code} value={code}>{code} — {meaning}</option>)}
        </select></label>
        <label className="mt-3 block text-sm font-semibold text-slate-600">Reason (optional)<input value={edit.reason} maxLength={200} onChange={(event) => setEdit({ ...edit, reason: event.target.value })} placeholder="e.g. swapped with Amy, asked by supervisor" className="mt-1.5 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-normal" /></label>
        <p className="mt-3 text-xs text-slate-500">Every change is recorded with who made it, when, and the code before and after.</p>
        <div className="mt-5 flex justify-end gap-3"><button type="button" disabled={edit.saving} onClick={() => setEdit(null)} className="rounded-xl px-4 py-2.5 text-sm font-semibold text-slate-500 hover:bg-slate-100">Cancel</button><button type="button" disabled={edit.saving || (edit.shift === (edit.day ? newCode(edit.day.shift) : ''))} onClick={() => void saveEdit()} className="rounded-xl bg-[#0b587b] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#0a4c6a] disabled:opacity-50">{edit.saving ? 'Saving…' : 'Save change'}</button></div>
      </div>
    </div>}
    {!phone && <section className={`${card} space-y-3`}>
      <button type="button" onClick={() => setShowLog(!showLog)} aria-expanded={showLog} className="flex w-full items-center justify-between gap-3 text-left"><h3 className="font-semibold">Changes made on screen · {monthName(month)}{log.length > 0 && <span className="ml-2 text-xs font-normal text-slate-400">{logGroups.length} change{logGroups.length === 1 ? '' : 's'}</span>}</h3><span className="text-sm font-semibold text-[#0b587b]">{showLog ? 'Hide' : 'Show'}</span></button>
      {showLog && <>
      {!log.length ? <p className="text-sm text-slate-500">No changes yet. Click a day in the table to change it; each change is recorded here.</p> : <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-xs"><thead><tr className="text-[10px] font-bold uppercase tracking-wider text-slate-400"><th className="py-2 pr-3">When</th><th className="pr-3">Changed by</th><th className="pr-3">Staff</th><th className="pr-3">Date</th><th className="pr-3">Change</th><th>Reason</th></tr></thead>
        <tbody>{logPage.rows.map((items) => { const item = items[0], last = items[items.length - 1]; const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); const change = (row: Change) => `${row.from ? newCode(row.from) : 'none'} → ${row.to || 'none'}`; return <tr key={`${item.at}|${item.code}|${item.date}`} className="border-t border-slate-100 align-top"><td className="py-2 pr-3 whitespace-nowrap text-slate-500">{new Date(item.at).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td><td className="py-2 pr-3">{item.by || 'Someone'}</td><td className="py-2 pr-3"><span className="font-semibold text-slate-800">{item.name}</span> <span className="text-slate-400">{item.company} · {item.code}</span></td><td className="py-2 pr-3 whitespace-nowrap">{items.length === 1 ? day(item.date) : `${day(item.date)} – ${day(last.date)}`}</td><td className="py-2 pr-3 whitespace-nowrap font-mono font-bold text-[#0b587b]">{items.length === 1 ? change(item) : <details><summary className="cursor-pointer">{items.length} days</summary><ul className="mt-1 space-y-0.5">{items.map((row) => <li key={row.date}>{day(row.date)}: {change(row)}</li>)}</ul></details>}</td><td className="py-2 text-slate-600">{item.reason || '—'}</td></tr>; })}</tbody></table></div>}
      <Pager page={logPage.page} pages={logPage.pages} total={logPage.total} onPage={logPage.setPage} />
      </>}
    </section>}
    <section className={`${card} space-y-4`}>
      <h3 className="font-semibold">What the codes mean</h3>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">{group === 'doctors' ? 'Doctor shifts' : 'Clinic assistant shifts'}</p>
          <ul className="mt-2 space-y-1.5">{(group === 'doctors' ? DOCTOR_CODES : STAFF_CODES).map(([code, meaning]) => <li key={code} className="flex items-baseline gap-3 text-sm"><span className="w-20 shrink-0 font-mono text-xs font-bold text-[#0b587b]">{code}</span><span className="text-slate-600">{meaning}</span></li>)}</ul>
        </div>
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Other days</p>
          <ul className="mt-2 space-y-1.5">{OTHER_CODES.map(([code, meaning]) => <li key={code} className="flex items-baseline gap-3 text-sm"><span className="w-20 shrink-0 font-mono text-xs font-bold text-[#0b587b]">{code}</span><span className="text-slate-600">{meaning}</span></li>)}</ul>
        </div>
      </div>
      <p className="text-xs text-slate-500">Leave is counted only on the days that work. OFF, REST, OD, RD, NA, PH, RESIGN and leave already taken are not working days; a date with no roster uses the person's usual working weekdays. In an uploaded CSV, the SK spellings AM, AM 9 and AM 5 for clinic assistants are saved as AM-9, AM-12 and AM-5.</p>
      <details><summary className="cursor-pointer text-xs font-semibold text-slate-500">Old codes (October and earlier, from Infotech)</summary>
        <ul className="mt-2 space-y-1.5">{OLD_CODES.map(([code, meaning]) => <li key={code} className="flex items-baseline gap-3 text-sm"><span className="w-20 shrink-0 font-mono text-xs font-bold text-slate-500">{code}</span><span className="text-slate-600">{meaning}</span></li>)}</ul>
      </details>
    </section>
    <p className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-slate-500"><span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-emerald-100" />Day shift</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-amber-100" />Night shift (PM)</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-sky-100" />Office hours</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-slate-100" />OFF / REST / not started</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-rose-100" />Leave already taken</span><span className="inline-flex items-center gap-1.5"><i className="h-3 w-3 rounded bg-violet-100" />Public holiday</span></p>
  </div>;
}
