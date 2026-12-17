// Only http(s) links are ever opened or shown as a link. A stored `javascript:` or `data:` address would run script in the page of
// whoever clicks it, so anything else gives an empty string. An address typed without a scheme (www.example.com) gets https://.
export function safeHttpUrl(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || /[\u0000-\u001f\s]/.test(raw)) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw.replace(/^\/+/, '')}`;
  try { const parsed = new URL(withScheme); return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : ''; } catch { return ''; }
}
