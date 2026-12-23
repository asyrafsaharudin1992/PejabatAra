import { annualLeaveCounted, joinYearEarned, resignationEarned } from '../src/lib/annualLeaveProration.js';
import { saveVote, voteForHr } from './_sotm-vote.js';
import { validateTaxProfile, taxPayrollPatch } from '../src/lib/hrTaxDetails.js';
import { randomBytes, scryptSync } from 'node:crypto';
import { ceoCharts, headcount } from './_ceo-charts.js';
import { branchId, effectiveOfficeAccess, officeAccess, errorReply, VIEW_ONLY_MESSAGE } from './_office-db.js';
import { CARE_COLUMNS, withPeople } from './_care.js';
import { LEAVE_TYPES, extraIncentiveCodes, incentiveRateChanges, isoDate, leaveDays, rosterFor, yearAllowance } from './_assessment.js';
import { assertPayrollOpen, attendanceHrAction, ensurePublicHolidayOt } from './_attendance.js';
import { loadReviewReminders } from './_review.js';
import { codesOf, INCENTIVE_CODES, INCENTIVE_GROUPS, rateOn } from '../src/lib/incentiveCodes.js';
import { hrCalendarAction } from './_hr-calendar.js';
import { newCode } from '../src/lib/shiftCodes.js';
import { AL_PLAN_NOTE, OPEN_LEAVE_STATUSES, ROSTER_LEAVE_CODES, leaveApplied, uploadNote, overlayLeave, type LeaveApplication, type RosterDay } from '../src/lib/rosterLeave.js';
import { payslipLeave, unpaidByDate } from './_leave-summary.js';
import { cp22aIncome, ADJUSTMENT_TYPES, calculatePayslip, leavePayment, hourlyRate, NO_INPUTS, payPeriod, proratedSalary, type PayInputs, type WorkDay, joinedForPay, taxableGross, leftInPeriod, isFinalPay, payslipHeld, leaverClaimMonths, incentiveStillDue } from '../src/lib/payrollRun.js';
import { epcbFile, epfFormA, socsoFile } from '../src/lib/payrollFiles.js';
import { fluFormHr, fluFormOpen } from './_staff-forms.js';
import { pdfFormHrAction } from './_pdf-forms.js';
import { PAYSLIP_STAFF, cleanAdjustments, finalPayslipSheet, payslipSheet, recalculatedSheet } from './_payslip-sheet.js';
import { infotechSlip } from './_payslip-infotech.js';
import { payslipEmailAction } from './_payslip-email.js';
import { hiddenPayslips } from './_payslip-hidden.js';
import { changeLines, joinLine, type CareerLine } from '../src/lib/careerAuto.js';
import { locumInterviewDelete, locumInterviewList, locumInterviewSave } from './_locum-interview.js';
import { cleanValue, patchFrom, REQUEST_SELECT, same as profileSame } from './_profile-requests.js';
import { addDocument, documentLink, listDocuments, ownedDocument, removeDocument } from './_documents.js';
import { infotechFormLink, infotechForms, saveInfotechForm } from './_tax-infotech.js';
import { checkPhoto, checkSource, isStaffId, orgChart, photoLinks, removePhoto, saveOrgText, savePhoto, saveSource, sourceLink } from './_photos.js';
import { ATTACHMENT_REQUIRED_FOR, MAX_FILES, attachLeaveFiles, attachmentsFor, leaveFileLink, removeLeaveFiles, storeLeaveFile } from './_leave-files.js';
// A locked slip that was worked out again (November 2026, payslip 2) is read at the second figures by the tax, statutory and year-to-date work; the figures
// that were paid stay on the slip for payslip 1 and the bank file.
const slipFigures = (result: any) => result?.recalculated ? { ...result, ...result.recalculated, recalculated: undefined } : result;

// Office HR. Served from /api/status?resource=hr because the Vercel Hobby plan
// allows only 12 functions. Accounts with HR office access (and System Admin) only.
// Staff profiles hold personal and pay details, so the list sends only what the
// directory shows; the full profile is read one person at a time, and every change
// is written to hr_audit.
// The payroll settings kept per person (see 202611020003_payroll_settings.sql).
const PAYROLL_KEYS = ['epfRate', 'socsoCategory', 'socsoEmployed', 'eis', 'hrdf', 'skbbk', 'taxResident', 'taxType', 'pcbApplied', 'payGroup', 'otType', 'probationMonths', 'flexi', 'restDay', 'defaultShift', 'epfName', 'lhdnEmployeeCode'];
// What a new Malaysian staff member starts with (what nearly every staff member has): KWSP 11%, PERKESO, EIS, SKBBK and HRDF on, PCB, tax resident. Without these the pay
// is worked out with the defaults (HRDF and SKBBK off), so a new staff member was missing HRDF. A foreign worker starts with none: HR sets theirs. These can be changed in the payroll settings.
const STANDARD_PAYROLL = { epfRate: 11, socsoEmployed: true, socsoCategory: 'Employment Injury Scheme and Invalidity Scheme', eis: true, skbbk: true, hrdf: true, taxResident: true, taxType: 'Normal Remuneration', pcbApplied: true, payGroup: 'OPERATION PAYROLL 20-19HB', otType: 'NORMAL RATE (1.5, 2.0)', flexi: false, restDay: 'None' };
const text = (value: unknown, max = 200) => String(value ?? '').trim().slice(0, max);
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const isDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
// Compares values as the database holds them: the order of an object's keys does not count (the database may reorder them).
const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item as object).sort(([a], [b]) => a.localeCompare(b))) : item);
const pick = (value: unknown, allowed: string[], fallback: string) => allowed.includes(String(value)) ? String(value) : fallback;

const SUMMARY = 'id,company,employee_code,full_name,branch,department,designation,employment_type,status,resign_date,join_date,assessment_staff_id';

const decode = (row: any) => ({
  id: row.id, company: row.company, employeeCode: row.employee_code, fullName: row.full_name, assessmentStaffId: row.assessment_staff_id,
  icNo: row.ic_no, passportNo: row.passport_no, nationality: row.nationality, gender: row.gender, dateOfBirth: row.date_of_birth, religion: row.religion,
  maritalStatus: row.marital_status, spouseWorking: row.spouse_working, children: row.children || [], phone: row.phone, email: row.email, address: row.address,
  emergencyName: row.emergency_name, emergencyRelation: row.emergency_relation, emergencyPhone: row.emergency_phone,
  race: row.race || '', foreignIdNo: row.foreign_id_no || '', addressLine1: row.address_line1 || '', addressLine2: row.address_line2 || '', postcode: row.postcode || '', city: row.city || '', state: row.state || '',
  spouseName: row.spouse_name || '', spouseIc: row.spouse_ic || '', spouseEmployer: row.spouse_employer || '', spousePhone: row.spouse_phone || '', education: row.education || [],
  branch: row.branch, department: row.department, designation: row.designation, employmentType: row.employment_type,
  joinDate: row.join_date, confirmDate: row.confirm_date, retirementDate: row.payroll_settings?.retirementDate || null, taxDetails: row.payroll_settings?.taxDetails || null, resignDate: row.resign_date, status: row.status, leaveGroup: row.leave_group,
  payroll: row.payroll_settings || {}, basicSalary: Number(row.basic_salary), fixedAllowances: row.fixed_allowances || [], bankName: row.bank_name, bankAccount: row.bank_account,
  workDays: Array.isArray(row.work_days) && row.work_days.length ? row.work_days : /\b(DR|DOCTOR)\b/i.test(row.designation || '') ? [] : [1, 2, 3, 4, 5, 6], holidayGroup: row.holiday_group || '', leaveCalendarCompanies: row.leave_calendar_companies || [], leaveApproverId: row.leave_approver_id || null, leaveBackupApproverId: row.leave_backup_approver_id || null, finalApproverId: row.final_approver_id || null, epfNo: row.epf_no, socsoNo: row.socso_no, taxNo: row.tax_no, remarks: row.remarks, updatedAt: row.updated_at,
});

// Turns a profile sent by the page into a database row, checking each field.
function encode(body: any) {
  const fullName = text(body.fullName, 160);
  const employeeCode = text(body.employeeCode, 30).toUpperCase();
  if (!fullName) throw fail(400, 'Enter the full name.');
  if (!employeeCode) throw fail(400, 'Enter the employee code (as in Infotech, e.g. ARASK0001).');
  const salary = Number(body.basicSalary || 0);
  if (!Number.isFinite(salary) || salary < 0) throw fail(400, 'Basic salary must be a positive amount.');
  const children = (Array.isArray(body.children) ? body.children : []).slice(0, 20).map((child: any) => ({ name: text(child?.name, 120), dateOfBirth: isDate(child?.dateOfBirth) ? child.dateOfBirth : null, studying: Boolean(child?.studying), disabled: Boolean(child?.disabled) })).filter((child: any) => child.name);
  const fixedAllowances = (Array.isArray(body.fixedAllowances) ? body.fixedAllowances : []).slice(0, 20).map((item: any) => ({ name: text(item?.name, 80), amount: Math.round(Number(item?.amount || 0) * 100) / 100 })).filter((item: any) => item.name && Number.isFinite(item.amount));
  const education = (Array.isArray(body.education) ? body.education : []).slice(0, 12).map((item: any) => ({ level: text(item?.level, 60), institution: text(item?.institution, 120), course: text(item?.course, 120), year: text(item?.year, 4) })).filter((item: any) => item.level || item.institution || item.course);
  const address = { address_line1: text(body.addressLine1, 160), address_line2: text(body.addressLine2, 160), postcode: text(body.postcode, 10), city: text(body.city, 60), state: text(body.state, 60) };
  return {
    company: pick(body.company, ['KJ', 'SK'], ''), employee_code: employeeCode, full_name: fullName,
    assessment_staff_id: text(body.assessmentStaffId, 60) || null,
    ic_no: text(body.icNo, 20), passport_no: text(body.passportNo, 30), nationality: text(body.nationality, 40) || 'Malaysian',
    gender: pick(body.gender, ['', 'Male', 'Female'], ''), date_of_birth: isDate(body.dateOfBirth) ? body.dateOfBirth : null, religion: text(body.religion, 40),
    marital_status: pick(body.maritalStatus, ['', 'Single', 'Married', 'Divorced', 'Widowed'], ''), spouse_working: typeof body.spouseWorking === 'boolean' ? body.spouseWorking : null,
    children, phone: text(body.phone, 30), email: text(body.email, 120),
    // The one-line address is kept in step with the parts, for anything that still reads it.
    ...address, address: [address.address_line1, address.address_line2, [address.postcode, address.city].filter(Boolean).join(' '), address.state].map((part) => part.replace(/[,\s]+$/, '')).filter(Boolean).join(', '),
    race: text(body.race, 40), foreign_id_no: text(body.foreignIdNo, 30),
    spouse_name: text(body.spouseName, 120), spouse_ic: text(body.spouseIc, 20), spouse_employer: text(body.spouseEmployer, 120), spouse_phone: text(body.spousePhone, 30), education,
    emergency_name: text(body.emergencyName, 120), emergency_relation: text(body.emergencyRelation, 40), emergency_phone: text(body.emergencyPhone, 30),
    branch: text(body.branch, 60), department: text(body.department, 60), designation: text(body.designation, 80),
    employment_type: pick(body.employmentType, ['Permanent', 'Contract', 'Part-time', 'Locum', 'Intern'], 'Permanent'),
    join_date: isDate(body.joinDate) ? body.joinDate : null, confirm_date: isDate(body.confirmDate) ? body.confirmDate : null, resign_date: isDate(body.resignDate) ? body.resignDate : null,
    status: pick(body.status, ['Active', 'Inactive'], 'Active'), leave_group: text(body.leaveGroup, 30),
    basic_salary: Math.round(salary * 100) / 100, fixed_allowances: fixedAllowances, bank_name: text(body.bankName, 60), bank_account: text(body.bankAccount, 40),
    epf_no: text(body.epfNo, 30), socso_no: text(body.socsoNo, 30), tax_no: text(body.taxNo, 30), remarks: text(body.remarks, 2000),
  };
}

// Last 4 IC digits: only a salted scrypt hash is stored, never the digits (the same as the sign-in in _assessment.ts).
function hashIc4(digits: string) { const salt = randomBytes(16).toString('hex'); return `${salt}:${scryptSync(digits, salt, 32).toString('hex')}`; }

// Staff of the Month: the amount paid (code C, memo HSO/MEMO/SM/2026/0012). Who won comes from the SOTM posters HR saved (Miscellaneous > SOTM): each poster is kept
// as hr-misc/sotm/<month>__<name>__<branch>.jpg and saving it writes the person to the audit log, which links the poster to the staff member.
// The amount is the code C rate HR set in Incentive > Rates for that month (RM100 before 1 Nov 2026, RM150 from then).
const sotmAmount = async (db: any, month: string) => rateOn('C', `${month}-01`, await incentiveRateChanges(db), 'staff');
// Winners HR ticked by hand in Incentive > SOTM (for a person who has no poster), kept by month in portal_state.
async function readSotmManual(db: any, month: string): Promise<{ KJ: string[]; SK: string[] }> {
  try {
    const branch = await branchId(db, 'AraOffice HR Private', false);
    if (!branch) return { KJ: [], SK: [] };
    const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'sotm_winners').maybeSingle();
    const found = data?.payload?.months?.[month];
    return { KJ: Array.isArray(found?.KJ) ? found.KJ : [], SK: Array.isArray(found?.SK) ? found.SK : [] };
  } catch { return { KJ: [], SK: [] }; }
}
async function sotmWinnersFromPosters(db: any, month: string): Promise<{ ids: Set<string>; unmatched: string[] }> {
  const ids = new Set<string>(), unmatched: string[] = [];
  try {
    const { data: files } = await db.storage.from('hr-misc').list('sotm', { limit: 200, search: `${month}__` });
    const names = (files || []).map((file: any) => String(file.name)).filter((name: string) => name.startsWith(`${month}__`) && name.endsWith('.jpg')).map((name: string) => name.slice(9, -4).split('__')[0]);
    if (!names.length) return { ids, unmatched };
    const { data: audit } = await db.from('hr_audit').select('employee_id,changes').eq('action', 'update').not('changes->>sotm_saved', 'is', null).order('changed_at', { ascending: false }).limit(1000);
    for (const name of names) {
      const hit = (audit || []).find((row: any) => String(Array.isArray(row.changes?.sotm_saved) ? row.changes.sotm_saved[1] : '') === `${month} ${name}`);
      if (hit?.employee_id) ids.add(hit.employee_id); else unmatched.push(name);
    }
  } catch { /* no SOTM poster for the month */ }
  return { ids, unmatched };
}

// Company leave policy (annual leave by category and years of service; sick leave 14/18/22; hospital leave 60).
const LEAVE_GROUPS = ['AL', 'ML', 'HOSP', 'MARRG', 'HAJUMR', 'UL'];
// The figures HR can edit (Leave > Company policy). They are kept in portal_state and read at most once a minute; the defaults are the company policy.
type LeavePolicy = { al: Record<string, number[]>; ml: number[]; hosp: number; marriage: number; haji: number; unpaid: number };
const DEFAULT_LEAVE_POLICY: LeavePolicy = { al: { admin: [15, 20, 25], clinical: [8, 12, 16], parttime: [6, 8, 11] }, ml: [14, 18, 22], hosp: 60, marriage: 1, haji: 14, unpaid: 30 };
let LEAVE_POLICY: LeavePolicy = DEFAULT_LEAVE_POLICY, leavePolicyAt = 0;
const POLICY_KEY = 'leave_company_policy', POLICY_BRANCH = 'AraOffice HR Private';
function cleanLeavePolicy(input: any): LeavePolicy {
  const whole = (value: unknown, max: number, label: string) => { const n = Number(value); if (!Number.isInteger(n) || n < 0 || n > max) throw fail(400, `${label} must be a whole number from 0 to ${max}.`); return n; };
  const tiers = (list: unknown, label: string) => { if (!Array.isArray(list) || list.length !== 3) throw fail(400, `${label} needs three figures.`); return list.map((value) => whole(value, 90, label)); };
  const al: Record<string, number[]> = {};
  for (const track of ['admin', 'clinical', 'parttime']) al[track] = tiers(input?.al?.[track], `Annual leave (${track})`);
  return { al, ml: tiers(input?.ml, 'Sick leave'), hosp: whole(input?.hosp, 365, 'Hospital leave'), marriage: whole(input?.marriage, 365, 'Marriage leave'), haji: whole(input?.haji, 365, 'Haji/Umrah leave'), unpaid: whole(input?.unpaid, 365, 'Unpaid leave') };
}
async function loadLeavePolicy(db: any, force = false): Promise<{ policy: LeavePolicy; history: { at: string; by: string; note: string }[] }> {
  let history: { at: string; by: string; note: string }[] = [];
  if (force || Date.now() - leavePolicyAt > 60000) {
    try {
      const branch = await branchId(db, POLICY_BRANCH, false);
      const { data } = branch ? await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', POLICY_KEY).maybeSingle() : { data: null };
      LEAVE_POLICY = data?.payload?.policy ? cleanLeavePolicy(data.payload.policy) : DEFAULT_LEAVE_POLICY;
      history = Array.isArray(data?.payload?.history) ? data.payload.history : [];
    } catch { LEAVE_POLICY = LEAVE_POLICY || DEFAULT_LEAVE_POLICY; }
    leavePolicyAt = Date.now();
  }
  return { policy: LEAVE_POLICY, history };
}
// Under 2 years, 2 up to 5 years, 5 years and more.
const tierOf = (years: number) => years >= 5 ? 2 : years >= 2 ? 1 : 0;
// The year's entitlement worked out the way Infotech does it (it matches every staff member who started before 2026): annual leave is the
// average over the 12 months of the figure for the person's tier at each month end, rounded, so someone who passes 2 years part-way through
// the year gets a share of both figures; sick leave uses the tier on 31 December.
function policyFor(track: string, joinDate: string, year = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4))) {
  const part = track === 'parttime', table = LEAVE_POLICY.al[track] || LEAVE_POLICY.al.clinical;
  const yearsAt = (date: string) => (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${joinDate}T00:00:00Z`)) / (365.25 * 86400000);
  let sum = 0; for (let month = 0; month < 12; month++) sum += table[tierOf(yearsAt(new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10)))];
  return { al: Math.round(sum / 12), ml: part ? null : LEAVE_POLICY.ml[tierOf(yearsAt(`${year}-12-31`))], hosp: part ? null : LEAVE_POLICY.hosp };
}
// In the year someone joins, annual leave is shared by month, as Infotech does (the setting "Annual Leave Prorate based on leave calculation Date Joined"):
// the entitlement x (completed months from the join date to 31 December) / 12, rounded; with a last working day the same rule ends on that day
// (resignationEarned). People can take leave up to this for the year. Staff who joined in an earlier year have the whole entitlement, so this returns null.
function firstYearEarn(eligible: number, joinDate: string) {
  const thisYear = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4);
  return joinYearEarned(eligible, Number(thisYear), joinDate);
}
// Sets a balance row. Annual leave: total = brought forward + credit + (earned so far, or the full entitlement once nothing more is
// being earned) - forfeited. Other groups keep a total of 0 as in Infotech. Balance = total - taken (+ advance). Every change is written
// to the person's HR history.
// Gantian Cuti Rehat (GCR), as in the HR memo on paid annual leave: credit leave is used first and burns on 31 December if
// unused (never paid, never carried); leave then comes off the yearly eligible days, then the brought forward. Staff who used
// at least the set share of their eligible days may be paid for what is left of it, up to the set number of days, if they choose;
// the rest is carried forward up to a limit per leave category. The numbers live in hr_gcr_settings, which HR edits in the system.
type GcrSettings = { minUsedPercent: number; maxDays: number; carry: { admin: number; clinical: number; parttime: number } };
const GCR_DEFAULTS: GcrSettings = { minUsedPercent: 50, maxDays: 4, carry: { admin: 25, clinical: 20, parttime: 20 } };
async function loadGcrSettings(db: any): Promise<GcrSettings> {
  try {
    const { data } = await db.from('hr_gcr_settings').select('min_used_percent,max_days,carry_admin,carry_clinical,carry_parttime').eq('id', 1).maybeSingle();
    if (!data) return GCR_DEFAULTS;
    return { minUsedPercent: Number(data.min_used_percent), maxDays: Number(data.max_days), carry: { admin: Number(data.carry_admin), clinical: Number(data.carry_clinical), parttime: Number(data.carry_parttime) } };
  } catch { return GCR_DEFAULTS; }
}
async function loadGcrChoices(db: any, year: number) {
  try { const { data } = await db.from('hr_gcr_choices').select('employee_id,days_paid').eq('year', year).limit(4000); return new Map<string, number>((data || []).map((row: any) => [row.employee_id, Number(row.days_paid)])); } catch { return new Map<string, number>(); }
}
// Carry-forward days HR set by hand (management approval), with the reason. Missing means the calculated figure is used.
async function loadCarryOverrides(db: any, year: number) {
  try { const { data } = await db.from('hr_gcr_choices').select('employee_id,carry_override,note').eq('year', year).not('carry_override', 'is', null).limit(4000); return new Map<string, { days: number; note: string }>((data || []).map((row: any) => [row.employee_id, { days: Number(row.carry_override), note: row.note || '' }])); } catch { return new Map<string, { days: number; note: string }>(); }
}
function gcrFor(b: any, track: string, settings: GcrSettings, chosen = 0) {
  const r = (v: number) => Math.round(v * 100) / 100;
  const eligible = Number(b?.eligible || 0), bf = Number(b?.brought_forward || 0), credit = Number(b?.credit || 0), taken = Number(b?.taken || 0);
  const creditUsed = Math.min(credit, taken);
  let rest = taken - creditUsed;
  const eligibleUsed = Math.min(eligible, Math.max(0, rest)); rest -= eligibleUsed;
  const bfUsed = Math.min(Math.max(0, bf), Math.max(0, rest)); rest -= bfUsed;
  const overdrawn = Math.max(0, rest);
  const eligibleUnused = Math.max(0, eligible - eligibleUsed);
  const percentUsed = eligible > 0 ? (eligibleUsed / eligible) * 100 : 0;
  const qualifies = eligible > 0 && percentUsed >= settings.minUsedPercent;
  const maxPay = qualifies ? Math.min(settings.maxDays, eligibleUnused) : 0;
  const paid = Math.min(Math.max(0, chosen), maxPay);
  const limit = (settings.carry as Record<string, number>)[track] ?? settings.carry.clinical;
  const afterPay = eligibleUnused - paid;
  const carry = Math.min(limit, afterPay);
  return { eligible: r(eligible), credit: r(credit), taken: r(taken), creditUsed: r(creditUsed), burn: r(credit - creditUsed), bfExpired: r(bf - bfUsed), eligibleUsed: r(eligibleUsed), eligibleUnused: r(eligibleUnused), percentUsed: r(percentUsed), qualifies, maxPay: r(maxPay), paid: r(paid), carry: r(carry), overLimit: r(afterPay - carry), limit, overdrawn: r(overdrawn) };
}

async function saveLeaveBalance(db: any, userId: string, now: string, employeeId: string, group: string, year: number, next: { eligible: number; brought_forward: number; credit: number; earn: number; forfeit: number }) {
  const { data: before } = await db.from('hr_leave_balances').select('*').eq('employee_id', employeeId).eq('leave_group', group).eq('year', year).maybeSingle();
  const taken = Number(before?.taken ?? 0), advance = Number(before?.advance ?? 0);
  const earned = group === 'AL' && next.earn <= 0
    ? annualLeaveCounted(next.earn, next.eligible, year, (await db.from('hr_employees').select('join_date').eq('id', employeeId).maybeSingle()).data?.join_date)
    : next.earn > 0 ? next.earn : next.eligible;
  const total = group === 'AL' ? next.brought_forward + next.credit + earned - next.forfeit : 0;
  const balance = Math.round(((group === 'AL' ? total : next.eligible + next.brought_forward + next.credit - next.forfeit) - taken + advance) * 100) / 100;
  const { data: saved, error } = await db.from('hr_leave_balances').upsert({ employee_id: employeeId, leave_group: group, year, ...next, total, taken, balance, advance, as_of: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }), source: 'hr', updated_at: now }, { onConflict: 'employee_id,leave_group,year' }).select('total,balance').single();
  if (error) throw error;
  const changes: Record<string, unknown> = {};
  for (const key of ['eligible', 'brought_forward', 'credit', 'earn', 'forfeit'] as const) { const was = Number(before?.[key] ?? 0); if (!before || was !== next[key]) changes[`leave_${group}_${key}`] = [before ? was : null, next[key]]; }
  if (Object.keys(changes).length) await db.from('hr_audit').insert({ employee_id: employeeId, action: 'update', changes, changed_by: userId });
  return { total: Number(saved.total), balance: Number(saved.balance) };
}

// The leave category guessed for a staff member when HR has not set one: doctors and residents follow the Doctor / clinic assistant
// tiers whatever their department, administrative jobs follow the Administrative tiers, part-time follows the part-time tiers.
function guessLeaveTrack(person: { department?: string | null; designation?: string | null; employment_type?: string | null }) {
  const designation = String(person.designation || '').toUpperCase(), department = String(person.department || '').toUpperCase();
  if (/PART/i.test(String(person.employment_type || ''))) return 'parttime';
  if (/\bDR\b|DOCTOR|RESIDENT/.test(designation)) return 'clinical';
  if (/ADMIN|OFFICER|EXECUTIVE|MANAGER/.test(designation) || /^(OFFICE|ADMIN)/.test(department)) return 'admin';
  return 'clinical';
}

// Gives one staff member their leave category and the policy balances (AL, ML, hospital and the fixed ones), as the Company policy
// page does. Used there, and automatically when HR adds a new staff member. Returns how many balances were created or changed.
async function applyLeavePolicy(db: any, userId: string, now: string, employeeId: string, track: string, join: string) {
  const item = { id: employeeId, track };
  let changed = 0;
  const policy = policyFor(item.track, join);
  await db.from('hr_employees').update({ leave_policy: item.track, updated_at: now, updated_by: userId }).eq('id', item.id);
  const served = (Date.now() - Date.parse(`${join}T00:00:00Z`)) / (365.25 * 86400000);
  const thisYear = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
  const part = item.track === 'parttime';
  // The policy figures, plus the fixed entitlements everyone has in Infotech (marriage 1, Haji/Umrah 14, unpaid 30) when missing.
  const groups: [string, number | null, number][] = [['AL', policy.al, thisYear], ['ML', policy.ml, thisYear], ['HOSP', policy.hosp, 0], ['MARRG', part ? null : LEAVE_POLICY.marriage, 0], ['HAJUMR', part ? null : LEAVE_POLICY.haji, 0], ['UL', part ? null : LEAVE_POLICY.unpaid, 0]];
  for (const [group, value, year] of groups) {
    if (value === null) continue;
    const { data: rows } = await db.from('hr_leave_balances').select('*').eq('employee_id', item.id).eq('leave_group', group).order('year', { ascending: false }).limit(1);
    const row = rows?.[0];
    if (!row) {
      // A new balance. Someone in their first year starts by earning 1 day (as Infotech does for the newest staff) and HR raises it each month.
      await saveLeaveBalance(db, userId, now, item.id, group, year, { eligible: value, brought_forward: 0, credit: 0, earn: group === 'AL' ? (firstYearEarn(value, join) ?? 0) : 0, forfeit: 0 });
      changed++; continue;
    }
    if (!['AL', 'ML', 'HOSP'].includes(group)) continue;
    // In the year someone joins, annual leave is shared by month (see firstYearEarn); an amount already set is never lowered.
    const earn = group === 'AL' ? Math.max(Number(row.earn), firstYearEarn(value, join) ?? 0) : Number(row.earn);
    if (Number(row.eligible) === value && earn === Number(row.earn)) continue;
    await saveLeaveBalance(db, userId, now, item.id, group, row.year, { eligible: value, brought_forward: Number(row.brought_forward), credit: Number(row.credit), earn, forfeit: Number(row.forfeit) });
    changed++;
  }
  return changed;
}

// Builds the leave of any active staff member who has none yet (for example someone added before leave was set up automatically).
// Only people with a join date and no Annual Leave balance at all are touched, so existing balances are never changed.
async function ensureLeaveSetup(db: any, userId: string, now: string) {
  try {
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    const [{ data: people }, { data: have }] = await Promise.all([
      db.from('hr_employees').select('id,join_date,leave_policy,department,designation,employment_type').eq('status', 'Active').not('join_date', 'is', null).lte('join_date', `${today.slice(0, 4)}-12-31`).limit(1000),
      db.from('hr_leave_balances').select('employee_id').eq('leave_group', 'AL').limit(5000),
    ]);
    const covered = new Set((have || []).map((row: any) => row.employee_id));
    let created = 0;
    for (const person of (people || []).filter((p: any) => !covered.has(p.id))) { created += await applyLeavePolicy(db, userId, now, person.id, person.leave_policy || guessLeaveTrack(person), person.join_date); }
    return created;
  } catch { return 0; }
}


const digits9 = (value: unknown) => String(value ?? '').replace(/\D/g, '').padStart(9, '0');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// The active staff for one pay month with what the pay needs: salary, allowances, family, payroll settings and the year-to-date totals
// (the totals read off Infotech, plus every month locked since). A month can only be run once the months before it are locked.
// `viewOnly` lets a month already in the year-to-date totals (brought over from Infotech) be looked at; saving it is still refused.
// ---- The roster has two versions from December 2026: the version made at the start of the month (kept as it was) and the current one with its changes (the change log) ----
const ROSTER_ORIGINAL_FROM = '2026-12';
const rosterOriginalKey = (month: string) => `roster_original:${month}`;
async function readRosterOriginal(db: any, month: string): Promise<{ savedAt: string; source: string; days: [string, string, string][] } | null> {
  try {
    const branch = await branchId(db, 'AraOffice HR Private', false);
    if (!branch) return null;
    const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', rosterOriginalKey(month)).maybeSingle();
    return data?.payload?.days ? data.payload : null;
  } catch { return null; }
}
// Keeps the roster of a month as it is now. `force` replaces an earlier copy (HR pressed Save as original). Otherwise it is kept once, just before the first change made on or after the 1st of the month,
// so what was agreed before the month started is the original and what happens in the month is a change.
async function keepRosterOriginal(db: any, userId: string, month: string, force = false) {
  if (month < ROSTER_ORIGINAL_FROM) return;
  if (!force && (await readRosterOriginal(db, month))) return;
  const start = `${month}-01`, end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  const { data, error } = await db.from('hr_roster').select('employee_id,work_date,shift').gte('work_date', start).lte('work_date', end).limit(8000);
  if (error) throw error;
  const branch = await branchId(db, 'AraOffice HR Private', true);
  const row: any = { branch_id: branch, state_key: rosterOriginalKey(month), payload: { savedAt: new Date().toISOString(), source: force ? 'manual' : 'automatic', days: (data || []).map((item: any) => [item.employee_id, item.work_date, String(item.shift)]) }, updated_at: new Date().toISOString(), updated_by: userId };
  const { data: existing } = await db.from('portal_state').select('state_key').eq('branch_id', branch).eq('state_key', row.state_key).maybeSingle();
  const { error: saveError } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', row.state_key) : await db.from('portal_state').insert(row);
  if (saveError) throw saveError;
}
const bulkTries = new Map<string, { count: number; since: number }>();
// Wrong-password tries for the "Download all" check are kept in the database (by user), not in server memory: each server instance has its own
// memory, so a counter kept there could be restarted by an attacker simply by spreading the tries over instances.
const TRIES_KEY = 'bulk_download_tries';
async function readTries(db: any, userId: string): Promise<{ count: number; since: number }> {
  try { const branch = await branchId(db, 'AraOffice HR Private', false); if (!branch) return { count: 0, since: Date.now() }; const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', TRIES_KEY).maybeSingle(); const entry = data?.payload?.users?.[userId]; return entry && Number.isFinite(entry.count) ? { count: Number(entry.count), since: Number(entry.since) } : { count: 0, since: Date.now() }; } catch { return bulkTries.get(userId) || { count: 0, since: Date.now() }; }
}
async function writeTries(db: any, userId: string, entry: { count: number; since: number } | null, updatedBy: string) {
  if (entry) bulkTries.set(userId, entry); else bulkTries.delete(userId);
  try {
    const branch = await branchId(db, 'AraOffice HR Private', true);
    const { data: row } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', TRIES_KEY).maybeSingle();
    const users = { ...(row?.payload?.users || {}) }; if (entry) users[userId] = entry; else delete users[userId];
    const record: any = { branch_id: branch, state_key: TRIES_KEY, payload: { users }, updated_at: new Date().toISOString(), updated_by: updatedBy };
    if (row) await db.from('portal_state').update(record).eq('branch_id', branch).eq('state_key', TRIES_KEY); else await db.from('portal_state').insert(record);
  } catch { /* the in-memory count still applies */ }
}
const todayMY = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

async function payrollContext(db: any, year: number, month: number, viewOnly = false) {
  // Staff who left during or after this pay period are still paid their last month.
  const periodFrom = month === 1 ? `${year - 1}-12-20` : `${year}-${String(month - 1).padStart(2, '0')}-20`;
  const periodTo = `${year}-${String(month).padStart(2, '0')}-19`;
  // A public holiday worked in the period is added as approved OT by the system first, so it is in the figures below.
  await ensurePublicHolidayOt(db, periodFrom, periodTo, 45, true);
  // OT that HR approved in Attendance for this pay period (20th to 19th), as hours at each rate.
  const readOt = (columns: string) => db.from('hr_attendance_ot').select(columns).eq('status', 'approved').gte('work_date', periodFrom).lte('work_date', periodTo).limit(10000);
  let otRead = await readOt('employee_id,work_date,approved_minutes,multiplier,parts');
  if (otRead.error) otRead = await readOt('employee_id,work_date,approved_minutes,multiplier'); // before the parts column exists
  const attendanceOt = new Map<string, { ot10: number; ot15: number; ot20: number; ot30: number }>();
  // The fixed amount for a rest day or a public holiday worked (Infotech's Rest/PH Amount), in days: a rest day is paid 1 x ORP a day (half a day for up to 4 hours), a public holiday 2 x ORP.
  const attendanceRestPh = new Map<string, { restDays: number; phDays: number }>();
  // The same figures by date, used for staff with a raise: work before it is paid at the old salary.
  const workDays = new Map<string, WorkDay[]>();
  const addWork = (id: string, day: WorkDay) => workDays.set(id, [...(workDays.get(id) || []), day]);
  for (const row of otRead.error ? [] : otRead.data || []) {
    const sums = attendanceOt.get(row.employee_id) || { ot10: 0, ot15: 0, ot20: 0, ot30: 0 };
    // A day can be paid in parts at different rates (a rest day, a public holiday); older rows have one rate for the whole approved time.
    const parts: { minutes: number; multiplier: number; flat?: string }[] = Array.isArray(row.parts) && row.parts.length ? row.parts : [{ minutes: Number(row.approved_minutes || 0), multiplier: Number(row.multiplier) }];
    for (const part of parts) {
      if (part.flat === 'rest' || part.flat === 'ph') {
        const orp = (Number(part.minutes || 0) / 60) * Number(part.multiplier) / 8; // the day's pay in days of ORP
        const days = attendanceRestPh.get(row.employee_id) || { restDays: 0, phDays: 0 };
        if (part.flat === 'rest') days.restDays += orp; else days.phDays += orp / 2;
        addWork(row.employee_id, part.flat === 'rest' ? { date: row.work_date, restDays: orp } : { date: row.work_date, phDays: orp / 2 });
        attendanceRestPh.set(row.employee_id, days);
        continue;
      }
      const key = ({ 1: 'ot10', 1.5: 'ot15', 2: 'ot20', 3: 'ot30' } as Record<number, 'ot10' | 'ot15' | 'ot20' | 'ot30'>)[Number(part.multiplier)];
      if (key) { sums[key] += Number(part.minutes || 0) / 60; addWork(row.employee_id, { date: row.work_date, [key]: Number(part.minutes || 0) / 60 }); }
    }
    attendanceOt.set(row.employee_id, sums);
  }
  // A public holiday worked on a rostered shift is paid one PH day (2 x the daily rate), as Infotech does: checked on the September 2026 report, every operation
  // staff member rostered to work on 31 Aug or 16 Sep got it, whatever the shift (AM, PM, ASCL); off day, OFF and REST paid nothing. The staff must also have clocked
  // in that day and not be on approved leave. A day already paid through an approved public holiday OT request is not counted twice.
  {
    const { data: holidayRows } = await db.from('hr_holidays').select('group_code,holiday_date').gte('holiday_date', periodFrom).lte('holiday_date', periodTo);
    const phOtDays = new Set<string>();
    for (const row of otRead.error ? [] : otRead.data || []) if (Array.isArray(row.parts) && row.parts.some((part: any) => part.flat === 'ph')) phOtDays.add(`${row.employee_id}|${row.work_date}`);
    for (const date of [...new Set((holidayRows || []).map((row: any) => String(row.holiday_date)))]) {
      const groups = new Set((holidayRows || []).filter((row: any) => row.holiday_date === date).map((row: any) => row.group_code));
      const startUtc = new Date(Date.parse(`${date}T00:00:00Z`) - 8 * 3600000).toISOString(), endUtc = new Date(Date.parse(`${date}T00:00:00Z`) + 16 * 3600000).toISOString();
      const [{ data: rostered }, { data: clocks }, { data: onLeave }, { data: people }] = await Promise.all([
        db.from('hr_roster').select('employee_id').eq('work_date', date).eq('works', true).limit(1000),
        db.from('hr_attendance_clocks').select('employee_id').eq('kind', 'in').gte('clock_at', startUtc).lt('clock_at', endUtc).limit(3000),
        db.from('hr_leave_requests').select('employee_id').eq('status', 'approved').lte('start_date', date).gte('end_date', date).limit(500),
        db.from('hr_employees').select('id,holiday_group').limit(1000),
      ]);
      const groupOf = new Map((people || []).map((row: any) => [row.id, row.holiday_group]));
      const clocked = new Set((clocks || []).map((row: any) => row.employee_id)), away = new Set((onLeave || []).map((row: any) => row.employee_id));
      for (const row of rostered || []) {
        const id = row.employee_id;
        if (!groups.has(groupOf.get(id)) || !clocked.has(id) || away.has(id) || phOtDays.has(`${id}|${date}`)) continue;
        const days = attendanceRestPh.get(id) || { restDays: 0, phDays: 0 };
        days.phDays += 1; attendanceRestPh.set(id, days);
        addWork(id, { date: String(date), phDays: 1 });
      }
    }
  }
  // Unpaid leave (UL, ULEL) approved for this pay period, as days: each leave day counts in the period its date falls in (rest days get none).
  const attendanceUnpaid = new Map<string, number>();
  {
    const { data: unpaid, error: unpaidError } = await db.from('hr_leave_requests').select('employee_id,start_date,end_date,days').in('leave_type', ['UL', 'ULEL']).eq('status', 'approved').lte('start_date', periodTo).gte('end_date', periodFrom).limit(2000);
    for (const item of await unpaidByDate(db, unpaidError ? [] : unpaid || [], periodFrom, periodTo)) {
      attendanceUnpaid.set(item.employee_id, Math.round(((attendanceUnpaid.get(item.employee_id) || 0) + item.days) * 100) / 100);
      addWork(item.employee_id, { date: item.date, unpaidDays: item.days });
    }
  }
  const [{ data: staffRows, error }, ytdRead, payslipRead, raiseRead] = await Promise.all([
    db.from('hr_employees').select('id,company,employee_code,full_name,basic_salary,fixed_allowances,marital_status,spouse_working,children,payroll_settings,join_date,resign_date,status,holiday_group,nationality,date_of_birth').or(`status.eq.Active,and(status.eq.Inactive,resign_date.gte.${periodFrom})`).order('company').order('employee_code'),
    db.from('hr_payroll_ytd').select('employee_id,as_of,wages,kwsp_relief,pcb_paid,zakat_paid,prev_as_of,prev_wages,prev_kwsp_relief,prev_pcb_paid').eq('year', year),
    db.from('hr_payslips').select('employee_id,month,status,inputs,result').eq('year', year),
    db.from('hr_career_history').select('employee_id,event_date,from_value,to_value').in('kind', ['Increment', 'Salary Adjustment']).gte('event_date', periodFrom).limit(2000),
  ]);
  if (error) throw error;
  if (ytdRead.error) throw fail(400, 'The year-to-date totals are not set up yet.');
  if (payslipRead.error) throw fail(400, 'Payslips are not set up yet (migration 202611020005).');
  // Raises dated inside or after this pay period: the salary before each one is needed to pay the days before it (the profile holds the latest salary).
  const raises = new Map<string, { date: string; from: number }[]>();
  for (const row of raiseRead.error ? [] : raiseRead.data || []) {
    const before = Number(String(row.from_value || '').replace(/,/g, '')), after = Number(String(row.to_value || '').replace(/,/g, ''));
    if (!row.event_date || !(before > 0) || !(after > 0)) continue;
    raises.set(row.employee_id, [...(raises.get(row.employee_id) || []), { date: row.event_date, from: before }]);
  }
  const base = new Map<string, any>((ytdRead.data || []).map((row: any) => [row.employee_id, row]));
  const baseMonth = Math.max(0, ...(ytdRead.data || []).map((row: any) => MONTHS.indexOf(String(row.as_of || '').slice(0, 3).toLowerCase()) + 1));
  // Only 2026 starts from totals brought over from Infotech. A later year starts from nothing in January (PCB and the yearly KWSP relief begin again).
  if (!baseMonth && year <= 2026) throw fail(400, 'No year-to-date totals for this year.');
  // The last month in the totals can be run again for comparison with Infotech, from the totals as they stood the month before.
  // Once the month's slips were brought over from Infotech as locked slips there is nothing left to compare.
  const comparison = baseMonth > 0 && month === baseMonth && (ytdRead.data || []).some((row: any) => row.prev_as_of) && !(payslipRead.data || []).some((row: any) => row.month === month && row.status === 'locked');
  if (!viewOnly && (month < baseMonth || (month === baseMonth && !comparison))) throw fail(400, `Pay up to ${MONTHS[baseMonth - 1].toUpperCase()} ${year} is already in the year-to-date totals. Choose a later month.`);
  const payslips = payslipRead.data || [];
  // Not on this month's pay run: staff who start after its pay period (unless a payslip was already saved for them).
  const onRun = (row: any) => joinedForPay(row.join_date, year, month) || payslips.some((item: any) => item.employee_id === row.id && item.month === month);
  // Names HR took off this month's pay run (a person who never started, for example): a list of staff codes for the month.
  let removedCodes = new Set<string>();
  try { const branch = await branchId(db, 'AraOffice HR Private', false); if (branch) { const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'payroll_removed').maybeSingle(); removedCodes = new Set<string>(Array.isArray(data?.payload?.months?.[`${year}-${String(month).padStart(2, '0')}`]) ? data.payload.months[`${year}-${String(month).padStart(2, '0')}`] : []); } } catch { /* none removed */ }
  const removed = (staffRows || []).filter((row: any) => removedCodes.has(row.employee_code)).map((row: any) => ({ code: row.employee_code, name: row.full_name, company: row.company }));
  const staff = (staffRows || []).filter((row: any) => onRun(row) && !removedCodes.has(row.employee_code)).map((row: any) => {
    const own = payslips.filter((item: any) => item.employee_id === row.id);
    const earlier = own.filter((item: any) => item.month > baseMonth && item.month < month);
    const start = base.get(row.id);
    let ytd = comparison ? { wages: Number(start?.prev_wages || 0), kwspRelief: Number(start?.prev_kwsp_relief || 0), pcbPaid: Number(start?.prev_pcb_paid || 0), zakatPaid: Number(start?.zakat_paid || 0) } : { wages: Number(start?.wages || 0), kwspRelief: Number(start?.kwsp_relief || 0), pcbPaid: Number(start?.pcb_paid || 0), zakatPaid: Number(start?.zakat_paid || 0) };
    // A month already in the totals (brought over from Infotech) is shown as it stood before that month: the totals are as at its end, so the earlier slips are added up instead.
    // This is what the contribution details (the eye icons) read as Y, K and X, so the month is not counted twice.
    if (!comparison && month <= baseMonth) {
      const before = own.filter((item: any) => item.month < month && item.status === 'locked').map((item: any) => slipFigures(item.result));
      ytd = {
        wages: Math.round(before.reduce((sum: number, item: any) => sum + taxableGross(item), 0) * 100) / 100,
        kwspRelief: Math.min(4000, Math.round(before.reduce((sum: number, item: any) => sum + Number(item?.kwspEmployee || 0), 0) * 100) / 100),
        pcbPaid: Math.round(before.reduce((sum: number, item: any) => sum + Number(item?.pcb || 0), 0) * 100) / 100,
        zakatPaid: month === baseMonth ? Number(start?.zakat_paid || 0) : 0,
      };
    }
    let earlierLocked = true;
    for (let m = baseMonth + 1; m < month && !comparison; m++) {
      const slip = earlier.find((item: any) => item.month === m);
      if (!slip && !joinedForPay(row.join_date, year, m)) continue; // not yet on that month's pay run: nothing to lock
      if (!slip || slip.status !== 'locked') { earlierLocked = false; continue; }
      const figures = slipFigures(slip.result);
      ytd.wages = Math.round((ytd.wages + taxableGross(figures)) * 100) / 100;
      ytd.kwspRelief = Math.min(4000, Math.round((ytd.kwspRelief + Number(figures?.kwspEmployee || 0)) * 100) / 100);
      ytd.pcbPaid = Math.round((ytd.pcbPaid + Number(figures?.pcb || 0)) * 100) / 100;
    }
    const slip = own.find((item: any) => item.month === month);
    return {
      id: row.id, company: row.company, nationality: row.nationality || '', dateOfBirth: row.date_of_birth || null, employeeCode: row.employee_code, fullName: row.full_name, basicSalary: Number(row.basic_salary || 0), fixedAllowances: row.fixed_allowances || [], salaryChanges: raises.get(row.id) || [], workDays: raises.has(row.id) ? workDays.get(row.id) || [] : undefined,
      maritalStatus: row.marital_status || '', spouseWorking: row.spouse_working, children: (row.children || []).map((child: any) => ({ dateOfBirth: child.dateOfBirth || null, studying: Boolean(child.studying) })),
      attendanceRestPh: { restDays: Math.round((attendanceRestPh.get(row.id)?.restDays || 0) * 100) / 100, phDays: Math.round((attendanceRestPh.get(row.id)?.phDays || 0) * 100) / 100 }, attendanceUnpaid: Math.round((attendanceUnpaid.get(row.id) || 0) * 100) / 100, attendanceOt: Object.fromEntries(Object.entries(attendanceOt.get(row.id) || {}).map(([key, value]) => [key, Math.round(Number(value) * 100) / 100])), settings: row.payroll_settings || {}, joinDate: row.join_date || null, resignDate: row.resign_date || null, status: row.status, ytd, hasYtd: Boolean(start), earlierLocked, payslip: slip ? { status: slip.status, inputs: slip.inputs, result: slip.result } : null,
    };
  });
  return { asOf: baseMonth ? `${MONTHS[baseMonth - 1].toUpperCase()} ${year}` : '', baseMonth, comparison, staff, removed };
}
// A poster (an image) or a file to print (a PDF or an image) from the page: checked by its first bytes, up to 3 MB. Returns what to store.
function readMiscFile(body: any, fileKind: 'poster' | 'print') {
  const fileName = String(body.fileName ?? '').replace(/[\\/\u0000-\u001f]/g, '').trim().slice(0, 100);
  const data = String(body.base64 ?? '').replace(/^data:[^,]*,/, '');
  if (!data || data.length > Math.ceil(3 * 1024 * 1024 * 4 / 3) + 8) throw fail(400, 'The file must be smaller than 3 MB. Reduce its size and try again.');
  const buffer = Buffer.from(data, 'base64');
  const png = buffer.length > 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const jpg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const webp = buffer.length > 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP';
  const pdf = fileKind === 'print' && buffer.length > 4 && buffer.toString('ascii', 0, 4) === '%PDF';
  if (!buffer.length || buffer.length > 3 * 1024 * 1024) throw fail(400, 'The file must be smaller than 3 MB. Reduce its size and try again.');
  if (!png && !jpg && !webp && !pdf) throw fail(400, fileKind === 'print' ? 'The file must be a PDF, PNG, JPG or WebP.' : 'The poster must be a PNG, JPG or WebP image.');
  const ext = pdf ? 'pdf' : png ? 'png' : jpg ? 'jpg' : 'webp';
  return { fileName, buffer, contentType: pdf ? 'application/pdf' : png ? 'image/png' : jpg ? 'image/jpeg' : 'image/webp', path: `${fileKind === 'print' ? 'print' : 'posters'}/${randomBytes(16).toString('hex')}.${ext}` };
}

// What the COO may read in the HR office: the roster and the CA staffing forecast (read only). Nothing else in HR, and nothing that changes data.
// Office Finance: the Incentive, Payroll and Tax pages and the charts, for reading and downloading (Maybank, KWSP, PERKESO, ePCB files, summaries). The only
// things Finance may change are marking an incentive as paid or not. Payroll itself (saving, locking), staff profiles, leave and the rest stay with HR.
const FINANCE_CAN_READ = /^(payroll|payslip_|tax_|incentive|incentives$|care_claims|care_staff|charts$|headcount$|employees$|org_chart$|photo_urls$)/;
const FINANCE_CAN_WRITE = new Set(['incentive_mark_paid', 'incentive_unmark_paid']);
// The directors (CEO, COO, CPO, CHRO, CFO) all read the Charts: the figures, the head count, the 12-month payroll cost and the organisation chart (totals, never one person's pay).
const DIRECTOR_CAN_READ = /^(charts$|headcount$|org_chart$|photo_urls$|payroll_trend$)/;
const DIRECTOR_OFFICES = ['ceo', 'coo', 'procurement', 'finance'];
// Locum doctors that appear on the doctor roster by name only: no HR profile, no pay, no leave. Their days come from a weekly pattern (weekday 0 Sunday ... 6 Saturday), from `from` on.
// Dr Nabila (SK) is the locum on AM every Monday and Tuesday, as on the Jadual Residen SK sheet.
const GUEST_DOCTORS = [{ id: 'guest-nabila', company: 'SK', code: 'LOCUM-NABILA', name: 'Nabila', designation: 'Locum Doctor', from: '2026-10-26', pattern: { 1: 'AM', 2: 'AM' } as Record<number, string> }];
const guestDays = (guest: (typeof GUEST_DOCTORS)[number], start: string, end: string) => {
  const days: { id: string; date: string; shift: string; works: boolean; note: string; auto: boolean }[] = [];
  for (let date = start > guest.from ? start : guest.from; date <= end; date = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
    const shift = guest.pattern[new Date(`${date}T00:00:00Z`).getUTCDay()];
    if (shift) days.push({ id: guest.id, date, shift, works: true, note: 'Locum doctor (name only)', auto: true });
  }
  return days;
};
// The COO may look at the HR Attendance pages (all staff), read only: every write there stays HR.
const COO_ATTENDANCE_READ = /^attendance_(requests|late_days|late_pattern|credit_hours_list|credit_hours_report|credit_hours_entries|credit_info|places|people|rules|ot_policy)$/;
const COO_CAN_READ = new Set(['roster', 'roster_people', 'roster_notes', 'roster_log', 'calendar_projection', 'roster_draft_context', 'roster_draft_load', 'roster_rules', 'org_chart']);
// Clinical Admin may only look at the duty roster and the changes made to it (its own branch's changes only).
const CLINICAL_CAN_READ = new Set(['roster', 'roster_people', 'roster_notes', 'roster_log']);
// The Clinical Admin office may also change the roster of clinic assistants and clinical admin (from the calendar view); nothing else of HR.
const CLINICAL_CAN_WRITE = new Set(['roster_set', 'roster_import', 'roster_notes_save']);
// The COO also keeps roster drafts (Pattern draft > Save draft), shared with HR.
const COO_CAN_WRITE = new Set([...CLINICAL_CAN_WRITE, 'roster_draft_save', 'roster_draft_delete']);
const CLINICAL_ROSTER_STAFF = /CLINIC ASSISTANT|ADMIN CLINICAL|CLINICAL ADMIN/i;
// A Clinical Admin account belongs to one branch (its primary branch: Kajang is KJ, Seri Kembangan is SK) and changes only that branch's roster.
async function clinicalCompany(db: any, userId: string): Promise<string> {
  const { data } = await db.from('staff_branches').select('is_primary,branches(name)').eq('profile_id', userId).order('is_primary', { ascending: false }).limit(1);
  const name = String(data?.[0]?.branches?.name || '').toLowerCase();
  return name === 'kajang' ? 'KJ' : name === 'seri kembangan' ? 'SK' : '';
}
const NOT_AUTHORIZED = "You're not authorized to change this roster.";

// The Maybank2U bulk payment file (the layout Infotech writes) for one company: `entries` are the people and the amounts to pay. Used for the salary, for the incentive pay
// in Payroll, and for the Incentive > Finance use tab.
async function buildMaybank(db: any, entries: { employee_id: string; net: number }[], company: string, valueDate: string) {
  const slips = entries.map((entry) => ({ employee_id: entry.employee_id, result: { net: entry.net } }));
  const ids = (slips || []).map((row: any) => row.employee_id);
  const { data: people, error: peopleError } = ids.length ? await db.from('hr_employees').select('id,company,full_name,ic_no,passport_no,bank_name,bank_account').in('id', ids).eq('company', company) : { data: [], error: null };
  if (peopleError) throw peopleError;
  const slipOf = new Map((slips || []).map((row: any) => [row.employee_id, row]));
  // Maybank2U's bank names; only MAYBANK, RHB and HONG LEONG are checked against a real file so far.
  const KNOWN = ['MAYBANK', 'RHB', 'HONG LEONG', 'CIMB', 'AMBANK', 'BANK ISLAM'];
  const bankName = (name: string) => { const n = String(name || '').toUpperCase(); if (/MAYBANK|MALAYAN BANKING/.test(n)) return 'MAYBANK'; if (/RHB/.test(n)) return 'RHB'; if (/HONG LEONG/.test(n)) return 'HONG LEONG'; if (/CIMB/.test(n)) return 'CIMB'; if (/AM ?BANK|ARAB.?MALAYSIAN/.test(n)) return 'AMBANK'; if (/BANK ISLAM/.test(n)) return 'BANK ISLAM'; return n.replace(/\(.*?\)/g, '').replace(/\b(BERHAD|BHD)\b/g, '').replace(/\s+/g, ' ').trim(); };
  const csv = (value: unknown) => /[",\n]/.test(String(value)) ? `"${String(value).replace(/"/g, '""')}"` : String(value);
  const [vy, vm, vd] = valueDate.split('-');
  const dd = `${vd}${vm}${vy.slice(2)}`;
  // As in Infotech's file: a six-digit batch number in the header; each row's reference is the date, the time and the first three digits of it.
  const batch = String(Math.floor(100000 + Math.random() * 900000));
  const clock = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(11, 19).replace(/:/g, '');
  const lines = [['Employer Info :'], ['Crediting Date (eg. dd/MM/yyyy)', `${vd}/${vm}/${vy}`], ['Payment Reference', `MBPREF${batch}`], ['Payment Description', `MBPDEC${batch}`], ['Bulk Payment Type', 'Salary'], [''],
    ['Beneficiary Name', 'Beneficiary Bank', 'Beneficiary Account No', 'ID Type', 'ID Number', 'Payment Amount', 'Payment Reference', 'Payment Description']];
  const problems: string[] = []; let total = 0, count = 0;
  for (const person of (people || []).sort((a: any, b: any) => String(a.full_name).localeCompare(String(b.full_name)))) {
    const net = Math.round(Number((slipOf.get(person.id) as any)?.result?.net || 0) * 100) / 100;
    if (net <= 0) continue;
    const account = String(person.bank_account || '').replace(/\D/g, ''), ic = String(person.ic_no || '').replace(/\D/g, '');
    const bank = bankName(person.bank_name);
    if (!account || !bank) { problems.push(`${person.full_name}: bank account missing`); continue; }
    if (!KNOWN.includes(bank)) problems.push(`${person.full_name}: bank "${bank}" is not checked against a Maybank2U file yet`);
    const idType = ic.length === 12 ? 'NRIC' : 'PASSPORT', idNumber = ic.length === 12 ? ic : String(person.passport_no || '').trim();
    if (!idNumber) problems.push(`${person.full_name}: no IC or passport number`);
    lines.push([String(person.full_name).slice(0, 40).trim(), bank, account, idType, idNumber, net.toFixed(2), `PRE${dd}${clock}${batch.slice(0, 3)}`, `PDC${dd}${clock}${batch.slice(0, 3)}`]);
    total += net; count++;
  }
  const body = lines.map((row) => { const cells = [...row, ...Array(Math.max(0, 8 - row.length)).fill('')]; return cells.map(csv).join(','); }).join('\r\n');
  return { csv: body, count, total: Math.round(total * 100) / 100, problems };
}

// The Incentive Allowance summary of a month for every staff member of both branches (rows), shared by the summary sheet and by Finance's bank file.
async function incentiveSummaryData(db: any, month: string) {
  if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
  const first = `${month}-01`, last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
  const [peopleRead, claimRead, careRead] = await Promise.all([
    db.from('hr_employees').select('id,assessment_staff_id,employee_code,full_name,company,ic_no,passport_no,join_date,resign_date,status,designation').in('company', ['KJ', 'SK']).lte('join_date', last).order('company').order('employee_code').limit(1000),
    db.from('incentive_claims').select('staff_id,entries').eq('month', month).not('hr_submitted_at', 'is', null).limit(1000),
    db.from('care_claims').select('staff_id,amount,status').eq('month', month).eq('status', 'approved').limit(500),
  ]);
  if (peopleRead.error) throw peopleRead.error;
  if (claimRead.error) { if (['42703', '42P01'].includes(claimRead.error.code)) throw fail(400, 'Incentive claims are not set up yet.'); throw claimRead.error; }
  const careRows = careRead.error ? [] : careRead.data || [];
  const claimBy = new Map<string, any[]>(); for (const row of claimRead.data || []) claimBy.set(row.staff_id, [...(claimBy.get(row.staff_id) || []), ...(Array.isArray(row.entries) ? row.entries : [])]);
  const careBy = new Map<string, number>(); for (const row of careRows) careBy.set(row.staff_id, (careBy.get(row.staff_id) || 0) + Number(row.amount || 0));
  let extras: Record<string, any> = {};
  try { const branch = await branchId(db, 'AraOffice HR Private', false); if (branch) { const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'incentive_summary_extras').maybeSingle(); extras = data?.payload?.months?.[month] || {}; } } catch { /* nothing typed yet */ }
  // Names HR took out of this month's summary (kept by staff code): they are left out of the sheet, the downloads, the pay run and the bank file.
  let removedCodes = new Set<string>();
  try { const branch = await branchId(db, 'AraOffice HR Private', false); if (branch) { const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'incentive_summary_removed').maybeSingle(); removedCodes = new Set<string>(Array.isArray(data?.payload?.months?.[month]) ? data.payload.months[month] : []); } } catch { /* none removed */ }
  let commissionSettings: any = {};
  try { const branch = await branchId(db, 'AraOffice HR Private', false); if (branch) { const { data } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'sales_commission_settings').maybeSingle(); commissionSettings = data?.payload || {}; } } catch { /* defaults */ }
  const commissionRate = Number(commissionSettings.rate) > 0 ? Number(commissionSettings.rate) : 3;
  const r2 = (value: number) => Math.round(value * 100) / 100;
  // The Staff of the Month (from the posters saved in Miscellaneous > SOTM) get the SOTM amount without a claim; a claim for code C is then not counted twice.
  const sotm = await sotmWinnersFromPosters(db, month), SOTM_AMOUNT = await sotmAmount(db, month);
  const manualSotm = await readSotmManual(db, month), manualCodes = new Set<string>([...manualSotm.KJ, ...manualSotm.SK]);
  const CA = new Set(INCENTIVE_CODES.filter((item) => item.group === INCENTIVE_GROUPS[0] || item.group === INCENTIVE_GROUPS[1]).map((item) => item.code));
  const SPECIAL = new Set(['D', 'E', 'F', 'G', 'H', 'I']);
  const people = (peopleRead.data || []).filter((p: any) => (p.status === 'Active' || (p.resign_date && p.resign_date >= first)) && (!p.resign_date || p.resign_date >= first));
  const removed = people.filter((p: any) => removedCodes.has(p.employee_code)).map((p: any) => ({ code: p.employee_code, name: p.full_name, company: p.company }));
  const rows = people.filter((p: any) => !removedCodes.has(p.employee_code)).map((p: any) => {
    const entries = (claimBy.get(p.assessment_staff_id) || []).filter((entry: any) => entry?.review === 'approved');
    const sum = (list: any[]) => r2(list.reduce((total, entry) => total + Number(entry.rm || 0), 0));
    const doctor = entries.filter((entry: any) => entry.form === 'doctor'), staffEntries = entries.filter((entry: any) => entry.form !== 'doctor');
    const typed = extras[p.employee_code] || {};
    const money = (value: unknown) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? r2(n) : 0; };
    const row = {
      id: p.id, code: p.employee_code, name: p.full_name, company: p.company, ic: p.ic_no || p.passport_no || '', joinDate: p.join_date || '',
      // Doctors: HR types the month's sales (Jumlah jualan); the commission is the rate (3%) of it when it reaches the doctor's minimum, else 0. With no sales typed, the commission the doctor entered in the claim is used.
      claimCommission: r2(doctor.reduce((total: number, entry: any) => total + Number(entry.commission || 0), 0)), salesTotal: money(typed.sales), isDoctor: /\b(DR|DOCTOR|MEDICAL OFFICER|PEGAWAI PERUBATAN)\b/i.test(p.designation || '') || doctor.length > 0 || commissionSettings.minimums?.[p.employee_code] !== undefined, minimum: Number(commissionSettings.minimums?.[p.employee_code]) >= 0 && commissionSettings.minimums?.[p.employee_code] !== undefined ? r2(Number(commissionSettings.minimums[p.employee_code])) : 15000, bonus: money(typed.bonus),
      sotm: sotm.ids.has(p.id) || manualCodes.has(p.employee_code) ? SOTM_AMOUNT : sum(staffEntries.filter((entry: any) => entry.code === 'C')), special: sum(staffEntries.filter((entry: any) => SPECIAL.has(entry.code))), trainer: sum(staffEntries.filter((entry: any) => entry.code === 'A')),
      night: sum(staffEntries.filter((entry: any) => entry.code === 'B')), care: r2(careBy.get(p.assessment_staff_id) || 0), outstanding: money(typed.outstanding),
      doctor: sum(doctor), ca: sum(staffEntries.filter((entry: any) => CA.has(entry.code))), other: sum(staffEntries.filter((entry: any) => !CA.has(entry.code) && !SPECIAL.has(entry.code) && !['A', 'B', 'C'].includes(entry.code))),
      deduction: money(typed.deduction),
    };
    // HR can type over any amount of the sheet (including Total and Nett); a typed amount replaces the calculated one for that month.
    // `calc` keeps the calculated amounts so the screen can show them and go back to them.
    const over = (typed.override && typeof typed.override === 'object' ? typed.override : {}) as Record<string, unknown>;
    const pick = (key: string, calculated: number) => (over[key] !== undefined && over[key] !== null && Number.isFinite(Number(over[key])) ? r2(Number(over[key])) : calculated);
    const calcCommission = row.salesTotal > 0 ? (row.salesTotal >= row.minimum ? r2(row.salesTotal * commissionRate / 100) : 0) : row.claimCommission;
    const sumOf = (commission: number, parts: { sotm: number; special: number; trainer: number; night: number; care: number; doctor: number; ca: number; other: number }) => r2(commission + row.bonus + parts.sotm + parts.special + parts.trainer + parts.night + parts.care + row.outstanding + parts.doctor + parts.ca + parts.other);
    const calcParts = { sotm: row.sotm, special: row.special, trainer: row.trainer, night: row.night, care: row.care, doctor: row.doctor, ca: row.ca, other: row.other };
    const calcTotal = sumOf(calcCommission, calcParts);
    const calc = { ...calcParts, salesCommission: calcCommission, total: calcTotal, nett: r2(calcTotal - row.deduction) };
    const fixed = { sotm: pick('sotm', row.sotm), special: pick('special', row.special), trainer: pick('trainer', row.trainer), night: pick('night', row.night), care: pick('care', row.care), doctor: pick('doctor', row.doctor), ca: pick('ca', row.ca), other: pick('other', row.other) };
    const salesCommission = pick('salesCommission', calcCommission);
    const total = pick('total', sumOf(salesCommission, fixed));
    return { ...row, ...fixed, salesCommission, total, nett: pick('nett', r2(total - row.deduction)), calc, override: Object.keys(over).filter((key) => over[key] !== undefined && over[key] !== null) };
  });
  return { month, rows, removed, everyone: people.map((p: any) => ({ code: p.employee_code, name: p.full_name, company: p.company })), commissionRate, sotmUnmatched: sotm.unmatched };
}

// Incentive of a claim month already paid on a locked payslip (a leaver's final pay), by staff member. `except` leaves one payslip month out.
async function incentiveOnPayslips(db: any, claimMonth: string, except?: { year: number; month: number }) {
  const { data, error } = await db.from('hr_payslips').select('employee_id,year,month,adjustments:inputs->adjustments').eq('status', 'locked').contains('inputs', { adjustments: [{ source: 'finalpay-incentive', claimMonth }] }).limit(1000);
  if (error) throw error;
  const sums = new Map<string, number>();
  for (const row of data || []) {
    if (except && row.year === except.year && row.month === except.month) continue;
    for (const item of row.adjustments || []) if (item?.source === 'finalpay-incentive' && item.claimMonth === claimMonth) sums.set(row.employee_id, Math.round(((sums.get(row.employee_id) || 0) + Number(item.amount || 0)) * 100) / 100);
  }
  return sums;
}
// The summary with each person's Nett Payment reduced by what their payslip already paid: what the incentive run still has to pay.
async function incentiveRunData(db: any, month: string) {
  const [data, paid] = await Promise.all([incentiveSummaryData(db, month), incentiveOnPayslips(db, month)]);
  return { ...data, rows: data.rows.map((row: any) => ({ ...row, inFinalPay: paid.get(row.id) || 0, nett: incentiveStillDue(row.nett, paid.get(row.id) || 0) })) };
}
// What one person can still be paid for a claim month on a payslip: nothing once the incentive run has marked it as paid.
async function incentiveForPayslip(db: any, employeeId: string, claimMonth: string, payslip: { year: number; month: number }) {
  const { data: marked, error } = await db.from('hr_incentive_pay').select('employee_id').eq('employee_id', employeeId).eq('claim_month', claimMonth).limit(1);
  if (error) throw error;
  if (marked?.length) return { claimMonth, amount: 0, alreadyPaid: true };
  const [data, paid] = await Promise.all([incentiveSummaryData(db, claimMonth), incentiveOnPayslips(db, claimMonth, payslip)]);
  const row: any = data.rows.find((item: any) => item.id === employeeId);
  return { claimMonth, amount: incentiveStillDue(row?.nett || 0, paid.get(employeeId) || 0), alreadyPaid: false };
}

// Writes the employment history lines of a profile change. The profile is already saved, so a problem here never fails the save.
async function keepHistory(db: any, employeeId: string, lines: CareerLine[]) {
  if (!lines.length) return;
  try { await db.from('hr_career_history').insert(lines.map((entry) => ({ ...entry, employee_id: employeeId }))); } catch { /* the history table may not be set up */ }
}
// The leave applications (waiting or approved) of these people that touch the dates.
async function leaveApplications(db: any, ids: string[], from: string, to: string): Promise<LeaveApplication[]> {
  const { data, error } = await db.from('hr_leave_requests').select('employee_id,leave_type,start_date,end_date,half_day,status').in('employee_id', ids).in('status', OPEN_LEAVE_STATUSES).lte('start_date', to).gte('end_date', from).limit(5000);
  if (error) throw error;
  return data || [];
}

export async function hrHandler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    // The COO may look at the roster and the forecast (read only).
    const { db, user, profile } = await officeAccess(req, false, ['hr', 'coo', 'clinical', 'finance', 'procurement', 'ceo']);
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const action = text(req.query.action || body.action, 40);
    const now = new Date().toISOString();
    await loadLeavePolicy(db); // the leave policy figures HR can edit (read at most once a minute)
    const access: string[] = effectiveOfficeAccess((user as any).app_metadata?.office_access, req.method);
    // The CPO's own account holds only 'procurement': anything but a read in the HR office is refused with a clear message.
    if (req.method !== 'GET' && profile.role !== 'super_admin' && Array.isArray((user as any).app_metadata?.office_access) && (user as any).app_metadata.office_access.includes('procurement') && !access.includes('hr') && !access.includes('finance') && !access.includes('coo') && !access.includes('clinical') && !access.includes('ceo')) throw fail(403, VIEW_ONLY_MESSAGE);
    const financeOnly = profile.role !== 'super_admin' && !access.includes('hr') && access.includes('finance');
    if (financeOnly) { if (!(req.method === 'GET' ? FINANCE_CAN_READ.test(action) : FINANCE_CAN_WRITE.has(action))) throw fail(403, 'Access restricted.'); }
    else if (profile.role !== 'super_admin' && !access.includes('hr') && !(req.method === 'GET' && DIRECTOR_OFFICES.some((office) => access.includes(office)) && DIRECTOR_CAN_READ.test(action)) && !(req.method === 'GET' && ((access.includes('coo') ? COO_CAN_READ : CLINICAL_CAN_READ).has(action) || (access.includes('coo') && COO_ATTENDANCE_READ.test(action)))) && !(req.method === 'POST' && ((access.includes('clinical') && CLINICAL_CAN_WRITE.has(action)) || (access.includes('coo') && COO_CAN_WRITE.has(action))))) throw fail(403, 'Access restricted.');

    if (action.startsWith('calendar_')) return await hrCalendarAction(req, res, db, user, action, body);

    if (action.startsWith('attendance_')) return await attendanceHrAction(req, res, db, action, body, text((user as any)?.email, 120), undefined, user.id);

    // Staff photos (HR): the organisation chart with its photos; links for a list of staff; upload and remove (HR only, every change is audited).
    if (req.method === 'GET' && action === 'org_chart') return res.status(200).json(await orgChart(db));
    if (req.method === 'GET' && action === 'photo_urls') return res.status(200).json({ urls: await photoLinks(db, text(req.query.ids, 14000).split(',')) });
    if (req.method === 'POST' && action === 'photo_upload') {
      const id = text(body.employeeId, 60);
      if (!isStaffId(id)) throw fail(400, 'Choose a staff member.');
      const { data: person } = await db.from('hr_employees').select('id,full_name').eq('id', id).maybeSingle();
      if (!person) throw fail(404, 'That staff member was not found.');
      const original = checkSource(body.source);
      await savePhoto(db, id, checkPhoto(body.image));
      if (original) await saveSource(db, id, original);
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { photo: 'uploaded', by: text((user as any)?.email, 120) }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    // Birthdays (Birthday poster): name, clinic and birthday of the active staff. Only the day and month are sent, not the year or age.
    if (req.method === 'GET' && action === 'birthdays') {
      const { data, error } = await db.from('hr_employees').select('id,full_name,company,date_of_birth').eq('status', 'Active').not('date_of_birth', 'is', null).order('full_name').limit(500);
      if (error) throw error;
      return res.status(200).json({ people: (data || []).filter((row: any) => isDate(row.date_of_birth)).map((row: any) => ({ id: row.id, name: row.full_name, branch: row.company, month: Number(String(row.date_of_birth).slice(5, 7)), day: Number(String(row.date_of_birth).slice(8, 10)) })) });
    }
    if (req.method === 'GET' && action === 'photo_source') return res.status(200).json({ url: await sourceLink(db, text(req.query.employeeId, 60)) });
    if ((action === 'flu_form_hr' || action === 'flu_form_open') && profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
    // Forms made from a PDF: HR only (they hold staff answers and signatures).
    if (action.startsWith('pdfform_')) {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      return await pdfFormHrAction(req, res, db, action, body, text((profile as any).full_name || (user as any)?.email, 120));
    }
    // Locum interview form: HR fills it in itself (nobody assigns it) and sees every interview, including Dr Atikah's.
    if (action.startsWith('locum_interview') && profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
    if (req.method === 'GET' && action === 'locum_interviews') return res.status(200).json({ items: await locumInterviewList(db) });
    if (req.method === 'POST' && action === 'locum_interview_save') return res.status(200).json({ item: await locumInterviewSave(db, body, text((profile as any).full_name || (user as any)?.email, 120), user.id) });
    if (req.method === 'POST' && action === 'locum_interview_delete') { await locumInterviewDelete(db, text(body.id, 60)); return res.status(200).json({ ok: true }); }
    if (req.method === 'GET' && action === 'flu_form_hr') return res.status(200).json(await fluFormHr(db));
    if (req.method === 'POST' && action === 'flu_form_open') { await fluFormOpen(db, user.id, body.open === true); return res.status(200).json(await fluFormHr(db)); }
    if (req.method === 'POST' && action === 'org_text') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      await saveOrgText(db, user.id, body.key, body.lines);
      return res.status(200).json({ success: true });
    }
    if (req.method === 'POST' && action === 'photo_delete') {
      const id = text(body.employeeId, 60);
      if (!isStaffId(id)) throw fail(400, 'Choose a staff member.');
      await removePhoto(db, id);
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { photo: 'removed', by: text((user as any)?.email, 120) }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }

    if (req.method === 'GET' && action === 'staff') {
      // The Assessment Room staff list; preview and test accounts are not real staff.
      const { data, error } = await db.from('assessment_staff').select('id,name,staff_code,branch,active').eq('can_preview', false).neq('branch', 'Test').order('branch').order('name');
      if (error) throw error;
      return res.status(200).json({ admin: profile.role === 'super_admin', staff: (data || []).map((row: any) => ({ id: row.id, name: row.name, code: row.staff_code, branch: row.branch, active: row.active })) });
    }

    // Directory list: only what the cards show, no personal or pay details.
    if (req.method === 'GET' && action === 'staff_summary_report') {
      const company = text(req.query.company, 10), status = text(req.query.status, 20);
      if (company && !['KJ', 'SK'].includes(company) || status && !['Active', 'Inactive'].includes(status)) throw fail(400, 'Choose a valid company and staff status.');
      let query = db.from('hr_employees').select('id,company,employee_code,full_name,designation,department,employment_type,join_date,confirm_date,resign_date,status', { count: 'exact' }).order('company').order('employee_code').limit(1000);
      if (company) query = query.eq('company', company);
      if (status) query = query.eq('status', status);
      const { data, error, count } = await query;
      if (error) throw error;
      if ((count || 0) > (data || []).length) throw fail(422, 'More than 1,000 staff: this report needs pagination.');
      return res.status(200).json({ rows: (data || []).map((p: any) => ({ id: p.id, company: p.company, employeeCode: p.employee_code, fullName: p.full_name, designation: p.designation, department: p.department, employmentType: p.employment_type, joinDate: p.join_date, confirmDate: p.confirm_date, resignDate: p.resign_date, status: p.status })) });
    }
    if (req.method === 'GET' && action === 'employees') {
      // Once the last working day has passed, the person is no longer Active.
      await db.from('hr_employees').update({ status: 'Inactive', updated_at: now }).eq('status', 'Active').lt('resign_date', new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }));
      // leave_approver_id is new: until its migration is run the list is read without it.
      // whatsapp_username is new too: for a few staff who can only be reached by their WhatsApp username, not the phone number.
      let result: any = await db.from('hr_employees').select(`${SUMMARY},phone,whatsapp_username,leave_approver_id,leave_backup_approver_id,final_approver_id`).order('company').order('full_name');
      if (result.error?.code === '42703') result = await db.from('hr_employees').select(`${SUMMARY},phone,leave_approver_id,leave_backup_approver_id,final_approver_id`).order('company').order('full_name');
      if (result.error?.code === '42703') result = await db.from('hr_employees').select(`${SUMMARY},phone`).order('company').order('full_name');
      const { data, error } = result;
      if (error) throw error;
      // Whether each person's individual sign-in has a password yet: none (no sign-in), not_set, or set.
      const linked = (data || []).map((row: any) => row.assessment_staff_id).filter(Boolean);
      const { data: logins } = linked.length ? await db.from('assessment_staff').select('id,name,password_hash').in('id', linked) : { data: [] };
      const hasPassword = new Map((logins || []).map((login: any) => [login.id, Boolean(login.password_hash)]));
      const shortNames = new Map((logins || []).map((login: any) => [login.id, String(login.name || '')])); // the name they sign in with
      return res.status(200).json({ employees: (data || []).map((row: any) => ({ id: row.id, company: row.company, employeeCode: row.employee_code, fullName: row.full_name, shortName: shortNames.get(row.assessment_staff_id) || '', phone: row.phone || '', branch: row.branch, department: row.department, designation: row.designation, employmentType: row.employment_type, whatsappUsername: row.whatsapp_username || '', status: row.status, resignDate: row.resign_date, joinDate: row.join_date, assessmentStaffId: row.assessment_staff_id, leaveApproverId: row.leave_approver_id || null, leaveBackupApproverId: row.leave_backup_approver_id || null, finalApproverId: row.final_approver_id || null, signIn: !row.assessment_staff_id ? 'none' : hasPassword.get(row.assessment_staff_id) ? 'set' : 'not_set' })) });
    }

    // One full profile, with its recent changes.
    if (req.method === 'GET' && action === 'employee') {
      const id = text(req.query.id, 60);
      const [{ data, error }, { data: audit, error: auditError }] = await Promise.all([
        db.from('hr_employees').select('*').eq('id', id).maybeSingle(),
        db.from('hr_audit').select('action,changes,changed_at,changed_by').eq('employee_id', id).order('changed_at', { ascending: false }).limit(200),
      ]);
      if (error || auditError) throw error || auditError;
      if (!data) throw fail(404, 'Profile not found.');
      const ids = [...new Set((audit || []).map((row: any) => row.changed_by).filter(Boolean))];
      const { data: people } = ids.length ? await db.from('profiles').select('id,full_name').in('id', ids) : { data: [] };
      const names = new Map((people || []).map((row: any) => [row.id, row.full_name]));
      // Whether this person's individual sign-in has a password yet (null until the migration is run).
      let signIn: { linked: boolean; hasPassword: boolean | null } = { linked: Boolean(data.assessment_staff_id), hasPassword: null };
      if (data.assessment_staff_id) {
        const { data: login, error: loginError } = await db.from('assessment_staff').select('password_hash').eq('id', data.assessment_staff_id).maybeSingle();
        if (!loginError) signIn = { linked: true, hasPassword: Boolean(login?.password_hash) };
      }
      return res.status(200).json({ signIn, employee: decode(data), audit: (audit || []).map((row: any) => ({ action: row.action, changes: row.changes, at: row.changed_at, by: names.get(row.changed_by) || '' })) });
    }

    // The weekdays a person works (0 = Sunday ... 6 = Saturday); leave is counted on these only.
    if (req.method === 'POST' && action === 'set_work_days') {
      const id = text(body.id, 60);
      // 'As per roster' is stored as [-1]: no weekday matches it, so only the roster decides the working days.
      const days: number[] = body.roster === true ? [-1] : [...new Set<number>((Array.isArray(body.days) ? body.days : []).map(Number).filter((day: number) => Number.isInteger(day) && day >= 0 && day <= 6))].sort();
      if (!days.length) throw fail(400, 'Choose at least one working day.');
      const { error } = await db.from('hr_employees').update({ work_days: days, updated_at: now, updated_by: user.id }).eq('id', id);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { work_days: days }, changed_by: user.id });
      return res.status(200).json({ success: true, days });
    }

    // The WhatsApp message HR sends to staff (Contact staff): one template shared by every HR user, kept in the HR settings (text only, no numbers).
    if (action === 'contact_message' || action === 'contact_message_save' || action === 'contact_log' || action === 'contact_log_add') {
      const KEY = 'hr_contact_message', LOG_KEY = 'hr_contact_log', HR_BRANCH = 'AraOffice HR Private';
      let branch: string | null;
      try { branch = await branchId(db, HR_BRANCH, req.method === 'POST'); }
      catch (cause) { if ((cause as any)?.code !== '23505') throw cause; branch = await branchId(db, HR_BRANCH, false); }
      // The record of messages sent from Contact staff: when, by whom, to whom (names and codes only, never phone numbers) and the text. Newest first, last 100.
      if (action === 'contact_log' || action === 'contact_log_add') {
        const read = branch ? await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', LOG_KEY).maybeSingle() : { data: null, error: null };
        if (read.error) throw read.error;
        const entries: any[] = Array.isArray(read.data?.payload?.entries) ? read.data.payload.entries : [];
        if (action === 'contact_log') return res.status(200).json({ entries });
        if (req.method !== 'POST') throw fail(405, 'Method not allowed.');
        const message = String(body.message ?? '').trim();
        if (!message || message.length > 3000) throw fail(400, 'The message is empty or too long.');
        if (!branch) throw fail(500, 'The HR settings are not ready yet.');
        const recipients = (Array.isArray(body.recipients) ? body.recipients : []).slice(0, 300).map((r: any) => ({ name: text(r?.name, 120), code: text(r?.code, 30) })).filter((r: any) => r.name);
        if (!recipients.length) throw fail(400, 'No recipients.');
        const entry = { id: `${Date.now().toString(36)}${randomBytes(3).toString('hex')}`, at: now, by: text((user as any)?.email, 120), message, recipients };
        const { error } = await db.from('portal_state').upsert({ branch_id: branch, state_key: LOG_KEY, payload: { entries: [entry, ...entries].slice(0, 100) }, updated_by: user.id, updated_at: now }, { onConflict: 'branch_id,state_key' });
        if (error) throw error;
        return res.status(200).json({ success: true });
      }
      if (req.method === 'GET' && action === 'contact_message') {
        if (!branch) return res.status(200).json({ message: '' });
        const { data, error } = await db.from('portal_state').select('payload,updated_at').eq('branch_id', branch).eq('state_key', KEY).maybeSingle();
        if (error) throw error;
        return res.status(200).json({ message: String(data?.payload?.message || ''), updatedAt: data?.updated_at || null });
      }
      if (req.method !== 'POST') throw fail(405, 'Method not allowed.');
      const message = String(body.message ?? '').trim();
      if (!message || message.length > 3000) throw fail(400, 'Write the message (up to 3000 characters).');
      if (!branch) throw fail(500, 'The HR settings are not ready yet.');
      const { error } = await db.from('portal_state').upsert({ branch_id: branch, state_key: KEY, payload: { message }, updated_by: user.id, updated_at: now }, { onConflict: 'branch_id,state_key' });
      if (error) throw error;
      return res.status(200).json({ success: true });
    }

    // Last working day, set from the staffing forecast so the staff profile follows it. Status stays as it is.
    if (req.method === 'POST' && action === 'set_resign_date') {
      const id = text(body.id, 60);
      if (!isDate(body.resignDate)) throw fail(400, 'Enter the last working day.');
      const { data: before } = await db.from('hr_employees').select('resign_date').eq('id', id).maybeSingle();
      const { error } = await db.from('hr_employees').update({ resign_date: body.resignDate, updated_at: now, updated_by: user.id }).eq('id', id);
      if (error) throw error;
      if (before) await keepHistory(db, id, changeLines(before, { resign_date: body.resignDate }, new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)));
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { resign_date: body.resignDate }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }

    // The public holiday group a person belongs to (SG-MNG, SG-OPS, MLHL, NO-PH, or none): leave is not counted on
    // that group's holidays unless the duty roster says the person works the day.
    if (req.method === 'POST' && action === 'set_holiday_group') {
      const id = text(body.id, 60), group = text(body.group, 20);
      if (!['', 'SG-MNG', 'SG-OPS', 'MLHL', 'NO-PH'].includes(group)) throw fail(400, 'Choose a holiday group.');
      const { error } = await db.from('hr_employees').update({ holiday_group: group, updated_at: now, updated_by: user.id }).eq('id', id);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { holiday_group: group }, changed_by: user.id });
      return res.status(200).json({ success: true, group });
    }

    // Public holiday list (HR > Leave > Public holidays): one row per group and date.
    if (req.method === 'GET' && action === 'holidays') {
      const { data, error } = await db.from('hr_holidays').select('group_code,holiday_date,name').order('holiday_date').limit(1000);
      if (error) throw error;
      return res.status(200).json({ holidays: (data || []).map((row: any) => ({ group: row.group_code, date: row.holiday_date, name: row.name })) });
    }
    // SOTM (Staff of the Month): the finished posters and each person's face photo, kept in private storage (sotm/ and sotm-faces/). HR only.
    if (action.startsWith('sotm_')) {
      // Voting: HR only (the directors' read access does not reach it).
      if (action === 'sotm_vote' || action === 'sotm_vote_save') {
        if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
        if (req.method === 'GET' && action === 'sotm_vote') return res.status(200).json(await voteForHr(db, text(req.query.month, 7)));
        if (req.method === 'POST' && action === 'sotm_vote_save') return res.status(200).json(await saveVote(db, body, user.id));
        throw fail(405, 'Method not allowed.');
      }
      const jpeg = (value: unknown, max: number, what: string) => {
        const buffer = Buffer.from(String(value || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
        if (buffer.length < 1000 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) throw fail(400, `The ${what} must be a JPEG picture.`);
        if (buffer.length > max) throw fail(400, `The ${what} is too large.`);
        return buffer;
      };
      const isId = (value: string) => /^[0-9a-f-]{36}$/i.test(value);
      // Posters live in sotm/, certificates in sotm-cert/.
      const folderOf = (kind: unknown) => kind === 'cert' ? 'sotm-cert' : 'sotm';
      if (req.method === 'GET' && action === 'sotm_list') {
        const folder = folderOf(req.query.kind);
        const { data, error } = await db.storage.from('hr-misc').list(folder, { limit: 200 });
        if (error) throw error;
        const files = (data || []).filter((file: any) => /^\d{4}-\d{2}__.+\.jpg$/.test(file.name)).map((file: any) => file.name as string).sort().reverse();
        // A small picture is kept for each poster so the list loads that, and the full picture only when it is downloaded or shared.
        const thumbList = files.length ? await db.storage.from('hr-misc').list(`${folder}-thumb`, { limit: 200 }) : { data: [] as any[] };
        const thumbs = new Set<string>((thumbList.data || []).map((file: any) => file.name as string));
        const paths = [...files.map((name: string) => `${folder}/${name}`), ...files.filter((name: string) => thumbs.has(name)).map((name: string) => `${folder}-thumb/${name}`)];
        const signed = paths.length ? await db.storage.from('hr-misc').createSignedUrls(paths, 3600) : { data: [], error: null };
        if (signed.error) throw signed.error;
        const urlOf = new Map<string, string>((signed.data || []).map((entry: any) => [entry.path as string, entry.signedUrl as string]));
        return res.status(200).json({ items: files.map((name: string) => { const [who, where = ''] = name.slice(9, -4).split('__'); const full = urlOf.get(`${folder}/${name}`) || ''; return { file: name, month: name.slice(0, 7), name: who, branch: where, url: urlOf.get(`${folder}-thumb/${name}`) || full, full }; }).filter((item: any) => item.full) });
      }
      // The signature printed on the certificate: one small PNG, kept private and shown to HR only.
      if (req.method === 'GET' && action === 'sotm_signature') {
        const { data, error } = await db.storage.from('hr-misc').download('sotm-config/signature.png');
        if (error || !data) return res.status(200).json({ signature: null });
        return res.status(200).json({ signature: `data:image/png;base64,${Buffer.from(await data.arrayBuffer()).toString('base64')}` });
      }
      if (req.method === 'POST' && action === 'sotm_signature_save') {
        const buffer = Buffer.from(String(body.signature || '').replace(/^data:image\/png;base64,/, ''), 'base64');
        if (buffer.length < 200 || buffer.length > 300_000 || buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) throw fail(400, 'The signature must be a small PNG picture.');
        const { error } = await db.storage.from('hr-misc').upload('sotm-config/signature.png', buffer, { contentType: 'image/png', upsert: true });
        if (error) throw error;
        await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { sotm_signature: ['', 'updated'] }, changed_by: user.id });
        return res.status(200).json({ success: true });
      }
      // The framed face of each branch's winner for a month (a small picture), used to make the combined poster.
      if (req.method === 'GET' && action === 'sotm_combo') {
        const month = text(req.query.month, 7);
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail(400, 'Choose the month.');
        const { data, error } = await db.storage.from('hr-misc').list('sotm-combo', { limit: 100, search: `${month}__` });
        if (error) throw error;
        const files = (data || []).map((file: any) => file.name as string).filter((name: string) => name.startsWith(`${month}__`) && name.endsWith('.jpg'));
        const items = await Promise.all(files.map(async (name: string) => {
          const download = await db.storage.from('hr-misc').download(`sotm-combo/${name}`);
          if (download.error || !download.data) return null;
          const [, branch = '', who = ''] = name.slice(0, -4).split('__');
          return { branch, name: who, face: `data:image/jpeg;base64,${Buffer.from(await download.data.arrayBuffer()).toString('base64')}` };
        }));
        return res.status(200).json({ items: items.filter(Boolean) });
      }
      if (req.method === 'GET' && action === 'sotm_face') {
        const employeeId = text(req.query.employeeId, 60);
        if (!isId(employeeId)) throw fail(400, 'Choose a staff member.');
        const { data, error } = await db.storage.from('hr-misc').download(`sotm-faces/${employeeId}.jpg`);
        if (error || !data) return res.status(200).json({ face: null });
        return res.status(200).json({ face: `data:image/jpeg;base64,${Buffer.from(await data.arrayBuffer()).toString('base64')}` });
      }
      if (req.method === 'POST' && action === 'sotm_save') {
        const employeeId = text(body.employeeId, 60), month = text(body.month, 7), name = text(body.name, 80).replace(/[^A-Za-z0-9 ._()'-]/g, '').trim(), branch = text(body.branch, 40).replace(/[^A-Za-z0-9 ._()'-]/g, '').trim();
        if (!isId(employeeId)) throw fail(400, 'Choose a staff member.');
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail(400, 'Choose the month.');
        if (!name) throw fail(400, 'Type the name for the poster.');
        const poster = jpeg(body.poster, 1_500_000, 'poster');
        const { error } = await db.storage.from('hr-misc').upload(`${folderOf(body.kind)}/${month}__${name}${branch ? `__${branch}` : ''}.jpg`, poster, { contentType: 'image/jpeg', upsert: true });
        if (error) throw error;
        if (body.thumb) {
          const thumb = jpeg(body.thumb, 150_000, 'thumbnail');
          const { error: thumbError } = await db.storage.from('hr-misc').upload(`${folderOf(body.kind)}-thumb/${month}__${name}${branch ? `__${branch}` : ''}.jpg`, thumb, { contentType: 'image/jpeg', upsert: true });
          if (thumbError) throw thumbError;
        }
        if (body.face && body.kind !== 'cert') {
          const face = jpeg(body.face, 400_000, 'face photo');
          const { error: faceError } = await db.storage.from('hr-misc').upload(`sotm-faces/${employeeId}.jpg`, face, { contentType: 'image/jpeg', upsert: true });
          if (faceError) throw faceError;
        }
        // A framed face for the combined poster: one per branch and month (a newer one replaces the older one).
        if (body.combo && branch && body.kind !== 'cert') {
          const face = jpeg(body.combo, 200_000, 'face picture');
          const prefix = `${month}__${branch}__`;
          const older = await db.storage.from('hr-misc').list('sotm-combo', { limit: 100, search: prefix });
          const stale = (older.data || []).map((file: any) => `sotm-combo/${file.name}`).filter((path: string) => path.startsWith(`sotm-combo/${prefix}`));
          if (stale.length) await db.storage.from('hr-misc').remove(stale);
          const { error: comboError } = await db.storage.from('hr-misc').upload(`sotm-combo/${prefix}${name}.jpg`, face, { contentType: 'image/jpeg', upsert: true });
          if (comboError) throw comboError;
        }
        await db.from('hr_audit').insert({ employee_id: employeeId, action: 'update', changes: { [body.kind === 'cert' ? 'sotm_certificate_saved' : 'sotm_saved']: ['', `${month} ${name}`] }, changed_by: user.id });
        return res.status(200).json({ success: true });
      }
      if (req.method === 'POST' && action === 'sotm_delete') {
        const file = text(body.file, 120);
        if (!/^\d{4}-\d{2}__[^/\\]+\.jpg$/.test(file)) throw fail(400, 'Choose a poster.');
        const { error } = await db.storage.from('hr-misc').remove([`${folderOf(body.kind)}/${file}`, `${folderOf(body.kind)}-thumb/${file}`]);
        if (error) throw error;
        await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { sotm_deleted: [file, ''] }, changed_by: user.id });
        return res.status(200).json({ success: true });
      }
      throw fail(404, 'Unknown request.');
    }

    // A saved roster draft (per month, doctors or staff, and clinic): carried on later, not the live roster.
    if (req.method === 'GET' && action === 'roster_draft_load') {
      const month = String(req.query.month || ''), group = String(req.query.group || ''), company = String(req.query.company || '');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !['staff', 'doctors'].includes(group) || !['', 'KJ', 'SK'].includes(company)) throw fail(400, 'Choose a month, a roster group and a clinic.');
      // Every draft saved for this month and group (whichever clinic it was saved under): a draft saved while one clinic was chosen is found from the other views too.
      const { data, error } = await db.from('hr_roster_drafts').select('name,company,payload,updated_by,updated_at').eq('month', month).eq('grp', group).order('updated_at', { ascending: false });
      if (error) return res.status(200).json({ drafts: [], unavailable: true });
      return res.status(200).json({ company, drafts: (data || []).map((d: any) => ({ name: d.name, company: d.company, payload: d.payload, updatedBy: d.updated_by, updatedAt: d.updated_at })) });
    }
    if (req.method === 'POST' && (action === 'roster_draft_save' || action === 'roster_draft_delete')) {
      const month = text(body.month, 7), group = text(body.group, 10), company = text(body.company, 4), name = text(body.name, 60) || 'Draft 1';
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !['staff', 'doctors'].includes(group) || !['', 'KJ', 'SK'].includes(company)) throw fail(400, 'Choose a month, a roster group and a clinic.');
      if (action === 'roster_draft_delete') {
        const { error } = await db.from('hr_roster_drafts').delete().eq('month', month).eq('grp', group).eq('company', company).eq('name', name);
        if (error) throw error;
        return res.status(200).json({ success: true });
      }
      if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload) || JSON.stringify(body.payload).length > 400000) throw fail(400, 'This draft is too large to save.');
      const { error } = await db.from('hr_roster_drafts').upsert({ month, grp: group, company, name, payload: body.payload, updated_by: text((user as any)?.email, 120), updated_at: new Date().toISOString() }, { onConflict: 'month,grp,company,name' });
      if (error) throw fail(500, 'The draft could not be saved. Ask for the roster draft table to be set up.');
      return res.status(200).json({ success: true });
    }
    if (req.method === 'GET' && action === 'roster_rules') {
      const { data, error } = await db.from('hr_roster_rules').select('id,kind,condition,scope,person_a,person_b,shifts,amount,company,enforce,active,note').order('created_at').limit(200);
      // Until the table exists the draft keeps using its built-in rule, so nothing breaks.
      if (error) return res.status(200).json({ rules: null });
      return res.status(200).json({ rules: data || [] });
    }
    if (req.method === 'POST' && action === 'roster_rule_save') {
      const kind = text(body.kind, 20), enforce = text(body.enforce, 10) === 'block' ? 'block' : 'warn';
      if (!['not_together', 'min_cover', 'max_consecutive', 'not_shift', 'weekend_off', 'only_shift', 'no_day_after_night', 'locum_nights', 'custom'].includes(kind)) throw fail(400, 'Choose a rule type.');
      const condition = ['never', 'must', 'min', 'max'].includes(text(body.condition, 10)) ? text(body.condition, 10) : '';
      const scope = ['all', 'doctors', 'staff'].includes(text(body.scope, 10)) ? text(body.scope, 10) : 'all';
      const shifts = (Array.isArray(body.shifts) ? body.shifts : []).map((s: any) => text(s, 10)).filter((s: string) => (kind === 'locum_nights' ? ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'AM', 'PM', 'OH'] : kind === 'custom' ? ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'AM', 'PM', 'OH', 'OFF'] : ['AM', 'PM', 'OH', 'OFF', 'REST']).includes(s));
      const personA = text(body.person_a, 30), personB = text(body.person_b, 30), company = ['KJ', 'SK'].includes(text(body.company, 4)) ? text(body.company, 4) : null;
      const amount = body.amount === null || body.amount === undefined || body.amount === '' ? null : Number(body.amount);
      if (amount !== null && !(Number.isInteger(amount) && amount >= 0 && amount <= 50)) throw fail(400, 'The number must be a whole number from 0 to 50.');
      if (kind === 'not_together' && (!personA || !personB || personA === personB)) throw fail(400, 'Choose two different people.');
      if (kind === 'custom') {
        if (!condition) throw fail(400, 'Choose what the rule asks for (never, must, at least or at most).');
        if (!shifts.some((s: string) => ['AM', 'PM', 'OH', 'OFF'].includes(s))) throw fail(400, 'Choose at least one shift.');
        if (['min', 'max'].includes(condition) && amount === null) throw fail(400, 'Type how many people.');
      }
      if (kind === 'locum_nights' && !shifts.some((s: string) => ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].includes(s))) throw fail(400, 'Choose the days that are left for a locum.');
      if (kind === 'only_shift' && !shifts.length) throw fail(400, 'Choose the shifts that are allowed.');
      if (kind === 'not_shift' && (!personA || !shifts.length)) throw fail(400, 'Choose the person and the shifts.');
      if (kind === 'min_cover' && (amount === null || shifts.length !== 1)) throw fail(400, 'Choose one shift and the minimum number of people.');
      if (kind === 'max_consecutive' && !amount) throw fail(400, 'Type the maximum number of days in a row.');
      const row = { kind, condition, scope, person_a: personA || null, person_b: kind === 'not_together' ? personB : null, shifts, amount, company, enforce, active: body.active !== false, note: text(body.note, 200) };
      const id = text(body.id, 60);
      const { error } = id ? await db.from('hr_roster_rules').update(row).eq('id', id) : await db.from('hr_roster_rules').insert(row);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { roster_rule_saved: row }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    if (req.method === 'POST' && action === 'roster_rule_delete') {
      const { error } = await db.from('hr_roster_rules').delete().eq('id', text(body.id, 60));
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { roster_rule_deleted: text(body.id, 60) }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    if (req.method === 'POST' && action === 'holiday_save') {
      const group = text(body.group, 20), date = text(body.date, 10), name = text(body.name, 120);
      if (!['SG-MNG', 'SG-OPS', 'MLHL'].includes(group)) throw fail(400, 'Choose a holiday group.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw fail(400, 'Choose a valid date.');
      if (!name) throw fail(400, 'Type the holiday name.');
      const { error } = await db.from('hr_holidays').upsert({ group_code: group, holiday_date: date, name }, { onConflict: 'group_code,holiday_date' });
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { holiday_saved: { group, date, name } }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    if (req.method === 'POST' && action === 'holiday_delete') {
      const group = text(body.group, 20), date = text(body.date, 10);
      const { error } = await db.from('hr_holidays').delete().eq('group_code', group).eq('holiday_date', date);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { holiday_deleted: { group, date } }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }

    if (req.method === 'POST' && action === 'set_leave_calendar_access') {
      const id = text(body.id, 60);
      if (!Array.isArray(body.companies) || body.companies.some((company: unknown) => company !== 'KJ' && company !== 'SK')) throw fail(400, 'Choose department only, KJ, SK, or KJ + SK.');
      const companies = [...new Set(body.companies)].sort();
      const { data: before, error: readError } = await db.from('hr_employees').select('leave_calendar_companies').eq('id', id).single();
      if (readError) throw readError;
      const { error } = await db.from('hr_employees').update({ leave_calendar_companies: companies, updated_at: now, updated_by: user.id }).eq('id', id);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { leave_calendar_companies: [before.leave_calendar_companies || [], companies] }, changed_by: user.id });
      return res.status(200).json({ success: true, companies });
    }

    // Who approves each person's leave: the supervisor (first level) or the final approver (second level).
    // An empty approver clears it.
    if (req.method === 'POST' && action === 'assign_leave_approver') {
      const column = body.level === 'final' ? 'final_approver_id' : body.level === 'backup' ? 'leave_backup_approver_id' : 'leave_approver_id';
      const ids: string[] = (Array.isArray(body.ids) ? body.ids : []).map((id: unknown) => text(id, 60)).filter(Boolean).slice(0, 200);
      const approverId = text(body.approverId, 60) || null;
      if (!ids.length) throw fail(400, 'Choose the staff.');
      if (approverId && ids.includes(approverId)) throw fail(400, 'A person cannot approve their own leave.');
      const { data: before, error: readError } = await db.from('hr_employees').select(`id,${column}`).in('id', ids);
      if (readError) throw readError;
      const { error } = await db.from('hr_employees').update({ [column]: approverId, updated_at: now, updated_by: user.id }).in('id', ids);
      if (error) throw error;
      const changed = (before || []).filter((row: any) => (row[column] || null) !== approverId);
      if (changed.length) await db.from('hr_audit').insert(changed.map((row: any) => ({ employee_id: row.id, action: 'update', changes: { [column]: [row[column] || null, approverId] }, changed_by: user.id })));
      return res.status(200).json({ success: true, updated: ids.length });
    }

    // Staff incentive claims that Clinical Admin has approved and sent to HR (read only), plus claims already submitted and still waiting with Clinical Admin so HR can see what is coming.
    if (req.method === 'GET' && action === 'incentives') {
      const month = text(req.query.month, 7);
      if (month !== 'all' && !/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      // Claims sent to HR, plus those still being filled in or waiting. The form column is new: without it there are no doctor claims.
      const columns = 'id,staff_id,month,branch,entries,status,admin_note,approved_by,submitted_at,decided_at,hr_submitted_at,hr_submitted_by,hr_received_at,hr_received_by,assessment_staff(name,staff_code)';
      const read = async (withForm: boolean) => {
        let query = db.from('incentive_claims').select(withForm ? `${columns},form` : columns);
        query = withForm ? query.or('hr_submitted_at.not.is.null,status.in.(submitted,draft,returned)') : query.not('hr_submitted_at', 'is', null);
        if (month !== 'all') query = query.eq('month', month);
        return await query.order('month', { ascending: false }).order('submitted_at', { ascending: false });
      };
      let { data, error } = await read(true);
      if (error?.code === '42703') ({ data, error } = await read(false));
      if (error?.code === '42703') return res.status(200).json({ claims: [], notSetUp: true });
      if (error) throw error;
      // Drafts and returned claims are shown so HR sees what is being filled in; an empty draft is not worth listing.
      data = (data || []).filter((row: any) => row.hr_submitted_at || row.status === 'submitted' || (row.entries || []).length > 0);
      return res.status(200).json({ extraCodes: await extraIncentiveCodes(db), claims: (data || []).map((row: any) => ({ approver: row.status === 'submitted' && !row.hr_submitted_at ? 'Clinical Admin' : '', id: row.id, form: row.form === 'doctor' ? 'doctor' : 'staff', month: row.month, branch: row.branch, staffName: row.assessment_staff?.name || '', staffCode: row.assessment_staff?.staff_code || '', entries: row.entries || [], status: row.status, adminNote: row.admin_note, approvedBy: row.approved_by, submittedAt: row.submitted_at, decidedAt: row.decided_at, hrSubmittedAt: row.hr_submitted_at, hrSubmittedBy: row.hr_submitted_by, hrReceivedAt: row.hr_received_at, hrReceivedBy: row.hr_received_by || '' })) });
    }
    // The Incentive Allowance summary of a month, one sheet for each branch (the layout HR uses): what each person was paid, by column. The amounts come from the
    // approved incentive claims (staff and doctor forms) sent to HR and from the approved AraCare claims; Bonus, Outstanding payment and Other deduction are typed by
    // HR and kept for the month.
    if (req.method === 'GET' && action === 'incentive_summary') return res.status(200).json(await incentiveSummaryData(db, text(req.query.month, 7)));
    // Incentive > Finance use: what each person is paid for the month (the Nett Payment of the summary), with the bank details, and the Maybank2U bulk file made from it.
    if (req.method === 'GET' && action === 'incentive_finance') {
      const month = text(req.query.month, 7);
      const data = await incentiveRunData(db, month);
      const listed = data.rows.filter((row: any) => row.nett > 0 || row.inFinalPay > 0);
      const ids = listed.map((row: any) => row.id);
      const { data: banks } = ids.length ? await db.from('hr_employees').select('id,bank_name,bank_account,ic_no,passport_no').in('id', ids) : { data: [] as any[] };
      const bankOf = new Map((banks || []).map((row: any) => [row.id, row]));
      const [year, number] = month.split('-').map(Number);
      const paidOn = `${number === 12 ? year + 1 : year}-${String(number === 12 ? 1 : number + 1).padStart(2, '0')}-16`;
      // Who is already marked as paid (the rows staff see under their payslips).
      const { data: paidRows } = ids.length ? await db.from('hr_incentive_pay').select('employee_id,amount,paid_on').eq('claim_month', month).in('employee_id', ids) : { data: [] as any[] };
      const paidOf = new Map((paidRows || []).map((row: any) => [row.employee_id, row]));
      return res.status(200).json({ month, paidOn, sotmUnmatched: data.sotmUnmatched, items: listed.map((row: any) => { const bank: any = bankOf.get(row.id) || {}; return { id: row.id, code: row.code, name: row.name, company: row.company, nett: row.nett, inFinalPay: row.inFinalPay, paid: paidOf.has(row.id) ? { amount: Number((paidOf.get(row.id) as any).amount), on: (paidOf.get(row.id) as any).paid_on } : null, bankName: bank.bank_name || '', bankAccount: bank.bank_account || '', hasId: Boolean(String(bank.ic_no || bank.passport_no || '').trim()) }; }) });
    }
    // Mark the month's incentive as paid: staff then see it under My payslips. The amount is the Nett Payment of the summary at this moment; a person already marked is left alone.
    if (req.method === 'POST' && (action === 'incentive_mark_paid' || action === 'incentive_unmark_paid')) {
      if (profile.role !== 'super_admin' && !access.includes('hr') && !access.includes('finance')) throw fail(403, 'Access restricted.');
      const month = text(body.month, 7), paidOn = text(body.paidOn, 10);
      if (!/^\d{4}-\d{2}$/.test(month) || !isDate(paidOn)) throw fail(400, 'Choose the month and the date paid.');
      const data = await incentiveRunData(db, month);
      const due = data.rows.filter((row: any) => row.nett > 0);
      if (action === 'incentive_unmark_paid') {
        const { error } = await db.from('hr_incentive_pay').delete().eq('claim_month', month).in('employee_id', due.map((row: any) => row.id));
        if (error) throw error;
        await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { incentive_paid: `${month} unmarked`, by: text((user as any)?.email, 120) }, changed_by: user.id }).then(() => null, () => null);
        return res.status(200).json({ unmarked: due.length });
      }
      const { data: already } = await db.from('hr_incentive_pay').select('employee_id').eq('claim_month', month);
      const done = new Set((already || []).map((row: any) => row.employee_id));
      const rows = due.filter((row: any) => !done.has(row.id)).map((row: any) => ({ employee_id: row.id, claim_month: month, amount: row.nett, procedures: 0, paid_on: paidOn, confirmed_by: text((user as any)?.email || '', 120) }));
      if (rows.length) { const { error } = await db.from('hr_incentive_pay').insert(rows); if (error) throw error; }
      return res.status(200).json({ marked: rows.length, paidOn });
    }
    if (req.method === 'GET' && action === 'incentive_bank') {
      const month = text(req.query.month, 7), company = text(req.query.company, 2).toUpperCase(), valueDate = text(req.query.valueDate, 10);
      if (!['KJ', 'SK'].includes(company) || !isDate(valueDate)) throw fail(400, 'Choose the month, the company and the value date.');
      const data = await incentiveRunData(db, month);
      const made = await buildMaybank(db, data.rows.filter((row: any) => row.company === company && row.nett > 0).map((row: any) => ({ employee_id: row.id, net: row.nett })), company, valueDate);
      return res.status(200).json({ file: `MaybankIncentive_${company}_${month}.csv`, csv: made.csv, count: made.count, total: made.total, problems: made.problems });
    }
    // Incentive > SOTM: who is Staff of the Month. Those with a poster (Miscellaneous > SOTM) are ticked already; HR can tick others by hand.
    if (req.method === 'GET' && action === 'incentive_sotm_winners') {
      const month = text(req.query.month, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      const posters = await sotmWinnersFromPosters(db, month);
      const { data: people } = posters.ids.size ? await db.from('hr_employees').select('employee_code,company').in('id', [...posters.ids]) : { data: [] as any[] };
      const poster = { KJ: (people || []).filter((p: any) => p.company === 'KJ').map((p: any) => p.employee_code), SK: (people || []).filter((p: any) => p.company === 'SK').map((p: any) => p.employee_code) };
      return res.status(200).json({ month, amount: await sotmAmount(db, month), manual: await readSotmManual(db, month), poster, unmatched: posters.unmatched });
    }
    if (req.method === 'POST' && action === 'incentive_sotm_winners_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const month = text(body.month, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      const pick = (value: unknown) => (Array.isArray(value) ? value : []).map((item) => text(item, 20)).filter((code) => /^[A-Za-z0-9-]{3,20}$/.test(code)).slice(0, 5);
      const next = { KJ: pick(body.winners?.KJ), SK: pick(body.winners?.SK) };
      const { data: valid } = await db.from('hr_employees').select('employee_code,company').in('employee_code', [...next.KJ, ...next.SK]).eq('status', 'Active');
      const ok = new Set((valid || []).map((row: any) => `${row.company}:${row.employee_code}`));
      const clean = { KJ: next.KJ.filter((code) => ok.has(`KJ:${code}`)), SK: next.SK.filter((code) => ok.has(`SK:${code}`)) };
      const branch = await branchId(db, 'AraOffice HR Private', true);
      const { data: existing } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'sotm_winners').maybeSingle();
      const months = { ...(existing?.payload?.months || {}), [month]: clean };
      const row: any = { branch_id: branch, state_key: 'sotm_winners', payload: { months }, updated_at: now, updated_by: user.id };
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', 'sotm_winners') : await db.from('portal_state').insert(row);
      if (error) throw error;
      return res.status(200).json({ success: true, manual: clean });
    }
    // The amounts HR types for the month (Bonus, Outstanding payment, Other deduction), kept by staff code.
    if (req.method === 'POST' && action === 'incentive_summary_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const month = text(body.month, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      const clean: Record<string, { bonus: number; outstanding: number; deduction: number; sales: number; override?: Record<string, number> }> = {};
      const OVERRIDE_KEYS = ['salesCommission', 'sotm', 'special', 'trainer', 'night', 'care', 'doctor', 'ca', 'other', 'total', 'nett'];
      const n = (value: unknown) => { const v = Math.round(Number(value) * 100) / 100; if (value === '' || value === null || value === undefined) return 0; if (!Number.isFinite(v) || v < 0 || v > 1000000) throw fail(400, 'Each amount must be a number from 0 to 1,000,000.'); return v; };
      for (const [code, value] of Object.entries(body.extras && typeof body.extras === 'object' ? body.extras : {}).slice(0, 500) as [string, any][]) {
        if (!/^[A-Za-z0-9-]{3,20}$/.test(code)) continue;
        const next = { bonus: n(value?.bonus), outstanding: n(value?.outstanding), deduction: n(value?.deduction), sales: n(value?.sales) };
        const override: Record<string, number> = {};
        for (const key of OVERRIDE_KEYS) { const raw = value?.override?.[key]; if (raw === undefined || raw === null || raw === '') continue; const v = Math.round(Number(raw) * 100) / 100; if (!Number.isFinite(v) || v < 0 || v > 1000000) throw fail(400, 'Each amount must be a number from 0 to 1,000,000.'); override[key] = v; }
        if (next.bonus || next.outstanding || next.deduction || next.sales || Object.keys(override).length) clean[code] = Object.keys(override).length ? { ...next, override } : next;
      }
      const branch = await branchId(db, 'AraOffice HR Private', true);
      const { data: existing } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'incentive_summary_extras').maybeSingle();
      const months = { ...(existing?.payload?.months || {}), [month]: clean };
      const row: any = { branch_id: branch, state_key: 'incentive_summary_extras', payload: { months }, updated_at: now, updated_by: user.id };
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', 'incentive_summary_extras') : await db.from('portal_state').insert(row);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }
    // Names taken out of one month's Incentive summary (a list of staff codes for the month; an empty list puts everyone back). Written to the HR history.
    if (req.method === 'POST' && action === 'incentive_summary_remove_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const month = text(body.month, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((code: unknown) => text(code, 20)).filter((code: string) => /^[A-Za-z0-9-]{3,20}$/.test(code)))].slice(0, 200) as string[];
      const branch = await branchId(db, 'AraOffice HR Private', true);
      const { data: existing } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'incentive_summary_removed').maybeSingle();
      const was: string[] = Array.isArray(existing?.payload?.months?.[month]) ? existing.payload.months[month] : [];
      const months = { ...(existing?.payload?.months || {}), [month]: codes };
      const row: any = { branch_id: branch, state_key: 'incentive_summary_removed', payload: { months }, updated_at: now, updated_by: user.id };
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', 'incentive_summary_removed') : await db.from('portal_state').insert(row);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { incentive_summary_removed: [`${month}: ${was.join(', ') || 'none'}`, `${month}: ${codes.join(', ') || 'none'}`] }, changed_by: user.id }).then(() => null, () => null);
      return res.status(200).json({ success: true, removed: codes });
    }
    // Sales commission settings: the rate (%) and each doctor's minimum sales, kept by staff code (they apply to every month).
    if (req.method === 'POST' && action === 'sales_commission_settings_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const rate = Math.round(Number(body.rate) * 100) / 100;
      if (!Number.isFinite(rate) || rate <= 0 || rate > 100) throw fail(400, 'The commission rate must be above 0 and at most 100 (%).');
      const minimums: Record<string, number> = {};
      for (const [code, value] of Object.entries(body.minimums && typeof body.minimums === 'object' ? body.minimums : {}).slice(0, 200) as [string, any][]) {
        if (!/^[A-Za-z0-9-]{3,20}$/.test(code)) continue;
        const amount = Math.round(Number(value) * 100) / 100;
        if (!Number.isFinite(amount) || amount < 0 || amount > 100000000) throw fail(400, 'Each minimum must be a number from 0 upward.');
        minimums[code] = amount;
      }
      const branch = await branchId(db, 'AraOffice HR Private', true);
      const { data: existing } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'sales_commission_settings').maybeSingle();
      const row: any = { branch_id: branch, state_key: 'sales_commission_settings', payload: { rate, minimums }, updated_at: now, updated_by: user.id };
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', 'sales_commission_settings') : await db.from('portal_state').insert(row);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }
    // Incentives HR adds to the staff form or the doctor form (they apply at once). A code is hidden, never deleted, so old claims keep their name.
    if (req.method === 'GET' && action === 'incentive_codes') return res.status(200).json({ extraCodes: await extraIncentiveCodes(db) });
    if (req.method === 'POST' && action === 'incentive_code_save') {
      const form = body.form === 'doctor' ? 'doctor' : 'staff';
      const code = text(body.code, 10).toUpperCase(), name = text(body.name, 120), group = text(body.group, 60);
      const ownAmount = body.ownAmount === true, needsPatient = form === 'staff' && body.needsPatient === true;
      const rate = ownAmount ? 0 : Math.round(Number(body.rate) * 100) / 100;
      if (!/^[A-Z0-9-]{1,10}$/.test(code)) throw fail(400, 'The code can have letters, numbers and a dash, up to 10 characters.');
      if (!name) throw fail(400, 'Type the name of the incentive.');
      if (!group) throw fail(400, 'Choose or type the group.');
      if (!ownAmount && (!Number.isFinite(rate) || rate <= 0 || rate > 2000)) throw fail(400, 'Enter the rate in RM (more than 0, up to 2000).');
      await extraIncentiveCodes(db);
      if (codesOf(form).some((item) => item.code === code)) throw fail(409, `The code ${code} is already used on this form. Choose another code.`);
      const { error } = await db.from('hr_incentive_codes').insert({ form, code, name, rate, group_name: group, own_amount: ownAmount, needs_patient: needsPatient, active: true, created_by: text(user.email || user.id, 120) });
      if (['42P01', 'PGRST205'].includes(error?.code)) throw fail(503, 'Adding incentives is not set up yet. System Admin needs to run the latest database migration first.');
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { incentive_code_added: ['', `${form} ${code} ${name} RM ${rate.toFixed(2)}`] }, changed_by: user.id });
      return res.status(200).json({ extraCodes: await extraIncentiveCodes(db) });
    }
    if (req.method === 'POST' && action === 'incentive_code_active') {
      const id = text(body.id, 60);
      const { error } = await db.from('hr_incentive_codes').update({ active: body.active === true }).eq('id', id);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { incentive_code_active: [body.active === true ? 'hidden' : 'shown', body.active === true ? 'shown' : 'hidden'], id }, changed_by: user.id });
      return res.status(200).json({ extraCodes: await extraIncentiveCodes(db) });
    }
    // AraCare (Care Coordination Allowance): the claims, the staff who may claim, and marking a claim received. A claim the COO has approved arrives here
    // directly (it does not go through Clinical Admin).
    if (req.method === 'GET' && action === 'care_claims') {
      const month = text(req.query.month, 7);
      if (month !== 'all' && !/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      let query = db.from('care_claims').select(CARE_COLUMNS);
      if (month !== 'all') query = query.eq('month', month);
      const { data, error } = await query.order('month', { ascending: false }).limit(300);
      if (error) { if (['42P01', 'PGRST205'].includes(error.code)) return res.status(200).json({ claims: [], notSetUp: true }); throw error; }
      const claims = await withPeople(db, data || []);
      claims.sort((a, b) => b.month.localeCompare(a.month) || (a.staffName || '').localeCompare(b.staffName || ''));
      return res.status(200).json({ claims });
    }
    if (req.method === 'GET' && action === 'care_staff') {
      const { data, error } = await db.from('care_staff').select('staff_id,created_at');
      if (error) { if (['42P01', 'PGRST205'].includes(error.code)) return res.status(200).json({ staff: [], candidates: [], notSetUp: true }); throw error; }
      const { data: people, error: peopleError } = await db.from('hr_employees').select('assessment_staff_id,full_name,employee_code,branch').eq('status', 'Active').not('assessment_staff_id', 'is', null).order('full_name').limit(500);
      if (peopleError) throw peopleError;
      const chosen = new Set((data || []).map((row: any) => row.staff_id));
      const view = (row: any) => ({ id: row.assessment_staff_id, name: row.full_name, code: row.employee_code, branch: row.branch || '' });
      return res.status(200).json({ staff: (people || []).filter((row: any) => chosen.has(row.assessment_staff_id)).map(view), candidates: (people || []).filter((row: any) => !chosen.has(row.assessment_staff_id)).map(view) });
    }
    if (req.method === 'POST' && action === 'care_staff_save') {
      const staffId = text(body.staffId, 60);
      if (!/^[0-9a-f-]{36}$/i.test(staffId)) throw fail(400, 'Choose a staff member.');
      const { error } = body.on === false ? await db.from('care_staff').delete().eq('staff_id', staffId) : await db.from('care_staff').upsert({ staff_id: staffId, added_by: text(user.email || user.id, 120) });
      if (['42P01', 'PGRST205'].includes(error?.code)) throw fail(503, 'AraCare is not set up yet. System Admin needs to run the latest database migration first.');
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { aracare_staff: [body.on === false ? 'allowed' : '', body.on === false ? '' : 'allowed'], staff_id: staffId }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    if (req.method === 'POST' && action === 'care_receive') {
      const id = text(body.id, 60), by = text(body.by, 80);
      if (body.received !== false && !by) throw fail(400, 'Enter your name.');
      const { data: claim, error } = await db.from('care_claims').select('id,status,hr_submitted_at').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!claim || claim.status !== 'approved' || !claim.hr_submitted_at) throw fail(409, 'This claim has not been approved by the COO yet.');
      const { error: saveError } = await db.from('care_claims').update(body.received === false ? { hr_received_at: null, hr_received_by: '' } : { hr_received_at: now, hr_received_by: by }).eq('id', id);
      if (saveError) throw saveError;
      return res.status(200).json({ success: true });
    }
    // HR corrects a claim's month (e.g. sent in November but really for October) and amount.
    if (req.method === 'POST' && action === 'care_edit') {
      const id = text(body.id, 60), month = text(body.month, 7), amount = Math.round(Number(body.amount) * 100) / 100;
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw fail(400, 'Choose a valid month.');
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000) throw fail(400, 'Enter an amount in RM (more than 0, up to 1000).');
      const { data: claim, error } = await db.from('care_claims').select('id,month,amount').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!claim) throw fail(404, 'Claim not found.');
      const { error: saveError } = await db.from('care_claims').update({ month, amount }).eq('id', id);
      if (saveError?.code === '23505') throw fail(409, 'This staff member already has an AraCare claim for that month.');
      if (saveError) throw saveError;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { aracare_claim: [`${claim.month} RM${claim.amount}`, `${month} RM${amount}`], claim_id: id }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    // The incentive rates: the memo's rate for each code and the changes HR has set, with the date each one starts.
    if (req.method === 'GET' && action === 'incentive_rates') return res.status(200).json({ changes: await incentiveRateChanges(db), today: new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10) });
    // HR sets a new rate for one or more codes from the 1st of a month (this month or later). Entries already added keep the rate they were saved with.
    if (req.method === 'POST' && action === 'incentive_rate_set') {
      const wanted: string[] = [...new Set<string>((Array.isArray(body.codes) ? body.codes : [body.code]).map((item: unknown) => text(item, 10)).filter(Boolean))].slice(0, 60);
      const form = body.form === 'doctor' ? 'doctor' : 'staff';
      await extraIncentiveCodes(db);
      const codes = wanted.map((item) => codesOf(form).find((code) => code.code === item));
      if (!codes.length || codes.some((code) => !code || code.ownAmount)) throw fail(400, 'Choose codes that have a fixed rate.');
      const rate = Math.round(Number(body.rate) * 100) / 100;
      if (!Number.isFinite(rate) || rate <= 0 || rate > 2000) throw fail(400, 'Enter the new rate in RM (more than 0, up to 2000).');
      const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      if (!isDate(body.effectiveFrom) || !body.effectiveFrom.endsWith('-01') || body.effectiveFrom.slice(0, 7) < today.slice(0, 7)) throw fail(400, 'Choose the month the new rate starts, this month or later.');
      const { error } = await db.from('hr_incentive_rates').upsert(codes.map((code) => ({ form, code: code!.code, rate, effective_from: body.effectiveFrom, set_by: text(user.email || user.id, 120) })), { onConflict: 'form,code,effective_from' });
      if (['42P01', 'PGRST205', '42703', '42P10'].includes(error?.code)) throw fail(503, 'Rate changes are not set up yet. System Admin needs to run the latest database migration first.');
      if (error) throw error;
      return res.status(200).json({ success: true, updated: codes.length });
    }
    // HR cancels a change that has not started yet.
    if (req.method === 'POST' && action === 'incentive_rate_delete') {
      const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
      const { error } = await db.from('hr_incentive_rates').delete().eq('id', text(body.id, 60)).gt('effective_from', today);
      if (error) throw error;
      return res.status(200).json({ success: true });
    }
    // The red numbers on the HR menu: what is waiting for HR to decide or receive. A part whose table or column is not set up yet counts as zero.
    if (req.method === 'GET' && action === 'hr_badges') {
      const count = async (work: () => PromiseLike<{ count: number | null; error: any }>) => { try { const { count: total, error } = await work(); return error ? 0 : total || 0; } catch { return 0; } };
      // Performance Reviews: everything waiting on HR = submitted reviews not received yet + reminders that are due soon (the 'Due soon' status only, not upcoming or overdue).
      const reminderDue = await loadReviewReminders(db).then((result: any) => (result.reminders || []).filter((item: any) => item.status === 'due').length, () => 0);
      const [leave, reviews, claimsToReceive, careToReceive, requestsWaiting] = await Promise.all([
        count(() => db.from('hr_leave_requests').select('id', { count: 'exact', head: true }).eq('status', 'supervisor_approved')),
        count(() => db.from('hr_reviews').select('id', { count: 'exact', head: true }).eq('status', 'submitted').is('hr_received_on', null)),
        count(() => db.from('incentive_claims').select('id', { count: 'exact', head: true }).not('hr_submitted_at', 'is', null).is('hr_received_at', null)),
        count(() => db.from('care_claims').select('id', { count: 'exact', head: true }).eq('status', 'approved').is('hr_received_at', null)),
        db.from('hr_attendance_requests').select('reason').eq('status', 'supervisor_approved').limit(500).then((result: any) => result.error ? [] : result.data || [], () => []),
      ]);
      const missed = (requestsWaiting as any[]).filter((row) => /^forgot to clock/i.test(String(row.reason || '').trim())).length;
      return res.status(200).json({ leave, reviews: reviews + reminderDue, incentive: claimsToReceive + careToReceive, attendanceMissed: missed, attendanceOt: (requestsWaiting as any[]).length - missed });
    }
    // HR > Miscellaneous: important links, posters and notes that HR keeps for itself (and shares by WhatsApp).
    // The department letterheads of Create Memo: the e-mail and phone printed beside the company details for each department (HR, Operation, Admin, Finance ...). They are kept here,
    // not in the code (the repository is public), and every HR officer sees the same list.
    if (req.method === 'GET' && action === 'memo_letterheads') {
      const branch = await branchId(db, 'AraOffice HR Private', false);
      const { data } = branch ? await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'memo_letterheads').maybeSingle() : { data: null };
      return res.status(200).json({ departments: Array.isArray(data?.payload?.departments) ? data.payload.departments : [] });
    }
    if (req.method === 'POST' && action === 'memo_letterheads_save') {
      const list: any[] = Array.isArray(body.departments) ? body.departments.slice(0, 12) : [];
      const departments = list.map((item, index) => ({ id: text(item?.id, 30).toLowerCase().replace(/[^a-z0-9-]/g, '') || `dept${index + 1}`, label: text(item?.label, 60), email: text(item?.email, 80), phone: text(item?.phone, 60) })).filter((item) => item.label);
      const branch = await branchId(db, 'AraOffice HR Private', true);
      const row: any = { branch_id: branch, state_key: 'memo_letterheads', payload: { departments }, updated_at: new Date().toISOString(), updated_by: user.id };
      const { data: existing } = await db.from('portal_state').select('state_key').eq('branch_id', branch).eq('state_key', 'memo_letterheads').maybeSingle();
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', 'memo_letterheads') : await db.from('portal_state').insert(row);
      if (error) throw error;
      return res.status(200).json({ success: true, departments });
    }
    if (req.method === 'GET' && action === 'misc_list') {
      const { data, error } = await db.from('hr_misc_items').select('id,kind,title,url,body,file_name,content_type,size_bytes,created_by,created_at,updated_at,due_on,done').order('created_at', { ascending: false }).limit(500);
      if (error) { if (['42P01', 'PGRST205'].includes(error.code)) return res.status(200).json({ items: [], notSetUp: true }); throw error; }
      return res.status(200).json({ items: (data || []).map((row: any) => ({ id: row.id, kind: row.kind, title: row.title, url: row.url, body: row.body, fileName: row.file_name, contentType: row.content_type, sizeBytes: row.size_bytes, createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at, dueOn: row.due_on || null, done: Boolean(row.done) })) });
    }
    // A link, a print link or a note: add one, or change one that exists. A note can have a due date (it then shows on the HR calendar).
    if (req.method === 'POST' && action === 'misc_save') {
      const kind = ['note', 'print'].includes(body.kind) ? String(body.kind) : 'link';
      const title = text(body.title, 120);
      if (!title) throw fail(400, 'Enter a title.');
      const url = kind === 'note' ? '' : text(body.url, 600);
      // Only web addresses: anything else (such as javascript:) could run code when the link is clicked.
      if (kind !== 'note' && !/^https?:\/\/[^\s]+$/i.test(url)) throw fail(400, 'Enter the link starting with https:// or http://.');
      const dueOn = kind === 'note' && body.dueOn ? String(body.dueOn) : null;
      if (dueOn && !isDate(dueOn)) throw fail(400, 'Choose a valid due date.');
      const row = { kind, title, url, body: text(body.body, 5000), due_on: dueOn, updated_at: now };
      const id = text(body.id, 60);
      const { error } = id
        ? await db.from('hr_misc_items').update(row).eq('id', id).eq('kind', kind)
        : await db.from('hr_misc_items').insert({ ...row, created_by: text(user.email || user.id, 120) });
      if (error) { if (error.code === '42703' || error.code === '23514') throw fail(503, 'This part is not set up yet. System Admin needs to run the latest database migration first.'); throw error; }
      return res.status(200).json({ success: true });
    }
    // A note done (or not done): a done note leaves the HR calendar.
    if (req.method === 'POST' && action === 'misc_note_done') {
      const { error } = await db.from('hr_misc_items').update({ done: body.done === true, updated_at: now }).eq('id', text(body.id, 60)).eq('kind', 'note');
      if (error) throw error;
      return res.status(200).json({ success: true });
    }
    // A poster (an image) or a file to print (a PDF or an image), up to 3 MB, kept in private storage.
    if (req.method === 'POST' && action === 'misc_poster_upload') {
      const fileKind = body.kind === 'print' ? 'print' : 'poster';
      const title = text(body.title, 120);
      if (!title) throw fail(400, 'Enter a title for the poster.');
      const { fileName, buffer, contentType, path } = readMiscFile(body, fileKind);
      const { error: uploadError } = await db.storage.from('hr-misc').upload(path, buffer, { contentType, upsert: false });
      if (uploadError) throw uploadError;
      const { error } = await db.from('hr_misc_items').insert({ kind: fileKind, title, body: text(body.body, 2000), file_path: path, file_name: fileName || title, content_type: contentType, size_bytes: buffer.length, created_by: text(user.email || user.id, 120) });
      if (error) { await db.storage.from('hr-misc').remove([path]); throw error; }
      return res.status(200).json({ success: true });
    }
    // Edit a poster or a file to print: its title and message, and optionally a new file in place of the old one.
    if (req.method === 'POST' && action === 'misc_file_update') {
      const { data: row, error } = await db.from('hr_misc_items').select('id,kind,file_path').eq('id', text(body.id, 60)).in('kind', ['poster', 'print']).maybeSingle();
      if (error) throw error;
      if (!row) throw fail(404, 'Not found.');
      const title = text(body.title, 120);
      if (!title) throw fail(400, 'Enter a title.');
      const patch: Record<string, unknown> = { title, body: text(body.body, 2000), updated_at: now };
      let newPath = '';
      if (body.base64) {
        const file = readMiscFile(body, row.kind);
        const { error: uploadError } = await db.storage.from('hr-misc').upload(file.path, file.buffer, { contentType: file.contentType, upsert: false });
        if (uploadError) throw uploadError;
        newPath = file.path;
        Object.assign(patch, { file_path: file.path, file_name: file.fileName || title, content_type: file.contentType, size_bytes: file.buffer.length });
      }
      const { error: saveError } = await db.from('hr_misc_items').update(patch).eq('id', row.id);
      if (saveError) { if (newPath) await db.storage.from('hr-misc').remove([newPath]); throw saveError; }
      if (newPath && row.file_path) await db.storage.from('hr-misc').remove([row.file_path]);
      return res.status(200).json({ success: true });
    }
    // The poster itself, sent to the page so it can be shown, downloaded or shared (the share sheet needs the file).
    if (req.method === 'GET' && action === 'misc_poster_get') {
      const { data: row, error } = await db.from('hr_misc_items').select('file_path,file_name,content_type').eq('id', text(req.query.id, 60)).in('kind', ['poster', 'print']).maybeSingle();
      if (error) throw error;
      if (!row) throw fail(404, 'Poster not found.');
      const { data: file, error: downloadError } = await db.storage.from('hr-misc').download(row.file_path);
      if (downloadError || !file) throw fail(404, 'The poster file could not be found.');
      return res.status(200).json({ fileName: row.file_name, contentType: row.content_type, base64: Buffer.from(await file.arrayBuffer()).toString('base64') });
    }
    if (req.method === 'POST' && action === 'misc_delete') {
      const { data: row, error } = await db.from('hr_misc_items').select('id,kind,file_path').eq('id', text(body.id, 60)).maybeSingle();
      if (error) throw error;
      if (!row) throw fail(404, 'Not found.');
      if (row.file_path) await db.storage.from('hr-misc').remove([row.file_path]);
      const { error: deleteError } = await db.from('hr_misc_items').delete().eq('id', row.id);
      if (deleteError) throw deleteError;
      return res.status(200).json({ success: true });
    }
    // HR marks sent incentive claims as received (or undoes it).
    if (req.method === 'POST' && (action === 'incentive_receive' || action === 'incentive_unreceive')) {
      const ids: string[] = (Array.isArray(body.ids) ? body.ids : []).map((id: unknown) => text(id, 60)).filter(Boolean).slice(0, 500);
      if (!ids.length) throw fail(400, 'Choose the claims.');
      const by = text(body.by, 80);
      if (action === 'incentive_receive' && !by) throw fail(400, 'Enter your name.');
      const patch = action === 'incentive_receive' ? { hr_received_at: now, hr_received_by: by } : { hr_received_at: null, hr_received_by: '' };
      // Pick the claims that can change first, then update them by id (a filter on the changed column would
      // hide the updated rows from the result).
      let pick: any = db.from('incentive_claims').select('id').in('id', ids).not('hr_submitted_at', 'is', null);
      pick = action === 'incentive_receive' ? pick.is('hr_received_at', null) : pick.not('hr_received_at', 'is', null);
      const { data: eligible, error: pickError } = await pick;
      if (pickError) throw pickError;
      const target = (eligible || []).map((row: any) => row.id);
      if (target.length) { const { error } = await db.from('incentive_claims').update(patch).in('id', target); if (error) throw error; }
      const data = target;
      return res.status(200).json({ success: true, updated: (data || []).length });
    }

    // HR deletes a leave request (a mistake, or leave that is no longer wanted). If the app had already taken the days
    // off the balance (approved and not imported from Infotech), they go back on it. The deletion is written to the
    // person's HR history. Approving and rejecting stay in Individual Sign In.
    if (req.method === 'POST' && action === 'leave_delete') {
      const { data: request, error: readError } = await db.from('hr_leave_requests').select('*').eq('id', text(body.id, 60)).maybeSingle();
      if (readError) throw readError;
      if (!request) throw fail(404, 'This request no longer exists.');
      const sourceYear = Number(String(request.start_date).slice(0, 4));
      const { data: closed, error: closureError } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', sourceYear + 1).maybeSingle();
      if (closureError) throw closureError;
      if (closed) throw fail(409, `The ${sourceYear} leave year is closed. Its requests can no longer be changed.`);
      const fromInfotech = String(request.decision_note || '').startsWith('Imported from Infotech');
      let restored = 0;
      if (request.status === 'approved' && !fromInfotech) {
        // The balance was taken off the newest year of the leave group at approval: put the days back there.
        const { data: rows } = await db.from('hr_leave_balances').select('id,taken,balance').eq('employee_id', request.employee_id).eq('leave_group', request.leave_group).eq('year', ['UL', 'HOSP', 'MARRG', 'HAJUMR'].includes(request.leave_group) ? 0 : Number(String(request.start_date).slice(0, 4))).limit(1);
        if (rows?.length) { restored = Number(request.days); const { error } = await db.from('hr_leave_balances').update({ taken: Math.max(0, Number(rows[0].taken) - restored), balance: Number(rows[0].balance) + restored, updated_at: now }).eq('id', rows[0].id); if (error) throw error; }
      }
      await removeLeaveFiles(db, request.id);
      const { error: deleteError } = await db.from('hr_leave_requests').delete().eq('id', request.id);
      if (deleteError) throw deleteError;
      const summary = `${request.leave_type} ${request.start_date}${request.end_date !== request.start_date ? ` to ${request.end_date}` : ''}, ${Number(request.days)} day(s), ${request.status}${fromInfotech ? ', imported from Infotech' : ''}`;
      await db.from('hr_audit').insert({ employee_id: request.employee_id, action: 'delete', changes: { leave_request: [summary, 'deleted by HR'], ...(restored ? { balance_returned: [`${restored} day(s)`, request.leave_group] } : {}) }, changed_by: user.id });
      return res.status(200).json({ success: true, restored });
    }

    // Leave management by person: a card per staff member with their balances, and one person's balances and history.
    if (req.method === 'GET' && action === 'leave_staff') {
      await ensureLeaveSetup(db, user.id, now);
      const { data: people, error } = await db.from('hr_employees').select('id,company,employee_code,full_name,designation,status').order('company').order('full_name').limit(1000);
      if (error) throw error;
      const ids = (people || []).map((p: any) => p.id);
      const [{ data: balances }, { data: open }] = await Promise.all([
        db.from('hr_leave_balances').select('employee_id,leave_group,year,eligible,brought_forward,credit,earn,resignation_earned,forfeit,total,taken,balance').in('employee_id', ids).in('leave_group', ['AL', 'ML', 'UL', 'HOSP', 'MARRG', 'HAJUMR']).limit(8000),
        db.from('hr_leave_requests').select('employee_id').in('status', ['pending', 'supervisor_approved']).limit(2000),
      ]);
      const latest = (employee: string, group: string) => (balances || []).filter((b: any) => b.employee_id === employee && b.leave_group === group).sort((a: any, b: any) => b.year - a.year)[0];
      const waiting = new Map<string, number>(); for (const row of open || []) waiting.set(row.employee_id, (waiting.get(row.employee_id) || 0) + 1);
      const pick = (b: any) => b ? { year: b.year, eligible: Number(b.eligible), total: Number(b.total), taken: Number(b.taken), balance: Number(b.balance) } : null;
      return res.status(200).json({ staff: (people || []).map((p: any) => ({ id: p.id, company: p.company, code: p.employee_code, name: p.full_name, designation: p.designation, status: p.status, al: pick(latest(p.id, 'AL')), ml: pick(latest(p.id, 'ML')), others: ['UL', 'HOSP', 'MARRG', 'HAJUMR'].map((group) => { const b = latest(p.id, group); return b ? { group, eligible: Number(b.eligible), taken: Number(b.taken), balance: Number(b.balance) } : null; }).filter(Boolean), waiting: waiting.get(p.id) || 0 })) });
    }
    // GCR report (Gantian Cuti Rehat): per person, the credit that burns, the days to pay and what carries forward.
    if (req.method === 'GET' && action === 'leave_gcr') {
      const year = /^\d{4}$/.test(String(req.query.year)) ? Number(req.query.year) : Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
      const company = ['KJ', 'SK'].includes(String(req.query.company)) ? String(req.query.company) : '';
      let peopleQuery = db.from('hr_employees').select('id,company,employee_code,full_name,designation,join_date,leave_policy').eq('status', 'Active').order('company').order('employee_code').limit(1000);
      if (company) peopleQuery = peopleQuery.eq('company', company);
      const { data: people, error } = await peopleQuery;
      if (error) throw error;
      const ids = (people || []).map((p: any) => p.id);
      const { data: balances, error: balanceError } = ids.length ? await db.from('hr_leave_balances').select('employee_id,eligible,brought_forward,credit,taken,balance').in('employee_id', ids).eq('leave_group', 'AL').eq('year', year).limit(4000) : { data: [], error: null };
      if (balanceError) throw balanceError;
      const settings = await loadGcrSettings(db), choices = await loadGcrChoices(db, year);
      const rows = (people || []).map((p: any) => {
        const b: any = (balances || []).find((x: any) => x.employee_id === p.id);
        // The same fallback Year End uses until HR sets the leave category: 15 or more eligible days means Admin.
        const track = p.leave_policy || (b && Number(b.eligible) >= 15 ? 'admin' : 'clinical');
        return { id: p.id, company: p.company, code: p.employee_code, name: p.full_name, designation: p.designation || '', track, balance: b ? Number(b.balance) : null, chosen: choices.get(p.id) || 0, gcr: b ? gcrFor(b, track, settings, choices.get(p.id) || 0) : null };
      });
      return res.status(200).json({ year, settings, rows });
    }
    // HR edits the GCR rules in the system.
    if (req.method === 'GET' && action === 'leave_gcr_settings') return res.status(200).json({ settings: await loadGcrSettings(db) });
    if (req.method === 'POST' && action === 'leave_gcr_settings_save') {
      const pick = (value: unknown, label: string, max: number) => { const n = Number(value); if (!Number.isFinite(n) || n < 0 || n > max || Math.round(n * 100) !== n * 100) throw fail(400, `${label} must be a number from 0 to ${max}.`); return n; };
      const next = { min_used_percent: pick(body.minUsedPercent, 'The share of eligible leave to be used', 100), max_days: pick(body.maxDays, 'The most days that can be paid', 60), carry_admin: pick(body.carryAdmin, 'The Admin carry-forward limit', 366), carry_clinical: pick(body.carryClinical, 'The Operation carry-forward limit', 366), carry_parttime: pick(body.carryParttime, 'The Part-time carry-forward limit', 366) };
      const before = await loadGcrSettings(db);
      const { error } = await db.from('hr_gcr_settings').upsert({ id: 1, ...next, updated_by: user.id, updated_at: now });
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { gcr_settings: [before, { minUsedPercent: next.min_used_percent, maxDays: next.max_days, carry: { admin: next.carry_admin, clinical: next.carry_clinical, parttime: next.carry_parttime } }] }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    // Management approval at Year End: HR sets (or clears) how many days a staff member carries forward, and why.
    if (req.method === 'POST' && action === 'leave_carry_override') {
      const id = text(body.employeeId, 60), year = Number(body.year), note = text(body.note, 200);
      if (!id || !Number.isInteger(year)) throw fail(400, 'Choose the staff member and year.');
      const { data: closed } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', year + 1).maybeSingle();
      if (closed) throw fail(409, `The ${year} leave year is closed.`);
      const clear = body.days === null || body.days === '' || body.days === undefined;
      const days = clear ? null : Number(body.days);
      if (!clear && (!Number.isFinite(days) || (days as number) < 0 || (days as number) > 100 || Math.round((days as number) * 100) !== (days as number) * 100)) throw fail(400, 'Days carried forward must be a number from 0 to 100.');
      const { data: existing } = await db.from('hr_gcr_choices').select('days_paid').eq('employee_id', id).eq('year', year).maybeSingle();
      const { error } = await db.from('hr_gcr_choices').upsert({ employee_id: id, year, days_paid: Number(existing?.days_paid || 0), carry_override: days, note: clear ? '' : note, decided_by: user.id, decided_at: now });
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { year_end_carry_forward: [null, days], year_end_note: [null, clear ? '' : note] }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }
    // The staff member's choice: how many of their payable days to be paid (0 = carry everything forward).
    if (req.method === 'POST' && action === 'leave_gcr_choice') {
      const id = text(body.employeeId, 60), year = Number(body.year), days = Number(body.days);
      if (!id || !Number.isInteger(year)) throw fail(400, 'Choose the staff member and year.');
      if (!Number.isFinite(days) || days < 0 || Math.round(days * 100) !== days * 100) throw fail(400, 'Days must be 0 or more.');
      const { data: closed } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', year + 1).maybeSingle();
      if (closed) throw fail(409, `The ${year} leave year is closed.`);
      const [{ data: person }, { data: balance }] = await Promise.all([db.from('hr_employees').select('leave_policy').eq('id', id).maybeSingle(), db.from('hr_leave_balances').select('eligible,brought_forward,credit,taken').eq('employee_id', id).eq('leave_group', 'AL').eq('year', year).maybeSingle()]);
      if (!balance) throw fail(404, `No ${year} Annual Leave balance for this staff member.`);
      const settings = await loadGcrSettings(db);
      const info = gcrFor(balance, person?.leave_policy || (Number(balance.eligible) >= 15 ? 'admin' : 'clinical'), settings);
      if (days > info.maxPay) throw fail(400, info.qualifies ? `At most ${info.maxPay} day(s) can be paid for this staff member.` : `This staff member used ${info.percentUsed}% of their eligible leave, below the ${settings.minUsedPercent}% needed, so no days can be paid.`);
      const { error } = await db.from('hr_gcr_choices').upsert({ employee_id: id, year, days_paid: days, decided_by: user.id, decided_at: now });
      if (error) throw error;
      return res.status(200).json({ success: true });
    }
    // Credit Annual Leave Report: every credit HR gave in a period, per person (from hr_leave_credits).
    if (req.method === 'GET' && action === 'leave_credit_report') {
      const iso = /^\d{4}-\d{2}-\d{2}$/;
      const year = new Date().getFullYear();
      const from = iso.test(String(req.query.from)) ? String(req.query.from) : `${year}-01-01`;
      const to = iso.test(String(req.query.to)) ? String(req.query.to) : `${year}-12-31`;
      const company = ['KJ', 'SK'].includes(String(req.query.company)) ? String(req.query.company) : '';
      const { data: credits, error } = await db.from('hr_leave_credits').select('id,employee_id,credit_date,days,remarks,source').gte('credit_date', from).lte('credit_date', to).order('credit_date').limit(5000);
      if (error) throw error;
      const ids = [...new Set((credits || []).map((row: any) => row.employee_id))];
      const { data: people } = ids.length ? await db.from('hr_employees').select('id,company,employee_code,full_name').in('id', ids) : { data: [] };
      const who = new Map((people || []).map((p: any) => [p.id, p]));
      const rows = (people || []).filter((p: any) => !company || p.company === company).sort((a: any, b: any) => a.company.localeCompare(b.company) || a.employee_code.localeCompare(b.employee_code)).map((p: any) => ({
        id: p.id, company: p.company, code: p.employee_code, name: p.full_name,
        credits: (credits || []).filter((row: any) => row.employee_id === p.id).map((row: any) => ({ id: row.id, date: row.credit_date, days: Number(row.days), remarks: row.remarks, source: row.source })),
      }));
      return res.status(200).json({ from, to, people: rows, known: who.size });
    }
    // Give Annual Leave credit to one or more staff: adds to this year's AL credit and records each grant.
    if (req.method === 'POST' && action === 'leave_credit_add') {
      const staffIds: string[] = Array.isArray(body.employeeIds) ? body.employeeIds.map((id: unknown) => text(id, 60)).filter(Boolean) : [];
      const days = Number(body.days), remarks = text(body.remarks, 160), date = text(body.date, 10);
      if (!staffIds.length) throw fail(400, 'Choose at least one staff member.');
      if (staffIds.length > 200) throw fail(400, 'Choose 200 staff or fewer at a time.');
      if (!Number.isFinite(days) || days <= 0 || days > 30 || Math.round(days * 100) !== days * 100) throw fail(400, 'Days must be a number from 0.01 to 30.');
      if (!remarks) throw fail(400, 'Write what the credit is for (for example CREDIT AL PH RAYA).');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail(400, 'Choose the credit date.');
      const year = Number(date.slice(0, 4));
      const { data: closed, error: closedError } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', year + 1).maybeSingle();
      if (closedError) throw closedError;
      if (closed) throw fail(409, `The ${year} leave year is closed and its balances are locked.`);
      const { data: balances, error: balanceError } = await db.from('hr_leave_balances').select('employee_id,eligible,brought_forward,credit,earn,forfeit').in('employee_id', staffIds).eq('leave_group', 'AL').eq('year', year);
      if (balanceError) throw balanceError;
      const have = new Map((balances || []).map((b: any) => [b.employee_id, b]));
      const missing = staffIds.filter((id) => !have.has(id));
      if (missing.length) {
        const { data: names } = await db.from('hr_employees').select('full_name').in('id', missing);
        throw fail(409, `No ${year} Annual Leave balance yet for: ${(names || []).map((n: any) => n.full_name).join(', ')}. Set up their balance first (HR > Leave > Staff leave).`);
      }
      for (const id of staffIds) {
        const b: any = have.get(id);
        await saveLeaveBalance(db, user.id, now, id, 'AL', year, { eligible: Number(b.eligible), brought_forward: Number(b.brought_forward), credit: Math.round((Number(b.credit) + days) * 100) / 100, earn: Number(b.earn), forfeit: Number(b.forfeit) });
      }
      const { error: insertError } = await db.from('hr_leave_credits').insert(staffIds.map((id) => ({ employee_id: id, leave_group: 'AL', credit_date: date, days, remarks, source: 'AraOffice', created_by: user.id })));
      if (insertError) throw insertError;
      return res.status(200).json({ success: true, count: staffIds.length });
    }
    // Undo a credit given by mistake: takes the days back off this year's AL credit and removes the record.
    if (req.method === 'POST' && action === 'leave_credit_delete') {
      const id = text(body.id, 60);
      const { data: row, error } = await db.from('hr_leave_credits').select('id,employee_id,credit_date,days').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!row) throw fail(404, 'Credit not found.');
      const year = Number(String(row.credit_date).slice(0, 4));
      const { data: closed } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', year + 1).maybeSingle();
      if (closed) throw fail(409, `The ${year} leave year is closed and its balances are locked.`);
      const { data: b } = await db.from('hr_leave_balances').select('eligible,brought_forward,credit,earn,forfeit').eq('employee_id', row.employee_id).eq('leave_group', 'AL').eq('year', year).maybeSingle();
      if (b) await saveLeaveBalance(db, user.id, now, row.employee_id, 'AL', year, { eligible: Number(b.eligible), brought_forward: Number(b.brought_forward), credit: Math.max(0, Math.round((Number(b.credit) - Number(row.days)) * 100) / 100), earn: Number(b.earn), forfeit: Number(b.forfeit) });
      const { error: deleteError } = await db.from('hr_leave_credits').delete().eq('id', id);
      if (deleteError) throw deleteError;
      return res.status(200).json({ success: true });
    }
    // Files for leave HR enters (a medical certificate received by WhatsApp, for example): uploaded first, then named in `leave_hr_apply`.
    if (req.method === 'POST' && action === 'leave_attachment_upload') {
      const { count } = await db.from('hr_leave_attachments').select('id', { count: 'exact', head: true }).eq('uploaded_by', 'hr').is('request_id', null);
      if ((count || 0) >= MAX_FILES * 3) throw fail(429, 'Too many files are waiting. Enter the leave first.');
      return res.status(200).json({ file: await storeLeaveFile(db, { employeeId: null, fileName: body.fileName, base64: body.data, uploadedBy: 'hr' }) });
    }
    // HR adds a file (for example a medical certificate that arrived later) to a leave request that already exists. The file is uploaded first with `leave_attachment_upload`.
    if (req.method === 'POST' && action === 'leave_attachment_add') {
      const requestId = text(body.requestId, 60);
      const ids: string[] = [...new Set<string>((Array.isArray(body.attachmentIds) ? body.attachmentIds : []).map((id: unknown) => text(id, 60)).filter(Boolean))];
      if (!requestId || !ids.length) throw fail(400, 'Choose the file to add.');
      const { data: request, error: requestError } = await db.from('hr_leave_requests').select('id,employee_id,leave_type,start_date').eq('id', requestId).maybeSingle();
      if (requestError) throw requestError;
      if (!request) throw fail(404, 'That leave request was not found.');
      const { count } = await db.from('hr_leave_attachments').select('id', { count: 'exact', head: true }).eq('request_id', requestId);
      if ((count || 0) + ids.length > MAX_FILES) throw fail(400, `A leave request can have up to ${MAX_FILES} files.`);
      await attachLeaveFiles(db, requestId, request.employee_id, ids, true, 'hr');
      await db.from('hr_audit').insert({ employee_id: request.employee_id, action: 'update', changes: { leave_file_added: `${request.leave_type} ${request.start_date}, ${ids.length} file(s)`, by: user?.email || 'HR' } });
      return res.status(200).json({ success: true });
    }
    // HR can open or download any leave file; the link works for one minute.
    if (req.method === 'GET' && action === 'leave_attachment_url') {
      const { data: file, error: fileError } = await db.from('hr_leave_attachments').select('*').eq('id', text(req.query.id, 60)).maybeSingle();
      if (fileError) throw fileError;
      if (!file) throw fail(404, 'File not found.');
      return res.status(200).json({ url: await leaveFileLink(db, file, String(req.query.download) === '1'), name: file.file_name });
    }
    // HR enters leave for one or many staff (as in Infotech's Leave Application on Behalf and Batch Leave). It is approved straight away and
    // comes off the balance. With `preview` nothing is saved: each person's days, balance and any problem are returned.
    if (req.method === 'POST' && action === 'leave_hr_apply') {
      const type = LEAVE_TYPES[text(body.type, 10)];
      if (!type) throw fail(400, 'Choose the type of leave.');
      const ids: string[] = [...new Set<string>((Array.isArray(body.employeeIds) ? body.employeeIds : []).map((id: unknown) => text(id, 60)).filter(Boolean))];
      if (!ids.length) throw fail(400, 'Choose at least one staff member.');
      if (ids.length > 100) throw fail(400, 'Choose 100 staff or fewer at a time.');
      const start = isoDate(body.start), end = isoDate(body.end || body.start);
      if (!start || !end) throw fail(400, 'Choose the dates.');
      if (end < start) throw fail(400, 'The end date is before the start date.');
      if (start.slice(0, 4) !== end.slice(0, 4)) throw fail(400, 'Enter separate leave for dates in different leave years.');
      if (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`) > 90 * 86400000) throw fail(400, 'That is more than 90 days. Split it into shorter leave.');
      const reason = text(body.reason, 500);
      if (reason.length < 2) throw fail(400, 'Write the reason for the leave.');
      const half = body.half === 'AM' || body.half === 'PM' ? body.half : null;
      if (half && !type.half) throw fail(400, `${type.name} cannot be taken as half a day.`);
      if (half && start !== end) throw fail(400, 'A half day is for a single date.');
      const year = Number(start.slice(0, 4));
      const { data: closed, error: closedError } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', year + 1).maybeSingle();
      if (closedError) throw closedError;
      if (closed) throw fail(409, `The ${year} leave year is closed. Its leave can no longer be changed.`);
      const preview = body.preview === true, allowOver = body.allowOver === true;
      const attachmentIds: string[] = [...new Set<string>((Array.isArray(body.attachmentIds) ? body.attachmentIds : []).map((id: unknown) => text(id, 60)).filter(Boolean))].slice(0, MAX_FILES);
      if (!preview && ATTACHMENT_REQUIRED_FOR.has(text(body.type, 10)) && !attachmentIds.length && body.skipAttachment !== true) throw fail(400, 'Medical leave needs the medical certificate attached. If HR is entering it without one, tick "No attachment".');
      let attachedFirst = false;
      const byName = user?.email || 'HR';
      const { data: people, error: peopleError } = await db.from('hr_employees').select('id,full_name,employee_code,company,status,join_date,resign_date,work_days,holiday_group').in('id', ids);
      if (peopleError) throw peopleError;
      const results: { id: string; name: string; code: string; ok: boolean; days?: number; balanceAfter?: number | null; error?: string }[] = [];
      for (const id of ids) {
        const person: any = (people || []).find((p: any) => p.id === id);
        if (!person) { results.push({ id, name: 'Unknown staff', code: '', ok: false, error: 'Staff member not found.' }); continue; }
        const base = { id, name: person.full_name, code: person.employee_code };
        try {
          if (person.status !== 'Active') throw fail(400, 'This staff member is not active.');
          const workDays: number[] = Array.isArray(person.work_days) && person.work_days.length ? person.work_days : [1, 2, 3, 4, 5];
          const days = leaveDays(start, end, half, workDays, await rosterFor(db, id, start, end, person.holiday_group || ''));
          if (!days) throw fail(400, 'No working day in those dates (rest days and public holidays are not counted).');
          const { count: clash } = await db.from('hr_leave_requests').select('id', { count: 'exact', head: true }).eq('employee_id', id).in('status', ['pending', 'supervisor_approved', 'approved']).lte('start_date', end).gte('end_date', start);
          if (clash) throw fail(409, 'Already has leave on some of those dates.');
          const { data: rows, error: balanceError } = await db.from('hr_leave_balances').select('id,eligible,brought_forward,credit,earn,forfeit,taken,balance').eq('employee_id', id).eq('leave_group', type.group).eq('year', ['UL', 'HOSP', 'MARRG', 'HAJUMR'].includes(type.group) ? 0 : year).limit(1);
          if (balanceError) throw balanceError;
          const balance: any = rows?.[0];
          if (type.group === 'AL' || type.group === 'ML') {
            if (!balance) throw fail(400, `No ${year} ${type.group === 'AL' ? 'Annual' : 'Medical'} Leave balance yet. Set it up first (HR > Leave > Staff leave).`);
          }
          if (type.group === 'AL' && balance && !allowOver) {
            const allowance = yearAllowance(Number(balance.eligible), person.join_date || null, String(year));
            const cap = Number(balance.brought_forward) + Number(balance.credit) - Number(balance.forfeit) + (resignationEarned(Number(balance.eligible), year, person.join_date, person.resign_date) ?? Math.max(Number(balance.earn), allowance));
            const { data: waiting } = await db.from('hr_leave_requests').select('days').eq('employee_id', id).eq('leave_group', 'AL').in('status', ['pending', 'supervisor_approved']).gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`);
            const used = Number(balance.taken) + (waiting || []).reduce((sum: number, row: any) => sum + Number(row.days), 0);
            if (used + days > cap + 0.001) throw fail(400, `More than the ${year} annual leave (${Math.round(cap * 100) / 100} days, ${Math.round(used * 100) / 100} used or waiting). Tick "Allow over balance" to go ahead.`);
          }
          const after = balance ? Math.round((Number(balance.balance) - days) * 100) / 100 : null;
          if (!preview) {
            const now = new Date().toISOString();
            const { data: created, error: insertError } = await db.from('hr_leave_requests').insert({ employee_id: id, approver_id: null, backup_approver_id: null, final_approver_id: null, leave_type: text(body.type, 10), leave_group: type.group, start_date: start, end_date: end, half_day: half, days, reason, status: 'approved', decided_at: now, decision_note: `Entered by HR: ${byName}` }).select('id').single();
            if (insertError) throw insertError;
            if (balance) await db.from('hr_leave_balances').update({ taken: Number(balance.taken) + days, balance: Number(balance.balance) - days, updated_at: now }).eq('id', balance.id);
            if (attachmentIds.length) { await attachLeaveFiles(db, created.id, id, attachmentIds, !attachedFirst, 'hr'); attachedFirst = true; }
            await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { leave_request: [null, `${text(body.type, 10)} ${start}${end !== start ? ` to ${end}` : ''}, ${days} day(s), approved, entered by HR (${byName})`], request_id: [null, created.id] }, changed_by: user.id });
          }
          results.push({ ...base, ok: true, days, balanceAfter: after });
        } catch (cause: any) { results.push({ ...base, ok: false, error: cause?.message || 'Unable to enter this leave.' }); }
      }
      return res.status(200).json({ preview, results, saved: preview ? 0 : results.filter((r) => r.ok).length });
    }
    // Leave Consolidate Report (Current Year): one row per person with the Annual and Medical Leave figures. HR uses the AL balance for GCR.
    if (req.method === 'GET' && action === 'leave_consolidate') {
      const year = /^\d{4}$/.test(String(req.query.year)) ? Number(req.query.year) : Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
      const company = ['KJ', 'SK'].includes(String(req.query.company)) ? String(req.query.company) : '';
      let peopleQuery = db.from('hr_employees').select('id,company,employee_code,full_name,join_date,designation').or(`status.eq.Active,resign_date.gte.${year}-01-01`).order('company').order('employee_code').limit(1000);
      if (company) peopleQuery = peopleQuery.eq('company', company);
      const { data: people, error } = await peopleQuery;
      if (error) throw error;
      const ids = (people || []).map((p: any) => p.id);
      const { data: balances, error: balanceError } = ids.length ? await db.from('hr_leave_balances').select('employee_id,leave_group,eligible,brought_forward,bf_expiry,forfeit,credit,earn,resignation_earned,total,taken,balance').in('employee_id', ids).in('leave_group', ['AL', 'ML']).eq('year', year).limit(4000) : { data: [], error: null };
      if (balanceError) throw balanceError;
      const num = (v: any) => Math.round(Number(v || 0) * 100) / 100;
      const rows = (people || []).map((p: any) => {
        const al: any = (balances || []).find((b: any) => b.employee_id === p.id && b.leave_group === 'AL');
        const ml: any = (balances || []).find((b: any) => b.employee_id === p.id && b.leave_group === 'ML');
        return { id: p.id, company: p.company, code: p.employee_code, name: p.full_name, joinDate: p.join_date || '', designation: p.designation || '',
          al: al ? { eligible: num(al.eligible), broughtForward: num(al.brought_forward), forfeit: num(al.forfeit), credit: num(al.credit), earn: num(al.resignation_earned ?? al.earn), total: num(al.total), taken: num(al.taken), balance: num(al.balance), bfExpiry: al.bf_expiry || '' } : null,
          ml: ml ? { eligible: num(ml.eligible), earn: num(ml.earn), taken: num(ml.taken), balance: num(ml.balance) } : null };
      });
      return res.status(200).json({ year, rows });
    }
    // Leave History Report (as in Infotech): approved leave per person for a period, grouped by leave type, with the AL and ML balance box.
    if (req.method === 'GET' && action === 'leave_history_report') {
      const iso = /^\d{4}-\d{2}-\d{2}$/;
      const from = iso.test(String(req.query.from)) ? String(req.query.from) : `${new Date().getFullYear()}-01-01`;
      const to = iso.test(String(req.query.to)) ? String(req.query.to) : `${new Date().getFullYear()}-12-31`;
      const company = ['KJ', 'SK'].includes(String(req.query.company)) ? String(req.query.company) : '';
      const one = text(req.query.id, 60);
      let peopleQuery = db.from('hr_employees').select('id,company,employee_code,full_name,join_date,status').order('company').order('employee_code').limit(1000);
      if (company) peopleQuery = peopleQuery.eq('company', company);
      // Staff who left in or after the period are listed too.
      if (one) peopleQuery = peopleQuery.eq('id', one); else peopleQuery = peopleQuery.or(`status.eq.Active,resign_date.gte.${from}`);
      const { data: people, error } = await peopleQuery;
      if (error) throw error;
      const ids = (people || []).map((p: any) => p.id);
      if (!ids.length) return res.status(200).json({ from, to, people: [] });
      const year = Number(to.slice(0, 4));
      const [{ data: requests, error: requestError }, { data: balances, error: balanceError }] = await Promise.all([
        db.from('hr_leave_requests').select('employee_id,leave_type,start_date,end_date,half_day,days,reason').in('employee_id', ids).eq('status', 'approved').lte('start_date', to).gte('end_date', from).order('start_date').limit(5000),
        db.from('hr_leave_balances').select('employee_id,leave_group,year,eligible,brought_forward,credit,earn,resignation_earned,forfeit,total,taken,balance,advance').in('employee_id', ids).in('leave_group', ['AL', 'ML']).eq('year', year).limit(4000),
      ]);
      if (requestError || balanceError) throw requestError || balanceError;
      const num = (v: any) => Math.round(Number(v || 0) * 100) / 100;
      const out = (people || []).map((p: any) => {
        const mine = (requests || []).filter((r: any) => r.employee_id === p.id).map((r: any) => ({ type: r.leave_type, start: r.start_date, end: r.end_date, half: r.half_day, days: num(r.days), reason: r.reason || '' }));
        const bal = (group: string) => { const b: any = (balances || []).find((x: any) => x.employee_id === p.id && x.leave_group === group); return b ? { eligible: num(b.eligible), broughtForward: num(b.brought_forward), credit: num(b.credit), earn: num(b.resignation_earned ?? b.earn), forfeit: num(b.forfeit), total: num(b.total), taken: num(b.taken), balance: num(b.balance) } : null; };
        return { id: p.id, company: p.company, code: p.employee_code, name: p.full_name, joinDate: p.join_date || '', requests: mine, al: bal('AL'), ml: bal('ML') };
      });
      // Everyone with leave in the period or a balance on record; the rest have nothing to show.
      // One chosen person is always shown (even with no leave in the period).
      return res.status(200).json({ from, to, people: one ? out : out.filter((p: any) => p.requests.length || p.al || p.ml) });
    }
    // Leave Status Report (like Infotech's): every leave request with a leave date in the period, with its status, who it is waiting for or who approved it,
    // the officer's comment, and when it was applied and decided. One block for each person.
    if (req.method === 'GET' && action === 'leave_status_report') {
      const iso = /^\d{4}-\d{2}-\d{2}$/;
      const from = iso.test(String(req.query.from)) ? String(req.query.from) : `${new Date().getFullYear()}-01-01`;
      const to = iso.test(String(req.query.to)) ? String(req.query.to) : `${new Date().getFullYear()}-12-31`;
      if (Date.parse(to) - Date.parse(from) > 400 * 86400000) throw fail(400, 'Choose a period of at most a year.');
      const company = ['KJ', 'SK'].includes(String(req.query.company)) ? String(req.query.company) : '';
      const status = ['pending', 'approved', 'rejected', 'cancelled'].includes(String(req.query.status)) ? String(req.query.status) : '';
      const one = text(req.query.id, 60);
      let query = db.from('hr_leave_requests').select('employee_id,approver_id,decided_by,leave_type,start_date,end_date,half_day,days,reason,status,decision_note,created_at,decided_at').lte('start_date', to).gte('end_date', from).order('start_date').limit(5000);
      if (status) query = query.eq('status', status);
      if (one) query = query.eq('employee_id', one);
      const { data: requests, error } = await query;
      if (error) throw error;
      const ids = [...new Set((requests || []).map((r: any) => r.employee_id))];
      const nameIds = [...new Set((requests || []).flatMap((r: any) => [r.approver_id, r.decided_by]).filter(Boolean))];
      const [{ data: people }, { data: names }] = await Promise.all([
        ids.length ? db.from('hr_employees').select('id,company,employee_code,full_name').in('id', ids) : { data: [] as any[] },
        nameIds.length ? db.from('hr_employees').select('id,full_name').in('id', nameIds) : { data: [] as any[] },
      ]);
      const nameOf = new Map((names || []).map((p: any) => [p.id, p.full_name]));
      const day = (value: string | null) => value ? new Date(Date.parse(value) + 8 * 3600000).toISOString().slice(0, 10) : '';
      const out = (people || []).filter((p: any) => !company || p.company === company).map((p: any) => ({
        id: p.id, company: p.company, code: p.employee_code, name: p.full_name,
        requests: (requests || []).filter((r: any) => r.employee_id === p.id).map((r: any) => ({ type: r.leave_type, start: r.start_date, end: r.end_date, half: r.half_day, days: Math.round(Number(r.days || 0) * 100) / 100, reason: r.reason || '', status: r.status, pendingWith: r.status === 'pending' ? nameOf.get(r.approver_id) || '' : '', approvedBy: r.status === 'pending' ? '' : nameOf.get(r.decided_by) || '', comment: r.decision_note || '', applied: day(r.created_at), decided: day(r.decided_at) })),
      })).sort((a: any, b: any) => a.company.localeCompare(b.company) || a.code.localeCompare(b.code, undefined, { numeric: true }));
      return res.status(200).json({ from, to, people: out });
    }
    if (req.method === 'GET' && action === 'leave_person') {
      const id = text(req.query.id, 60);
      const { data: person, error } = await db.from('hr_employees').select('id,company,employee_code,full_name,designation,status,join_date,resign_date').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!person) throw fail(404, 'Staff member not found.');
      const [{ data: balances }, { data: requests }] = await Promise.all([
        db.from('hr_leave_balances').select('leave_group,year,eligible,brought_forward,credit,earn,resignation_earned,forfeit,total,taken,balance,advance,as_of,source').eq('employee_id', id).limit(200),
        db.from('hr_leave_requests').select('id,leave_type,start_date,end_date,half_day,days,reason,status,supervisor_note,decision_note,created_at').eq('employee_id', id).order('start_date', { ascending: false }).limit(300),
      ]);
      const rank = ['AL', 'ML', 'HOSP', 'MARRG', 'HAJUMR', 'UL'];
      // The newest year of each leave group.
      const newest = new Map<string, any>(); for (const b of balances || []) { const have = newest.get(b.leave_group); if (!have || b.year > have.year) newest.set(b.leave_group, b); }
      return res.status(200).json({
        person: { id: person.id, company: person.company, code: person.employee_code, name: person.full_name, designation: person.designation, status: person.status, joinDate: person.join_date, resignDate: person.resign_date },
        balances: [...newest.values()].sort((a: any, b: any) => (rank.indexOf(a.leave_group) + 1 || 99) - (rank.indexOf(b.leave_group) + 1 || 99)).map((b: any) => ({ group: b.leave_group, year: b.year, eligible: Number(b.eligible), broughtForward: Number(b.brought_forward), credit: Number(b.credit), earn: Number(b.resignation_earned ?? b.earn), manualEarn: Number(b.earn), forfeit: Number(b.forfeit), total: Number(b.total), taken: Number(b.taken), balance: Number(b.balance), advance: Number(b.advance || 0), asOf: b.as_of, source: b.source })),
        requests: (requests || []).map((r: any) => ({ id: r.id, type: r.leave_type, start: r.start_date, end: r.end_date, half: r.half_day, days: Number(r.days), reason: r.reason, status: r.status, supervisorNote: r.supervisor_note || '', note: r.decision_note || '' })),
      });
    }
    // HR corrects or sets up a balance.
    if (req.method === 'POST' && action === 'leave_balance_save') {
      const id = text(body.id, 60), group = text(body.group, 12).toUpperCase();
      if (!LEAVE_GROUPS.includes(group)) throw fail(400, 'Choose a leave group.');
      const year = Number.isInteger(Number(body.year)) ? Number(body.year) : 0;
      if (year > 0) {
        const { data: closed, error: closedError } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', year + 1).maybeSingle();
        if (closedError) throw closedError;
        if (closed) throw fail(409, `The ${year} leave year is closed and its balances are locked.`);
      }
      const num = (value: unknown, label: string) => { const n = Number(value ?? 0); if (!Number.isFinite(n) || n < 0 || n > 366 || Math.round(n * 100) !== n * 100) throw fail(400, `${label} must be a number from 0 to 366.`); return n; };
      const result = await saveLeaveBalance(db, user.id, now, id, group, year, { eligible: num(body.eligible, 'Eligible'), brought_forward: num(body.broughtForward, 'Brought forward'), credit: num(body.credit, 'Credit'), earn: num(body.earn, 'Earned'), forfeit: num(body.forfeit, 'Forfeited') });
      return res.status(200).json({ success: true, ...result });
    }

    if (req.method === 'GET' && action === 'leave_year_end_preview') {
      await ensureLeaveSetup(db, user.id, now);
      const currentYear = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
      const [{ data: currentClosure, error: currentClosureError }, { data: latestBalance, error: latestError }] = await Promise.all([
        db.from('hr_leave_year_closures').select('target_year').eq('target_year', currentYear).maybeSingle(),
        db.from('hr_leave_balances').select('year').in('leave_group', ['AL', 'ML']).order('year', { ascending: false }).limit(1),
      ]);
      if (currentClosureError || latestError) throw currentClosureError || latestError;
      const month = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(5, 7));
      const targetYear = currentClosure && month < 10 ? currentYear : Math.max(currentYear + (month >= 10 ? 1 : 0), Number(latestBalance?.[0]?.year || currentYear - 1) + 1);
      if (/^\d{4}$/.test(String(req.query.year)) && Number(req.query.year) !== targetYear) throw fail(400, 'Year End can only preview the next open leave cycle.');
      const [{ data: people, error }, { data: balances, error: balanceError }, { data: pending, error: pendingError }, { data: closure, error: closureError }] = await Promise.all([
        db.from('hr_employees').select('id,company,employee_code,full_name,join_date,leave_policy,status,department,designation,employment_type').eq('status', 'Active').order('company').order('full_name').limit(1000),
        db.from('hr_leave_balances').select('employee_id,leave_group,year,eligible,brought_forward,bf_expiry,balance,credit,taken').eq('year', targetYear - 1).in('leave_group', ['AL', 'ML']).limit(4000),
        db.from('hr_leave_requests').select('id,employee_id,leave_type,start_date,end_date,status').in('status', ['pending', 'supervisor_approved']).lte('start_date', `${targetYear - 1}-12-31`).gte('end_date', `${targetYear - 1}-01-01`).limit(3000),
        db.from('hr_leave_year_closures').select('target_year,source_year,bf_expiry,staff_count,processed_at').eq('target_year', targetYear).maybeSingle(),
      ]);
      if (error || balanceError || pendingError || closureError) throw error || balanceError || pendingError || closureError;
      const gcrSettings = await loadGcrSettings(db), gcrChoices = await loadGcrChoices(db, targetYear - 1), carryOverrides = await loadCarryOverrides(db, targetYear - 1);
      const balanceOf = (id: string, group: string) => (balances || []).find((row: any) => row.employee_id === id && row.leave_group === group);
      const rows = (people || []).map((person: any) => {
        const oldAL = balanceOf(person.id, 'AL'), oldML = balanceOf(person.id, 'ML');
        const track = person.leave_policy || (oldAL ? (Number(oldAL.eligible) >= 15 ? 'admin' : 'clinical') : guessLeaveTrack(person));
        const policy = person.join_date ? policyFor(track, person.join_date, targetYear) : null;
        return { employeeId: person.id, company: person.company, code: person.employee_code, name: person.full_name, joinDate: person.join_date, track, missingPolicy: !person.leave_policy,
          annual: { eligible: policy?.al ?? Number(oldAL?.eligible || 0), broughtForward: oldAL ? (carryOverrides.get(person.id)?.days ?? gcrFor(oldAL, track, gcrSettings, gcrChoices.get(person.id) || 0).carry) : 0, calculatedCarry: oldAL ? gcrFor(oldAL, track, gcrSettings, gcrChoices.get(person.id) || 0).carry : 0, carryOverride: carryOverrides.get(person.id) ?? null, sourceBalance: oldAL ? Number(oldAL.balance) : null, gcr: oldAL ? gcrFor(oldAL, track, gcrSettings, gcrChoices.get(person.id) || 0) : null },
          medical: { eligible: policy?.ml ?? Number(oldML?.eligible || 0), broughtForward: 0, sourceBalance: oldML ? Number(oldML.balance) : null },
          missingJoinDate: !person.join_date, missingAnnual: !oldAL, missingMedical: !oldML };
      });
      return res.status(200).json({ targetYear, sourceYear: targetYear - 1, rows, pending: pending || [], closure: closure || null, gcrSettings });
    }

    if (req.method === 'POST' && action === 'leave_year_end_process') {
      const targetYear = Number(body.targetYear), expiry = text(body.bfExpiry, 10);
      if (!Number.isInteger(targetYear) || !isDate(expiry)) throw fail(400, 'Choose the new leave year and BF expiry date.');
      const currentYear = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
      if (targetYear !== currentYear) throw fail(409, `Year End for ${targetYear} can only be processed from 1 January ${targetYear}.`);
      const { data: people, error } = await db.from('hr_employees').select('id,full_name,join_date,leave_policy,department,designation,employment_type').eq('status', 'Active').limit(1000);
      if (error) throw error;
      const { data: old, error: oldError } = await db.from('hr_leave_balances').select('employee_id,leave_group,year,eligible,brought_forward,bf_expiry,balance,credit,taken').eq('year', targetYear - 1).in('leave_group', ['AL', 'ML']).limit(4000);
      if (oldError) throw oldError;
      const gcrSettings = await loadGcrSettings(db), gcrChoices = await loadGcrChoices(db, targetYear - 1), carryOverrides = await loadCarryOverrides(db, targetYear - 1);
      const balances = (people || []).map((person: any) => {
        const annual = (old || []).find((row: any) => row.employee_id === person.id && row.leave_group === 'AL');
        const medical = (old || []).find((row: any) => row.employee_id === person.id && row.leave_group === 'ML');
        const track = person.leave_policy || (annual && Number(annual.eligible) >= 15 ? 'admin' : 'clinical');
        const policy = person.join_date ? policyFor(track, person.join_date, targetYear) : null;
        return { employeeId: person.id, groups: [
          { group: 'AL', eligible: policy?.al ?? Number(annual?.eligible || 0), broughtForward: annual ? (carryOverrides.get(person.id)?.days ?? gcrFor(annual, track, gcrSettings, gcrChoices.get(person.id) || 0).carry) : 0 },
          { group: 'ML', eligible: policy?.ml ?? Number(medical?.eligible || 0), broughtForward: 0 },
        ] };
      });
      if ((people || []).some((person: any) => !person.join_date)) throw fail(400, 'Add a join date to every active staff profile before processing Year End.');
      const missingBalance = (people || []).filter((person: any) => !old?.some((row: any) => row.employee_id === person.id && row.leave_group === 'AL') || !old?.some((row: any) => row.employee_id === person.id && row.leave_group === 'ML'));
      if (missingBalance.length) throw fail(400, `Set up previous-year AL and ML balances for every active staff member before Year End. Missing balance for: ${missingBalance.map((person: any) => person.full_name).join(', ')}.`);
      // Staff whose category was never saved get it now, from their current entitlement and job (HR can still change it later).
      for (const person of people || []) {
        if (person.leave_policy) continue;
        const annual = (old || []).find((row: any) => row.employee_id === person.id && row.leave_group === 'AL');
        const track = annual ? (Number(annual.eligible) >= 15 ? 'admin' : 'clinical') : guessLeaveTrack(person);
        const { error: saveError } = await db.from('hr_employees').update({ leave_policy: track, updated_at: now, updated_by: user.id }).eq('id', person.id);
        if (saveError) throw saveError;
      }
      const { data, error: processError } = await db.rpc('hr_process_leave_year_end', { p_target_year: targetYear, p_bf_expiry: expiry, p_processed_by: user.id, p_balances: balances });
      if (processError) throw fail(409, processError.message || 'Unable to process leave year end.');
      return res.status(200).json(data || { success: true, targetYear });
    }

    // Company leave policy: what each active staff member should have by their category and years of service, next to
    // what they have now. Nothing changes until HR applies it.
    // The company leave policy figures HR can edit, and the last changes.
    if (req.method === 'GET' && action === 'leave_policy_config') return res.status(200).json(await loadLeavePolicy(db, true));
    if (req.method === 'POST' && action === 'leave_policy_config_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const next = cleanLeavePolicy(body.policy);
      const before = (await loadLeavePolicy(db, true)).policy;
      const changes: string[] = [];
      for (const track of ['admin', 'clinical', 'parttime']) next.al[track].forEach((value, index) => { if (value !== before.al[track][index]) changes.push(`Annual ${track} tier ${index + 1}: ${before.al[track][index]} to ${value}`); });
      next.ml.forEach((value, index) => { if (value !== before.ml[index]) changes.push(`Sick tier ${index + 1}: ${before.ml[index]} to ${value}`); });
      for (const [key, label] of [['hosp', 'Hospital'], ['marriage', 'Marriage'], ['haji', 'Haji/Umrah'], ['unpaid', 'Unpaid']] as const) if (next[key] !== before[key]) changes.push(`${label}: ${before[key]} to ${next[key]}`);
      if (!changes.length) throw fail(400, 'Nothing was changed.');
      const branch = await branchId(db, POLICY_BRANCH, true);
      const { data: existing } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', POLICY_KEY).maybeSingle();
      const history = [{ at: now, by: text((user as any)?.email, 120), note: changes.join('; ').slice(0, 600) }, ...(Array.isArray(existing?.payload?.history) ? existing.payload.history : [])].slice(0, 30);
      const row: any = { branch_id: branch, state_key: POLICY_KEY, payload: { policy: next, history }, updated_at: now, updated_by: user.id };
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', POLICY_KEY) : await db.from('portal_state').insert(row);
      if (error) throw error;
      LEAVE_POLICY = next; leavePolicyAt = Date.now();
      return res.status(200).json({ policy: next, history });
    }
    if (req.method === 'GET' && action === 'leave_policy') {
      const [{ data: people, error }, { data: balances }] = await Promise.all([
        db.from('hr_employees').select('id,company,employee_code,full_name,designation,department,employment_type,join_date,leave_policy').eq('status', 'Active').order('company').order('full_name').limit(500),
        db.from('hr_leave_balances').select('employee_id,leave_group,year,eligible').in('leave_group', ['AL', 'ML', 'HOSP']).limit(3000),
      ]);
      if (error) throw error;
      const current = (employee: string, group: string) => (balances || []).filter((b: any) => b.employee_id === employee && b.leave_group === group).sort((a: any, b: any) => b.year - a.year)[0];
      // A category that was only guessed is saved as soon as the person's figures already match that category's policy.
      const confirmed: Record<string, string> = {};
      for (const p of people || []) {
        if (p.leave_policy || !p.join_date) continue;
        const al = current(p.id, 'AL'), ml = current(p.id, 'ML'), hosp = current(p.id, 'HOSP');
        if (!al) continue;
        const track = Number(al.eligible) >= 15 ? 'admin' : 'clinical', want = policyFor(track, p.join_date);
        if (Number(al.eligible) === want.al && (want.ml === null || (ml && Number(ml.eligible) === want.ml)) && (want.hosp === null || (hosp && Number(hosp.eligible) === want.hosp))) confirmed[p.id] = track;
      }
      for (const track of new Set(Object.values(confirmed))) {
        const ids = Object.keys(confirmed).filter((id) => confirmed[id] === track);
        const { error: confirmError } = await db.from('hr_employees').update({ leave_policy: track }).in('id', ids);
        if (!confirmError) for (const p of people || []) if (confirmed[p.id] === track) p.leave_policy = track;
      }
      return res.status(200).json({ staff: (people || []).map((p: any) => {
        const al = current(p.id, 'AL'), ml = current(p.id, 'ML'), hosp = current(p.id, 'HOSP');
        const track = p.leave_policy || (al ? (Number(al.eligible) >= 15 ? 'admin' : 'clinical') : guessLeaveTrack(p));
        const years = p.join_date ? (Date.now() - Date.parse(`${p.join_date}T00:00:00Z`)) / (365.25 * 86400000) : null;
        const policy = p.join_date ? policyFor(track, p.join_date) : null;
        return { id: p.id, company: p.company, code: p.employee_code, name: p.full_name, designation: p.designation, joinDate: p.join_date, years, track, trackSet: Boolean(p.leave_policy), policy, al: al ? Number(al.eligible) : null, ml: ml ? Number(ml.eligible) : null, hosp: hosp ? Number(hosp.eligible) : null };
      }) });
    }
    // Applies the policy to the people HR chose: their entitlement for annual, sick and hospital leave becomes the
    // policy figure (brought forward, credit, earned so far and forfeited stay as they are). A balance that does not exist
    // yet is created, so this is also how a new staff member gets theirs.
    if (req.method === 'POST' && action === 'leave_policy_apply') {
      const currentYear = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
      const { data: currentClosed, error: closureError } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', currentYear + 1).maybeSingle();
      if (closureError) throw closureError;
      if (currentClosed) throw fail(409, `The ${currentYear} leave year is closed; its entitlements cannot be changed.`);
      const items: { id: string; track: string }[] = (Array.isArray(body.items) ? body.items : []).slice(0, 200).map((item: any) => ({ id: text(item?.id, 60), track: text(item?.track, 10) })).filter((item: any) => item.id && ['admin', 'clinical', 'parttime'].includes(item.track));
      if (!items.length) throw fail(400, 'Choose the staff.');
      const { data: people, error } = await db.from('hr_employees').select('id,join_date').in('id', items.map((item) => item.id));
      if (error) throw error;
      const joined = new Map((people || []).map((p: any) => [p.id, p.join_date]));
      let changed = 0; const skipped: string[] = [];
      for (const item of items) {
        const join = joined.get(item.id);
        if (!join) { skipped.push(item.id); continue; }
        changed += await applyLeavePolicy(db, user.id, now, item.id, item.track, join);
      }
      return res.status(200).json({ success: true, changed, skipped: skipped.length });
    }

    // Every leave request made from Individual Sign In, for HR to follow.
    if (req.method === 'GET' && action === 'leave_requests') {
      const year = /^\d{4}$/.test(String(req.query.year)) ? String(req.query.year) : String(new Date().getFullYear());
      const { data, error } = await db.from('hr_leave_requests').select('*').gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`).order('start_date', { ascending: false }).limit(1000);
      if (error) throw error;
      const ids = [...new Set((data || []).flatMap((r: any) => [r.employee_id, r.approver_id, r.backup_approver_id, r.final_approver_id, r.decided_by, r.supervisor_decided_by]).filter(Boolean))];
      const { data: people } = ids.length ? await db.from('hr_employees').select('id,company,employee_code,full_name').in('id', ids) : { data: [] };
      const who = new Map((people || []).map((p: any) => [p.id, p]));
      const name = (id: string | null) => (id && who.get(id)?.full_name) || '';
      const files = await attachmentsFor(db, (data || []).map((r: any) => r.id));
      return res.status(200).json({ year, requests: (data || []).map((r: any) => ({ id: r.id, company: who.get(r.employee_id)?.company || '', code: who.get(r.employee_id)?.employee_code || '', applicant: name(r.employee_id), type: r.leave_type, group: r.leave_group, start: r.start_date, end: r.end_date, half: r.half_day, days: Number(r.days), reason: r.reason, status: r.status, supervisor: name(r.approver_id), backupApprover: name(r.backup_approver_id), finalApprover: name(r.final_approver_id), supervisorBy: name(r.supervisor_decided_by), supervisorNote: r.supervisor_note || '', decidedBy: name(r.decided_by), note: r.decision_note || '', createdAt: r.created_at, decidedAt: r.decided_at, attachments: files.get(r.id) || [] })) });
    }

    // Duty roster: one row per person and date. `roster` reads a month; `roster_import` replaces the dates it
    // is given for the people it names (rows: { code, company, date, shift }).
    // The staff a roster PDF can be matched to (its columns are short names): active staff, with the name they sign in with. A Clinical Admin account gets its own branch's clinic assistants and clinical admin only.
    if (req.method === 'GET' && action === 'roster_people') {
      const hrUser = profile.role === 'super_admin' || access.includes('hr');
      const wide = hrUser || access.includes('coo');
      const company = wide ? '' : await clinicalCompany(db, user.id);
      if (!wide && !company) throw fail(403, NOT_AUTHORIZED);
      let query = db.from('hr_employees').select('id,company,employee_code,full_name,designation,assessment_staff_id').eq('status', 'Active').order('full_name').limit(500);
      if (company) query = query.eq('company', company);
      const { data, error } = await query;
      if (error) throw error;
      const logins = [...new Set((data || []).map((p: any) => p.assessment_staff_id).filter(Boolean))];
      const { data: staffRows } = logins.length ? await db.from('assessment_staff').select('id,name').in('id', logins) : { data: [] };
      const shortOf = new Map((staffRows || []).map((row: any) => [row.id, String(row.name || '')]));
      const people = (data || []).filter((p: any) => hrUser || access.includes('coo') || (CLINICAL_ROSTER_STAFF.test(String(p.designation || '')) && !/\b(DR|DOCTOR)\b/i.test(String(p.designation || ''))));
      return res.status(200).json({ company, people: people.map((p: any) => ({ id: p.id, company: p.company, code: p.employee_code, name: p.full_name, short: shortOf.get(p.assessment_staff_id) || '', designation: p.designation || '' })) });
    }
    // The notes printed beside a month's roster (Request staff and Remarks), one row for each clinic and month. Staff ask for days off before they apply for leave, so these are typed
    // (or read from the roster PDF) and not taken from Leave. HR may write for both clinics; a Clinical Admin account only for its own.
    if (action === 'roster_notes' || action === 'roster_notes_save') {
      const src = action === 'roster_notes' ? req.query : body;
      const company = text(src.company, 4).toUpperCase(), month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(src.month)) ? String(src.month) : '';
      if (!['KJ', 'SK'].includes(company) || !month) throw fail(400, 'Choose a clinic and a month.');
      const hrUser = profile.role === 'super_admin' || access.includes('hr');
      if (!hrUser && !access.includes('coo') && company !== await clinicalCompany(db, user.id)) throw fail(403, NOT_AUTHORIZED);
      const HR_PRIVATE = 'AraOffice HR Private', KEY = `roster_notes:${company}:${month}`;
      const branch = await branchId(db, HR_PRIVATE, action === 'roster_notes_save');
      if (action === 'roster_notes') {
        const { data, error } = branch ? await db.from('portal_state').select('payload,updated_at').eq('branch_id', branch).eq('state_key', KEY).maybeSingle() : { data: null, error: null };
        if (error) throw error;
        return res.status(200).json({ company, month, request: String(data?.payload?.request || ''), remarks: String(data?.payload?.remarks || ''), updatedAt: data?.updated_at || null });
      }
      if (req.method !== 'POST') throw fail(405, 'Method not allowed.');
      const clean = (value: unknown) => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, ' ').replace(/[ \t]+\n/g, '\n').trim().slice(0, 2000);
      const payload = { request: clean(body.request), remarks: clean(body.remarks) };
      const { error } = await db.from('portal_state').upsert({ branch_id: branch, state_key: KEY, payload, updated_by: user.id, updated_at: now }, { onConflict: 'branch_id,state_key' });
      if (error) throw error;
      return res.status(200).json({ success: true, ...payload });
    }
    if (req.method === 'GET' && action === 'roster_draft_context') {
      const month = String(req.query.month || ''), source = String(req.query.source || '');
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !isDate(source) || !Number.isFinite(Date.parse(`${source}T00:00:00Z`)) || new Date(`${source}T00:00:00Z`).toISOString().slice(0, 10) !== source) throw fail(400, 'Choose a valid target month and pattern start date.');
      const group = String(req.query.group || ''), company = String(req.query.company || ''), sampleLength = Number(req.query.length);
      if (![7, 14, 28].includes(sampleLength)) throw fail(400, 'Choose a 7, 14 or 28-day pattern sample.');
      if (!['staff', 'doctors'].includes(group) || !['', 'KJ', 'SK'].includes(company)) throw fail(400, 'Choose a roster group and clinic.');
      const start = `${month}-01`, end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
      const sourceEnd = new Date(Date.parse(`${source}T00:00:00Z`) + (sampleLength - 1) * 86400000).toISOString().slice(0, 10);
      const afterEnd = new Date(Date.parse(`${end}T00:00:00Z`) + 6 * 86400000).toISOString().slice(0, 10); // the days after the month that complete its last week
      const before = new Date(Date.parse(`${start}T00:00:00Z`) - 14 * 86400000).toISOString().slice(0, 10); // two weeks before: the week before the month is shown on the sheet, and the draft checks recovery from the week before that
      let staffQuery = db.from('hr_employees').select('id,company,employee_code,full_name,designation,holiday_group', { count: 'exact' }).eq('status', 'Active');
      if (company) staffQuery = staffQuery.eq('company', company);
      // Everyone of this kind in both clinics, so a rule can be made about a person of the other clinic too (the names list in Rules).
      const everyone = await db.from('hr_employees').select('employee_code,full_name,company,designation').eq('status', 'Active').limit(600);
      const staff = await staffQuery.limit(501);
      if (staff.error) throw staff.error;
      if ((staff.count || 0) > 500 || (staff.count || 0) > (staff.data || []).length) throw fail(422, 'Too many staff for the roster trial. Choose one clinic.');
      const scope = String(req.query.scope || 'ca');
      if (!['ca', 'all'].includes(scope)) throw fail(400, 'Choose a roster scope.');
      const people = (staff.data || []).filter((p: any) => (group === 'doctors') === /\b(DR|DOCTOR)\b/i.test(p.designation || '')).filter((p: any) => group === 'doctors' || scope === 'all' || /CLINIC ASSISTANT|PEMBANTU KLINIK/i.test(p.designation || ''));
      const ids = people.map((p: any) => p.id);
      if (!ids.length) return res.status(200).json({ people: [], sourceDays: [], targetDays: [], leave: [] });
      const [sourceDays, targetDays, leave, holidays] = await Promise.all([
        db.from('hr_roster').select('employee_id,work_date,shift', { count: 'exact' }).in('employee_id', ids).gte('work_date', source).lte('work_date', sourceEnd).limit(2000),
        db.from('hr_roster').select('employee_id,work_date,shift', { count: 'exact' }).in('employee_id', ids).gte('work_date', before).lte('work_date', afterEnd).limit(4000),
        db.from('hr_leave_requests').select('employee_id,leave_type,start_date,end_date,half_day', { count: 'exact' }).in('employee_id', ids).eq('status', 'approved').lte('start_date', end).gte('end_date', start).limit(500),
        db.from('hr_holidays').select('group_code,holiday_date,name').gte('holiday_date', before).lte('holiday_date', afterEnd).limit(200),
      ]);
      for (const result of [sourceDays, targetDays, leave]) {
        if (result.error) throw result.error;
        if ((result.count || 0) > (result.data || []).length) throw fail(422, 'Roster trial exceeds its read limit. Choose one clinic to avoid incomplete results.');
      }
      const mapDays = (rows: any[]) => rows.map((r) => ({ id: r.employee_id, date: r.work_date, shift: r.shift }));
      return res.status(200).json({ people: [...people.map((p: any) => ({ id: p.id, company: p.company, code: p.employee_code, name: p.full_name, designation: p.designation || '', holidayGroup: p.holiday_group || '' })), ...(group === 'doctors' ? GUEST_DOCTORS.map((g) => ({ id: g.id, company: g.company, code: g.code, name: g.name, designation: g.designation, holidayGroup: '' })) : [])], rulePeople: (everyone.data || []).filter((p: any) => (group === 'doctors') === /\b(DR|DOCTOR)\b/i.test(p.designation || '')).map((p: any) => ({ code: p.employee_code, name: p.full_name, company: p.company })).sort((a: any, b: any) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name)), sourceDays: [...mapDays(sourceDays.data || []), ...(group === 'doctors' ? GUEST_DOCTORS.flatMap((g) => guestDays(g, source, sourceEnd)) : [])], targetDays: [...mapDays(targetDays.data || []), ...(group === 'doctors' ? GUEST_DOCTORS.flatMap((g) => guestDays(g, before, afterEnd)) : [])], holidays: (holidays.error ? [] : holidays.data || []).map((h: any) => ({ group: h.group_code, date: h.holiday_date, name: h.name })), leave: (leave.data || []).map((r: any) => ({ id: r.employee_id, start: r.start_date, end: r.end_date, shift: r.leave_type, halfDay: Boolean(r.half_day) })) });
    }
    if (req.method === 'GET' && action === 'roster') {
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : '';
      if (!month) throw fail(400, 'Choose a month.');
      const start = `${month}-01`, end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).toISOString().slice(0, 10);
      const { data: liveData, error } = await db.from('hr_roster').select('employee_id,work_date,shift,works,note').gte('work_date', start).lte('work_date', end).limit(5000);
      if (error) throw error;
      // From December 2026 the roster has the version made at the start of the month (original) and the current one with its changes.
      const original = month >= ROSTER_ORIGINAL_FROM ? await readRosterOriginal(db, month) : null;
      const wantOriginal = String(req.query.version) === 'original';
      if (wantOriginal && month < ROSTER_ORIGINAL_FROM) throw fail(404, 'The start-of-month version is kept from December 2026. Choose Current for this month.');
      if (wantOriginal && !original) throw fail(404, 'The start-of-month version of this roster has not been saved yet. It is saved by itself when the first change is made in the month, or press Save as original in Roster.');
      const data = wantOriginal && original ? original.days.map(([employee_id, work_date, shift]) => ({ employee_id, work_date, shift, works: !['OFF', 'REST', 'PH', 'NA', 'RESIGN'].includes(shift) && !ROSTER_LEAVE_CODES.has(shift), note: '' })) : liveData;
      // Staff with a fixed weekly schedule (admin office: Monday to Friday, a default shift on the profile) have no stored roster rows
      // except for leave and the like. Their days without a row are shown from the profile, so the grid is not empty. Leave and public holidays stay as they are.
      const { data: fixedPeople } = await db.from('hr_employees').select('id,company,employee_code,full_name,designation,assessment_staff_id,work_days,default_shift,holiday_group').eq('status', 'Active').not('default_shift', 'is', null).neq('default_shift', '').limit(500);
      const fixed = wantOriginal ? [] : (fixedPeople || []).filter((p: any) => Array.isArray(p.work_days) && p.work_days.length && !p.work_days.includes(-1));
      // Leave applied for (approved or still waiting) shows on the current roster, also for someone with no roster row that month.
      const { data: applications, error: applicationsError } = wantOriginal ? { data: [], error: null } : await db.from('hr_leave_requests').select('employee_id,leave_type,start_date,end_date,half_day,status').in('status', OPEN_LEAVE_STATUSES).lte('start_date', end).gte('end_date', start).limit(3000);
      if (applicationsError) throw applicationsError;
      const ids = [...new Set([...(data || []).map((row: any) => row.employee_id), ...fixed.map((p: any) => p.id), ...(applications || []).map((row: any) => row.employee_id)])];
      const { data: everyoneWithDays } = ids.length ? await db.from('hr_employees').select('id,company,employee_code,full_name,designation,department,join_date,confirm_date,resign_date,assessment_staff_id').in('id', ids) : { data: [] };
      // Someone who left before this month is not on its roster (an old leftover day, written before they left, must not bring them back: a resigned doctor next to the locum of the same name).
      const people = (everyoneWithDays || []).filter((p: any) => !(p.resign_date && String(p.resign_date) < start));
      const stored = new Set((data || []).map((row: any) => `${row.employee_id}|${row.work_date}`));
      const fixedIds = fixed.map((p: any) => p.id);
      const [{ data: leaves }, { data: holidays }] = fixedIds.length ? await Promise.all([
        db.from('hr_leave_requests').select('employee_id,start_date,end_date,leave_type').eq('status', 'approved').lte('start_date', end).gte('end_date', start).in('employee_id', fixedIds).limit(2000),
        db.from('hr_holidays').select('group_code,holiday_date').gte('holiday_date', start).lte('holiday_date', end).limit(500),
      ]) : [{ data: [] }, { data: [] }];
      const holidayOn = new Set((holidays || []).map((row: any) => `${row.group_code}|${row.holiday_date}`));
      const automatic: any[] = [];
      for (const person of fixed) {
        for (let date = start; date <= end; date = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)) {
          if (stored.has(`${person.id}|${date}`)) continue;
          // A public holiday (for the groups that are off on it) shows as PH on any day; leave and the usual shift show on the working weekdays.
          if (['SG-MNG', 'MLHL'].includes(person.holiday_group || '') && holidayOn.has(`${person.holiday_group}|${date}`)) { automatic.push({ id: person.id, date, shift: 'PH', works: false, note: 'Public holiday', auto: true }); continue; }
          if (!person.work_days.includes(new Date(`${date}T00:00:00Z`).getUTCDay())) continue;
          const leave = (leaves || []).find((item: any) => item.employee_id === person.id && item.start_date <= date && item.end_date >= date);
          if (leave) { automatic.push({ id: person.id, date, shift: leave.leave_type, works: false, note: 'Approved leave', auto: true }); continue; }
          automatic.push({ id: person.id, date, shift: person.default_shift, works: true, note: 'From the profile: the usual shift, Monday to Friday', auto: true });
        }
      }
      const linked = (people || []).map((p: any) => p.assessment_staff_id).filter(Boolean);
      const { data: logins } = linked.length ? await db.from('assessment_staff').select('id,name').in('id', linked) : { data: [] };
      const shortNames = new Map((logins || []).map((login: any) => [login.id, String(login.name || '')])); // the name they sign in with
      // The leave goes on top of the current roster; the start-of-month version is left as it was.
      const shownDays: RosterDay[] = [...(data || []).map((row: any) => ({ id: row.employee_id, date: row.work_date, shift: row.shift, works: row.works, note: row.note })), ...automatic];
      const listed = (people || []).map((p: any) => p.id);
      const { data: weekdays } = listed.length ? await db.from('hr_employees').select('id,work_days').in('id', listed) : { data: [] };
      const workDaysOf = new Map<string, number[]>((weekdays || []).map((p: any) => [p.id, Array.isArray(p.work_days) ? p.work_days : []]));
      const withLeave = overlayLeave(shownDays, applications || [], workDaysOf, start, end);
      // Who may change what: HR changes everything; a Clinical Admin account only its own branch (`edit.company`).
      const editCompany = profile.role === 'super_admin' || access.includes('hr') || access.includes('coo') ? '' : await clinicalCompany(db, user.id);
      return res.status(200).json({ original: original ? { savedAt: original.savedAt, source: original.source } : null, version: wantOriginal ? 'original' : 'current', month, people: [...(people || []).map((p: any) => ({ id: p.id, company: p.company, code: p.employee_code, name: p.full_name, short: shortNames.get(p.assessment_staff_id) || '', designation: p.designation || '', department: p.department || '', joinDate: p.join_date || null, confirmDate: p.confirm_date || null, resignDate: p.resign_date || null })), ...GUEST_DOCTORS.map((g) => ({ id: g.id, company: g.company, code: g.code, name: g.name, short: g.name, designation: g.designation, department: '', joinDate: null, confirmDate: null, resignDate: null }))], days: [...withLeave, ...GUEST_DOCTORS.flatMap((g) => guestDays(g, start, end))] , edit: { company: editCompany } });
    }
    if (req.method === 'POST' && action === 'roster_import') {
      const rows: any[] = Array.isArray(body.rows) ? body.rows.slice(0, 5000) : [];
      if (!rows.length) throw fail(400, 'There are no roster rows.');
      const { data: people, error: peopleError } = await db.from('hr_employees').select('id,company,employee_code,designation');
      if (peopleError) throw peopleError;
      // HR uploads for everyone; a Clinical Admin account only for clinic assistants and clinical admin of its own branch (like roster_set).
      const isHrUser = profile.role === 'super_admin' || access.includes('hr');
      const anyBranch = isHrUser || access.includes('coo');
      const ownCompany = anyBranch ? '' : await clinicalCompany(db, user.id);
      const personById = new Map((people || []).map((p: any) => [p.id, p]));
      const byCode = new Map((people || []).map((p: any) => [`${p.company}|${String(p.employee_code).toUpperCase()}`, p.id]));
      const doctors = new Set((people || []).filter((p: any) => /\b(DR|DOCTOR)\b/i.test(p.designation || '')).map((p: any) => p.id));
      // SK wrote its clinic assistant shifts differently from KJ; the KJ names are saved (doctors keep AM, PM and OH).
      const SK_CODES: Record<string, string> = { 'AM': 'AM-9', 'AM 9': 'AM-12', 'AM 5': 'AM-5' };
      const NOT_WORKING = new Set(['OFF', 'OFF 1ST', 'OFF 2ND', 'REST', 'NA', 'PH', 'RESIGN', 'OD', 'RD', ...ROSTER_LEAVE_CODES, '']);
      const unknown = new Set<string>(); const out: any[] = [];
      for (const row of rows) {
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(row.date)) ? String(row.date) : '';
        const id = byCode.get(`${text(row.company, 4).toUpperCase()}|${text(row.code, 20).toUpperCase()}`);
        if (!date) continue;
        if (!id) { unknown.add(`${row.company}|${row.code}`); continue; }
        if (!isHrUser) { const who: any = personById.get(id), isDoc = /\b(DR|DOCTOR)\b/i.test(String(who?.designation || '')); if ((!anyBranch && (!ownCompany || who?.company !== ownCompany)) || !(isDoc ? access.includes('coo') : CLINICAL_ROSTER_STAFF.test(String(who?.designation || '')))) throw fail(403, NOT_AUTHORIZED); }
        let shift = text(row.shift, 30).toUpperCase().replace(/\s+/g, ' ');
        if (text(row.company, 4).toUpperCase() === 'SK' && !doctors.has(id)) shift = SK_CODES[shift] || shift;
        if (!shift) continue; // a blank cell means no schedule, so the weekly working days apply
        out.push({ employee_id: id, work_date: date, shift, works: !NOT_WORKING.has(shift), note: '' });
      }
      if (unknown.size) throw fail(400, `These staff codes are not in HR: ${[...unknown].join(', ')}.`);
      if (!out.length) throw fail(400, 'There are no valid roster rows.');
      // Compare with what is already saved: a new day is added, a different code replaces the old one (and is written to the
      // change log), and a day that already means the same (ASCL3 and PM, say) is left as it is.
      const staffIds = [...new Set(out.map((row) => row.employee_id))], dates = out.map((row) => row.work_date).sort();
      const { data: existing, error: existingError } = await db.from('hr_roster').select('employee_id,work_date,shift').in('employee_id', staffIds).gte('work_date', dates[0]).lte('work_date', dates[dates.length - 1]).limit(10000);
      if (existingError) throw existingError;
      const was = new Map((existing || []).map((row: any) => [`${row.employee_id}|${row.work_date}`, String(row.shift)]));
      const toSave: any[] = []; const changed: any[] = []; let same = 0;
      // AL without an application is taken from an upload as a plan. Any other leave code without one is left out for a Clinical Admin or COO, and listed back.
      const skippedLeave: { code: string; date: string; shift: string }[] = [];
      const applications = await leaveApplications(db, staffIds, dates[0], dates[dates.length - 1]);
      for (const row of out) {
        const before = was.get(`${row.employee_id}|${row.work_date}`);
        if (before !== undefined && newCode(before) === newCode(row.shift)) { same++; continue; }
        const applied = ROSTER_LEAVE_CODES.has(row.shift) && leaveApplied(applications, row.employee_id, row.work_date, row.shift);
        row.note = uploadNote(row.shift, applied);
        if (!isHrUser && ROSTER_LEAVE_CODES.has(row.shift) && !applied && row.note !== AL_PLAN_NOTE) { const who: any = personById.get(row.employee_id); skippedLeave.push({ code: String(who?.employee_code || ''), date: row.work_date, shift: row.shift }); continue; }
        if (before === undefined) toSave.push(row);
        else { toSave.push(row); changed.push({ employee_id: row.employee_id, date: row.work_date, from: before, to: row.shift }); }
      }
      // A Clinical Admin cannot change days that fall in a payroll month already locked (HR can, as before).
      if (!isHrUser) { const checked = new Set<string>(); for (const row of toSave) { const d = String(row.work_date), key = `${row.employee_id}|${d.slice(0, 7)}|${Number(d.slice(8, 10)) >= 20}`; if (!checked.has(key)) { checked.add(key); await assertPayrollOpen(db, row.employee_id, d); } } }
      if (toSave.length) {
        for (const month of new Set(toSave.map((row: any) => String(row.work_date).slice(0, 7)))) if (todayMY() >= `${month}-01`) await keepRosterOriginal(db, user.id, month);
        const { error } = await db.from('hr_roster').upsert(toSave, { onConflict: 'employee_id,work_date' });
        if (error) throw error;
      }
      // One log entry per person, listing each day that changed.
      const perPerson = new Map<string, Record<string, unknown>>();
      for (const item of changed) perPerson.set(item.employee_id, { ...(perPerson.get(item.employee_id) || {}), [`roster_${item.date}`]: [item.from, item.to] });
      if (perPerson.size) {
        const { error: auditError } = await db.from('hr_audit').insert([...perPerson].map(([employee_id, days]) => ({ employee_id, action: 'roster', changes: { ...days, roster_reason: ['', body.source === 'pdf' ? 'PDF upload' : body.source === 'text' ? 'Pasted schedule' : 'CSV upload'] }, changed_by: user.id })));
        if (auditError) throw auditError;
      }
      return res.status(200).json({ success: true, saved: toSave.length, added: toSave.length - changed.length, changed: changed.length, same, skippedLeave });
    }

    // Fills blank profile details from the staff records read off Infotech (a file per company: { company, staff: [...] }).
    // Nothing that is already filled is overwritten. With dryRun (the default) nothing is saved and the answer says what would be filled.
    if (req.method === 'POST' && action === 'profile_import') {
      const rows: any[] = Array.isArray(body.rows) ? body.rows.slice(0, 300) : [];
      const dryRun = body.dryRun !== false;
      if (!rows.length) throw fail(400, 'There are no staff in the file.');
      const { data: people, error: peopleError } = await db.from('hr_employees').select('*');
      if (peopleError) throw peopleError;
      const byKey = new Map((people || []).map((p: any) => [`${p.company}|${String(p.employee_code).toUpperCase()}`, p]));
      const title = (value: string) => value.toLowerCase().replace(/(^|[\s/-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase());
      const date = (value: unknown) => { const m = String(value || '').match(/^(\d{2})-(\d{2})-(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };
      // Local format with a dash after the network code: 0123456789 becomes 012-3456789. Anything that is not a plain number is kept as typed.
      const phone = (value: unknown) => { const raw = String(value || '').replace(/^['"\s]+/, '').trim(); if (!raw || /mobile number/i.test(raw)) return ''; let d = raw.replace(/\D/g, ''); if (d.startsWith('60')) d = d.slice(2); if (d.length < 8 || d.length > 11) return raw; if (!d.startsWith('0')) d = `0${d}`; return `${d.slice(0, 3)}-${d.slice(3)}`; };
      const looksLikePhone = (value: unknown) => /^[\d\s\-+()'"]{7,}$/.test(String(value || '').trim());
      const filled = (value: any) => !(value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length));
      const MARITAL: Record<string, string> = { SINGLE: 'Single', MARRIED: 'Married', DIVORCED: 'Divorced', WIDOWED: 'Widowed' };
      // Employment history read off Infotech: only entries that are not already saved are added (so a second upload adds nothing).
      const historyKey = (r: any) => [r.employee_id, r.event_date || '', r.kind, r.detail, r.from_value, r.to_value].join('|');
      const knownHistory = new Set<string>();
      const historyRead = await db.from('hr_career_history').select('employee_id,event_date,kind,detail,from_value,to_value').limit(20000);
      const historyReady = !historyRead.error;
      const ytdRead = await db.from('hr_payroll_ytd').select('employee_id,year,prev_as_of').limit(5000);
      const ytdReady = !ytdRead.error;   // the table is not set up yet: year-to-date totals are skipped
      const slipRead = await db.from('hr_payslips').select('employee_id,year,month,status').limit(5000);
      const knownSlips = new Set<string>((slipRead.data || []).map((r: any) => `${r.employee_id}|${r.year}|${r.month}`));
      const draftSlips = new Set<string>((slipRead.data || []).filter((r: any) => r.status !== 'locked').map((r: any) => `${r.employee_id}|${r.year}|${r.month}`));   // a draft month is replaced by what Infotech paid
      const knownYtd = new Set<string>((ytdRead.data || []).map((r: any) => `${r.employee_id}|${r.year}`));
      const knownPrevYtd = new Set<string>((ytdRead.data || []).filter((r: any) => r.prev_as_of).map((r: any) => `${r.employee_id}|${r.year}`));
      const newYtd: any[] = [];   // the table is not set up yet: history is skipped
      for (const r of historyRead.data || []) knownHistory.add(historyKey(r));
      const slashDate = (value: unknown) => { const m = String(value || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
      const unknown: string[] = []; const counts: Record<string, number> = {}; const results: { code: string; name: string; fields: string[] }[] = [];
      for (const row of rows) {
        const company = text(row.company, 4).toUpperCase(), code = text(row.code, 30).toUpperCase();
        const person: any = byKey.get(`${company}|${code}`);
        if (!person) { unknown.push(`${company} ${code}`); continue; }
        const religion = text(row.religion, 40).toUpperCase() === 'MUSLIM' ? 'Islam' : title(text(row.religion, 40));
        let emergencyName = text(row.emergencyName, 120), emergencyPhone = phone(row.emergencyPhone);
        if (emergencyName && looksLikePhone(emergencyName)) { if (!emergencyPhone) emergencyPhone = phone(emergencyName); emergencyName = ''; }   // Infotech users sometimes typed the number in the name box
        const nationality = title(text(row.nationality, 40));
        const wanted: Record<string, any> = {
          date_of_birth: date(row.dob), religion, race: title(text(row.race, 40)), foreign_id_no: text(row.foreignId, 30), passport_no: text(row.passport, 30),
          phone: phone(row.mobile) || phone(row.homePhone),
          address_line1: text(row.addr1, 160), address_line2: [text(row.addr2, 160), text(row.addr3, 160)].filter(Boolean).join(', '), city: title(text(row.city, 60)), state: title(text(row.state, 60)), postcode: text(row.postcode, 10),
          marital_status: MARITAL[text(row.marital, 20).toUpperCase()] || '',
          spouse_name: text(row.spouseName, 120), spouse_ic: text(row.spouseIc, 20), spouse_employer: title(text(row.spouseOccupation, 120)), spouse_phone: phone(row.spousePhone),
          emergency_name: emergencyName, emergency_relation: title(text(row.emergencyRelation, 40)), emergency_phone: emergencyPhone,
          children: (Array.isArray(row.children) ? row.children : []).slice(0, 20).map((child: any) => ({ name: text(child?.name, 120), dateOfBirth: date(child?.dob) || null, studying: child?.studying === true, disabled: child?.disabled === true })).filter((child: any) => child.name),
          education: (Array.isArray(row.education) ? row.education : []).slice(0, 12).map((item: any) => ({ level: text(item?.level, 60), institution: text(item?.institution, 120), course: text(item?.course, 120), year: text(item?.year, 4) })).filter((item: any) => item.institution || item.course),
        };
        // Pay and statutory details (the second file read off Infotech). One bank is kept; AraOffice has a single account.
        const account = String((Array.isArray(row.banks) ? row.banks[0]?.acc : '') || '').replace(/[^\dA-Za-z-]/g, '');
        // Infotech's total salary is the basic salary plus any increment, so it is the pay as it stands now.
        const salary = Number(String(row.totalSalary || row.basicSalary || '').replace(/,/g, ''));
        Object.assign(wanted, {
          basic_salary: Number.isFinite(salary) && salary > 0 ? Math.round(salary * 100) / 100 : '',
          bank_name: text(Array.isArray(row.banks) ? row.banks[0]?.bank : '', 60), bank_account: text(account, 40),
          epf_no: text(row.epfNo, 30), socso_no: text(row.socsoNo, 30), tax_no: text(row.pcbNo, 30),
          // Monthly allowances (Infotech's payable allowances), for example a director fee.
          fixed_allowances: (Array.isArray(row.allowances) ? row.allowances : []).slice(0, 20).map((item: any) => ({ name: title(text(item?.name, 80)), amount: Math.round(Number(String(item?.amount ?? '').replace(/,/g, '')) * 100) / 100 })).filter((item: any) => item.name && Number.isFinite(item.amount) && item.amount > 0),
        });
        // Whether the spouse works (PCB) and which children count as studying or disabled, read from Infotech's tax details and child list.
        const spouseWorking = row.spouseWorking === true || row.spouseWorking === false ? row.spouseWorking : null;
        if (spouseWorking !== null) wanted.spouse_working = spouseWorking;
        if (nationality && nationality !== 'Malaysian' && (person.nationality || 'Malaysian') === 'Malaysian') wanted.nationality = nationality;
        const patch: Record<string, any> = {}; const changes: Record<string, unknown> = {};
        for (const [column, value] of Object.entries(wanted)) { if (filled(value) && !(column === 'basic_salary' ? Number(person[column]) > 0 : filled(person[column]))) { patch[column] = value; changes[column] = [column === 'children' || column === 'education' ? [] : '', value]; } }
        // A child already saved only moves from not studying / not disabled to studying / disabled, never the other way.
        const flagged = (Array.isArray(row.children) ? row.children : []).filter((child: any) => child?.studying === true || child?.disabled === true);
        if (flagged.length && Array.isArray(person.children) && person.children.length) {
          let changed = false;
          const nextChildren = person.children.map((child: any) => {
            const match = flagged.find((item: any) => text(item?.name, 120).toUpperCase() === String(child?.name || '').toUpperCase());
            if (!match) return child;
            const studying = child.studying || match.studying === true, disabled = child.disabled || match.disabled === true;
            if (studying === child.studying && disabled === child.disabled) return child;
            changed = true; return { ...child, studying, disabled };
          });
          if (changed) { patch.children = nextChildren; changes.children = [person.children, nextChildren]; }
        }
        // Payroll settings read off Infotech (KWSP rate, PERKESO category, EIS and so on): only keys not saved yet are added.
        if (row.payroll && typeof row.payroll === 'object') {
          const incoming: Record<string, string | number | boolean> = {};
          for (const key of PAYROLL_KEYS) { const value = (row.payroll as any)[key]; if (typeof value === 'boolean' || typeof value === 'number') incoming[key] = value; else if (typeof value === 'string' && value.trim()) incoming[key] = value.trim().slice(0, 80); }
          const existing = person.payroll_settings && typeof person.payroll_settings === 'object' ? person.payroll_settings : {};
          const merged = { ...incoming, ...existing };
          if (Object.keys(incoming).some((key) => !(key in existing))) { patch.payroll_settings = merged; changes.payroll_settings = [existing, merged]; }
        }
        let ytdEntry: any = null; let ytdPrev: any = null; let inputsEntry: any = null;
        // Year-to-date totals (wages, KWSP relief, PCB paid) for the first pay run; a year already saved for this person is left alone.
        if (ytdReady && row.ytd && typeof row.ytd === 'object') {
          const year = Math.round(Number(row.ytd.year)), money = (value: unknown) => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
          const prevWanted = row.ytd.prevAsOf && Number.isFinite(Number(row.ytd.prevWages));
          if (year >= 2020 && year <= 2100 && knownYtd.has(`${person.id}|${year}`) && prevWanted && !knownPrevYtd.has(`${person.id}|${year}`)) ytdPrev = { year, prev_as_of: text(row.ytd.prevAsOf, 20), prev_wages: money(row.ytd.prevWages), prev_kwsp_relief: money(row.ytd.prevKwspRelief), prev_pcb_paid: money(row.ytd.prevPcbPaid) };
          if (year >= 2020 && year <= 2100 && !knownYtd.has(`${person.id}|${year}`)) {
            knownYtd.add(`${person.id}|${year}`);
            ytdEntry = ({ employee_id: person.id, year, as_of: text(row.ytd.asOf, 20), wages: money(row.ytd.wages), kwsp_relief: money(row.ytd.kwspRelief), pcb_paid: money(row.ytd.pcbPaid), zakat_paid: money(row.ytd.zakatPaid), source: 'Infotech', updated_at: new Date().toISOString() });
          }
        }
        // What was entered for a month in Infotech (OT, rest days, unpaid leave and so on), so that month can be shown in the pay run for comparison.
        if (!slipRead.error && row.payslipInputs && typeof row.payslipInputs === 'object') {
          const slipYear = Math.round(Number(row.payslipInputs.year)), slipMonth = Math.round(Number(row.payslipInputs.month));
          const amount = (value: unknown) => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
          const given = row.payslipInputs.inputs || {};
          if (slipYear >= 2020 && slipYear <= 2100 && slipMonth >= 1 && slipMonth <= 12 && !knownSlips.has(`${person.id}|${slipYear}|${slipMonth}`)) {
            knownSlips.add(`${person.id}|${slipYear}|${slipMonth}`);
            inputsEntry = { employee_id: person.id, year: slipYear, month: slipMonth, status: 'draft', inputs: { ot: amount(given.ot), restPh: amount(given.restPh), shiftAllowance: amount(given.shiftAllowance), unpaidLeave: amount(given.unpaidLeave), otherAllowance: amount(given.otherAllowance), otherDeduction: amount(given.otherDeduction), annualLeaveDeduction: amount(given.annualLeaveDeduction) } };
          }
        }
        // Months already paid and locked in Infotech (taken as they were, not worked out again), so staff and HR can look back at them.
        const slipHistory: any[] = [];
        // A correction to a slip already brought over from Infotech (for example the KWSP wage after a leave deduction): only these fields are changed, nothing else on the slip.
        const slipFixes: { year: number; month: number; fields: Record<string, number> }[] = [];
        if (!slipRead.error && Array.isArray(row.payslipHistory)) for (const item of row.payslipHistory.slice(0, 36)) {
          const fixYear = Math.round(Number(item?.year)), fixMonth = Math.round(Number(item?.month));
          if (!item?.fix || typeof item.fix !== 'object' || !(fixYear >= 2020 && fixYear <= 2100 && fixMonth >= 1 && fixMonth <= 12)) continue;
          const fields: Record<string, number> = {};
          for (const key of ['kwspWage', 'socsoWage']) if (Number.isFinite(Number(item.fix[key]))) fields[key] = Math.round(Number(item.fix[key]) * 100) / 100;
          if (Object.keys(fields).length && knownSlips.has(`${person.id}|${fixYear}|${fixMonth}`)) slipFixes.push({ year: fixYear, month: fixMonth, fields });
        }
        if (!slipRead.error && Array.isArray(row.payslipHistory)) for (const item of row.payslipHistory.slice(0, 36)) {
          const slipYear = Math.round(Number(item?.year)), slipMonth = Math.round(Number(item?.month));
          if (!(slipYear >= 2020 && slipYear <= 2100 && slipMonth >= 1 && slipMonth <= 12) || !item?.result || typeof item.result !== 'object' || (knownSlips.has(`${person.id}|${slipYear}|${slipMonth}`) && !draftSlips.has(`${person.id}|${slipYear}|${slipMonth}`))) continue;
          const number = (value: unknown) => Math.round((Number(value) || 0) * 100) / 100, r = item.result;
          knownSlips.add(`${person.id}|${slipYear}|${slipMonth}`);
          slipHistory.push({ employee_id: person.id, year: slipYear, month: slipMonth, status: 'locked', locked_at: now, updated_at: now, inputs: typeof item.inputs === 'object' && item.inputs ? item.inputs : {},
            result: { basic: number(r.basic), allowances: (Array.isArray(r.allowances) ? r.allowances : []).slice(0, 20).map((a: any) => ({ name: text(a?.name, 60), amount: number(a?.amount) })), ot: number(r.ot), restPh: number(r.restPh), gross: number(r.gross),
              kwspEmployee: number(r.kwspEmployee), kwspEmployer: number(r.kwspEmployer), socsoEmployee: number(r.socsoEmployee), socsoEmployer: number(r.socsoEmployer), eisEmployee: number(r.eisEmployee), eisEmployer: number(r.eisEmployer),
              skbbk: number(r.skbbk), hrdf: number(r.hrdf), pcb: number(r.pcb), deductions: number(r.deductions), net: number(r.net), ytdAfter: { wages: number(r.ytdAfter?.wages), pcbPaid: number(r.ytdAfter?.pcbPaid) }, source: 'Infotech' } });
        }
        const newHistory: any[] = [];
        if (historyReady) for (const item of (Array.isArray(row.history) ? row.history : []).slice(0, 200)) {
          const money = Number(String(item?.increment || item?.bonus || '').replace(/,/g, ''));
          const entry = { employee_id: person.id, event_date: slashDate(item?.date), kind: title(text(item?.kind, 60)) || 'Other', detail: text(item?.detail, 80), from_value: text(item?.from, 80), to_value: text(item?.to, 80), amount: Number.isFinite(money) && money > 0 ? Math.round(money * 100) / 100 : null, source: 'Infotech' };
          const key = historyKey(entry);
          if (knownHistory.has(key)) continue;
          knownHistory.add(key); newHistory.push(entry);
        }
        if (!Object.keys(patch).length && !newHistory.length && !ytdEntry && !ytdPrev && !inputsEntry && !slipHistory.length && !slipFixes.length) continue;
        if (['address_line1', 'address_line2', 'city', 'state', 'postcode'].some((column) => column in patch)) {
          const merged = { ...person, ...patch };
          patch.address = [merged.address_line1, merged.address_line2, [merged.postcode, merged.city].filter(Boolean).join(' '), merged.state].filter(Boolean).join(', ');
        }
        for (const column of Object.keys(changes)) counts[column] = (counts[column] || 0) + 1;
        if (ytdPrev) { counts.payroll_ytd_previous = (counts.payroll_ytd_previous || 0) + 1; changes.payroll_ytd_previous = ['', ytdPrev.prev_as_of]; }
        if (slipFixes.length) { counts.payslip_fix = (counts.payslip_fix || 0) + slipFixes.length; changes.payslip_fix = ['', `${slipFixes.length} slips`]; }
        if (slipHistory.length) { counts.payslip_history = (counts.payslip_history || 0) + slipHistory.length; changes.payslip_history = ['', `${slipHistory.length} months`]; }
        if (inputsEntry) { counts.payslip_inputs = (counts.payslip_inputs || 0) + 1; changes.payslip_inputs = ['', `${inputsEntry.year}-${inputsEntry.month}`]; }
        if (ytdEntry) { counts.payroll_ytd = (counts.payroll_ytd || 0) + 1; changes.payroll_ytd = ['', `${ytdEntry.year} to ${ytdEntry.as_of}`]; }
        if (newHistory.length) { counts.career_history = (counts.career_history || 0) + newHistory.length; changes.career_history = ['', `${newHistory.length} entries`]; }
        results.push({ code: `${company} ${code}`, name: person.full_name, fields: Object.keys(changes) });
        if (!dryRun) {
          if (Object.keys(patch).length) {
            const { error } = await db.from('hr_employees').update({ ...patch, updated_at: now }).eq('id', person.id);
            if (error) throw error;
          }
          if (ytdPrev) {
            const { year: prevYear, ...prevFields } = ytdPrev;
            const { error: prevError } = await db.from('hr_payroll_ytd').update({ ...prevFields, updated_at: now }).eq('employee_id', person.id).eq('year', prevYear);
            if (prevError) throw prevError;
          }
          if (inputsEntry) {
            const { error: inputsError } = await db.from('hr_payslips').insert(inputsEntry);
            if (inputsError) throw inputsError;
          }
          for (const fix of slipFixes) {
            const { data: current, error: readError } = await db.from('hr_payslips').select('result,status').eq('employee_id', person.id).eq('year', fix.year).eq('month', fix.month).maybeSingle();
            if (readError) throw readError;
            if (!current || current.status !== 'locked' || current.result?.source !== 'Infotech') continue;   // only slips brought over from Infotech can be corrected here
            const { error: fixError } = await db.from('hr_payslips').update({ result: { ...current.result, ...fix.fields }, updated_at: now }).eq('employee_id', person.id).eq('year', fix.year).eq('month', fix.month);
            if (fixError) throw fixError;
          }
          if (slipHistory.length) {
            for (const item of slipHistory) if (draftSlips.has(`${item.employee_id}|${item.year}|${item.month}`)) {
              const { error: dropError } = await db.from('hr_payslips').delete().eq('employee_id', item.employee_id).eq('year', item.year).eq('month', item.month).neq('status', 'locked');
              if (dropError) throw dropError;
            }
            const { error: slipError } = await db.from('hr_payslips').insert(slipHistory);
            if (slipError) throw slipError;
          }
          if (ytdEntry) {
            const { error: ytdError } = await db.from('hr_payroll_ytd').insert(ytdEntry);
            if (ytdError) throw ytdError;
          }
          if (newHistory.length) {
            const { error: historyError } = await db.from('hr_career_history').insert(newHistory);
            if (historyError) throw historyError;
          }
          const { error: auditError } = await db.from('hr_audit').insert({ employee_id: person.id, action: 'import', changes: { ...changes, source: ['', 'Infotech'] }, changed_by: user.id });
          if (auditError) throw auditError;
        }
      }
      return res.status(200).json({ dryRun, staff: rows.length, updated: results.length, unknown, counts, results });
    }

    // A staff member's employment history (HR only; the staff API never reads this table).
    // Monthly pay run. The staff and what they were paid so far this year come from here; the pay itself is worked out by the same code
    // the screen uses (src/lib/payrollRun.ts), so what is saved is always what the server worked out, not what the browser sent.
    // Twelve months of payroll cost, head count and joiners/leavers for the Payroll Chart tab and the HR home.
    if (req.method === 'GET' && action === 'payroll_trend') {
      const company = ['KJ', 'SK'].includes(String(req.query.company)) ? String(req.query.company) : '';
      const nowMy = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
      const months: string[] = [];
      for (let back = 11; back >= 0; back--) { const index = Number(nowMy.slice(0, 4)) * 12 + Number(nowMy.slice(5, 7)) - 1 - back; months.push(`${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`); }
      let people = db.from('hr_employees').select('id,company,join_date,resign_date').limit(2000);
      if (company) people = people.eq('company', company);
      const { data: staff, error: staffError } = await people;
      if (staffError) throw staffError;
      const ids = new Set((staff || []).map((p: any) => p.id));
      const years = [...new Set(months.map((m) => Number(m.slice(0, 4))))];
      const { data: slips, error: slipError } = await db.from('hr_payslips').select('employee_id,year,month,result').in('year', years).limit(10000);
      if (slipError) { if (slipError.code === '42P01') return res.status(200).json({ months, cost: {}, headcount: [], joined: [], left: [] }); throw slipError; }
      const keys = ['basic', 'ot', 'allowance', 'gross', 'net', 'kwspEmployee', 'kwspEmployer', 'eisEmployee', 'eisEmployer', 'socsoEmployee', 'socsoEmployer', 'pcb', 'hrdf'];
      const cost: Record<string, number[]> = Object.fromEntries(keys.map((key) => [key, months.map(() => 0)]));
      const paidStaff = months.map(() => 0);
      for (const slip of slips || []) {
        if (!ids.has(slip.employee_id)) continue;
        const at = months.indexOf(`${slip.year}-${String(slip.month).padStart(2, '0')}`);
        if (at < 0) continue;
        const r = slipFigures(slip.result) || {};
        paidStaff[at]++;
        cost.basic[at] += Number(r.basic || 0); cost.ot[at] += Number(r.ot || 0);
        cost.allowance[at] += (Array.isArray(r.allowances) ? r.allowances : []).reduce((sum: number, a: any) => sum + Number(a?.amount || 0), 0);
        for (const key of keys.slice(3)) cost[key][at] += Number(r[key] || 0);
      }
      const round = (value: number) => Math.round(value * 100) / 100;
      for (const key of keys) cost[key] = cost[key].map(round);
      const headcount = months.map((m) => (staff || []).filter((p: any) => p.join_date && p.join_date.slice(0, 7) <= m && (!p.resign_date || p.resign_date.slice(0, 7) >= m)).length);
      const joined = months.map((m) => (staff || []).filter((p: any) => p.join_date && p.join_date.slice(0, 7) === m).length);
      const left = months.map((m) => (staff || []).filter((p: any) => p.resign_date && p.resign_date.slice(0, 7) === m).length);
      return res.status(200).json({ months, cost, paidStaff, headcount, joined, left });
    }

    // Take names off one month's pay run (a list of staff codes for the month; an empty list puts everyone back). A draft payslip of a removed name is deleted; a locked one blocks it.
    if (req.method === 'POST' && action === 'payroll_remove_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const year = Math.round(Number(body.year)), month = Math.round(Number(body.month));
      if (!(year >= 2020 && year <= 2100) || !(month >= 1 && month <= 12)) throw fail(400, 'Choose a month.');
      const key = `${year}-${String(month).padStart(2, '0')}`;
      const codes = [...new Set((Array.isArray(body.codes) ? body.codes : []).map((code: unknown) => text(code, 20)).filter((code: string) => /^[A-Za-z0-9-]{3,20}$/.test(code)))].slice(0, 200) as string[];
      const { data: people } = codes.length ? await db.from('hr_employees').select('id,employee_code,full_name').in('employee_code', codes) : { data: [] };
      const ids = (people || []).map((person: any) => person.id);
      const { data: slips } = ids.length ? await db.from('hr_payslips').select('employee_id,status').eq('year', year).eq('month', month).in('employee_id', ids) : { data: [] };
      const lockedIds = new Set((slips || []).filter((slip: any) => slip.status === 'locked').map((slip: any) => slip.employee_id));
      const lockedNames = (people || []).filter((person: any) => lockedIds.has(person.id)).map((person: any) => person.full_name);
      if (lockedNames.length) throw fail(409, `${lockedNames.join(', ')} already ${lockedNames.length > 1 ? 'have' : 'has'} a locked payslip for this month, so cannot be removed.`);
      const branch = await branchId(db, 'AraOffice HR Private', true);
      const { data: existing } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'payroll_removed').maybeSingle();
      const was: string[] = Array.isArray(existing?.payload?.months?.[key]) ? existing.payload.months[key] : [];
      const months = { ...(existing?.payload?.months || {}), [key]: codes };
      const row: any = { branch_id: branch, state_key: 'payroll_removed', payload: { months }, updated_at: now, updated_by: user.id };
      const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', 'payroll_removed') : await db.from('portal_state').insert(row);
      if (error) throw error;
      if (ids.length) { const { error: dropError } = await db.from('hr_payslips').delete().eq('year', year).eq('month', month).eq('status', 'draft').in('employee_id', ids); if (dropError) throw dropError; }
      await db.from('hr_audit').insert({ employee_id: null, action: 'update', changes: { payroll_removed: [`${key}: ${was.join(', ') || 'none'}`, `${key}: ${codes.join(', ') || 'none'}`] }, changed_by: user.id }).then(() => null, () => null);
      return res.status(200).json({ success: true, removed: codes });
    }
    if (action === 'payroll_month' || action === 'payroll_save') {
      const year = Math.round(Number(req.query.year ?? body.year)), month = Math.round(Number(req.query.month ?? body.month));
      if (!(year >= 2020 && year <= 2100) || !(month >= 1 && month <= 12)) throw fail(400, 'Choose a month.');
      const context = await payrollContext(db, year, month, req.method === 'GET');
      // A month already paid (brought over from Infotech) lists only the staff who were paid in it.
      if (req.method === 'GET') return res.status(200).json({ year, month, asOf: context.asOf, comparison: context.comparison, removed: context.removed, staff: month <= context.baseMonth ? context.staff.filter((member: any) => member.payslip) : context.staff });
      if (req.method !== 'POST') throw fail(405, 'Method not allowed');
      const lock = body.lock === true;
      if (lock && context.comparison) throw fail(400, 'This month is only for comparison with Infotech and cannot be locked.');
      const items: { employeeId: string; inputs: any }[] = Array.isArray(body.items) ? body.items : [];
      // Final pay: one person who left in this pay period is locked alone, ahead of the month.
      const finalPay = body.finalPay === true;
      if (finalPay && (!lock || items.length !== 1)) throw fail(400, 'Final pay is locked for one staff member at a time.');
      const byId = new Map(context.staff.map((member: any) => [member.id, member]));
      const now = new Date().toISOString();
      const rows: any[] = [];
      for (const item of items) {
        const member: any = byId.get(String(item?.employeeId));
        if (!member) continue;
        if (member.payslip?.status === 'locked') throw fail(409, `${member.fullName}'s payslip for this month is already locked.`);
        if (finalPay && !leftInPeriod(member.resignDate, year, month)) throw fail(400, `Final pay is only for staff whose last day is inside this pay period. Check the last day on ${member.fullName}'s profile and the month chosen.`);
        if (finalPay && !member.earlierLocked) throw fail(409, 'An earlier month is not locked yet, so the PCB is not final. Lock the earlier month first.');
        const num = (value: unknown) => Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
        const inputs: PayInputs = { ...NO_INPUTS, ot: num(item.inputs?.ot), restPh: num(item.inputs?.restPh), shiftAllowance: num(item.inputs?.shiftAllowance), unpaidLeave: num(item.inputs?.unpaidLeave), otherAllowance: num(item.inputs?.otherAllowance), otherDeduction: num(item.inputs?.otherDeduction), ot10: num(item.inputs?.ot10), ot15: num(item.inputs?.ot15), ot20: num(item.inputs?.ot20), ot30: num(item.inputs?.ot30), restDays: num(item.inputs?.restDays), phDays: num(item.inputs?.phDays), unpaidDays: num(item.inputs?.unpaidDays), annualLeaveDeduction: num(item.inputs?.annualLeaveDeduction), adjustments: cleanAdjustments(item.inputs?.adjustments) };
        // Incentive put on the payslip is checked again at locking, so it cannot also have gone out with the incentive run.
        if (lock) for (const claimMonth of [...new Set((inputs.adjustments || []).filter((line) => line.source === 'finalpay-incentive').map((line) => line.claimMonth as string))]) {
          const open = await incentiveForPayslip(db, member.id, claimMonth, { year, month });
          const asked = (inputs.adjustments || []).filter((line) => line.source === 'finalpay-incentive' && line.claimMonth === claimMonth).reduce((sum, line) => sum + line.amount, 0);
          if (open.alreadyPaid) throw fail(409, `The ${claimMonth} incentive of ${member.fullName} is already marked as paid in Incentive > Finance use. Remove that line.`);
          if (Math.round(asked * 100) > Math.round(open.amount * 100)) throw fail(409, `The ${claimMonth} incentive of ${member.fullName} no longer matches the Incentive summary. Press Get incentive again, then Update.`);
        }
        const result = calculatePayslip({ basicSalary: member.basicSalary, fixedAllowances: member.fixedAllowances, maritalStatus: member.maritalStatus, spouseWorking: member.spouseWorking, children: member.children, settings: member.settings, joinDate: member.joinDate, resignDate: member.resignDate, salaryChanges: member.salaryChanges, workDays: member.workDays }, inputs, member.ytd, year, month);
        // Locking keeps the leave summary of that moment on the payslip, so the balance shown later is the one at the end of the pay period.
        const saved: any = lock ? { ...result, leave: await payslipLeave(db, member.id, year, month), ...(finalPay ? { finalPay: { lastDay: member.resignDate, lockedAt: now } } : {}) } : result;
        rows.push({ employee_id: member.id, year, month, status: lock ? 'locked' : 'draft', inputs, result: saved, locked_at: lock ? now : null, updated_at: now });
      }
      if (finalPay && !rows.length) throw fail(400, 'That staff member is not on this month\'s pay run.');
      if (lock && !finalPay) {
        // Locking for one branch (KJ or SK) only needs the staff of that branch; with no branch chosen it needs everyone.
        const scope = ['KJ', 'SK'].includes(String(body.company)) ? String(body.company) : '';
        const missing = context.staff.filter((member: any) => (!scope || member.company === scope) && member.payslip?.status !== 'locked' && !rows.some((row) => row.employee_id === member.id));
        if (missing.length) throw fail(400, `Every staff member needs a payslip before the month is locked: ${missing.slice(0, 5).map((member: any) => member.employeeCode).join(', ')}${missing.length > 5 ? ' and more' : ''}.`);
      }
      if (rows.length) { const { error } = await db.from('hr_payslips').upsert(rows, { onConflict: 'employee_id,year,month' }); if (error) throw error; }
      return res.status(200).json({ saved: rows.length, locked: lock });
    }

    // Incentive of a claim month (paid by Finance on the 16th of the next month) is recorded on the payslip of the claim month itself, as Infotech does, even
    // when that month is locked: payslip 1, the worked-out-again figures (payslip 2) and the Incentive line in Salary adjustment. Only the gross and the nett
    // go up by the change; KWSP, PERKESO, EIS and PCB stay (an incentive is not contributed or taxed). The bank file of the month is not touched: it was already paid.
    if (req.method === 'POST' && action === 'payroll_incentive_attach') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const claimMonth = text(body.claimMonth, 7);
      if (!/^\d{4}-\d{2}$/.test(claimMonth) || claimMonth < '2026-11') throw fail(400, 'Choose a claim month from November 2026.');
      const year = Number(claimMonth.slice(0, 4)), month = Number(claimMonth.slice(5));
      const { data: paid, error: paidError } = await db.from('hr_incentive_pay').select('employee_id,amount').eq('claim_month', claimMonth);
      if (paidError) throw fail(400, 'Incentive pay is not set up yet.');
      const money2 = (value: number) => Math.round(value * 100) / 100;
      const paidOf = new Map<string, number>((paid || []).map((row: any) => [row.employee_id, money2(Number(row.amount) || 0)]));
      const { data: slips, error: slipError } = await db.from('hr_payslips').select('employee_id,status,inputs,result').eq('year', year).eq('month', month).limit(1000);
      if (slipError) throw slipError;
      const now = new Date().toISOString(), audit: any[] = [];
      let changed = 0, same = 0, draft = 0;
      for (const slip of slips || []) {
        if (slip.result?.source === 'Infotech') continue;   // slips brought over from Infotech already carry their own incentive line
        const lines: any[] = Array.isArray(slip.inputs?.adjustments) ? slip.inputs.adjustments : [];
        const old = money2(lines.filter((line) => line?.source === 'incentive').reduce((sum, line) => sum + (Number(line.amount) || 0), 0));
        const amount = paidOf.get(slip.employee_id) || 0;
        const delta = money2(amount - old);
        if (!delta) { same++; continue; }
        if (slip.status !== 'locked') { draft++; continue; }   // a draft is worked out again when it is saved; use the Adjustments line there
        const others = lines.filter((line) => line?.source !== 'incentive');
        const next = cleanAdjustments(amount > 0 ? [...others, { type: 'Incentive', amount, note: 'Incentive', source: 'incentive' }] : others);
        const bump = (figures: any) => figures ? { ...figures, gross: money2(Number(figures.gross || 0) + delta), net: money2(Number(figures.net || 0) + delta), nonTaxable: money2(Number(figures.nonTaxable || 0) + delta) } : figures;
        // `incentiveAttached` remembers how much of the nett is incentive Finance paid on another day, so the month's salary bank file can leave it out.
        const result = { ...bump(slip.result), ...(slip.result?.recalculated ? { recalculated: bump(slip.result.recalculated) } : {}), incentiveAttached: amount };
        const { error } = await db.from('hr_payslips').update({ inputs: { ...slip.inputs, adjustments: next }, result, updated_at: now }).eq('employee_id', slip.employee_id).eq('year', year).eq('month', month).eq('status', 'locked');
        if (error) throw error;
        audit.push({ employee_id: slip.employee_id, action: 'update', changes: { payroll_incentive_attached: [`RM ${old.toFixed(2)}`, `RM ${amount.toFixed(2)}`], month: `${MONTHS[month - 1].toUpperCase()} ${year}`, by: text((user as any)?.email, 120) }, changed_by: user.id });
        changed++;
      }
      if (audit.length) await db.from('hr_audit').insert(audit).then(() => null, () => null);
      const noSlip = [...paidOf.keys()].filter((id) => !(slips || []).some((slip: any) => slip.employee_id === id)).length;
      return res.status(200).json({ changed, same, draft, noSlip, month, year });
    }

    // Unlock a month run in AraOffice (from November 2026), for a mistake found after locking. A reason is needed and every change is audited. Months brought over from
    // Infotech cannot be unlocked, and a month cannot be unlocked while a later month is still locked (its PCB feeds the later one).
    if (req.method === 'POST' && action === 'payroll_unlock') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const year = Math.round(Number(body.year)), month = Math.round(Number(body.month)), reason = text(body.reason, 300);
      if (!(year >= 2026 && year <= 2100) || !(month >= 1 && month <= 12)) throw fail(400, 'Choose a month.');
      if (`${year}-${String(month).padStart(2, '0')}` < '2026-11') throw fail(400, 'Months paid in Infotech (up to October 2026) cannot be unlocked.');
      if (reason.length < 5) throw fail(400, 'Write the reason for unlocking (at least 5 letters).');
      // With a staff member named, only their final pay is unlocked. Unlocking the month leaves final pays locked: that money has already gone.
      const only = text(body.employeeId, 60);
      const { data: later, error: laterError } = await db.from('hr_payslips').select('employee_id,year,month,finalPay:result->finalPay').eq('status', 'locked').or(`year.gt.${year},and(year.eq.${year},month.gt.${month})`).limit(1000);
      if (laterError) throw laterError;
      const { data: found, error: slipError } = await db.from('hr_payslips').select('employee_id,finalPay:result->finalPay').eq('year', year).eq('month', month).eq('status', 'locked');
      if (slipError) throw slipError;
      const slips: any[] = (found || []).filter((row: any) => only ? row.employee_id === only && row.finalPay : !row.finalPay);
      if (!slips.length) throw fail(400, only ? 'There is no locked final pay for this staff member in this month.' : 'This month is not locked.');
      const ids = slips.map((row: any) => row.employee_id);
      // A later month blocks the unlock; another person's later final pay does not, as its PCB does not depend on these payslips.
      const block: any = (later || []).find((row: any) => ids.includes(row.employee_id) || (!only && !row.finalPay));
      if (block) throw fail(409, `${MONTHS[block.month - 1].toUpperCase()} ${block.year} is still locked${block.finalPay ? ' (a final pay)' : ''}. Unlock the later one first.`);
      const { error } = await db.from('hr_payslips').update({ status: 'draft', locked_at: null, updated_at: new Date().toISOString() }).eq('year', year).eq('month', month).eq('status', 'locked').in('employee_id', ids);
      if (error) throw error;
      await db.from('hr_audit').insert(slips.map((row: any) => ({ employee_id: row.employee_id, action: 'update', changes: { payroll_unlocked: `${MONTHS[month - 1].toUpperCase()} ${year}${only ? ' (final pay)' : ''}`, reason, by: text((user as any)?.email, 120) }, changed_by: user.id })));
      return res.status(200).json({ unlocked: slips.length });
    }

    // The approved incentive of someone who left, to put on their final pay (the Nett Payment of the Incentive summary).
    if (req.method === 'GET' && action === 'payroll_leaver_incentive') {
      const year = Math.round(Number(req.query.year)), month = Math.round(Number(req.query.month)), id = text(req.query.employeeId, 60);
      if (!(year >= 2026 && year <= 2100) || !(month >= 1 && month <= 12) || !/^[0-9a-f-]{36}$/i.test(id)) throw fail(400, 'Choose a staff member and a month.');
      const { data: me, error } = await db.from('hr_employees').select('assessment_staff_id,resign_date').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!me || !leftInPeriod(me.resign_date, year, month)) throw fail(400, 'This is only for staff whose last day is inside this pay period.');
      const months = leaverClaimMonths(me.resign_date, todayMY());
      const items = [];
      for (const claimMonth of months) items.push(await incentiveForPayslip(db, id, claimMonth, { year, month }));
      // Claims that are not in the figure yet: not sent to HR, or with entries nobody has decided.
      const { data: claims } = months.length && me.assessment_staff_id ? await db.from('incentive_claims').select('month,entries,hr_submitted_at').eq('staff_id', me.assessment_staff_id).in('month', months).limit(50) : { data: [] as any[] };
      const waiting = (claims || []).reduce((sum: number, row: any) => sum + (Array.isArray(row.entries) ? row.entries : []).filter((entry: any) => !row.hr_submitted_at || !['approved', 'rejected'].includes(entry?.review)).length, 0);
      return res.status(200).json({ items, waiting });
    }

    // The annual leave left of someone who has left, to put on their final pay as an addition (Infotech: ANNUAL LEAVE PAYMENT, salary / 26 per day).
    if (req.method === 'GET' && action === 'payroll_leaver_leave_payment') {
      const year = Math.round(Number(req.query.year)), month = Math.round(Number(req.query.month)), id = text(req.query.employeeId, 60);
      if (!(year >= 2026 && year <= 2100) || !(month >= 1 && month <= 12) || !/^[0-9a-f-]{36}$/i.test(id)) throw fail(400, 'Choose a staff member and a month.');
      const { data: me, error } = await db.from('hr_employees').select('basic_salary,resign_date').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!me || !leftInPeriod(me.resign_date, year, month)) throw fail(400, 'This is only for staff whose last day is inside this pay period.');
      const balanceYear = Number(String(me.resign_date).slice(0, 4));
      const { data: row, error: balanceError } = await db.from('hr_leave_balances').select('balance').eq('employee_id', id).eq('leave_group', 'AL').eq('year', balanceYear).maybeSingle();
      if (balanceError) throw balanceError;
      const days = Math.max(0, Math.round(Number(row?.balance || 0) * 100) / 100), salary = Number(me.basic_salary || 0);
      return res.status(200).json({ days, year: balanceYear, salary, amount: salary > 0 ? leavePayment(salary, days) : 0 });
    }

    // A locked final pay is shown to the staff member only after HR publishes it. Unlocking it hides it again (locking writes a new result).
    if (req.method === 'POST' && action === 'payroll_publish') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const year = Math.round(Number(body.year)), month = Math.round(Number(body.month)), id = text(body.employeeId, 60);
      if (!(year >= 2026 && year <= 2100) || !(month >= 1 && month <= 12) || !/^[0-9a-f-]{36}$/i.test(id)) throw fail(400, 'Choose a staff member and a month.');
      const { data: slip, error: readError } = await db.from('hr_payslips').select('result').eq('employee_id', id).eq('year', year).eq('month', month).eq('status', 'locked').maybeSingle();
      if (readError) throw readError;
      if (!slip || !isFinalPay(slip.result)) throw fail(400, 'Lock the final pay first.');
      if (!payslipHeld(slip.result)) throw fail(409, 'This payslip is already published.');
      const at = new Date().toISOString();
      const { error } = await db.from('hr_payslips').update({ result: { ...slip.result, finalPay: { ...slip.result.finalPay, publishedAt: at } }, updated_at: at }).eq('employee_id', id).eq('year', year).eq('month', month).eq('status', 'locked');
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { payslip_published: `${MONTHS[month - 1].toUpperCase()} ${year} (final pay)`, by: text((user as any)?.email, 120) }, changed_by: user.id });
      return res.status(200).json({ published: at });
    }

    // Past payslips for HR (and Finance): everyone paid in a payroll month, and one person's payslip in the same shape as the staff member sees it.
    if (req.method === 'GET' && action === 'payslip_list') {
      const year = Math.round(Number(req.query.year)), month = Math.round(Number(req.query.month));
      if (!(year >= 2020 && year <= 2100) || !(month >= 1 && month <= 12)) throw fail(400, 'Choose a month.');
      const { data: slips, error } = await db.from('hr_payslips').select('employee_id,status,result').eq('year', year).eq('month', month).limit(1000);
      if (error) throw error;
      const ids = (slips || []).map((row: any) => row.employee_id);
      const { data: people } = ids.length ? await db.from('hr_employees').select('id,company,employee_code,full_name,designation').in('id', ids) : { data: [] as any[] };
      const byId = new Map((people || []).map((p: any) => [p.id, p]));
      return res.status(200).json({ year, month, staff: (slips || []).map((row: any) => { const p: any = byId.get(row.employee_id) || {}; return { id: row.employee_id, code: p.employee_code || '', name: p.full_name || '', company: p.company || '', designation: p.designation || '', status: row.status, net: Number(row.result?.net) || 0, flag: row.result?.recalculated ? (Number(row.result.net) >= Number(row.result.recalculated.net) ? 'over' : 'under') : '' }; }).sort((a: any, b: any) => a.company.localeCompare(b.company) || String(a.code).localeCompare(String(b.code), undefined, { numeric: true })) });
    }
    // Email payslips: each staff member their own, in a locked PDF (HR sends; Finance may look).
    if (action.startsWith('payslip_email_')) return await payslipEmailAction(req, res, db, user, action, body, await branchId(db, 'AraOffice HR Private', true), await hiddenPayslips(db));
    // The original Infotech payslip of January to October 2026, for HR and Finance.
    if (req.method === 'GET' && action === 'payslip_infotech') {
      const id = text(req.query.employeeId, 60), year = Math.round(Number(req.query.year)), month = Math.round(Number(req.query.month));
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw fail(400, 'Choose a staff member.');
      const pdf = await infotechSlip(db, id, year, month);
      return res.status(200).json({ pdf });
    }
    if (req.method === 'GET' && action === 'payslip_view') {
      const id = text(req.query.employeeId, 60), year = Math.round(Number(req.query.year)), month = Math.round(Number(req.query.month));
      const [{ data: slip, error }, { data: me }] = await Promise.all([
        db.from('hr_payslips').select('year,month,status,result,inputs').eq('employee_id', id).eq('year', year).eq('month', month).maybeSingle(),
        db.from('hr_employees').select(PAYSLIP_STAFF).eq('id', id).maybeSingle(),
      ]);
      if (error) throw error;
      if (!slip || !me) throw fail(404, 'That payslip is not available.');
      return res.status(200).json({ status: slip.status, payslip: await finalPayslipSheet(db, id, slip, me), asPaid: slip.result?.recalculated ? await payslipSheet(db, id, slip, me) : null, ...(req.query.marked === '1' && slip.result?.recalculated ? { marked: await recalculatedSheet(db, id, slip, me) } : {}) });   // `payslip` is the one staff and the emails get; `asPaid` is only for HR's Payslip 1 / 2 choice
    }

    // Maybank2U bulk payment file for one company's pay of a month, in the layout Infotech produces (checked against the October file).
    if (req.method === 'GET' && action === 'payroll_bank') {
      // The same file is made for the confirmed incentive pay of a claim month (claimMonth=YYYY-MM), paid on the 16th, instead of a month's salary.
      const claimMonth = text(req.query.claimMonth, 7);
      const incentiveRun = /^\d{4}-\d{2}$/.test(claimMonth);
      const year = incentiveRun ? Number(claimMonth.slice(0, 4)) : Math.round(Number(req.query.year)), month = incentiveRun ? Number(claimMonth.slice(5, 7)) : Math.round(Number(req.query.month));
      const company = text(req.query.company, 2).toUpperCase();
      const valueDate = text(req.query.valueDate, 10);
      if (!(year >= 2020 && year <= 2100) || !(month >= 1 && month <= 12) || !['KJ', 'SK'].includes(company) || !isDate(valueDate)) throw fail(400, 'Choose the month, the company and the value date.');
      const { data: slips, error } = incentiveRun
        ? await db.from('hr_incentive_pay').select('employee_id,amount').eq('claim_month', claimMonth).then((read: any) => ({ data: (read.data || []).map((row: any) => ({ employee_id: row.employee_id, result: { net: Number(row.amount) } })), error: read.error }))
        : await db.from('hr_payslips').select('employee_id,status,result').eq('year', year).eq('month', month);
      if (error) throw fail(400, incentiveRun ? 'Incentive pay is not set up yet.' : 'Payslips are not set up yet.');
      // A final pay has its own file (employeeId) and is left out of the month's salary file, so nobody is paid twice.
      const only = incentiveRun ? '' : text(req.query.employeeId, 60);
      const paying = (slips || []).filter((row: any) => only ? row.employee_id === only && row.status === 'locked' && isFinalPay(row.result) : !isFinalPay(row.result));
      if (only && !paying.length) throw fail(400, 'Lock the final pay first.');
      // slip=2 makes the file at the worked-out-again figures (November 2026); the default is what was paid.
      const again = text(req.query.slip, 1) === '2';
      const made = await buildMaybank(db, paying.map((row: any) => ({ employee_id: row.employee_id, net: Math.max(0, Math.round((Number((again ? slipFigures(row.result) : row.result)?.net || 0) - (incentiveRun ? 0 : Number(row.result?.incentiveAttached || 0))) * 100) / 100) })), company, valueDate);
      if (only && !made.count) throw fail(400, made.problems.join('; ') || 'This staff member is not in that company.');
      return res.status(200).json({ file: `${incentiveRun ? 'MaybankInc' : only ? 'MaybankFinal' : 'MaybankSal'}_${company}_${year}-${String(month).padStart(2, '0')}${only ? `_${valueDate.slice(8, 10)}` : ''}.csv`, csv: made.csv, count: made.count, total: made.total, problems: made.problems, finalPaid: only ? 0 : (slips || []).length - paying.length });
    }

    // Files for the portals: KWSP Form A, PERKESO / EIS / SKBBK and ePCB, one company at a time, from the month's payslips.
    if (req.method === 'GET' && action === 'payroll_file') {
      const year = Math.round(Number(req.query.year)), month = Math.round(Number(req.query.month));
      const company = text(req.query.company, 2).toUpperCase(), kind = text(req.query.kind, 8);
      if (!(year >= 2020 && year <= 2100) || !(month >= 1 && month <= 12) || !['KJ', 'SK'].includes(company) || !['epf', 'socso', 'epcb'].includes(kind)) throw fail(400, 'Choose the month, the company and the file.');
      const [{ data: employer, error: employerError }, { data: slips, error: slipError }] = await Promise.all([
        db.from('hr_employer_details').select('epf_no,socso_no,employer_e_no,company_reg_no').eq('key', 'group').maybeSingle(),
        db.from('hr_payslips').select('employee_id,result').eq('year', year).eq('month', month),
      ]);
      if (employerError || slipError) throw fail(400, 'Payroll files are not set up yet (migration 202611020007).');
      if (!employer) throw fail(400, "The employer's statutory numbers have not been entered yet.");
      const ids = (slips || []).map((row: any) => row.employee_id);
      const { data: people, error: peopleError } = ids.length ? await db.from('hr_employees').select('id,employee_code,full_name,ic_no,epf_no,tax_no,payroll_settings').in('id', ids).eq('company', company) : { data: [], error: null };
      if (peopleError) throw peopleError;
      // A slip worked out again (November 2026, payslip 2) is filed at the second figures: the contributions are paid on what the wage should have been.
      // slip=1 files what was paid; the default (and slip=2) files the worked-out-again figures.
      const asPaid = text(req.query.slip, 1) === '1';
      const slipOf = new Map((slips || []).map((row: any) => [row.employee_id, (asPaid ? row.result : slipFigures(row.result)) || {}]));
      const problems: string[] = [];
      const name = (person: any) => String(person.full_name || '').toUpperCase();
      // Infotech's "Employee EPF Name" (for example BT for BINTI) goes in the KWSP, PERKESO and ePCB files when it differs from the full name.
      const epfName = (person: any) => String(person.payroll_settings?.epfName || '').toUpperCase() || name(person);
      const rows = (people || []).map((person: any) => ({ person, r: slipOf.get(person.id) as any })).filter((item: any) => item.r && item.r.gross > 0);
      // Months brought over from Infotech keep the totals but not the KWSP and PERKESO wages, so they are worked out from the slip the way the pay run
      // does: KWSP counts basic, rest/PH, shift and Care Coordinator pay; PERKESO counts everything except Director Fee, ECC, leave payment, advance, incentives and notice pay.
      const sumOf = (r: any, names: string[]) => (r.allowances || []).filter((a: any) => names.includes(a.name)).reduce((sum: number, a: any) => sum + Number(a.amount || 0), 0);
      for (const item of rows as any[]) {
        const r = item.r; if (!r) continue;
        if (typeof r.kwspWage !== 'number') r.kwspWage = Math.round((Number(r.basic || 0) + Number(r.restPh || 0) + sumOf(r, ['Shift allowance', 'Allowance Care Coordinator'])) * 100) / 100;
        if (typeof r.socsoWage !== 'number') r.socsoWage = Math.round((Number(r.gross || 0) - sumOf(r, ['Director Fee', 'Allowance Care Coordinator', 'Annual Leave Payment', 'Advance', 'Incentives', 'Tuntutan Ganti Notis'])) * 100) / 100;
      }
      if (!rows.length) throw fail(400, `No payslips saved for ${company} in this month.`);
      const now = new Date(Date.now() + 8 * 3600 * 1000);
      const stamp = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}`;
      const mmyyyy = (y: number, m: number) => `${String(m).padStart(2, '0')}${y}`;
      let content = '', file = '';
      if (kind === 'epf') {
        for (const { person } of rows) { if (!String(person.epf_no || '').replace(/\D/g, '')) problems.push(`${name(person)}: no KWSP number`); if (String(person.ic_no || '').replace(/\D/g, '').length !== 12) problems.push(`${name(person)}: IC is not 12 digits`); }
        const next = month === 12 ? { y: year + 1, m: 1 } : { y: year, m: month + 1 };
        content = epfFormA({ employerEpfNo: employer.epf_no, generated: stamp, contributionMonth: mmyyyy(next.y, next.m), rows: rows.map(({ person, r }: any) => ({ memberNo: person.epf_no, ic: person.ic_no, name: epfName(person), code: person.employee_code, employer: r.kwspEmployer, employee: r.kwspEmployee, wages: r.kwspWage })) });
        file = `EPF_${digits9(employer.epf_no)}_${stamp.slice(6)}${stamp.slice(4, 6)}${stamp.slice(0, 4)}.txt`;
      } else if (kind === 'socso') {
        for (const { person } of rows) if (String(person.ic_no || '').replace(/\D/g, '').length !== 12) problems.push(`${name(person)}: IC is not 12 digits`);
        content = socsoFile({ employerSocsoNo: employer.socso_no, companyRegNo: employer.company_reg_no, wageMonth: mmyyyy(year, month), rows: rows.map(({ person, r }: any) => ({ ic: person.ic_no, name: epfName(person), wages: r.socsoWage, socsoEmployer: r.socsoEmployer, socsoEmployee: r.socsoEmployee, eisEmployer: r.eisEmployer, eisEmployee: r.eisEmployee, skbbk: r.skbbk })) });
        file = `${employer.socso_no}_${mmyyyy(year, month)}.txt`;
      } else {
        // The ePCB reference is Infotech's "LHDN EmployeeCode" (for example IG28758028) when one is set, otherwise the staff code.
        const list = rows.map(({ person, r }: any) => ({ taxNo: person.tax_no, name: epfName(person), ic: person.ic_no, pcb: r.pcb, code: String(person.payroll_settings?.lhdnEmployeeCode || '') || person.employee_code }));
        for (const item of list) if (String(item.taxNo || '').replace(/\D/g, '').length < 10) problems.push(`${item.name}: income tax number missing or short`);
        list.sort((a: any, b: any) => String(a.taxNo || '').replace(/\D/g, '').localeCompare(String(b.taxNo || '').replace(/\D/g, '')));
        content = epcbFile({ employerENo: employer.employer_e_no, year, month, rows: list });
        file = `${String(employer.employer_e_no).replace(/\D/g, '')}${String(month).padStart(2, '0')}_${year}.txt`;
      }
      return res.status(200).json({ file, content, count: rows.length, problems });
    }

    // Incentive pay. The approved claims HR has received for a month, one amount per person; HR confirms them for payment on the 16th of the next month.
    if (action === 'payroll_incentive' || action === 'payroll_incentive_confirm') {
      const month = text(req.query.month ?? body.month, 7);
      if (!/^\d{4}-\d{2}$/.test(month)) throw fail(400, 'Choose a month.');
      const { data: claims, error: claimError } = await db.from('incentive_claims').select('staff_id,entries,hr_received_at').eq('month', month).not('hr_submitted_at', 'is', null);
      if (claimError) { if (claimError.code === '42703') throw fail(400, 'Incentive claims are not set up yet.'); throw claimError; }
      const staffIds = [...new Set((claims || []).map((row: any) => row.staff_id))];
      const { data: people, error: peopleError } = staffIds.length ? await db.from('hr_employees').select('id,assessment_staff_id,employee_code,full_name,company,bank_name,bank_account').in('assessment_staff_id', staffIds) : { data: [], error: null };
      if (peopleError) throw peopleError;
      const personOf = new Map((people || []).map((row: any) => [row.assessment_staff_id, row]));
      const { data: paid, error: paidError } = await db.from('hr_incentive_pay').select('employee_id,amount,paid_on').eq('claim_month', month);
      if (paidError) throw fail(400, 'Incentive pay is not set up yet (migration 202611020006).');
      const paidOf = new Map((paid || []).map((row: any) => [row.employee_id, row]));
      const [year, number] = month.split('-').map(Number);
      const paidOn = `${number === 12 ? year + 1 : year}-${String(number === 12 ? 1 : number + 1).padStart(2, '0')}-16`;
      const items = (claims || []).map((row: any) => {
        const person: any = personOf.get(row.staff_id);
        const approved = (Array.isArray(row.entries) ? row.entries : []).filter((entry: any) => entry?.review === 'approved');
        const amount = Math.round(approved.reduce((sum: number, entry: any) => sum + Number(entry.rm || 0), 0) * 100) / 100;
        const done: any = person ? paidOf.get(person.id) : null;
        return { employeeId: person?.id || '', code: person?.employee_code || '', name: person?.full_name || '', company: person?.company || '', bankName: person?.bank_name || '', bankAccount: person?.bank_account || '', linked: Boolean(person), received: Boolean(row.hr_received_at), procedures: approved.length, amount, confirmed: Boolean(done), confirmedAmount: done ? Number(done.amount) : null };
      }).sort((a: any, b: any) => a.code.localeCompare(b.code));
      if (req.method === 'GET') return res.status(200).json({ month, paidOn, items });
      if (req.method !== 'POST') throw fail(405, 'Method not allowed');
      const rows = items.filter((item: any) => item.linked && item.received && !item.confirmed && item.amount > 0).map((item: any) => ({ employee_id: item.employeeId, claim_month: month, amount: item.amount, procedures: item.procedures, paid_on: paidOn, confirmed_by: text(user?.email || '', 120) }));
      if (rows.length) { const { error } = await db.from('hr_incentive_pay').insert(rows); if (error) throw error; }
      return res.status(200).json({ confirmed: rows.length, paidOn });
    }

    // Incentives paid in the months brought over from Infotech: the "Incentives" allowance line on those payslips (read only).
    if (req.method === 'GET' && action === 'payroll_incentive_past') {
      const { data: slips, error: slipError } = await db.from('hr_payslips').select('employee_id,year,month,result').eq('year', 2026).limit(5000);
      if (slipError) throw slipError;
      const found = (slips || []).map((slip: any) => ({ slip, amount: (Array.isArray(slip.result?.allowances) ? slip.result.allowances : []).filter((line: any) => /incentive/i.test(String(line?.name || ''))).reduce((sum: number, line: any) => sum + (Number(line.amount) || 0), 0) })).filter((row: any) => row.amount > 0 && row.slip.result?.source === 'Infotech');
      const ids = [...new Set(found.map((row: any) => row.slip.employee_id))];
      const { data: people, error: peopleError } = ids.length ? await db.from('hr_employees').select('id,employee_code,full_name,company').in('id', ids) : { data: [], error: null };
      if (peopleError) throw peopleError;
      const personOf = new Map((people || []).map((row: any) => [row.id, row]));
      const items = found.map((row: any) => { const person: any = personOf.get(row.slip.employee_id); return { employeeId: row.slip.employee_id, code: person?.employee_code || '', name: person?.full_name || '', company: person?.company || '', year: row.slip.year, month: row.slip.month, amount: Math.round(row.amount * 100) / 100 }; }).sort((a: any, b: any) => a.month - b.month || a.code.localeCompare(b.code));
      return res.status(200).json({ items });
    }

    // The months already paid for one person (HR only): what Infotech paid before AraOffice, and what AraOffice has locked since.
    if (req.method === 'GET' && action === 'payroll_history') {
      const employeeId = text(req.query.employeeId, 60);
      if (!employeeId) throw fail(400, 'Choose a staff member.');
      const { data, error } = await db.from('hr_payslips').select('year,month,status,result').eq('employee_id', employeeId).eq('status', 'locked').order('year', { ascending: false }).order('month', { ascending: false }).limit(60);
      if (error) { if (error.code === '42P01') return res.status(200).json({ months: [], ea: [] }); throw error; }
      // The yearly tax figures (Borang EA) for years before AraOffice ran payroll; empty until migration 202611130001 is run.
      const eaRead = await db.from('hr_ea_annual').select('year,gross_wages,fees_bonus,allowances,mtd,child_relief,kwsp,socso,eis,source').eq('employee_id', employeeId).order('year', { ascending: false });
      const ea = (eaRead.data || []).map((row: any) => ({ year: row.year, gross: Number(row.gross_wages), fees: Number(row.fees_bonus), allowances: Number(row.allowances), pcb: Number(row.mtd), childRelief: Number(row.child_relief), kwsp: Number(row.kwsp), socso: Number(row.socso), eis: Number(row.eis), source: row.source }));
      return res.status(200).json({ ea, months: (data || []).map((row: any) => ({ year: row.year, month: row.month, source: row.result?.source || 'AraOffice', gross: Number(row.result?.gross || 0), kwsp: Number(row.result?.kwspEmployee || 0), perkeso: Number(row.result?.socsoEmployee || 0), eis: Number(row.result?.eisEmployee || 0), pcb: Number(row.result?.pcb || 0), net: Number(row.result?.net || 0) })) });
    }

    // Yearly tax figures for every staff member: the Borang EA that came over from Infotech for earlier years, and for a year with
    // locked payslips (this year) the figures added up from those payslips. A staff member's EA row wins over added-up payslips.
    if (req.method === 'GET' && action === 'tax_summary') {
      // Only the year asked for is read in full; the list of years comes from two light reads of one column each.
      const [peopleRead, eaYearsRead, slipYearsRead] = await Promise.all([
        db.from('hr_employees').select('id,employee_code,full_name,company,status').limit(2000),
        db.from('hr_ea_annual').select('year').limit(5000),
        db.from('hr_payslips').select('year').eq('status', 'locked').limit(10000),
      ]);
      if (peopleRead.error) throw peopleRead.error;
      const notSetUp = ['42P01', 'PGRST205'].includes(eaYearsRead.error?.code);
      if (eaYearsRead.error && !notSetUp) throw eaYearsRead.error;
      if (slipYearsRead.error && slipYearsRead.error.code !== '42P01') throw slipYearsRead.error;
      const years = [...new Set<number>([...(eaYearsRead.data || []).map((row: any) => Number(row.year)), ...(slipYearsRead.data || []).map((row: any) => Number(row.year))])].sort((a, b) => b - a);
      const wanted = Number(req.query.year) || years[0] || new Date().getFullYear();
      const [eaRead, slipRead] = await Promise.all([
        notSetUp ? { data: [], error: null } : db.from('hr_ea_annual').select('employee_id,year,gross_wages,fees_bonus,allowances,mtd,child_relief,kwsp,socso,eis,source').eq('year', wanted).limit(2000),
        db.from('hr_payslips').select('employee_id,year,month,result').eq('status', 'locked').eq('year', wanted).limit(3000),
      ]);
      if (eaRead.error) throw eaRead.error;
      if (slipRead.error && slipRead.error.code !== '42P01') throw slipRead.error;
      const ea = eaRead.data || [], slips = slipRead.data || [];
      const rows: any[] = [];
      for (const person of peopleRead.data || []) {
        const own = ea.find((row: any) => row.employee_id === person.id && Number(row.year) === wanted);
        const base = { id: person.id, code: person.employee_code, name: person.full_name, company: person.company, status: person.status };
        if (own) { rows.push({ ...base, gross: Number(own.gross_wages) + Number(own.allowances), fees: Number(own.fees_bonus), pcb: Number(own.mtd), kwsp: Number(own.kwsp), socso: Number(own.socso), eis: Number(own.eis), childRelief: Number(own.child_relief), source: `EA · ${own.source}`, partial: false }); continue; }
        const mine = slips.filter((row: any) => row.employee_id === person.id && Number(row.year) === wanted).map((row: any) => ({ ...row, result: slipFigures(row.result) }));
        if (!mine.length) continue;
        const add = (key: string) => Math.round(mine.reduce((sum: number, row: any) => sum + Number(row.result?.[key] || 0), 0) * 100) / 100;
        rows.push({ ...base, gross: Math.round(mine.reduce((sum: number, row: any) => sum + taxableGross(row.result), 0) * 100) / 100, fees: 0, pcb: add('pcb'), kwsp: add('kwspEmployee'), socso: add('socsoEmployee'), eis: add('eisEmployee'), childRelief: 0, source: `${mine.length} payslip${mine.length === 1 ? '' : 's'}`, partial: true });
      }
      rows.sort((a, b) => a.company.localeCompare(b.company) || a.code.localeCompare(b.code));
      return res.status(200).json({ year: wanted, years, rows, notSetUp });
    }

    // CP22 (new staff) and CP22A (staff who stopped): everyone who joined or left in the year, with the pay the forms ask for.
    // The forms Infotech printed: HR and System Admin only (not Finance or the directors).
    if (action.startsWith('infotech_form')) {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const get = req.method === 'GET', kind = get ? req.query.kind : body.kind, year = get ? req.query.year : body.year, id = text(get ? req.query.employeeId : body.employeeId, 60);
      if (get && action === 'infotech_forms') return res.status(200).json({ ids: await infotechForms(db, kind, year) });
      if (get && action === 'infotech_form_link') return res.status(200).json({ url: await infotechFormLink(db, kind, year, id) });
      if (req.method === 'POST' && action === 'infotech_form_upload') {
        await saveInfotechForm(db, kind, year, id, body.data);
        await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { infotech_form: `${kind} ${year} uploaded`, by: text((user as any)?.email, 120) }, changed_by: user.id });
        return res.status(200).json({ success: true });
      }
    }
    // Which CP22 and CP22A forms have been saved or printed: kept in the staff change log, the last time for each person.
    // What HR typed over on a CP22 / CP22A: only the changed places of each page, by position, so the rest still follows the staff record.
    if (action === 'tax_notice_edits') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const get = req.method === 'GET', kind = String(get ? req.query.kind : body.kind), year = String(get ? req.query.year : body.year);
      if (!['cp22', 'cp22a'].includes(kind) || !/^20\d{2}$/.test(year)) throw fail(400, 'Choose a form and a year.');
      const branch = await branchId(db, 'AraOffice HR Private', true), key = `tax_notice_edits:${kind}:${year}`;
      const { data: existing, error: readError } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', key).maybeSingle();
      if (readError) throw readError;
      const people: Record<string, Record<string, string>[]> = { ...(existing?.payload?.people || {}) };
      if (req.method === 'POST') {
        for (const [id, pages] of Object.entries(body.people || {}).slice(0, 200)) {
          const clean = (Array.isArray(pages) ? pages : []).slice(0, 4).map((page: any) => Object.fromEntries(Object.entries(page || {}).slice(0, 200).filter(([at]) => /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(at)).map(([at, value]) => [at, String(value ?? '').slice(0, 200)])));
          if (clean.some((page) => Object.keys(page).length)) people[text(id, 60)] = clean; else delete people[text(id, 60)];
        }
        const row: any = { branch_id: branch, state_key: key, payload: { people }, updated_at: new Date().toISOString(), updated_by: user.id };
        const { error } = existing ? await db.from('portal_state').update(row).eq('branch_id', branch).eq('state_key', key) : await db.from('portal_state').insert(row);
        if (error) throw error;
      }
      return res.status(200).json({ people });
    }

    if (action === 'tax_form_log') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const get = req.method === 'GET', kind = String(get ? req.query.kind : body.kind), year = String(get ? req.query.year : body.year);
      if (!['cp22', 'cp22a'].includes(kind) || !/^20\d{2}$/.test(year)) throw fail(400, 'Choose a form and a year.');
      if (req.method === 'POST') {
        const ids = (Array.isArray(body.ids) ? body.ids : []).map((item: unknown) => text(item, 60)).filter(Boolean).slice(0, 500);
        const { error } = await db.from('hr_audit').insert(ids.map((id: string) => ({ employee_id: id, action: 'update', changes: { tax_form: `${kind} ${year}`, note: 'form saved or printed' }, changed_by: user.id })));
        if (error) throw error;
      }
      const { data, error } = await db.from('hr_audit').select('employee_id,changed_at,changed_by').eq('changes->>tax_form', `${kind} ${year}`).order('changed_at', { ascending: false }).limit(1000);
      if (error) throw error;
      const who = [...new Set((data || []).map((row: any) => row.changed_by).filter(Boolean))];
      const { data: names } = who.length ? await db.from('profiles').select('id,full_name').in('id', who) : { data: [] };
      const log: Record<string, { at: string; by: string }> = {};
      for (const row of data || []) log[row.employee_id] ||= { at: row.changed_at, by: (names || []).find((item: any) => item.id === row.changed_by)?.full_name || '' };
      return res.status(200).json({ log });
    }
    if (req.method === 'GET' && action === 'tax_notices') {
      const year = Math.round(Number(req.query.year));
      if (!Number.isFinite(year) || year < 2000 || year > 2100) throw fail(400, 'Choose a year.');
      const [peopleRead, employerRead] = await Promise.all([
        db.from('hr_employees').select('id,employee_code,full_name,company,ic_no,passport_no,tax_no,date_of_birth,gender,nationality,marital_status,phone,email,address_line1,address_line2,postcode,city,state,designation,join_date,resign_date,basic_salary,children').limit(2000),
        db.from('hr_employer_details').select('employer_e_no').eq('key', 'group').maybeSingle(),
      ]);
      if (peopleRead.error) throw peopleRead.error;
      const inYear = (date: unknown) => String(date || '').startsWith(`${year}-`);
      const people = (peopleRead.data || []).filter((row: any) => inYear(row.join_date) || inYear(row.resign_date));
      const leavers = people.filter((row: any) => inYear(row.resign_date)).map((row: any) => row.id);
      const slipRead = leavers.length ? await db.from('hr_payslips').select('employee_id,result,inputs').eq('status', 'locked').eq('year', year).in('employee_id', leavers).limit(3000) : { data: [], error: null };
      if (slipRead.error) throw slipRead.error;
      // The salary at joining: what it was before the first raise, otherwise the present basic salary.
      const raiseRead = people.length ? await db.from('hr_career_history').select('employee_id,from_value').in('kind', ['Increment', 'Salary Adjustment']).in('employee_id', people.map((row: any) => row.id)).order('event_date', { ascending: true }).limit(2000) : { data: [], error: null };
      if (raiseRead.error && raiseRead.error.code !== '42P01') throw raiseRead.error;
      const officer: any = (peopleRead.data || []).find((row: any) => (!row.resign_date || row.resign_date >= new Date().toISOString().slice(0, 10)) && /human resources? officer/i.test(row.designation || ''));
      const staff = people.map((row: any) => {
        const slips = (slipRead.data || []).filter((slip: any) => slip.employee_id === row.id);
        const mine = slips.map((slip: any) => slipFigures(slip.result));
        const total = (value: (figures: any) => number) => Math.round(mine.reduce((sum: number, figures: any) => sum + value(figures), 0) * 100) / 100;
        // Leave pay as on Infotech's CP22A: it goes on row 2 and comes off row 1.
        const { salary: salaryRow, leave: leaveRow } = cp22aIncome(slips.map((slip: any) => ({ figures: slipFigures(slip.result), inputs: slip.inputs })));
        return {
          id: row.id, code: row.employee_code, name: row.full_name, company: row.company, ic: row.ic_no || row.passport_no || '', tin: row.tax_no || '', dob: row.date_of_birth, gender: row.gender || '', nationality: row.nationality || '', marital: row.marital_status || '',
          phone: row.phone || '', email: row.email || '', address1: row.address_line1 || '', address2: row.address_line2 || '', postcode: row.postcode || '', city: row.city || '', state: row.state || '', designation: row.designation || '',
          joined: row.join_date, left: row.resign_date, salary: Number((raiseRead.data || []).find((raise: any) => raise.employee_id === row.id)?.from_value || row.basic_salary || 0), childCount: Array.isArray(row.children) ? row.children.length : 0, childRelief: 0,
          gross: Math.floor(salaryRow), leave: Math.trunc(leaveRow), kwsp: Math.floor(total((figures) => Number(figures?.kwspEmployee || 0))), pcb: total((figures) => Number(figures?.pcb || 0)),
        };
      });
      return res.status(200).json({ staff, employer: { eNo: employerRead.data?.employer_e_no || '' }, officer: { name: officer?.full_name || '', ic: officer?.ic_no || '', designation: officer?.designation || '' } });
    }

    // The Charts tab (also the CEO's and the COO's): HR sees everything, pay and tax included.
    if (req.method === 'GET' && action === 'charts') return res.status(200).json(await ceoCharts(db, String(req.query.refresh || '') === '1', true, String((user as any)?.id || '')));
    if (req.method === 'GET' && action === 'headcount') return res.status(200).json(await headcount(db));

    // Everything the printed Borang EA and the CP8D list need, for the staff who have a yearly EA row for the year (HR only).
    if (req.method === 'GET' && action === 'tax_forms') {
      const year = Math.round(Number(req.query.year));
      if (!Number.isFinite(year) || year < 2000 || year > 2100) throw fail(400, 'Choose a year.');
      const [peopleRead, eaRead, employerRead] = await Promise.all([
        db.from('hr_employees').select('id,employee_code,full_name,company,status,ic_no,passport_no,date_of_birth,marital_status,spouse_working,children,designation,employment_type,join_date,resign_date,epf_no,socso_no,tax_no').limit(2000),
        db.from('hr_ea_annual').select('employee_id,gross_wages,fees_bonus,allowances,mtd,child_relief,kwsp,socso,eis,details').eq('year', year).limit(2000),
        db.from('hr_employer_details').select('epf_no,socso_no,employer_e_no,company_reg_no').eq('key', 'group').maybeSingle(),
      ]);
      if (['42P01', 'PGRST205'].includes(eaRead.error?.code)) return res.status(200).json({ year, rows: [], employer: null, notSetUp: true });
      if (peopleRead.error) throw peopleRead.error;
      if (eaRead.error) throw eaRead.error;
      const byId = new Map((peopleRead.data || []).map((row: any) => [row.id, row]));
      const rows = (eaRead.data || []).map((ea: any) => {
        const person: any = byId.get(ea.employee_id);
        if (!person) return null;
        return {
          id: person.id, code: person.employee_code, name: person.full_name, company: person.company, status: person.status, ic: person.ic_no || person.passport_no || '', tin: person.tax_no, dob: person.date_of_birth, marital: person.marital_status, spouseWorking: person.spouse_working,
          childCount: Array.isArray(person.children) ? person.children.length : 0, designation: person.designation, employmentType: person.employment_type, joined: person.join_date, left: person.resign_date, epfNo: person.epf_no, socsoNo: person.socso_no,
          gross: Number(ea.gross_wages), fees: Number(ea.fees_bonus), allowances: Number(ea.allowances), pcb: Number(ea.mtd), childRelief: Number(ea.child_relief), kwsp: Number(ea.kwsp), socso: Number(ea.socso), eis: Number(ea.eis), details: Array.isArray(ea.details) ? ea.details : [],
        };
      }).filter(Boolean).sort((a: any, b: any) => a.company.localeCompare(b.company) || a.code.localeCompare(b.code));
      const employer = employerRead.data ? { eNo: employerRead.data.employer_e_no, regNo: employerRead.data.company_reg_no } : null;
      return res.status(200).json({ year, rows, employer });
    }

    if (req.method === 'GET' && action === 'career') {
      const employeeId = text(req.query.employeeId, 60);
      if (!employeeId) throw fail(400, 'Choose a staff member.');
      const { data, error } = await db.from('hr_career_history').select('id,event_date,kind,detail,from_value,to_value,amount,source').eq('employee_id', employeeId).order('event_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(300);
      if (error) { if (error.code === '42P01') return res.status(200).json({ entries: [], notSetUp: true }); throw error; }
      return res.status(200).json({ entries: (data || []).map((row: any) => ({ id: row.id, date: row.event_date, kind: row.kind, detail: row.detail, from: row.from_value, to: row.to_value, amount: row.amount === null ? null : Number(row.amount), source: row.source })) });
    }

    // HR corrects a line of the employment history (date, event, detail, from, to, amount). If it is the latest increment or salary
    // adjustment, the staff member's current basic salary follows it, as when it was added.
    if (req.method === 'POST' && action === 'career_edit') {
      const id = text(body.id, 60), date = text(body.date, 10), kind = text(body.kind, 60);
      if (!id) throw fail(400, 'Choose the line to change.');
      if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)))) throw fail(400, 'Choose a valid date.');
      if (!kind) throw fail(400, 'Write the event, for example Increment.');
      const amount = body.amount === '' || body.amount === null || body.amount === undefined ? null : Number(body.amount);
      if (amount !== null && !Number.isFinite(amount)) throw fail(400, 'The amount must be a number.');
      const { data: row, error: readError } = await db.from('hr_career_history').select('employee_id,kind,event_date,detail,from_value,to_value,amount').eq('id', id).maybeSingle();
      if (readError) throw readError;
      if (!row) throw fail(404, 'That line was not found.');
      const patch = { event_date: date || null, kind, detail: text(body.detail, 200), from_value: text(body.from, 60), to_value: text(body.to, 60), amount };
      const { error } = await db.from('hr_career_history').update(patch).eq('id', id);
      if (error) throw error;
      let salary: number | null = null;
      if (/^(increment|salary adjustment)$/i.test(kind) && Number.isFinite(Number(patch.to_value)) && patch.to_value !== '') {
        const { data: latest } = await db.from('hr_career_history').select('id').eq('employee_id', row.employee_id).in('kind', ['Increment', 'Salary Adjustment']).order('event_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(1);
        if (latest?.[0]?.id === id) {
          salary = Math.round(Number(patch.to_value) * 100) / 100;
          const { error: salaryError } = await db.from('hr_employees').update({ basic_salary: salary }).eq('id', row.employee_id);
          if (salaryError) throw salaryError;
        }
      }
      await db.from('hr_audit').insert({ employee_id: row.employee_id, action: 'update', changes: { history_edit: [`${row.kind} ${row.event_date || ''} ${row.from_value}>${row.to_value}`, `${kind} ${date} ${patch.from_value}>${patch.to_value}`], ...(salary !== null ? { basic_salary: ['', String(salary)] } : {}) }, changed_by: user.id });
      return res.status(200).json({ success: true, salaryChanged: salary });
    }

    // HR removes a line of the employment history. If it was the latest increment or salary adjustment and the basic salary still equals
    // its "To" value, the basic salary goes back to its "From" value, so a wrongly keyed raise leaves nothing behind.
    if (req.method === 'POST' && action === 'career_delete') {
      const id = text(body.id, 60);
      if (!id) throw fail(400, 'Choose the line to remove.');
      const { data: row, error: readError } = await db.from('hr_career_history').select('employee_id,kind,event_date,from_value,to_value').eq('id', id).maybeSingle();
      if (readError) throw readError;
      if (!row) throw fail(404, 'That line was not found.');
      let restored: number | null = null;
      if (/^(increment|salary adjustment)$/i.test(row.kind) && row.from_value !== '' && Number.isFinite(Number(row.from_value))) {
        const { data: latest } = await db.from('hr_career_history').select('id').eq('employee_id', row.employee_id).in('kind', ['Increment', 'Salary Adjustment']).order('event_date', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(1);
        const { data: person } = await db.from('hr_employees').select('basic_salary').eq('id', row.employee_id).maybeSingle();
        if (latest?.[0]?.id === id && Math.round(Number(person?.basic_salary || 0) * 100) === Math.round(Number(row.to_value) * 100)) restored = Math.round(Number(row.from_value) * 100) / 100;
      }
      const { error } = await db.from('hr_career_history').delete().eq('id', id);
      if (error) throw error;
      if (restored !== null) {
        const { error: salaryError } = await db.from('hr_employees').update({ basic_salary: restored }).eq('id', row.employee_id);
        if (salaryError) throw salaryError;
      }
      await db.from('hr_audit').insert({ employee_id: row.employee_id, action: 'update', changes: { history_removed: [`${row.kind} ${row.event_date || ''} ${row.from_value}>${row.to_value}`, ''], ...(restored !== null ? { basic_salary: [row.to_value, String(restored)] } : {}) }, changed_by: user.id });
      return res.status(200).json({ success: true, salaryChanged: restored });
    }

    // A pay raise: records it in the employment history (the pay run pays the days before the date at the old salary) and sets the new basic salary.
    if (req.method === 'POST' && action === 'increment_save') {
      const employeeId = text(body.employeeId, 60), date = text(body.date, 10);
      let next = Math.round(Number(body.newSalary) * 100) / 100;
      if (!employeeId) throw fail(400, 'Choose a staff member.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw fail(400, 'Choose the date the new salary starts.');
      const { data: person, error: personError } = await db.from('hr_employees').select('id,basic_salary').eq('id', employeeId).maybeSingle();
      if (personError) throw personError;
      if (!person) throw fail(404, 'Staff member not found.');
      const before = Math.round(Number(person.basic_salary || 0) * 100) / 100;
      // HR types the increase; the new basic salary is the salary now plus the increase (worked out here, from the salary on record).
      if (body.increase !== undefined && body.increase !== null && body.increase !== '') {
        const increase = Math.round(Number(body.increase) * 100) / 100;
        if (!(increase > 0) || increase > 1000000) throw fail(400, 'Type the increase in RM.');
        next = Math.round((before + increase) * 100) / 100;
      }
      if (!(next > 0) || next > 1000000) throw fail(400, 'Type the increase in RM.');
      if (before === next) throw fail(400, 'The new salary is the same as the current one.');
      const { error: historyError } = await db.from('hr_career_history').insert({ employee_id: employeeId, event_date: date, kind: 'Increment', detail: 'BASIC SALARY', from_value: before.toFixed(2), to_value: next.toFixed(2), amount: Math.round((next - before) * 100) / 100, source: 'AraOffice' });
      if (historyError) throw historyError;
      const { error: salaryError } = await db.from('hr_employees').update({ basic_salary: next }).eq('id', employeeId);
      if (salaryError) throw salaryError;
      await db.from('hr_audit').insert({ employee_id: employeeId, action: 'update', changes: { basic_salary: [String(before), String(next)], increment_date: ['', date] }, changed_by: user.id });
      return res.status(200).json({ success: true });
    }

    // Documents on a staff profile: HR sees every one, and can add or remove any.
    if (action === 'documents' || action.startsWith('document_')) {
      const employeeId = text(req.query.employeeId || body.employeeId, 60);
      if (!employeeId) throw fail(400, 'Choose a staff member.');
      if (req.method === 'GET' && action === 'documents') return res.status(200).json({ documents: await listDocuments(db, employeeId) });
      if (req.method === 'POST' && action === 'document_upload') {
        const doc = await addDocument(db, { employeeId, kind: body.kind, fileName: body.name, base64: body.data, uploadedBy: 'hr' });
        await db.from('hr_audit').insert({ employee_id: employeeId, action: 'update', changes: { documents: ['', `added ${doc.name}`] }, changed_by: user.id });
        return res.status(200).json({ document: doc });
      }
      if (req.method === 'GET' && action === 'document_open') return res.status(200).json({ url: await documentLink(db, await ownedDocument(db, employeeId, req.query.id), req.query.download === '1') });
      if (req.method === 'POST' && action === 'document_delete') {
        const row = await ownedDocument(db, employeeId, body.id);
        await removeDocument(db, row);
        await db.from('hr_audit').insert({ employee_id: employeeId, action: 'update', changes: { documents: [`removed ${row.file_name}`, ''] }, changed_by: user.id });
        return res.status(200).json({ ok: true });
      }
    }

    // Staff asking HR to change their own details (from Individual Sign In). `profile_requests` lists what waits and what was decided;
    // `profile_request_decide` approves (the details change, and it is written to the profile's recent changes) or rejects.
    if (req.method === 'GET' && action === 'profile_requests') {
      const { data, error } = await db.from('hr_profile_requests').select('id,employee_id,changes,status,requested_at,decided_at,decision_note').order('requested_at', { ascending: false }).limit(120);
      if (error) { if (error.code === '42P01') return res.status(200).json({ pending: 0, requests: [], notSetUp: true }); throw error; }
      const ids = [...new Set((data || []).map((row: any) => row.employee_id))];
      const { data: people } = ids.length ? await db.from('hr_employees').select('id,company,employee_code,full_name').in('id', ids) : { data: [] };
      const who = new Map((people || []).map((p: any) => [p.id, p]));
      const requests = (data || []).map((row: any) => { const p: any = who.get(row.employee_id); return { id: row.id, name: p?.full_name || '', company: p?.company || '', code: p?.employee_code || '', status: row.status, changes: row.changes || {}, requestedAt: row.requested_at, decidedAt: row.decided_at, note: row.decision_note || '' }; });
      return res.status(200).json({ pending: requests.filter((r: any) => r.status === 'pending').length, requests });
    }
    if (req.method === 'POST' && action === 'profile_request_decide') {
      const id = text(body.id, 60), approve = body.approve === true, note = text(body.note, 300);
      const { data: request, error } = await db.from('hr_profile_requests').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!request) throw fail(404, 'Request not found.');
      if (request.status !== 'pending') throw fail(409, 'This request has already been decided.');
      if (approve) {
        const { data: person, error: personError }: { data: any; error: any } = await (db as any).from('hr_employees').select(REQUEST_SELECT).eq('id', request.employee_id).maybeSingle();
        if (personError) throw personError;
        if (!person) throw fail(404, 'The staff profile no longer exists.');
        const patch = patchFrom(person, request.changes || {});
        const { error: updateError } = await db.from('hr_employees').update({ ...patch, updated_at: now }).eq('id', request.employee_id);
        if (updateError) throw updateError;
        const changes: Record<string, unknown> = {}; for (const [column, change] of Object.entries(request.changes || {}) as [string, any][]) changes[column] = [change.from, change.to];
        const { error: auditError } = await db.from('hr_audit').insert({ employee_id: request.employee_id, action: 'update', changes: { ...changes, source: ['', 'Staff request'] }, changed_by: user.id });
        if (auditError) throw auditError;
      }
      const { error: decideError } = await db.from('hr_profile_requests').update({ status: approve ? 'approved' : 'rejected', decided_by: user.id, decided_at: now, decision_note: note }).eq('id', id);
      if (decideError) throw decideError;
      return res.status(200).json({ success: true });
    }

    // Undo an approval: the details HR approved go back to what they were when the staff member asked (only the ones that were not changed again since), the audit log
    // says so, and the request waits again so HR can decide it once more.
    if (req.method === 'POST' && action === 'profile_request_undo') {
      const id = text(body.id, 60);
      const { data: request, error } = await db.from('hr_profile_requests').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!request) throw fail(404, 'Request not found.');
      if (request.status !== 'approved') throw fail(409, 'Only an approved request can be undone.');
      const { data: person, error: personError }: { data: any; error: any } = await (db as any).from('hr_employees').select(REQUEST_SELECT).eq('id', request.employee_id).maybeSingle();
      if (personError) throw personError;
      if (!person) throw fail(404, 'The staff profile no longer exists.');
      const back: Record<string, { from: unknown; to: unknown }> = {}, skipped: string[] = [];
      for (const [column, change] of Object.entries(request.changes || {}) as [string, any][]) {
        let saved: unknown; try { saved = cleanValue(column, change.to, person); } catch { saved = change.to; }
        if (profileSame(person[column], saved)) back[column] = { from: person[column], to: change.from }; else skipped.push(column);
      }
      if (!Object.keys(back).length) throw fail(409, 'These details were changed again after the approval, so nothing was undone. Change them in the profile if needed.');
      let patch: Record<string, unknown>;
      try { patch = patchFrom(person, back); } catch (cause) { throw fail(409, `The earlier details could not be put back: ${(cause as Error).message}`); }
      const { error: updateError } = await db.from('hr_employees').update({ ...patch, updated_at: now }).eq('id', request.employee_id);
      if (updateError) throw updateError;
      const changes: Record<string, unknown> = {}; for (const [column, change] of Object.entries(back)) changes[column] = [change.from, change.to];
      await db.from('hr_audit').insert({ employee_id: request.employee_id, action: 'update', changes: { ...changes, source: ['', 'Staff request approval undone'] }, changed_by: user.id });
      const { error: reopenError } = await db.from('hr_profile_requests').update({ status: 'pending', decided_by: null, decided_at: null, decision_note: '' }).eq('id', id);
      if (reopenError) throw reopenError;
      return res.status(200).json({ success: true, restored: Object.keys(back), skipped });
    }

    // One day changed on screen by HR. It is saved and written to the audit log (who, when, before, after, and an optional
    // reason). An empty code clears the day, so the person's usual working weekdays apply again.
    if (req.method === 'POST' && action === 'roster_set') {
      const ROSTER_CODES = new Set(['AM-9', 'AM-12', 'AM-6', 'AM-5', 'PM', 'OFF', 'REST', 'AM', 'OH', 'PH', 'NA', 'RESIGN', ...ROSTER_LEAVE_CODES]);
      const employeeId = text(body.employeeId, 60), date = text(body.date, 10), reason = text(body.reason, 200);
      const shift = text(body.shift, 30).toUpperCase();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw fail(400, 'Choose a valid date.');
      if (shift && !ROSTER_CODES.has(shift)) throw fail(400, 'Choose a roster code from the list.');
      const { data: person, error: personError } = await db.from('hr_employees').select('id,designation,company').eq('id', employeeId).maybeSingle();
      if (personError) throw personError;
      if (!person) throw fail(404, 'Profile not found.');
      // The Clinical Admin office (no HR access) changes only clinic assistants and clinical admin of its own branch, never doctors or other branches.
      if (profile.role !== 'super_admin' && !access.includes('hr') && (!(/\b(DR|DOCTOR)\b/i.test(String(person.designation || '')) ? access.includes('coo') : CLINICAL_ROSTER_STAFF.test(String(person.designation || ''))) || (!access.includes('coo') && person.company !== await clinicalCompany(db, user.id)))) throw fail(403, NOT_AUTHORIZED);
      if (profile.role !== 'super_admin' && !access.includes('hr') && ROSTER_LEAVE_CODES.has(shift) && !leaveApplied(await leaveApplications(db, [employeeId], date, date), employeeId, date, shift)) throw fail(400, `${shift} can only be put on the roster after the staff member has applied for that leave. Ask them to apply in Leave; the roster then shows it by itself.`);
      await assertPayrollOpen(db, employeeId, date);
      if (todayMY() >= `${date.slice(0, 7)}-01`) await keepRosterOriginal(db, user.id, date.slice(0, 7));
      const { data: before, error: beforeError } = await db.from('hr_roster').select('shift').eq('employee_id', employeeId).eq('work_date', date).maybeSingle();
      if (beforeError) throw beforeError;
      if ((before?.shift || '') === shift) throw fail(400, 'That is already the code for this day.');
      if (shift) {
        const works = !['OFF', 'REST', 'PH', 'NA', 'RESIGN'].includes(shift) && !ROSTER_LEAVE_CODES.has(shift);
        const { error } = await db.from('hr_roster').upsert({ employee_id: employeeId, work_date: date, shift, works, note: ROSTER_LEAVE_CODES.has(shift) ? shift : '' }, { onConflict: 'employee_id,work_date' });
        if (error) throw error;
      } else {
        const { error } = await db.from('hr_roster').delete().eq('employee_id', employeeId).eq('work_date', date);
        if (error) throw error;
      }
      const { error: auditError } = await db.from('hr_audit').insert({ employee_id: employeeId, action: 'roster', changes: { [`roster_${date}`]: [before?.shift || '', shift], ...(reason ? { roster_reason: ['', reason] } : {}) }, changed_by: user.id });
      if (auditError) throw auditError;
      return res.status(200).json({ success: true });
    }
    // Download all (Reports): HR must type the HR account's password again before the reports are made. The password is checked against Supabase Auth for the account that is signed in,
    // never stored or logged, and every attempt that passes is written to a small log (who, when, which month and branch). Wrong tries are slowed down and counted.
    if (req.method === 'POST' && action === 'bulk_verify') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const key = String(user.id);
      const now = Date.now(), entry = await readTries(db, key);
      if (now - entry.since > 15 * 60000) { entry.count = 0; entry.since = now; }
      if (entry.count >= 5) throw fail(429, 'Too many wrong passwords. Wait 15 minutes and try again.');
      const password = String(body.password || '');
      if (!password || password.length > 200 || !profile.email) throw fail(400, 'Type the HR password.');
      const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL, anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
      if (!url || !anon) throw fail(500, 'The password check is not set up on the server.');
      // "The HR password" is the password of the shared HR office account (its email starts with hr@); the password of the account that is signed in now is accepted too (for example System Admin).
      const candidates = new Set<string>([String(profile.email)]);
      try {
        const { data: listed } = await db.auth.admin.listUsers({ perPage: 200 });
        for (const account of listed?.users || []) if (/^hr@/i.test(String(account.email || '')) && Array.isArray(account.app_metadata?.office_access) && account.app_metadata.office_access.includes('hr')) candidates.add(String(account.email));
      } catch { /* the signed-in account alone is still checked */ }
      let passed = false, problem = '';
      for (const email of candidates) {
        const checked = await fetch(`${url}/auth/v1/token?grant_type=password`, { method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
        if (checked.ok) { passed = true; break; }
        if (checked.status !== 400) problem = `The password check could not be done (code ${checked.status}). Try again.`;
      }
      if (!passed) { if (problem) throw fail(502, problem); entry.count += 1; await writeTries(db, key, entry, user.id); throw fail(400, 'That password is not correct. Use the HR account password.'); }
      if (entry.count) await writeTries(db, key, null, user.id);
      try {
        const branch = await branchId(db, 'AraOffice HR Private', true);
        const { data: row } = await db.from('portal_state').select('payload').eq('branch_id', branch).eq('state_key', 'bulk_download_log').maybeSingle();
        const list = Array.isArray(row?.payload?.log) ? row.payload.log : [];
        list.unshift({ at: new Date().toISOString(), by: profile.full_name || profile.email, month: text(body.month, 7), company: text(body.company, 4) || 'KJ and SK' });
        const record: any = { branch_id: branch, state_key: 'bulk_download_log', payload: { log: list.slice(0, 200) }, updated_at: new Date().toISOString(), updated_by: user.id };
        const { error: logError } = row ? await db.from('portal_state').update(record).eq('branch_id', branch).eq('state_key', 'bulk_download_log') : await db.from('portal_state').insert(record);
        if (logError) throw logError;
      } catch { /* the check passed; the log is best effort */ }
      return res.status(200).json({ success: true });
    }
    // Save the roster of a month as its start-of-month version (from December 2026). It replaces an earlier copy.
    if (req.method === 'POST' && action === 'roster_original_save') {
      if (profile.role !== 'super_admin' && !access.includes('hr')) throw fail(403, 'Access restricted.');
      const month = /^\d{4}-\d{2}$/.test(String(body.month)) ? String(body.month) : '';
      if (!month || month < ROSTER_ORIGINAL_FROM) throw fail(400, `The two versions start from ${ROSTER_ORIGINAL_FROM}.`);
      await keepRosterOriginal(db, user.id, month, true);
      return res.status(200).json({ success: true });
    }
    // The changes made on screen for a month, newest first.
    if (req.method === 'GET' && action === 'roster_log') {
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month)) ? String(req.query.month) : '';
      if (!month) throw fail(400, 'Choose a month.');
      const { data, error } = await db.from('hr_audit').select('employee_id,changes,changed_by,changed_at').eq('action', 'roster').order('changed_at', { ascending: false }).limit(400);
      if (error) throw error;
      const rows = (data || []).filter((row: any) => Object.keys(row.changes || {}).some((key) => key.startsWith(`roster_${month}`)));
      const peopleIds = [...new Set(rows.map((row: any) => row.employee_id).filter(Boolean))], userIds = [...new Set(rows.map((row: any) => row.changed_by).filter(Boolean))];
      const [{ data: people }, { data: users }] = await Promise.all([
        peopleIds.length ? db.from('hr_employees').select('id,company,employee_code,full_name').in('id', peopleIds) : { data: [] },
        userIds.length ? db.from('profiles').select('id,full_name').in('id', userIds) : { data: [] },
      ]);
      const who = new Map((people || []).map((p: any) => [p.id, p])), by = new Map((users || []).map((u: any) => [u.id, u.full_name]));
      const log = rows.flatMap((row: any) => Object.keys(row.changes).filter((key) => key.startsWith(`roster_${month}`)).map((key) => { const [from, to] = row.changes[key] || ['', '']; const p: any = who.get(row.employee_id); return { at: row.changed_at, by: by.get(row.changed_by) || '', name: p?.full_name || '', company: p?.company || '', code: p?.employee_code || '', date: key.slice(7), from, to, reason: row.changes.roster_reason?.[1] || '' }; }));
      // HR sees every change; a Clinical Admin account sees only the changes made to its own branch's staff.
      const seesAll = profile.role === 'super_admin' || access.includes('hr') || access.includes('coo');
      const logCompany = seesAll ? '' : await clinicalCompany(db, user.id);
      const visible = seesAll ? log : log.filter((item: any) => item.company === logCompany);
      return res.status(200).json({ log: visible.sort((a: any, b: any) => String(b.at).localeCompare(String(a.at)) || a.date.localeCompare(b.date)).slice(0, 300) });
    }

    // Creates the staff member's individual sign-in from their HR profile and links it: they sign in with the short name given here, their
    // staff code and the last 4 digits of their IC (then choose a password). If a sign-in with this staff code already exists but is not
    // linked to a profile yet, it is linked instead of creating a second one.
    if (req.method === 'POST' && action === 'create_sign_in') {
      const id = text(body.id, 60), name = text(body.name, 60);
      if (name.length < 2) throw fail(400, 'Enter the name they will sign in with, for example their first name.');
      const { data: person, error } = await db.from('hr_employees').select('id,company,employee_code,full_name,ic_no,assessment_staff_id,status').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!person) throw fail(404, 'Profile not found.');
      if (person.assessment_staff_id) throw fail(409, 'This staff member already has an individual sign-in.');
      const code = String(person.employee_code || '').trim().toUpperCase();
      if (!code) throw fail(400, 'The profile has no staff code yet.');
      const { data: existing } = await db.from('assessment_staff').select('id').eq('staff_code', code).maybeSingle();
      let staffId = existing?.id as string | undefined;
      if (existing) {
        const { data: taken } = await db.from('hr_employees').select('id').eq('assessment_staff_id', existing.id).maybeSingle();
        if (taken) throw fail(409, 'That staff code already belongs to another profile.');
      } else {
        const last4 = String(person.ic_no || '').replace(/\D/g, '').slice(-4);
        if (last4.length !== 4) throw fail(400, 'Add the IC number to the profile first: the last 4 digits are their first password.');
        const { data: created, error: createError } = await db.from('assessment_staff').insert({ name, staff_code: code, branch: person.company, active: person.status === 'Active', can_preview: false, failed_logins: 0, ic4_hash: hashIc4(last4) }).select('id').single();
        if (createError) throw createError;
        staffId = created.id;
      }
      const { error: linkError } = await db.from('hr_employees').update({ assessment_staff_id: staffId, updated_at: now, updated_by: user.id }).eq('id', id);
      if (linkError) throw linkError;
      await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes: { individual_sign_in: [null, existing ? 'linked to the existing sign-in' : `created (sign in as "${name}")`] }, changed_by: user.id });
      return res.status(200).json({ success: true, linkedExisting: Boolean(existing) });
    }

    // Clears the staff member's individual-sign-in password: they sign in with the last 4 IC digits
    // again and choose a new one.
    if (req.method === 'POST' && action === 'reset_sign_in') {
      const id = text(body.id, 60);
      const { data: person, error: personError } = await db.from('hr_employees').select('id,assessment_staff_id').eq('id', id).maybeSingle();
      if (personError) throw personError;
      if (!person?.assessment_staff_id) throw fail(404, 'This staff member has no individual sign-in yet.');
      const { error } = await db.from('assessment_staff').update({ password_hash: null, password_set_at: null, failed_logins: 0, locked_until: null, updated_at: now }).eq('id', person.assessment_staff_id);
      if (error) throw error;
      await db.from('assessment_sessions').delete().eq('staff_id', person.assessment_staff_id);
      await db.from('hr_audit').insert({ employee_id: person.id, action: 'sign_in_reset', changes: {}, changed_by: user.id });
      return res.status(200).json({ success: true });
    }

    if (req.method === 'POST' && action === 'save_employee') {
      const row = encode(body.employee || {});
      // Keep this tax/profile date in the existing settings JSON, separate from the last working day.
      const retirementDate = body.employee?.retirementDate;
      if (retirementDate && (!isDate(retirementDate) || !Number.isFinite(Date.parse(retirementDate)) || new Date(retirementDate).toISOString().slice(0, 10) !== retirementDate)) throw fail(400, 'Enter a valid retirement / end of contract date.');
      const retirementSettings = retirementDate !== undefined ? { retirementDate: retirementDate || '' } : {};
      let taxSettings = {};
      if (body.employee?.taxDetails !== undefined && body.employee?.taxDetails !== null) {
        try { taxSettings = { ...taxPayrollPatch(body.employee.payroll || {}), taxDetails: validateTaxProfile(body.employee.taxDetails) }; }
        catch (cause) { throw fail(400, cause instanceof Error ? cause.message : 'Invalid tax details.'); }
      } else if (body.employee?.payroll) {
        try { taxSettings = taxPayrollPatch(body.employee.payroll); }
        catch (cause) { throw fail(400, cause instanceof Error ? cause.message : 'Invalid tax details.'); }
      }
      // SKBBK (24-hour cover) is the staff member's own choice, so HR can switch it on or off: only a real Yes/No is saved.
      const skbbkChoice = body.employee?.payroll?.skbbk;
      if (skbbkChoice !== undefined && typeof skbbkChoice !== 'boolean') throw fail(400, 'Choose Yes or No for SKBBK.');
      if (typeof skbbkChoice === 'boolean') taxSettings = { ...taxSettings, skbbk: skbbkChoice };
      if (!row.company) throw fail(400, 'Choose the company (KJ or SK).');
      const id = text(body.employee?.id, 60);
      if (id) {
        const { data: before, error: readError } = await db.from('hr_employees').select('*').eq('id', id).maybeSingle();
        if (readError) throw readError;
        if (!before) throw fail(404, 'Profile not found.');
        const savedRow = { ...row, payroll_settings: { ...(before.payroll_settings || {}), ...retirementSettings, ...taxSettings } };
        // Only fields that really changed go in the audit log (salary comes back from the database as text).
        const same = (key: string, value: unknown) => key === 'basic_salary' ? Number((before as any)[key]) === value : canonical((before as any)[key] ?? null) === canonical(value ?? null);
        const changes = Object.fromEntries(Object.entries(savedRow).filter(([key, value]) => !same(key, value)).map(([key, value]) => [key, [(before as any)[key] ?? null, value]]));
        const { data, error } = await db.from('hr_employees').update({ ...savedRow, updated_at: now, updated_by: user.id }).eq('id', id).select('*').single();
        if (error?.code === '23505') throw fail(409, `Employee code ${row.employee_code} is already used in ${row.company}.`);
        if (error) throw error;
        if (Object.keys(changes).length) await db.from('hr_audit').insert({ employee_id: id, action: 'update', changes, changed_by: user.id });
        await keepHistory(db, id, changeLines(before, savedRow, new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)));
        // A corrected date joined moves the "Join Date" line AraOffice wrote (an Infotech line is left as it came).
        if (before.join_date !== data.join_date && data.join_date) {
          const { data: moved } = await db.from('hr_career_history').update({ event_date: data.join_date }).eq('employee_id', id).eq('kind', 'Join Date').eq('source', 'AraOffice').select('id');
          if (!moved?.length) { const { data: any } = await db.from('hr_career_history').select('id').eq('employee_id', id).eq('kind', 'Join Date').limit(1); if (!any?.length) await keepHistory(db, id, joinLine(data)); }
        }
        return res.status(200).json({ employee: decode(data) });
      }
      const malaysian = !String(row.nationality || '').trim() || /malaysia/i.test(String(row.nationality));
      const { data, error } = await db.from('hr_employees').insert({ ...row, payroll_settings: { ...(malaysian ? STANDARD_PAYROLL : {}), ...retirementSettings, ...taxSettings }, updated_by: user.id }).select('*').single();
      if (error?.code === '23505') throw fail(409, `Employee code ${row.employee_code} is already used in ${row.company}.`);
      if (error) throw error;
      await db.from('hr_audit').insert({ employee_id: data.id, action: 'create', changes: {}, changed_by: user.id });
      await keepHistory(db, data.id, joinLine(data));
      // A new staff member gets their leave straight away, as the company policy says. HR can still change the category later.
      let leaveSetup: { track: string; changed: number } | { error: string } | null = null;
      if (data.join_date && data.status === 'Active') {
        try {
          const track = guessLeaveTrack(data);
          const currentYear = Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).slice(0, 4));
          const { data: closedYear } = await db.from('hr_leave_year_closures').select('target_year').eq('target_year', currentYear + 1).maybeSingle();
          if (closedYear) throw new Error(`The ${currentYear} leave year is closed.`);
          leaveSetup = { track, changed: await applyLeavePolicy(db, user.id, now, data.id, track, data.join_date) };
        } catch (cause) { leaveSetup = { error: cause instanceof Error ? cause.message : 'Unable to set up leave.' }; }
      }
      return res.status(200).json({ employee: decode(data), leaveSetup });
    }

    throw fail(405, 'Method not allowed.');
  } catch (error: any) {
    // Before the migration has been run the tables do not exist yet.
    if (['PGRST205', '42P01'].includes(error?.code)) return res.status(503).json({ error: 'Staff profiles are not set up yet: run supabase/migrations/202610160002_hr_employees.sql in Supabase.' });
    return errorReply(res, error, 'Unable to complete this request.');
  }
}
