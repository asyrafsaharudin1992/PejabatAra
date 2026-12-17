import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import WebSocket from 'ws';

// Service-role client: bypasses RLS, so callers must do their own access checks.
export function serviceDb() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Supabase server configuration is missing.');
  return createClient(url, key, { auth: { persistSession: false }, realtime: { transport: WebSocket } });
}

// Any signed-in account with an active profile, before office or device checks.
export async function activeAccount(req, sharedDb) {
  const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (!token) throw Object.assign(new Error('Sign in required.'), { status: 401 });
  const db = sharedDb || serviceDb();
  const { data, error } = await db.auth.getUser(token);
  if (error && (!error.status || error.status >= 500)) throw Object.assign(new Error('Unable to verify account access. Please try again.'), { status: 503 });
  if (error || !data.user) throw Object.assign(new Error('Please sign in again.'), { status: 401 });
  const { data: profile, error: profileError } = await db.from('profiles').select('id,email,full_name,role,status,department').eq('id', data.user.id).maybeSingle();
  if (profileError) throw Object.assign(new Error('Unable to verify account access. Please try again.'), { status: 503 });
  if (!profile || profile.status !== 'active') throw Object.assign(new Error('Access restricted.'), { status: 403 });
  return { db, user: data.user, profile };
}

// The CPO (Procurement) may read, and never change, these offices. Reading is derived here, from the account's own 'procurement' access and a GET
// request, so the account itself holds no write access to them.
export const CPO_VIEW_OFFICES = ['coo', 'hr', 'clinical', 'ca'];
export const VIEW_ONLY_MESSAGE = 'View only: this cannot be changed.';
export function effectiveOfficeAccess(access, method) {
  const list = Array.isArray(access) ? access.filter((value) => typeof value === 'string') : [];
  return list.includes('procurement') && String(method || 'GET').toUpperCase() === 'GET' ? [...new Set([...list, ...CPO_VIEW_OFFICES])] : list;
}

/**
 * @param {string | string[]} [requiredOffice]
 * @param {boolean} [skipDeviceLock] for offices opened from the sign-in page without a registered device
 */
export async function officeAccess(req, adminOnly = false, requiredOffice = 'quality', skipDeviceLock = false) {
  // The device checks do not depend on who the account is, so they run at the same time as the sign-in check
  // instead of one after another (the database is far from the server, so each step costs time).
  const db = serviceDb();
  const deviceCheck = skipDeviceLock ? null : Promise.all([deviceLockEnabled(db), currentDevice(db, req)]).catch((error) => ({ error }));
  const { user, profile } = await activeAccount(req, db);
  const officeAccess = effectiveOfficeAccess(user.app_metadata?.office_access, req.method);
  // requiredOffice may list several offices; access to any one of them is enough.
  const offices = [].concat(requiredOffice);
  if (profile.role !== 'super_admin' && (adminOnly || !offices.some((office) => officeAccess.includes(office)))) {
    const viewOnly = !adminOnly && Array.isArray(user.app_metadata?.office_access) && user.app_metadata.office_access.includes('procurement') && offices.some((office) => CPO_VIEW_OFFICES.includes(office));
    throw Object.assign(new Error(viewOnly ? VIEW_ONLY_MESSAGE : 'Access restricted.'), { status: 403 });
  }
  if (deviceCheck && profile.role !== 'super_admin') {
    const result = await deviceCheck;
    if (result && !Array.isArray(result) && result.error) throw result.error;
    const [lockOn, device] = result;
    if (lockOn && !device) throw Object.assign(new Error(DEVICE_REQUIRED), { status: 403 });
  } else if (deviceCheck) await deviceCheck.catch(() => undefined);
  return { db, user, profile };
}

// Registered devices (see migration 202610080005). The browser sends the
// device token in x-device-token; only its SHA-256 hash is stored.
export const DEVICE_REQUIRED = 'This device is not registered. Enter the device security key to continue.';
export const hashSecret = (value) => createHash('sha256').update(String(value)).digest('hex');

export async function deviceLockEnabled(db) {
  const { data, error } = await db.from('device_settings').select('key_hash').eq('id', true).maybeSingle();
  // Before migration 202610080005 is applied the table does not exist yet: the lock is simply off.
  if (error && ['PGRST205', '42P01'].includes(error.code)) return false;
  if (error) throw error;
  return Boolean(data?.key_hash);
}

export async function currentDevice(db, req) {
  const token = String(req.headers['x-device-token'] || '');
  if (!token) return null;
  const now = new Date();
  const { data, error } = await db.from('registered_devices').select('id,name,expires_at,last_seen_at')
    .eq('token_hash', hashSecret(token)).is('revoked_at', null).gt('expires_at', now.toISOString()).maybeSingle();
  if (error) throw error;
  // Record activity at most hourly so Control Centre can show when a device was last used.
  if (data && (!data.last_seen_at || now.getTime() - Date.parse(data.last_seen_at) > 60 * 60 * 1000)) {
    await db.from('registered_devices').update({ last_seen_at: now.toISOString() }).eq('id', data.id);
  }
  return data;
}

// Finds a branch by name, optionally creating it. Branches double as the
// owner of shared portal_state records.
export async function branchId(db, name, create) {
  const { data: existing, error: lookupError } = await db.from('branches').select('id').eq('name', name).maybeSingle();
  if (lookupError) throw lookupError;
  if (existing || !create) return existing?.id || null;
  const { data, error } = await db.from('branches').insert({ name, active: true }).select('id').single();
  if (error) throw error;
  return data.id;
}

const schemas = {
  tasks: { table: 'office_tasks', fields: { id:'id', title:'title', category:'category', description:'description', frequency:'frequency', frequencyDetail:'frequency_detail', completed:'completed', subtasks:'subtasks', deadline:'deadline', createdAt:'created_at' } },
  notes: { table:'office_notes', fields:{ id:'id', title:'title', content:'content', duedate:'due_date', category:'category', completed:'completed', updatedAt:'updated_at' } },
  categories: { table:'office_categories', fields:{ name:'name', color:'color' } },
  portal: { table:'office_portal_links', fields:{ id:'id', folder:'folder', title:'title', url:'url', createdAt:'created_at' } },
  history: { table:'office_task_history', fields:{ id:'id', taskId:'task_id', title:'title', dateCompleted:'date_completed', remarks:'remarks', subtasks:'subtasks' } },
};

export function workspaceHandler(resource) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const { db, user } = await officeAccess(req);
      const { table, fields } = schemas[resource];
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
      const mapped = {};
      for (const [source, target] of Object.entries(fields)) if (body[source] !== undefined && source !== 'id') mapped[target] = body[source];
      // A portal link opens in other people's browsers: only http(s) addresses are kept (a javascript: address would run script when clicked).
      if (resource === 'portal' && mapped.url !== undefined) {
        const raw = String(mapped.url).trim();
        let safe = '';
        try { const parsed = new URL(/^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`); if (!/[\u0000-\u001f\s]/.test(raw) && (parsed.protocol === 'https:' || parsed.protocol === 'http:')) safe = parsed.href; } catch { /* not a link */ }
        if (!safe) return res.status(400).json({ error: 'Enter a link that starts with https:// or http://.' });
        mapped.url = safe;
      }
      if (mapped.due_date === '') mapped.due_date = null;
      if (mapped.deadline === '') mapped.deadline = null;
      const decode = (row) => Object.fromEntries(Object.entries(fields).map(([target, source]) => [target, row[source]]));
      let query;
      if (req.method === 'GET') query = db.from(table).select('*');
      else if (req.method === 'POST') {
        if (resource !== 'categories' && resource !== 'history') mapped.id = crypto.randomUUID();
        if (resource === 'history') { mapped.completed_by = user.id; mapped.date_completed ||= new Date().toISOString(); }
        if (resource === 'notes' || resource === 'portal') mapped.created_by = user.id;
        query = db.from(table).insert(mapped).select('*');
      } else if (req.method === 'PATCH' || req.method === 'DELETE') {
        query = req.method === 'PATCH' ? db.from(table).update(mapped) : db.from(table).delete();
        if (resource === 'history') {
          const task = req.query.id || body.taskId, date = req.query.date || body.dateCompleted;
          if (!task || !date) return res.status(400).json({ error:'Task and completion date are required.' });
          query = query.eq('task_id', task).eq('date_completed', date);
        } else {
          const key = resource === 'categories' ? 'name' : 'id';
          if (!req.query[key]) return res.status(400).json({ error:`${key} is required.` });
          query = query.eq(key, req.query[key]);
        }
        query = query.select('*');
      } else return res.status(405).json({ error:'Method not allowed.' });
      const { data, error } = await query;
      if (error) throw error;
      if (req.method === 'GET') return res.status(200).json((data || []).map(decode));
      if (!data?.length) return res.status(404).json({ error:'Record not found.' });
      return res.status(200).json(req.method === 'POST' ? decode(data[0]) : { success:true });
    } catch (error) { return errorReply(res, error, 'Request failed.'); }
  };
}

// The reply for an error caught at the end of a handler. An error raised on purpose (it carries a status, such as "Enter the amount")
// is shown as written. Anything else (a database or server error) is logged here and the person sees a plain message, so table
// names, constraint names and server settings are not shown on screen.
export function errorReply(res, error, fallback = 'Unable to complete this request.') {
  const status = Number(error?.status);
  if (status >= 400 && status < 600) return res.status(status).json({ error: error.message || fallback });
  console.error('[api]', error?.code || '', error?.message || error);
  return res.status(500).json({ error: `${fallback} Please try again, and tell the system admin if it keeps happening.` });
}
