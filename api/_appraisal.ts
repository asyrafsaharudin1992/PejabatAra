import { errorReply, officeAccess } from './_office-db.js';
import { APPRAISAL_FORMS, type AppraisalForm } from '../src/lib/appraisalForms.js';
import { RATES, complete, increment, partScore } from '../src/lib/appraisalScore.js';
import { CAREER, DIRECTORS, PAY_ROWS, PROPOSALS, currentPay, type HrPart } from '../src/lib/appraisalFlow.js';

// The annual appraisal. Office HR assigns it and picks every rater (/api/status?resource=appraisal). Everyone else works from their own
// Individual Sign In: Part A raters in Announcements, Part B superiors, the HR officer and the
// three directors in Performance Review. The staff member appraised is shown nothing.
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const text = (value: unknown, max: number) => String(value ?? '').trim().slice(0, max);
const isId = (value: unknown) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || ''));
const HR_OFFICER = /HR ADMINISTRATIVE OFFICER/i;
// Who does the HR part when the HR officer is the one appraised (staff code); the CHRO if that person has left.
const STAND_IN = 'ARASK0036';
// Everything but the questions and the HR part, for lists.
const LIST = 'id,employee_id,staff_name,employee_code,designation,company,form_key,period,stage,hr_officer_id,return_reason,created_at';
const RATER = 'id,appraisal_id,employee_id,rater_name,job_title,part,seq,submitted_at';
const must = <T,>(result: { data: T; error: any }) => { if (result.error) throw result.error; return result.data; };
const now = () => new Date().toISOString();

// The numbers behind the red badges (`desk` is the HR officer's and the directors' work). The `has` flags say whether the person has such work at all (so the page that holds it is offered).
export async function appraisalCounts(db: any, me: string) {
  const [mine, officer, approvals] = await Promise.all([
    db.from('hr_appraisal_raters').select('appraisal_id,part,seq,submitted_at,hr_appraisals!inner(stage)').eq('employee_id', me).then(must),
    db.from('hr_appraisals').select('stage').eq('hr_officer_id', me).then(must),
    db.from('hr_appraisal_approvals').select('appraisal_id,seq,signed_at').eq('employee_id', me).then(must),
  ]) as any[][];
  const open = mine.filter((row) => !row.submitted_at && row.hr_appraisals.stage === 'rating');
  const chain = (approvals.some((row) => !row.signed_at) ? await db.from('hr_appraisal_approvals').select('appraisal_id,seq,signed_at').in('appraisal_id', approvals.filter((row) => !row.signed_at).map((row) => row.appraisal_id)).then(must) : []) as any[];
  const signing = approvals.filter((row) => !row.signed_at && !chain.some((other) => other.appraisal_id === row.appraisal_id && other.seq < row.seq && !other.signed_at));
  return {
    a: open.filter((row) => row.part === 'A').length,
    b: open.filter((row) => row.part === 'B').length,
    hasB: mine.some((row) => row.part === 'B'),
    desk: officer.filter((row) => row.stage === 'hr').length + signing.length,
    hasDesk: officer.length + approvals.length > 0,
  };
}

async function findDirectors(db: any, subject: string) {
  const staff = must(await db.from('hr_employees').select('id,full_name,designation').eq('status', 'Active')) as any[];
  return DIRECTORS.flatMap(([title, office]) => { const found = staff.find((person) => title.test(String(person.designation || '').trim())); return found && found.id !== subject ? [{ id: found.id, name: found.full_name, designation: found.designation, office }] : []; });
}

// One appraisal with every rater's marks, for the HR officer, a director or Office HR. `editable` adds the current pay for HR's Part 7.
async function fullRecord(db: any, row: any, editable: boolean, viewerId: string | null = null) {
  const [raters, approvals] = await Promise.all([
    db.from('hr_appraisal_raters').select(`${RATER},marks`).eq('appraisal_id', row.id).order('part').order('seq').then(must),
    db.from('hr_appraisal_approvals').select('*').eq('appraisal_id', row.id).order('seq').then(must),
  ]) as any[][];
  const directors = approvals.length ? approvals.map((item) => ({ id: item.employee_id, name: item.director_name, designation: item.job_title, office: item.office })) : await findDirectors(db, row.employee_id);
  const people: Record<string, { name: string; title: string }> = {};
  for (const item of raters) people[item.employee_id] = { name: item.rater_name, title: item.job_title };
  for (const item of directors) people[item.id] = { name: item.name, title: item.designation };
  let payNow: Record<string, string> | null = null;
  const open = approvals.find((item) => !item.signed_at), onTurn = Boolean(viewerId) && row.stage === 'director' && open?.employee_id === viewerId;
  if ((editable && row.stage === 'hr') || onTurn) {
    const person = must(await db.from('hr_employees').select('basic_salary,fixed_allowances').eq('id', row.employee_id).maybeSingle()) as any;
    payNow = currentPay(Number(person?.basic_salary) || 0, person?.fixed_allowances || []);
  }
  return {
    id: row.id, staffName: row.staff_name, code: row.employee_code, designation: row.designation, company: row.company, period: row.period, stage: row.stage, form: row.questions as AppraisalForm,
    peers: raters.filter((item) => item.part === 'A').map((item) => item.employee_id), superiors: raters.filter((item) => item.part === 'B').map((item) => item.employee_id),
    // Marks a rater has saved but not submitted stay with that rater.
    marks: Object.fromEntries(raters.filter((item) => item.submitted_at).map((item) => [`${item.part}:${item.employee_id}`, item.marks || []])),
    submitted: raters.filter((item) => item.submitted_at).map((item) => `${item.part}:${item.employee_id}`),
    // The directors' own parts stay private: a director sees only theirs, and the last director also sees the others'.
    people, hr: (({ dirParts, ...rest }) => rest)(row.hr_part || {}), payNow,
    myPart: viewerId ? row.hr_part?.dirParts?.[viewerId] || null : null,
    others: viewerId && approvals.length && approvals[approvals.length - 1].employee_id === viewerId ? approvals.filter((item) => item.employee_id !== viewerId && row.hr_part?.dirParts?.[item.employee_id]).map((item) => ({ id: item.employee_id, part: row.hr_part.dirParts[item.employee_id] })) : [],
    returned: row.return_reason ? { by: row.returned_by, reason: row.return_reason } : null,
    directors: directors.map(({ id, office, designation }) => ({ id, office, designation })),
    approvals: approvals.filter((item) => item.signed_at).map((item) => ({ id: item.employee_id, comment: item.comment, at: new Date(item.signed_at).toLocaleDateString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' }), signature: item.signature || '' })),
  };
}

const loadAppraisal = async (db: any, id: unknown) => {
  if (!isId(id)) throw fail(404, 'This appraisal was not found.');
  const row = must(await db.from('hr_appraisals').select('*').eq('id', id).maybeSingle()) as any;
  if (!row) throw fail(404, 'This appraisal was not found.');
  return row;
};

// A director's Bahagian 4, 6 and 7 as typed: only the known fields, within their lengths.
function cleanPart(input: any) {
  const list = (value: unknown, allowed: string[]) => (Array.isArray(value) ? value : []).filter((item) => allowed.includes(item));
  const pay = (value: any) => Object.fromEntries(PAY_ROWS.flatMap((row) => { const amount = String(value?.[row] ?? '').trim(); return amount && Number(amount) >= 0 && Number(amount) < 1e7 ? [[row, amount]] : []; }));
  return { training: [0, 1, 2].map((index) => text(input?.training?.[index], 200)), career: list(input?.career, CAREER), proposals: list(input?.proposals, PROPOSALS), newTitle: text(input?.newTitle, 120), reason: text(input?.reason, 1000), now: pay(input?.now), next: pay(input?.next) };
}

// HR's Bahagian 3 (position rate and demerit) as typed: only the known fields, within their lengths.
function cleanHr(input: any): HrPart {
  const list = (value: unknown, allowed: string[]) => (Array.isArray(value) ? value : []).filter((item) => allowed.includes(item));
  const pay = (value: any) => Object.fromEntries(PAY_ROWS.flatMap((row) => { const amount = String(value?.[row] ?? '').trim(); return amount && Number(amount) >= 0 && Number(amount) < 1e7 ? [[row, amount]] : []; }));
  const position = Number(input?.position), demerit = String(input?.demerit ?? '').trim();
  return {
    ...(Number.isInteger(position) && RATES[position] ? { position } : {}),
    demerit: demerit && Number(demerit) >= 0 && Number(demerit) < 1e7 ? demerit : '',
    training: [0, 1, 2].map((index) => text(input?.training?.[index], 200)),
    career: list(input?.career, CAREER), proposals: list(input?.proposals, PROPOSALS),
    newTitle: text(input?.newTitle, 120), reason: text(input?.reason, 1000), now: pay(input?.now), next: pay(input?.next),
  };
}

// HR's part, done by the HR officer in Individual Sign In or in Office HR: keep a draft, or send the appraisal to the directors.
const isHrWork = (action: string) => action === 'appraisal_hr_save' || action === 'appraisal_send';
async function hrWork(db: any, row: any, action: string, body: any) {
  if (row.stage !== 'hr') throw fail(409, 'This appraisal is not with HR now.');
  const hr = cleanHr(body.hr);
  const kept = { ...(row.hr_part || {}), ...(hr.position !== undefined ? { position: hr.position } : {}), demerit: hr.demerit };
  if (action === 'appraisal_hr_save') { must(await db.from('hr_appraisals').update({ hr_part: kept, updated_at: now() }).eq('id', row.id).eq('stage', 'hr')); return; }
  const raters = must(await db.from('hr_appraisal_raters').select('part,marks,submitted_at').eq('appraisal_id', row.id)) as any[];
  const form = row.questions as AppraisalForm;
  if (raters.some((item) => !item.submitted_at || !complete(form, item.part, item.marks))) throw fail(409, 'All raters must finish first.');
  if (hr.position === undefined) throw fail(400, 'Choose the position rate.');
  const directors = await findDirectors(db, row.employee_id);
  // All three must be found; two when a director is the one appraised.
  if (directors.length < DIRECTORS.length - (DIRECTORS.some(([title]) => title.test(row.designation)) ? 1 : 0)) throw fail(409, 'COO, CHRO or CEO not found in the staff list.');
  const scoreA = partScore(form, 'A', raters.filter((item) => item.part === 'A').map((item) => item.marks)).total, scoreB = partScore(form, 'B', raters.filter((item) => item.part === 'B').map((item) => item.marks)).total;
  const result = { scoreA, scoreB, total: scoreA + scoreB, rate: RATES[hr.position].rate, demerit: Number(hr.demerit) || 0, increment: increment(scoreA + scoreB, RATES[hr.position].rate, Number(hr.demerit) || 0) };
  const sent = must(await db.from('hr_appraisals').update({ stage: 'director', hr_part: kept, result, sent_at: now(), returned_by: '', return_reason: '', updated_at: now() }).eq('id', row.id).eq('stage', 'hr').select('id')) as any[];
  if (!sent.length) throw fail(409, 'This appraisal is not with HR now.');
  must(await db.from('hr_appraisal_approvals').delete().eq('appraisal_id', row.id));
  must(await db.from('hr_appraisal_approvals').insert(directors.map((item, index) => ({ appraisal_id: row.id, seq: index + 1, employee_id: item.id, director_name: item.name, job_title: item.designation, office: item.office }))));
}

// ---- Individual Sign In
export async function appraisalStaffAction(req: any, res: any, db: any, staff: { id: string }, action: string, body: any) {
  const me = must(await db.from('hr_employees').select('id,full_name,status').eq('assessment_staff_id', staff.id).maybeSingle()) as any;
  if (!me || me.status !== 'Active') throw fail(403, 'Your sign-in is not linked to your staff record. Ask HR.');

  // The sheets this person fills in for one part: those waiting, and those they may still correct (until HR sends the appraisal on).
  const sheets = async (part: 'A' | 'B') => {
    const rows = must(await db.from('hr_appraisal_raters').select(`${RATER},marks,hr_appraisals!inner(staff_name,designation,company,period,stage,questions)`).eq('employee_id', me.id).eq('part', part).order('created_at', { ascending: false }).limit(100)) as any[];
    const open = rows.filter((row) => ['rating', 'hr'].includes(row.hr_appraisals.stage));
    return open.map((row) => ({ id: row.id, part, staffName: row.hr_appraisals.staff_name, designation: row.hr_appraisals.designation, company: row.hr_appraisals.company, period: row.hr_appraisals.period, form: row.hr_appraisals.questions as AppraisalForm, marks: row.marks || [], done: Boolean(row.submitted_at), raterName: row.rater_name }));
  };
  if (req.method === 'GET' && action === 'appraisal_sheets') return res.status(200).json({ sheets: await sheets(req.query.part === 'B' ? 'B' : 'A') });
  if (req.method === 'POST' && action === 'appraisal_marks') {
    if (!isId(body.id)) throw fail(404, 'This form was not found.');
    const row = must(await db.from('hr_appraisal_raters').select(`${RATER},hr_appraisals!inner(stage,questions)`).eq('id', body.id).eq('employee_id', me.id).maybeSingle()) as any;
    if (!row) throw fail(404, 'This form was not found.');
    if (!['rating', 'hr'].includes(row.hr_appraisals.stage)) throw fail(409, 'HR has already sent this appraisal to the directors. The marks cannot change.');
    const part = row.part as 'A' | 'B', form = row.hr_appraisals.questions as AppraisalForm;
    const marks = form[part].map((_, index) => [1, 2, 3, 4].includes(body.marks?.[index]) ? body.marks[index] : 0);
    const full = complete(form, part, marks), submit = body.submit === true || Boolean(row.submitted_at);
    if (submit && !full) throw fail(400, 'Rate every item before you submit.');
    must(await db.from('hr_appraisal_raters').update({ marks, submitted_at: submit ? row.submitted_at || now() : null }).eq('id', row.id));
    if (submit) {
      const left = must(await db.from('hr_appraisal_raters').select('id').eq('appraisal_id', row.appraisal_id).is('submitted_at', null)) as any[];
      if (!left.length) must(await db.from('hr_appraisals').update({ stage: 'hr', updated_at: now() }).eq('id', row.appraisal_id).eq('stage', 'rating'));
    }
    return res.status(200).json({ sheets: await sheets(part) });
  }

  // The HR officer's appraisals and the ones sent to this director.
  const desk = async () => {
    const [officer, approvals] = await Promise.all([
      db.from('hr_appraisals').select(LIST).eq('hr_officer_id', me.id).order('created_at', { ascending: false }).limit(200).then(must),
      db.from('hr_appraisal_approvals').select('appraisal_id').eq('employee_id', me.id).limit(200).then(must),
    ]) as any[][];
    const ids = approvals.map((item) => item.appraisal_id);
    const [signed, chain, raters] = await Promise.all([
      ids.length ? db.from('hr_appraisals').select(LIST).in('id', ids).order('created_at', { ascending: false }).then(must) : [],
      ids.length ? db.from('hr_appraisal_approvals').select('appraisal_id,employee_id,director_name,seq,signed_at').in('appraisal_id', [...ids, ...officer.map((row) => row.id)]).order('seq').then(must) : officer.length ? db.from('hr_appraisal_approvals').select('appraisal_id,employee_id,director_name,seq,signed_at').in('appraisal_id', officer.map((row) => row.id)).order('seq').then(must) : [],
      officer.length ? db.from('hr_appraisal_raters').select('appraisal_id,submitted_at').in('appraisal_id', officer.map((row) => row.id)).then(must) : [],
    ]) as any[][];
    const turn = (id: string) => chain.find((item) => item.appraisal_id === id && !item.signed_at);
    const item = (row: any, role: 'hr' | 'director') => {
      const mine = raters.filter((rater) => rater.appraisal_id === row.id);
      const waiting = role === 'hr' ? row.stage === 'hr' : row.stage === 'director' && turn(row.id)?.employee_id === me.id;
      const status = row.stage === 'completed' ? 'Completed' : row.stage === 'director' ? waiting ? 'Waiting for your signature' : `Waiting for ${turn(row.id)?.director_name || 'a director'}`
        : row.stage === 'hr' ? row.return_reason ? 'Returned to HR' : 'Ready for HR' : `Rating · ${mine.filter((rater) => rater.submitted_at).length}/${mine.length} done`;
      return { id: row.id, role, staffName: row.staff_name, designation: row.designation, period: row.period, status, waiting };
    };
    return [...officer.map((row) => item(row, 'hr')), ...signed.map((row) => item(row, 'director'))].sort((x, y) => Number(y.waiting) - Number(x.waiting));
  };
  if (req.method === 'GET' && action === 'appraisal_desk') return res.status(200).json({ items: await desk() });

  const row = await loadAppraisal(db, req.method === 'GET' ? req.query.id : body.id);
  const approvals = must(await db.from('hr_appraisal_approvals').select('id,employee_id,seq,signed_at').eq('appraisal_id', row.id).order('seq')) as any[];
  const officer = row.hr_officer_id === me.id, director = approvals.some((item) => item.employee_id === me.id);
  const reply = async () => {
    const fresh = await loadAppraisal(db, row.id);
    const chain = must(await db.from('hr_appraisal_approvals').select('employee_id,signed_at').eq('appraisal_id', row.id).order('seq')) as any[];
    return res.status(200).json({ record: await fullRecord(db, fresh, officer, director ? me.id : null), role: officer && fresh.stage === 'hr' ? 'hr' : fresh.stage === 'director' && chain.find((item) => !item.signed_at)?.employee_id === me.id ? 'director' : 'view' });
  };
  if (!officer && !director) throw fail(403, 'Access restricted.');
  if (req.method === 'GET' && action === 'appraisal_get') return await reply();

  if (req.method === 'POST' && isHrWork(action)) {
    if (!officer) throw fail(403, 'Only the HR officer does this part.');
    await hrWork(db, row, action, body);
    return await reply();
  }

  // A director's draft of Bahagian 4, 6 and 7, kept for their own turn only.
  if (req.method === 'POST' && action === 'appraisal_dir_save') {
    const turn = approvals.find((item) => !item.signed_at);
    if (row.stage !== 'director' || turn?.employee_id !== me.id) throw fail(409, 'It is not your turn.');
    const hrPart = { ...(row.hr_part || {}), dirParts: { ...(row.hr_part?.dirParts || {}), [me.id]: cleanPart(body.part) } };
    must(await db.from('hr_appraisals').update({ hr_part: hrPart, updated_at: now() }).eq('id', row.id).eq('stage', 'director'));
    return await reply();
  }

  if (req.method === 'POST' && (action === 'appraisal_sign' || action === 'appraisal_return')) {
    const turn = approvals.find((item) => !item.signed_at);
    if (row.stage !== 'director' || turn?.employee_id !== me.id) throw fail(409, 'It is not your turn.');
    const comment = text(body.comment, 600);
    if (action === 'appraisal_return') {
      if (!comment) throw fail(400, 'Write why it is returned.');
      must(await db.from('hr_appraisals').update({ stage: 'hr', returned_by: me.full_name, return_reason: comment, sent_at: null, result: null, updated_at: now() }).eq('id', row.id).eq('stage', 'director'));
      must(await db.from('hr_appraisal_approvals').delete().eq('appraisal_id', row.id));
      // The director's access ends with the signatures, so there is no record to send back.
      return res.status(200).json({ returned: true });
    }
    const signature = String(body.signature || '');
    if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(signature) || signature.length > 300_000) throw fail(400, 'Draw your signature.');
    // Each director fills Bahagian 4, 6 and 7 on their own turn. Only the last director sees the others; the last director's part is the final one.
    const mine = cleanPart(body.part), last = approvals.filter((item) => !item.signed_at).length === 1;
    const hrPart = { ...(row.hr_part || {}), dirParts: { ...(row.hr_part?.dirParts || {}), [me.id]: mine }, ...(last ? mine : {}) };
    must(await db.from('hr_appraisals').update({ hr_part: hrPart, updated_at: now() }).eq('id', row.id).eq('stage', 'director'));
    must(await db.from('hr_appraisal_approvals').update({ comment, signature, signed_at: now() }).eq('id', turn.id).is('signed_at', null));
    if (last) must(await db.from('hr_appraisals').update({ stage: 'completed', completed_at: now(), updated_at: now() }).eq('id', row.id).eq('stage', 'director'));
    return await reply();
  }
  throw fail(404, 'Unknown appraisal action.');
}

// ---- Office HR: assign, change the raters, follow the progress, delete, and do the HR part. The office account is shared, so the appraisal
// of the HR officer is never opened here.
export async function appraisalHandler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { db, user } = await officeAccess(req, false, 'hr');
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const action = text(req.query.action || body.action, 40);
    const list = async () => {
      const rows = must(await db.from('hr_appraisals').select(LIST).order('created_at', { ascending: false }).limit(300)) as any[];
      const ids = rows.map((row) => row.id);
      const [raters, approvals] = ids.length ? await Promise.all([
        db.from('hr_appraisal_raters').select(RATER).in('appraisal_id', ids).order('seq').then(must),
        db.from('hr_appraisal_approvals').select('appraisal_id,director_name,seq,signed_at').in('appraisal_id', ids).order('seq').then(must),
      ]) as any[][] : [[], []];
      return { items: rows.map((row) => {
        const mine = raters.filter((item) => item.appraisal_id === row.id);
        const names = (part: string) => mine.filter((item) => item.part === part).map((item) => ({ id: item.employee_id, name: item.rater_name, done: Boolean(item.submitted_at) }));
        const turn = approvals.find((item) => item.appraisal_id === row.id && !item.signed_at);
        return { id: row.id, staffId: row.employee_id, staffName: row.staff_name, form: row.form_key, period: row.period, stage: row.stage, peers: names('A'), superiors: names('B'), private: HR_OFFICER.test(row.designation),
          status: row.stage === 'completed' ? 'Completed' : row.stage === 'director' ? `Waiting for ${turn?.director_name || 'a director'}` : row.stage === 'hr' ? row.return_reason ? 'Returned to HR' : 'Waiting for HR officer' : `Rating · ${mine.filter((item) => item.submitted_at).length}/${mine.length} done` };
      }) };
    };
    if (req.method === 'GET' && action === 'list') return res.status(200).json(await list());
    if (req.method === 'GET' && action === 'get' || req.method === 'POST' && isHrWork(action)) {
      let row = await loadAppraisal(db, req.method === 'GET' ? req.query.id : body.id);
      if (HR_OFFICER.test(row.designation)) throw fail(403, 'The HR officer’s own appraisal is opened in Individual Sign In only.');
      if (req.method === 'POST') { await hrWork(db, row, action, body); row = await loadAppraisal(db, row.id); }
      return res.status(200).json({ record: await fullRecord(db, row, true), role: row.stage === 'hr' ? 'hr' : 'view' });
    }
    if (req.method === 'POST' && action === 'delete') {
      const row = await loadAppraisal(db, body.id);
      if (row.stage === 'completed') throw fail(409, 'A completed appraisal cannot be deleted.');
      must(await db.from('hr_appraisals').delete().eq('id', row.id));
      return res.status(200).json(await list());
    }
    if (req.method === 'POST' && action === 'assign') {
      const existing = body.id ? await loadAppraisal(db, body.id) : null;
      if (existing && !['rating', 'hr'].includes(existing.stage)) throw fail(409, 'This appraisal is already with the directors.');
      const staffId = existing ? existing.employee_id : String(body.staffId || '');
      const formKey = String(body.form || '') as keyof typeof APPRAISAL_FORMS, form = APPRAISAL_FORMS[formKey], period = text(body.period, 60);
      const ids = (value: unknown) => (Array.isArray(value) ? value : []).map(String).filter(Boolean).slice(0, 30);
      const peers = ids(body.peers), superiors = ids(body.superiors), everyone = [...peers, ...superiors];
      if (!form) throw fail(400, 'Choose the form.');
      if (!period) throw fail(400, 'Enter the period.');
      if (!peers.length || !superiors.length) throw fail(400, 'Choose the raters for Part A and Part B.');
      if (![staffId, ...everyone].every(isId) || everyone.includes(staffId) || new Set(everyone).size !== everyone.length) throw fail(400, 'Nobody rates themselves, and each rater is chosen once.');
      const staff = must(await db.from('hr_employees').select('id,full_name,employee_code,designation,company,assessment_staff_id').eq('status', 'Active').in('id', [staffId, ...everyone])) as any[];
      const person = staff.find((item) => item.id === staffId), byId = new Map(staff.map((item) => [item.id, item]));
      if (!person || !everyone.every((id) => byId.has(id))) throw fail(400, 'Choose active staff only.');
      const noSignIn = everyone.map((id) => byId.get(id)).filter((item) => !item.assessment_staff_id);
      if (noSignIn.length) throw fail(400, `No individual sign-in yet: ${noSignIn.map((item) => item.full_name).join(', ')}.`);
      // The HR officer does the HR part; the stand-in does it when the HR officer is the one appraised.
      const active = must(await db.from('hr_employees').select('id,employee_code,designation,assessment_staff_id').eq('status', 'Active')) as any[];
      const officer = (!HR_OFFICER.test(person.designation || '') && active.find((item) => item.id !== staffId && HR_OFFICER.test(item.designation || '')))
        || active.find((item) => item.id !== staffId && item.employee_code === STAND_IN && item.assessment_staff_id)
        || active.find((item) => item.id !== staffId && /^\s*CHRO\b/i.test(item.designation || ''));
      if (!officer) throw fail(409, 'No HR officer or CHRO found in the staff list.');
      const values = { form_key: formKey, period, hr_officer_id: officer.id, updated_at: now(), ...(existing?.form_key === formKey ? {} : { questions: form }) };
      let id = existing?.id as string;
      if (existing) {
        const { error } = await db.from('hr_appraisals').update(values).eq('id', id);
        if (error) throw error.code === '23505' ? fail(409, 'This staff member is already assigned for this period.') : error;
      } else {
        const { data, error } = await db.from('hr_appraisals').insert({ ...values, employee_id: person.id, staff_name: person.full_name, employee_code: person.employee_code || '', designation: person.designation || '', company: person.company || '', created_by: user.email || '' }).select('id').single();
        if (error) throw error.code === '23505' ? fail(409, 'This staff member is already assigned for this period.') : error;
        id = data.id;
      }
      // Marks stay with a rater who keeps the same part of the same form.
      const old = existing ? must(await db.from('hr_appraisal_raters').select('id,employee_id,part').eq('appraisal_id', id)) as any[] : [];
      const wanted = [...peers.map((employee, index) => ({ employee, part: 'A', seq: index + 1 })), ...superiors.map((employee, index) => ({ employee, part: 'B', seq: index + 1 }))];
      const kept = existing?.form_key === formKey ? old.filter((row) => wanted.some((item) => item.employee === row.employee_id && item.part === row.part)) : [];
      const dropped = old.filter((row) => !kept.includes(row)).map((row) => row.id);
      if (dropped.length) must(await db.from('hr_appraisal_raters').delete().in('id', dropped));
      for (const row of kept) must(await db.from('hr_appraisal_raters').update({ seq: wanted.find((item) => item.employee === row.employee_id)!.seq }).eq('id', row.id));
      const added = wanted.filter((item) => !kept.some((row) => row.employee_id === item.employee));
      if (added.length) must(await db.from('hr_appraisal_raters').insert(added.map((item) => ({ appraisal_id: id, employee_id: item.employee, rater_name: byId.get(item.employee).full_name, job_title: byId.get(item.employee).designation || '', part: item.part, seq: item.seq }))));
      const left = must(await db.from('hr_appraisal_raters').select('id').eq('appraisal_id', id).is('submitted_at', null)) as any[];
      must(await db.from('hr_appraisals').update({ stage: left.length ? 'rating' : 'hr' }).eq('id', id));
      return res.status(200).json(await list());
    }
    throw fail(405, 'Method not allowed.');
  } catch (error: any) {
    return errorReply(res, error, 'Unable to complete this request.');
  }
}
