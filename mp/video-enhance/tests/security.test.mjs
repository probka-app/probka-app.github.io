import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = ['app.js', 'engine.js'].map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');

test('manifest is strict JSON with contract fields', () => {
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  assert.equal(m.schema, 'yuvi.mp/v0.1'); assert.equal(m.slug, 'video-enhance');
  for (const k of ['processing', 'network', 'ai', 'storage', 'payment']) assert.ok(['local', 'none'].includes(m[k]), k);
  assert.equal(m.data, 'synthetic-only'); assert.equal(m.pricing.confirmed, false); assert.notEqual(m.status, 'live');
});

test('no network, no cross-window transfer, no storage, no unsafe DOM sinks', () => {
  const banned = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /sendBeacon/, /EventSource/, /postMessage/, /window\.(parent|opener|top)\b/, /BroadcastChannel/, /SharedWorker/,
    /innerHTML/, /outerHTML/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function/, /localStorage/, /sessionStorage/, /indexedDB/, /document\.cookie/, /import\s*\(\s*['"]https?:/];
  for (const re of banned) assert.equal(re.test(src), false, `found ${re}`);
});

test('CSP meta blocks network and external resources', () => {
  const html = readFileSync(join(dir, 'index.html'), 'utf8');
  const csp = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  for (const d of ["default-src 'self'", "connect-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "script-src 'self'"]) assert.ok(csp.includes(d), d);
  assert.ok(!/https?:\/\//.test(html.replace(/<meta[^>]+>/g, '')), 'no external URLs');
});

test('size budget ≤ 300 KB (without demo/)', () => {
  let total = 0;
  const walk = (p) => { for (const f of readdirSync(p)) { const q = join(p, f); const s = statSync(q); if (s.isDirectory()) { if (f !== 'demo' && f !== 'tests') walk(q); } else total += s.size; } };
  walk(dir);
  assert.ok(total <= 300 * 1024, `${total} bytes`);
});
