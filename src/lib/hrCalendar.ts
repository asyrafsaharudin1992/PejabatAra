import { addReviewMonths, isProbationAssessment, malaysiaToday, probationAssessmentAllowed, probationEvaluationDates, validReminderDate } from './reviewReminders.js';
export type BuiltInCategory = 'statutory' | 'forecast' | 'payroll' | 'sotm' | 'probation' | 'evaluation' | 'review' | 'contract' | 'appraisal' | 'birthday' | 'other';
// HR can add its own categories (kept in the calendar config); a custom category id starts with 'c-'.
export type CalendarCategory = string;
export type CustomCategory = { id: string; label: string };
export const calendarCategories: Record<BuiltInCategory, string> = { statutory: 'KWSP / Tax / SOCSO', forecast: 'Forecast', payroll: 'Payroll', sotm: 'Staff of the Month', probation: 'Probation / Confirmation', evaluation: 'CA Evaluation', review: 'Performance Review', contract: 'Contract renewal', appraisal: 'Appraisal', birthday: 'Birthday / Gift', other: 'Other' };
export type CalendarPerson = { id: string; name: string; code: string; company: string; designation: string; joinDate: string | null; confirmDate: string | null; resignDate?: string | null; birthday?: string | null };
export type CalendarRule = { id: string; title: string; category: CalendarCategory; employeeId: string; company: string; anchor: 'date' | 'join' | 'confirmation' | 'birthday'; date: string; offsetMonths: number; offsetDays: number; repeat: 'none' | 'monthly' | 'yearly'; every: number; notes: string; enabled: boolean; monthlyTask?: boolean };
export type CalendarSettings = { statutoryPayments: boolean; shareForecast: boolean; payroll: boolean; probationWeeks: boolean; probationMonths: boolean; caEvaluation: boolean; appraisal: boolean; birthdays: boolean; sotm?: boolean; sotmDay?: number; payrollDay: number; forecastDay: number; statutoryDay: number; probationDays: number; confirmMonths: number };
export type ProbationState = 'probation' | 'not-probation';
export type CalendarConfig = { settings: CalendarSettings; rules: CalendarRule[]; probation: Record<string, ProbationState>; categories?: CustomCategory[] };
export const allCalendarCategories = (config?: { categories?: CustomCategory[] } | null): Record<string, string> => ({ ...calendarCategories, ...Object.fromEntries((config?.categories || []).map((item) => [item.id, item.label])) });
export function validateCategoryLabel(input: unknown, existing: string[]): string {
  const label = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
  if (!label || label.length > 40) throw new Error('Enter a category name with 1–40 characters.');
  if (existing.some((name) => name.toLowerCase() === label.toLowerCase())) throw new Error('That category already exists.');
  return label;
}
export type CalendarOccurrence = { state: 'done' | 'skipped'; at: string; by: string };
export type CalendarEvent = { id: string; title: string; category: CalendarCategory; date: string; start: string; completedOn?: string; employeeId: string; person: string; company: string; notes: string; source: 'automatic' | 'manual' | 'review'; monthly?: boolean; ruleId?: string; reviewId?: string; reviewDone?: boolean; state: 'open' | 'done' | 'skipped' | 'assigned' };
export type CalendarReview = { id: string; employeeId: string; label: string; due: string; status: string };
export const defaultCalendarConfig = (): CalendarConfig => ({ settings: { statutoryPayments: true, shareForecast: true, payroll: true, probationWeeks: true, probationMonths: true, caEvaluation: true, appraisal: true, birthdays: true, sotm: true, sotmDay: 5, payrollDay: 15, forecastDay: 7, statutoryDay: 15, probationDays: 14, confirmMonths: 3 }, rules: [], probation: {} });
export const shiftCalendarDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
// Monthly tasks sit in their own list until ticked done, and show on the calendar on their due date (on the completion date once done): the built-in ones (forecast, payroll, statutory, Staff of the Month) and any reminder HR marks as a monthly task.
export const isMonthlyHrTask = (event: CalendarEvent) => /^(share-forecast|payroll|statutory|sotm):/.test(event.id) || event.monthly === true;
export const occurrenceCompletedOn = (occurrence?: CalendarOccurrence | null) => occurrence?.state === 'done' && Number.isFinite(Date.parse(occurrence.at)) ? new Date(occurrence.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }) : undefined;
export function calendarEventOnDate(event: CalendarEvent, date: string): boolean {
  if (isMonthlyHrTask(event)) {
    if (event.state !== 'done') return event.date === date;
    const completed = event.completedOn?.slice(0, 7) === event.date.slice(0, 7) ? event.completedOn : event.date;
    return completed === date;
  }
  return event.start <= date && event.date >= date;
}
export const calendarMonth = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && Number(value.slice(0, 4)) >= 1900 && Number(value.slice(0, 4)) <= 2200;
export const calendarMonthEnd = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
export const isCalendarCa = (person: CalendarPerson) => /^(CLINIC ASSISTANT(?:\s*\([^)]*\))?|PEMBANTU KLINIK)$/i.test(person.designation.trim());
const integer = (value: unknown, min: number, max: number, label: string) => { if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new Error(`${label}: enter a whole number from ${min} to ${max}.`); return value; };
export function validateCalendarRule(input: unknown, customIds: string[] = []): CalendarRule {
  const rule = input as CalendarRule;
  if (!rule || typeof rule !== 'object' || !/^[a-zA-Z0-9-]{1,80}$/.test(rule.id || '')) throw new Error('Enter a valid reminder ID.');
  if (typeof rule.title !== 'string' || !rule.title.trim() || rule.title.trim().length > 160) throw new Error('Enter a title with 1–160 characters.');
  if (!Object.hasOwn(calendarCategories, rule.category) && !customIds.includes(rule.category)) throw new Error('Choose a reminder category.');
  if (!['date', 'join', 'confirmation', 'birthday'].includes(rule.anchor) || !['none', 'monthly', 'yearly'].includes(rule.repeat)) throw new Error('Choose a reminder date and repeat schedule.');
  if (rule.anchor === 'birthday' && rule.repeat !== 'yearly') throw new Error('Birthday-based reminders must repeat yearly.');
  if (rule.anchor === 'date' && !validReminderDate(rule.date)) throw new Error('Enter a valid date.');
  if (typeof rule.employeeId !== 'string' || rule.employeeId && !/^[a-zA-Z0-9-]{1,80}$/.test(rule.employeeId) || rule.anchor !== 'date' && !rule.employeeId) throw new Error('Select a staff member for a staff-based date.');
  if (!['', 'KJ', 'SK'].includes(rule.company) || typeof rule.enabled !== 'boolean' || typeof rule.notes !== 'string' || rule.notes.length > 2000) throw new Error('Check the clinic, notes and enabled setting.');
  return { id: rule.id, title: rule.title.trim(), category: rule.category, employeeId: rule.employeeId, company: rule.company, anchor: rule.anchor, date: rule.anchor === 'date' ? rule.date : '', offsetMonths: integer(rule.offsetMonths, 0, 120, 'Months after base date'), offsetDays: integer(rule.offsetDays, -365, 365, 'Days from base date'), repeat: rule.repeat, every: integer(rule.every, 1, 24, 'Repeat interval'), notes: rule.notes.trim(), enabled: rule.enabled, ...(rule.monthlyTask === true && rule.repeat === 'monthly' ? { monthlyTask: true } : {}) };
}
const dd = (n: number) => String(n).padStart(2, '0'), ord = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;
export function validateCalendarSettings(input: unknown): CalendarSettings {
  const value = input as CalendarSettings;
  if (!value || ['statutoryPayments', 'shareForecast', 'payroll', 'probationWeeks', 'probationMonths', 'caEvaluation', 'appraisal', 'birthdays'].some((key) => typeof value[key] !== 'boolean')) throw new Error('Check the automatic reminder settings.');
  const d = defaultCalendarConfig().settings, num = (v: unknown, fallback: number, min: number, max: number, label: string) => { if (v === undefined) return fallback; if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) throw new Error(`${label} must be a whole number from ${min} to ${max}.`); return v; };
  return { statutoryPayments: value.statutoryPayments, shareForecast: value.shareForecast, payroll: value.payroll, probationWeeks: value.probationWeeks, probationMonths: value.probationMonths, caEvaluation: value.caEvaluation, appraisal: value.appraisal, birthdays: value.birthdays, payrollDay: num(value.payrollDay, d.payrollDay, 1, 28, 'Payroll due day'), forecastDay: num(value.forecastDay, d.forecastDay, 1, 28, 'Share Forecast due day'), statutoryDay: num(value.statutoryDay, d.statutoryDay, 1, 28, 'KWSP / Tax / SOCSO due day'), probationDays: num(value.probationDays, d.probationDays, 1, 90, 'Probation check days'), confirmMonths: num(value.confirmMonths, d.confirmMonths, 1, 12, 'Confirmation check months'), sotm: value.sotm !== false, sotmDay: num(value.sotmDay, d.sotmDay ?? 5, 1, 28, 'Staff of the Month due day') };
}
function recurringDates(first: string, month: string, intervalMonths: number): string[] {
  if (!validReminderDate(first)) return [];
  if (!intervalMonths) return first.slice(0, 7) === month ? [first] : [];
  const elapsed = (Number(month.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(month.slice(5)) - Number(first.slice(5, 7));
  if (elapsed < 0 || elapsed % intervalMonths !== 0) return [];
  return [addReviewMonths(first, elapsed)];
}
function ruleDates(rule: CalendarRule, base: string, month: string): string[] {
  const interval = rule.repeat === 'monthly' ? rule.every : rule.repeat === 'yearly' ? rule.every * 12 : 0;
  if (!interval) {
    const due = shiftCalendarDays(addReviewMonths(base, rule.offsetMonths), rule.offsetDays);
    return due.slice(0, 7) === month ? [due] : [];
  }
  const elapsed = (Number(month.slice(0, 4)) - Number(base.slice(0, 4))) * 12 + Number(month.slice(5)) - Number(base.slice(5, 7)) - rule.offsetMonths;
  const centre = Math.floor(elapsed / interval);
  const radius = Math.ceil(Math.abs(rule.offsetDays) / 28 / interval) + 2;
  const dates: string[] = [];
  for (let index = Math.max(0, centre - radius); index <= centre + radius; index++) {
    // Reapply offsets to the original anniversary, avoiding leap-year/month-end drift.
    const due = shiftCalendarDays(addReviewMonths(base, rule.offsetMonths + index * interval), rule.offsetDays);
    if (due.slice(0, 7) === month) dates.push(due);
  }
  return [...new Set(dates)];
}
export function buildHrCalendar(month: string, people: CalendarPerson[], config: CalendarConfig, states: Record<string, CalendarOccurrence> = {}, reviews: CalendarReview[] = [], today = malaysiaToday()): { events: CalendarEvent[]; missingDates: string[] } {
  if (!calendarMonth(month)) throw new Error('Choose a valid calendar month.');
  const events: CalendarEvent[] = [], missingDates: string[] = [];
  const active = new Map(people.map((p) => [p.id, p]));
  const add = (event: Omit<CalendarEvent, 'id' | 'state'>, key: string, occurrenceDate = event.date) => {
    if (event.date.slice(0, 7) !== month) return;
    const id = `${key}:${occurrenceDate}`;
    events.push({ ...event, id, state: event.reviewDone ? 'done' : states[id]?.state || (event.reviewId ? 'assigned' : 'open'), completedOn: occurrenceCompletedOn(states[id]) });
  };
  if (config.settings.payroll) add({ title: 'Payroll', category: 'payroll', start: `${month}-${dd(config.settings.payrollDay)}`, date: `${month}-${dd(config.settings.payrollDay)}`, employeeId: '', person: '', company: '', notes: `Monthly HR task, due on the ${ord(config.settings.payrollDay)}. Listed in the sidebar until completed; the calendar shows a tick only on the completion date.`, source: 'automatic' }, 'payroll', `${month}-23`);
  if (config.settings.shareForecast) {
    // Keep the original monthly occurrence key so existing Done ticks remain saved.
    add({ title: 'Share Forecast', category: 'forecast', start: `${month}-${dd(config.settings.forecastDay)}`, date: `${month}-${dd(config.settings.forecastDay)}`, employeeId: '', person: '', company: '', notes: `Monthly HR task, due on the ${ord(config.settings.forecastDay)}. Review and share the ARA-branded KJ/SK forecast. Listed in the sidebar until completed; the calendar shows a tick only on the completion date.`, source: 'automatic' }, 'share-forecast', `${month}-07`);
  }
  if (config.settings.statutoryPayments) {
    add({ title: 'KWSP / Tax / SOCSO', category: 'statutory', start: `${month}-${dd(config.settings.statutoryDay)}`, date: `${month}-${dd(config.settings.statutoryDay)}`, employeeId: '', person: '', company: '', notes: `Monthly HR task, due on the ${ord(config.settings.statutoryDay)}. Review and complete KWSP, Tax and SOCSO work. Listed in the sidebar until completed; the calendar shows a tick only on the completion date.`, source: 'automatic' }, 'statutory', `${month}-14`);
  }
  if (config.settings.sotm !== false) {
    const day = dd(config.settings.sotmDay ?? 5);
    add({ title: 'Staff of the Month', category: 'sotm', start: `${month}-${day}`, date: `${month}-${day}`, employeeId: '', person: '', company: '', notes: `Monthly HR task, due on the ${ord(config.settings.sotmDay ?? 5)}. Choose the Staff of the Month for each branch, then make the poster and certificate in HR > Miscellaneous > SOTM. Listed in the sidebar until complete.`, source: 'automatic' }, 'sotm', `${month}-${day}`);
  }
  const matchedReviews = new Set<string>();
  for (const person of people) {
    const base = { employeeId: person.id, person: person.name, company: person.company, source: 'automatic' as const };
    if (config.settings.birthdays) {
      if (person.birthday && validReminderDate(person.birthday)) {
        const months = (Number(month.slice(0, 4)) - Number(person.birthday.slice(0, 4))) * 12;
        if (months >= 0) {
          const due = addReviewMonths(person.birthday, months);
          add({ ...base, title: 'Staff birthday · plan gift', start: due, date: due, category: 'birthday', notes: 'Birthday reminder from Staff Profile. Add a separate birthday-based reminder with negative days if the gift should be purchased earlier.' }, `birthday:${person.id}`);
        }
      } else missingDates.push(`${person.name}: birthday is missing in Staff Profile.`);
    }
    if (config.settings.appraisal) {
      if (person.confirmDate && validReminderDate(person.confirmDate)) {
        for (const due of recurringDates(person.confirmDate, month, 12).filter((date) => person.confirmDate! <= today && date > person.confirmDate!)) {
          const match = reviews.filter((r) => r.employeeId === person.id && r.due === due && /annual|appraisal|yearly|tahunan/i.test(r.label)).sort((a, b) => Number(b.status === 'submitted') - Number(a.status === 'submitted'))[0];
          if (match) matchedReviews.add(match.id);
          add({ ...base, title: 'Annual appraisal', start: due, date: due, category: 'appraisal', notes: `Yearly anniversary of confirmation (${person.confirmDate}). The confirmation date remains the anchor even after later appraisals.`, reviewId: match?.id, reviewDone: match?.status === 'submitted' }, `appraisal:${person.id}`);
        }
      } else missingDates.push(`${person.name}: confirmation date is missing for annual appraisal.`);
    }
    const confirmed = Boolean(person.confirmDate && validReminderDate(person.confirmDate) && person.confirmDate <= today);
    const probation = config.probation?.[person.id] === 'probation' && !confirmed;
    if (!confirmed && !config.probation?.[person.id]) missingDates.push(`${person.name}: probation status needs HR verification; not treated as on probation automatically.`);
    if (!probation) continue;
    if (!person.joinDate || !validReminderDate(person.joinDate)) {
      if (config.settings.probationWeeks || config.settings.probationMonths || config.settings.caEvaluation && isCalendarCa(person)) missingDates.push(`${person.name}: joining date is missing for automatic milestones.`);
      continue;
    }
    const first = shiftCalendarDays(person.joinDate, config.settings.probationDays), third = addReviewMonths(person.joinDate, config.settings.confirmMonths);
    if (config.settings.probationWeeks && !isCalendarCa(person) && (!person.confirmDate || person.confirmDate > first)) add({ ...base, title: `${config.settings.probationDays}-day probation check`, start: first, date: first, category: 'probation', notes: `${config.settings.probationDays} days after joining (${person.joinDate}). HR to check progress and arrange the assessment.` }, `probation-14:${person.id}`);
    if (config.settings.probationMonths && !isCalendarCa(person) && (!person.confirmDate || person.confirmDate > third)) add({ ...base, title: `${config.settings.confirmMonths}-month confirmation check`, start: third, date: third, category: 'probation', notes: `${config.settings.confirmMonths} calendar month(s) after joining (${person.joinDate}). Check confirmation requirements; this reminder does not confirm employment.` }, `probation-3:${person.id}`);
    if (config.settings.caEvaluation && isCalendarCa(person)) for (const due of probationEvaluationDates(person.joinDate).filter((date) => date.slice(0, 7) === month && probationAssessmentAllowed(person, config.probation?.[person.id], date, today))) {
      const match = reviews.filter((r) => r.employeeId === person.id && r.due === due && /evaluation|assessment|performance|month|week|minggu|penilaian/i.test(r.label) && !/appraisal/i.test(r.label)).sort((a, b) => Number(b.status === 'submitted') - Number(a.status === 'submitted'))[0];
      if (match) matchedReviews.add(match.id);
      add({ ...base, title: due === first ? 'First CA evaluation · 2 weeks' : 'Monthly CA evaluation', start: due, date: due, category: 'evaluation', notes: `First evaluation: ${first} (joining date + 14 days), then monthly during probation, only up to ${third} (3 months from joining). Stops earlier when probation ends or on confirmation. A matching submitted review completes this assessment reminder.`, reviewId: match?.id, reviewDone: match?.status === 'submitted' }, `ca-evaluation:${person.id}`);
    }
  }
  for (const rule of config.rules.filter((r) => r.enabled)) {
    const person = rule.employeeId ? active.get(rule.employeeId) : undefined;
    if (rule.employeeId && !person) continue;
    const base = rule.anchor === 'date' ? rule.date : rule.anchor === 'join' ? person?.joinDate : rule.anchor === 'birthday' ? person?.birthday : person?.confirmDate;
    if (!base || !validReminderDate(base)) { missingDates.push(`${rule.title}${person ? ` · ${person.name}` : ''}: ${rule.anchor} date is missing.`); continue; }
    for (const date of ruleDates(rule, base, month)) {
      if (person && isCalendarCa(person) && ['evaluation', 'probation'].includes(rule.category) && !probationAssessmentAllowed(person, config.probation?.[person.id], date, today)) continue;
      add({ title: rule.title, category: rule.category, start: date, date, employeeId: person?.id || '', person: person?.name || '', company: person?.company || rule.company, notes: rule.notes, source: 'manual', ruleId: rule.id, ...(rule.monthlyTask === true ? { monthly: true } : {}) }, `manual:${rule.id}`);
    }
  }
  for (const review of reviews) {
    const person = active.get(review.employeeId);
    if (!person || matchedReviews.has(review.id)) continue;
    if (review.status !== 'submitted' && isCalendarCa(person) && isProbationAssessment(review.label) && !probationAssessmentAllowed(person, config.probation?.[person.id], review.due, today)) continue;
    add({ title: review.label || 'Performance review', category: 'review', start: review.due, date: review.due, employeeId: person.id, person: person.name, company: person.company, notes: 'Due date from an existing performance review. Open Performance Reviews to manage the assessment.', source: 'review', reviewId: review.id, reviewDone: review.status === 'submitted' }, `review:${review.id}`);
  }
  return { events: events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.person.localeCompare(b.person)), missingDates };
}
export const calendarEventOverdue = (event: CalendarEvent, today = malaysiaToday()) => !['done', 'skipped'].includes(event.state) && event.date < today;
