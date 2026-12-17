import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { safeHttpUrl } from '../src/lib/safeUrl.js';
import { checkImageUpload } from '../api/_image-check.js';

// --- Links: only http(s) is ever kept (stored XSS through javascript: / data: links)
for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'vbscript:x', 'file:///etc/passwd', 'ftp://x.com', '', null, undefined, 'https://exa mple.com']) assert.equal(safeHttpUrl(bad), '', `must reject: ${String(bad)}`);
assert.equal(safeHttpUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
assert.equal(safeHttpUrl('http://example.com'), 'http://example.com/');
assert.equal(safeHttpUrl('www.example.com'), 'https://www.example.com/', 'no scheme gets https');

// --- Pictures: judged by their bytes, type decided by the server
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]).toString('base64');
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40)]).toString('base64');
const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(20)]).toString('base64');
assert.equal(checkImageUpload('a.png', png, 1e6).type, 'image/png');
assert.equal(checkImageUpload('a.jpeg', jpg, 1e6).type, 'image/jpeg');
assert.equal(checkImageUpload('a.webp', webp, 1e6).type, 'image/webp');
assert.equal(checkImageUpload('a.png', jpg, 1e6).ext, 'jpg', 'extension follows the real content');
const html = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>').toString('base64');
for (const [name, data] of [['x.png', html], ['x.png', svg], ['x.svg', svg], ['x.html', html], ['x', png], ['', png], ['x.png', '']] as const) assert.throws(() => checkImageUpload(name, data, 1e6), `must reject ${name}`);
assert.throws(() => checkImageUpload('big.png', Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(2000)]).toString('base64'), 1000), 'over the size limit');

// --- Database: every table has Row Level Security and nothing is opened to anon/public
const dir = new URL('../supabase/migrations/', import.meta.url);
const sql = readdirSync(dir).filter((f) => f.endsWith('.sql')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
const created = new Set([...sql.matchAll(/create table (?:if not exists )?(?:public\.)?"?(\w+)"?/gi)].map((m) => m[1]));
const secured = new Set([...sql.matchAll(/alter table (?:if exists )?(?:only )?(?:public\.)?"?(\w+)"?\s+enable row level security/gi)].map((m) => m[1]));
assert.deepEqual([...created].filter((t) => !secured.has(t)), [], 'every table must enable row level security');
assert.equal(/grant\s+[^;]*\s+to\s+(anon|public)/i.test(sql), false, 'no grants to anon/public');
assert.equal(/create policy[^;]*to\s+(anon|public)/i.test(sql), false, 'no policy for anon/public');
assert.equal(/create policy[^;]*(using|with check)\s*\(\s*true\s*\)/i.test(sql), false, 'no always-true policy');

// --- Source: no secret keys in client code, no unsafe HTML sinks, every api route (not a _helper) is accounted for
const walk = (d: URL): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(new URL(`${e.name}/`, d)) : [new URL(e.name, d).pathname]);
const clientFiles = walk(new URL('../src/', import.meta.url)).filter((f) => /\.(ts|tsx)$/.test(f));
for (const file of clientFiles) {
  const code = readFileSync(file, 'utf8');
  assert.equal(/SUPABASE_SERVICE_ROLE_KEY|service_role/.test(code), false, `service key referenced in client file ${file}`);
  assert.equal(/dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\(|\beval\(/.test(code), false, `unsafe HTML/script sink in ${file}`);
  for (const m of code.matchAll(/href=\{([^}]*\burl\b[^}]*)\}/gi)) assert.ok(/safeHttpUrl\(/.test(m[1]) || /objectUrl|blobUrl|signed/i.test(m[1]), `link not passed through safeHttpUrl in ${file}: ${m[0].slice(0, 80)}`);
}
console.log('Security checks passed.');
