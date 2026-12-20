// Browser check (not part of `node --test`):
//   node mp/price-guard/tests/e2e.browser.mjs <baseUrl> <outDir> [singleFilePreview.html]
// Needs the preinstalled Playwright + Chromium. Emulates iPhone 13 in Chromium (NOT real Safari).
import { createRequire } from 'node:module';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
// Resolve the globally preinstalled Playwright via require() (honours NODE_PATH); no npm dependency in the repo.
const { chromium, devices } = createRequire(import.meta.url)('playwright');

const base = process.argv[2] || 'http://127.0.0.1:8765/mp/price-guard/';
const out = process.argv[3] || '/tmp/pg-e2e';
const single = process.argv[4] || '';
const log = [];
const say = (m) => { log.push(m); console.log(m); };
const cp1251 = (s) => Buffer.from([...s].map((ch) => { const c = ch.codePointAt(0); if (c < 128) return c; if (c >= 0x410 && c <= 0x44f) return c - 0x410 + 0xc0; if (c === 0x456) return 0xb3; if (c === 0x406) return 0xb2; return 0x3f; }));

// Spy on every cross-window / network API before any page script runs.
const SPY = () => {
  window.__xw = [];
  const rec = (k) => (...a) => { window.__xw.push(k); };
  const pm = window.postMessage.bind(window);
  window.postMessage = (...a) => { window.__xw.push('postMessage'); return pm(...a); };
  window.BroadcastChannel = function () { window.__xw.push('BroadcastChannel'); };
  navigator.sendBeacon = rec('sendBeacon');
  const f = window.fetch; window.fetch = (...a) => { window.__xw.push('fetch'); return f(...a); };
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['iPhone 13'], acceptDownloads: true });
await ctx.addInitScript(SPY);
const page = await ctx.newPage();
const consoleErrors = [];
const foreign = [];
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
page.on('pageerror', (e) => consoleErrors.push(String(e)));
ctx.on('request', (r) => { if (!r.url().startsWith(new URL(base).origin)) foreign.push(r.url()); });
const tick = async (p = page) => { if (!(await p.isChecked('#uah'))) await p.check('#uah'); };
const visible = (sel) => page.$eval(sel, (n) => !n.hidden && !n.closest('[hidden]'));
const disabled = (sel) => page.$eval(sel, (n) => n.disabled);
const settled = (side) => page.waitForFunction((sd) => !/читаю/.test(document.querySelector(`[data-status="${sd}"]`).textContent), side);

await page.goto(base);
assert.equal(await disabled('#run'), true);
await page.screenshot({ path: join(out, '01_start_iphone13.png'), fullPage: true });

// --- demo and expected result ---
await page.click('#demo');
await page.waitForSelector('#step-cols:not([hidden])');
assert.equal(await page.inputValue('[data-col="old.sku"]'), '0');
assert.equal(await page.inputValue('[data-col="old.price"]'), '2');
assert.equal(await page.inputValue('[data-col="new.price"]'), '2');
assert.match(await page.textContent('[data-status="new"]'), /1 проблемний рядок буде пропущено/);
assert.equal(await page.inputValue('[data-col="new.currency"]'), '3');
say('PASS demo loaded, columns (incl. currency) auto-detected, problem rows announced, compare locked until UAH confirmed');
await page.screenshot({ path: join(out, '02_columns_iphone13.png'), fullPage: true });
assert.equal(await disabled('#run'), true, 'compare disabled until UAH is confirmed');
await tick();
await page.click('#run');
await page.waitForSelector('#step-result:not([hidden])');
const chips = await page.$$eval('.chip', (b) => b.map((x) => x.textContent));
say('chips: ' + chips.join(' | '));
assert.ok(chips.includes('Потребують уваги13'));
assert.ok(chips.includes('Не підтверджено1'));
assert.ok(chips.includes('Усі18'));
assert.equal(await page.$$eval('.item', (n) => n.length), 13);
assert.match(await page.textContent('#complete'), /Неповний результат: 2 рядки пропущено/);
say('PASS demo result = demo/EXPECTED.md: 18 items, 13 need attention, partial-result banner');
await page.screenshot({ path: join(out, '03_result_problems_iphone13.png'), fullPage: true });
await page.click('[data-filter="all"]');
assert.equal(await page.$$eval('.item', (n) => n.length), 18);
const html = await page.innerHTML('#list');
assert.ok(html.includes('=HYPERLINK(') && !html.includes('<a href="http://example.invalid'));
say('PASS injection strings shown as plain text');

// --- download on a normal page (evidence = the browser download event and the bytes) ---
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#save')]);
const name = dl.suggestedFilename();
assert.match(name, /^price-guard-report-\d{8}\.csv$/);
const bytes = readFileSync(await dl.path());
assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
writeFileSync(join(out, 'demo_report.csv'), bytes);
const hint = await page.textContent('#savehint');
assert.ok(!/збережено/i.test(hint), 'never claims the file was saved');
say(`PASS normal page download: ${name}, ${bytes.length} bytes, UTF-8 BOM; hint does not claim success`);
await page.click('#astext');
assert.ok((await page.inputValue('#text')).startsWith('Статус;SKU;Назва'));
say('PASS "Показати як текст"');
await page.screenshot({ path: join(out, '04_report_text_iphone13.png'), fullPage: true });

// --- invalidation: column change, threshold change ---
await page.selectOption('[data-col="new.name"]', '-1');
assert.equal(await visible('#step-result'), false);
assert.equal(await disabled('#save'), true);
assert.equal(await disabled('#astext'), true);
await page.click('#run');
assert.equal(await visible('#step-result'), true);
await page.uncheck('#uah');
assert.equal(await visible('#step-result'), false);
assert.equal(await disabled('#run'), true);
await tick();
await page.click('#run');
await page.fill('#alert', '50');
assert.equal(await visible('#step-result'), false);
assert.equal(await disabled('#save'), true);
await page.fill('#alert', '0');
await page.click('#run');
assert.equal(await visible('#step-result'), false);
assert.equal(await visible('#err'), true);
say('PASS column, currency confirmation and threshold changes invalidate the report; bad threshold blocks comparing');

// --- fail-closed: rejected input drops the previous table and result ---
await page.fill('#alert', '30');
await page.click('#run');
assert.equal(await visible('#step-result'), true);
await page.setInputFiles('[data-input="old"]', { name: 'prices.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK') });
assert.match(await page.textContent('[data-status="old"]'), /Excel поки не підтримуються/);
assert.equal(await visible('#step-result'), false);
assert.equal(await visible('#step-cols'), false);
assert.equal(await disabled('#run'), true);
assert.equal(await disabled('#save'), true);
say('PASS XLSX after a good result: old table dropped, result hidden, compare/export disabled');
await page.click('#demo');
await page.setInputFiles('[data-input="new"]', { name: 'big.csv', mimeType: 'text/csv', buffer: Buffer.alloc(5000001, 0x41) });
assert.match(await page.textContent('[data-status="new"]'), /завеликий файл/);
assert.equal(await disabled('#run'), true);
say('PASS file over 5 MB rejected before reading; compare disabled');
await page.click('#demo');
await page.setInputFiles('[data-input="new"]', { name: 'broken.csv', mimeType: 'text/csv', buffer: Buffer.from('sku;price\nA;"10\nB;20\n') });
await settled('new');
assert.match(await page.textContent('[data-status="new"]'), /Незакрита лапка/);
assert.equal(await disabled('#run'), true);
say('PASS unclosed quote blocks the file');
// paste then clear
await page.click('#demo');
await page.click('[data-paste="old"]');
await page.fill('[data-text="old"]', 'sku;price\nA;1\n');
assert.equal(await page.isChecked('#uah'), false, 'new source resets the currency confirmation');
await tick();
assert.equal(await disabled('#run'), false);
await page.fill('[data-text="old"]', '');
assert.equal(await disabled('#run'), true);
assert.equal(await visible('#step-cols'), false);
say('PASS clearing pasted text drops that table');

// --- race: a slow file read must not overwrite a newer paste ---
await page.click('#demo');
await page.evaluate(() => {
  const orig = Blob.prototype.arrayBuffer;
  Blob.prototype.arrayBuffer = function () { return new Promise((r) => setTimeout(() => r(orig.call(this)), 600)); };
});
await page.setInputFiles('[data-input="old"]', { name: 'slow.csv', mimeType: 'text/csv', buffer: Buffer.from('sku;price\nSLOW;1\n') });
await page.fill('[data-text="old"]', 'sku;price\nFAST;1\n');
await page.waitForTimeout(900);
assert.match(await page.textContent('[data-status="old"]'), /Вставлений текст/);
assert.equal(await page.$eval('#cols .preview td', (n) => n.textContent), 'FAST');
say('PASS stale async file read is discarded (newer paste wins)');
await page.reload();

// --- real upload path: Windows-1251 ---
await page.setInputFiles('[data-input="old"]', { name: 'old-1251.csv', mimeType: 'text/csv', buffer: cp1251('Артикул;Ціна\nA-1;10,00\nB-2;20,00\n') });
await page.setInputFiles('[data-input="new"]', { name: 'new.csv', mimeType: 'text/csv', buffer: Buffer.from('Артикул;Ціна\nA-1;12,00\nB-2;20,00\n') });
await settled('old'); await settled('new');
await page.waitForSelector('#step-cols:not([hidden])');
assert.match(await page.textContent('[data-status="old"]'), /Windows-1251/);
await tick();
await page.click('#run');
await page.click('[data-filter="all"]');
assert.equal(await page.$$eval('.item', (n) => n.length), 2);
assert.match(await page.textContent('#complete'), /Прочитано всі рядки/);
say('PASS upload: Windows-1251 detected and compared, complete-result banner');

// --- R3 audit scenarios through the real UI (paste) ---
async function pasteRun(a, b) {
  await page.reload();
  for (const [side, v] of [['old', a], ['new', b]]) { await page.click(`[data-paste="${side}"]`); await page.fill(`[data-text="${side}"]`, v); }
}
await pasteRun('SKU;price\nconstructor;100\nA;10', 'SKU;price\nconstructor;200\nA;10');
await tick(); await page.click('#run'); await page.click('[data-filter="all"]');
assert.deepEqual(await page.$$eval('.item .sku', (n) => n.map((x) => x.textContent)), ['constructor', 'A']);
await pasteRun('SKU;price\nA;100\nB;200', 'SKU;price\n;100\nB;200');
await tick(); await page.click('#run');
assert.match(await page.textContent('#list'), /Не підтверджено/);
assert.doesNotMatch(await page.textContent('#list'), /Відсутній/);
await pasteRun('SKU;price;currency\nA;100;USD', 'SKU;price;currency\nA;100;UAH');
await tick(); await page.click('#run');
assert.match(await page.textContent('#list'), /Валюта «USD»/);
await pasteRun('"SKU"x;price\nA;100', 'SKU;price\nA;200');
assert.match(await page.textContent('[data-status="old"]'), /Пошкоджений заголовок/);
assert.equal(await disabled('#run'), true);
say('PASS R3 audit scenarios in the UI: constructor kept, empty SKU → «Не підтверджено», USD → error, damaged header blocked');

const xw = await page.evaluate(() => window.__xw);
assert.deepEqual(xw, [], 'no postMessage/BroadcastChannel/sendBeacon/fetch calls');
say('PASS no cross-window or network API calls (spy)');

// --- layouts ---
const d = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await d.goto(base); await d.click('#demo'); await d.check('#uah'); await d.click('#run');
await d.screenshot({ path: join(out, '05_result_desktop_1280.png'), fullPage: true });
const s = await browser.newPage({ viewport: { width: 320, height: 568 } });
await s.goto(base); await s.click('#demo'); await s.check('#uah'); await s.click('#run');
assert.equal(await s.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'no horizontal overflow at 320 px');
await s.screenshot({ path: join(out, '06_result_320.png'), fullPage: true });
say('PASS no horizontal overflow at 320 px');

// --- sandboxed iframe (like a Claude artifact): works, download blocked, nothing posted to the host ---
if (single) {
  const host = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await host.setContent('<!doctype html><body style="margin:0"><iframe id="f" sandbox="allow-scripts" style="width:390px;height:844px;border:0"></iframe></body>');
  await host.evaluate(() => { window.__got = []; window.addEventListener('message', (e) => window.__got.push(e.data)); });
  await host.$eval('#f', (f, h) => { f.srcdoc = h; }, readFileSync(single, 'utf8'));
  const fr = await (await host.waitForSelector('#f')).contentFrame();
  await fr.waitForSelector('#demo');
  await fr.click('#demo'); await fr.check('#uah'); await fr.click('#run');
  let gotDownload = false;
  host.on('download', () => { gotDownload = true; });
  await fr.click('#save');
  await host.waitForTimeout(1500);
  assert.ok(!/збережено/i.test(await fr.textContent('#savehint')));
  await fr.click('#astext');
  assert.ok((await fr.inputValue('#text')).startsWith('Статус;SKU;Назва'));
  assert.deepEqual(await host.evaluate(() => window.__got), [], 'host received no messages');
  say(`PASS sandboxed iframe: comparison works, download event=${gotDownload}, text view works, host received 0 messages`);
  await host.screenshot({ path: join(out, '07_sandbox_iframe.png') });
}

assert.deepEqual(foreign, [], 'no requests outside own origin');
say('PASS no requests outside own origin');
assert.deepEqual(consoleErrors, [], 'no console errors / CSP violations');
say('PASS no console errors or CSP violations');
await browser.close();
writeFileSync(join(out, 'e2e_log.txt'), log.join('\n') + '\n');
