// Browser check (not part of `node --test`): node mp/price-guard/tests/e2e.browser.mjs <baseUrl> <outDir>
// Needs the preinstalled Playwright + Chromium. Emulates iPhone 13 in Chromium (NOT real Safari).
import { createRequire } from 'node:module';
import { writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
// Resolve the globally preinstalled Playwright via require() (honours NODE_PATH); no npm dependency in the repo.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] || 'http://127.0.0.1:8765/mp/price-guard/';
const out = process.argv[3] || '/tmp/pg-e2e';
const here = dirname(fileURLToPath(import.meta.url));
const log = [];
const say = (m) => { log.push(m); console.log(m); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
const page = await ctx.newPage();
const consoleErrors = [];
const foreign = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
page.on('request', (r) => { if (!r.url().startsWith(new URL(base).origin)) foreign.push(r.url()); });

await page.goto(base);
await page.screenshot({ path: join(out, '01_start_iphone13.png'), fullPage: true });
await page.click('#demo');
await page.waitForSelector('#step-cols:not([hidden])');
assert.equal(await page.inputValue('[data-col="old.sku"]'), '0');
assert.equal(await page.inputValue('[data-col="old.price"]'), '2');
assert.equal(await page.inputValue('[data-col="new.price"]'), '2');
say('PASS columns auto-detected (old: Артикул/Ціна, грн; new: sku/price)');
await page.screenshot({ path: join(out, '02_columns_iphone13.png'), fullPage: true });
await page.click('#run');
await page.waitForSelector('#step-result:not([hidden])');
const chips = await page.$$eval('.chip', (b) => b.map((x) => x.textContent));
say('chips: ' + chips.join(' | '));
assert.ok(chips.includes('Потребують уваги11'));
assert.ok(chips.includes('Усі16'));
const problemCards = await page.$$eval('.item', (n) => n.length);
assert.equal(problemCards, 11);
say('PASS result: 16 rows, 11 need attention');
await page.screenshot({ path: join(out, '03_result_problems_iphone13.png'), fullPage: true });
await page.click('[data-filter="all"]');
assert.equal(await page.$$eval('.item', (n) => n.length), 16);
// injection text is shown as text, not executed/rendered as HTML
const html = await page.innerHTML('#list');
assert.ok(html.includes('=HYPERLINK(') && !html.includes('<a href="http://example.invalid'));
say('PASS injection strings shown as plain text');

const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
const name = dl.suggestedFilename();
assert.match(name, /^price-guard-report-\d{8}\.csv$/);
const p = await dl.path();
const bytes = readFileSync(p);
assert.equal(bytes[0], 0xef); assert.equal(bytes[1], 0xbb); assert.equal(bytes[2], 0xbf);
writeFileSync(join(out, 'demo_report.csv'), bytes);
say(`PASS download ${name} (${bytes.length} bytes, UTF-8 BOM)`);
await page.click('#astext');
const txt = await page.inputValue('#text');
assert.ok(txt.startsWith('Статус;SKU;Назва'));
say('PASS "Показати як текст"');
await page.screenshot({ path: join(out, '04_report_text_iphone13.png'), fullPage: true });

// Real file upload path: Windows-1251 file and an XLSX refusal
const enc = (s) => Buffer.from([...s].map((ch) => { const c = ch.codePointAt(0); if (c < 128) return c; if (c >= 0x410 && c <= 0x44f) return c - 0x410 + 0xc0; if (c === 0x456) return 0xb3; if (c === 0x406) return 0xb2; return 0x3f; }));
await page.reload();
await page.setInputFiles('[data-input="old"]', { name: 'old-1251.csv', mimeType: 'text/csv', buffer: enc('Артикул;Ціна\nA-1;10,00\nB-2;20,00\n') });
await page.setInputFiles('[data-input="new"]', { name: 'new.csv', mimeType: 'text/csv', buffer: Buffer.from('Артикул;Ціна\nA-1;12,00\nB-2;20,00\n') });
await page.waitForSelector('#step-cols:not([hidden])');
const st = await page.textContent('[data-status="old"]');
assert.match(st, /Windows-1251/);
await page.click('#run');
await page.click('[data-filter="all"]');
assert.equal(await page.$$eval('.item', (n) => n.length), 2);
say('PASS upload: Windows-1251 detected and compared');
await page.setInputFiles('[data-input="old"]', { name: 'prices.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') });
assert.match(await page.textContent('[data-status="old"]'), /XLSX поки не підтримується/);
say('PASS XLSX refused with instruction');

// Desktop layout screenshot
const d = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await d.goto(base); await d.click('#demo'); await d.click('#run');
await d.screenshot({ path: join(out, '05_result_desktop_1280.png'), fullPage: true });
// Narrow phone
const s = await browser.newPage({ viewport: { width: 320, height: 568 } });
await s.goto(base); await s.click('#demo'); await s.click('#run');
const overflow = await s.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
assert.equal(overflow, false, 'no horizontal page overflow at 320 px');
await s.screenshot({ path: join(out, '06_result_320.png'), fullPage: true });
say('PASS no horizontal overflow at 320 px');

assert.deepEqual(foreign, [], 'no requests outside own origin');
say('PASS no foreign network requests');
assert.deepEqual(consoleErrors, [], 'no console errors / CSP violations');
say('PASS no console errors or CSP violations');
await browser.close();
writeFileSync(join(out, 'e2e_log.txt'), log.join('\n') + '\n');
