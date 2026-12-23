import { checkLeaveFile } from './_leave-files.js';

// The CP22 and CP22A forms as Infotech printed them, one PDF for each staff member and year. They hold personal and pay
// details: kept in a private bucket, for HR only, opened through a link that works for a minute.
export const INFOTECH_BUCKET = 'hr-tax-infotech';
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const folder = (kind: unknown, year: unknown) => {
  if (!['cp22', 'cp22a'].includes(String(kind)) || !/^20\d{2}$/.test(String(year))) throw fail(400, 'Choose a form and a year.');
  return `${kind}/${year}`;
};
const path = (kind: unknown, year: unknown, id: unknown) => {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) throw fail(400, 'Choose a staff member.');
  return `${folder(kind, year)}/${id}.pdf`;
};

export async function infotechForms(db: any, kind: unknown, year: unknown) {
  const { data, error } = await db.storage.from(INFOTECH_BUCKET).list(folder(kind, year), { limit: 1000 });
  if (error) throw fail(500, 'Unable to read the Infotech forms. Try again.');
  return (data || []).map((file: any) => String(file.name).replace(/\.pdf$/, ''));
}

export async function infotechFormLink(db: any, kind: unknown, year: unknown, id: unknown) {
  const { data, error } = await db.storage.from(INFOTECH_BUCKET).createSignedUrl(path(kind, year, id), 60);
  if (error || !data?.signedUrl) throw fail(404, 'There is no Infotech form for this staff member.');
  return data.signedUrl as string;
}

export async function saveInfotechForm(db: any, kind: unknown, year: unknown, id: unknown, base64: unknown) {
  const target = path(kind, year, id);
  const file = checkLeaveFile('form.pdf', base64);
  const { error } = await db.storage.from(INFOTECH_BUCKET).upload(target, file.buffer, { contentType: file.contentType, upsert: true });
  if (error) throw fail(500, 'Unable to save the file. Try again.');
}
