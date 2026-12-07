import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseCSV, parsePrice, guessColumns, compare, toReportCSV, safeText, looseKey, detectDelimiter, LIMITS } from '../engine.js';
const UAH = { currencyConfirmed: true };
import { DEMO_OLD, DEMO_NEW } from '../demo/demo-data.js';

const here = dirname(fileURLToPath(import.meta.url));
const file = (f) => readFileSync(join(here, '..', f), 'utf8');
const run = (a, b, opts) => {
  const A = parseCSV(a), B = parseCSV(b);
  return compare(A, B, { old: guessColumns(A.headers), new: guessColumns(B.headers) }, { ...UAH, ...(opts || {}) });
};
const bySku = (res, sku) => res.rows.find((r) => r.sku === sku);

// ---------- price grammar ----------

test('parsePrice: accepted number formats', () => {
  const cases = [
    ['1250', 1250], ['1250.5', 1250.5], ['1250,50', 1250.5], ['1 250,50', 1250.5], ['1 250,50', 1250.5],
    ['1 250,50', 1250.5], ['1.250,50', 1250.5], ['1,250.50', 1250.5], ['1.234.567', 1234567], ['1,234,567', 1234567],
    ['1 234 567,89', 1234567.89], ["1'250.00", 1250], ['₴ 330', 330], ['₴330', 330], ['330 грн', 330], ['330грн', 330],
    ['330 грн.', 330], ['330 UAH', 330], ['UAH 330', 330], ['330 ₴', 330], ['  45 ', 45], ['0,5', 0.5], ['.5', 0.5],
    ['82.5', 82.5], ['+12', 12], ['0.250', 0.25], ['12,50', 12.5], ['1250.000', 1250], ['999999999,99', 999999999.99]
  ];
  for (const [raw, v] of cases) {
    const p = parsePrice(raw);
    assert.equal(p.ok, true, `${raw} should parse (${p.msg})`);
    assert.equal(p.value, v, raw);
  }
});

test('parsePrice: rejects wrong prices with a reason (fail-closed)', () => {
  const cases = [
    ['', 'empty'], ['   ', 'empty'], [null, 'empty'], [undefined, 'empty'],
    ['0', 'zero'], ['0,00', 'zero'], ['₴0', 'zero'], ['-48', 'negative'], ['−48', 'negative'], ['(48)', 'negative'], ['- 48', 'negative'],
    ['ціна за запитом', 'not_number'], ['1e3', 'not_number'], ['12abc', 'not_number'], ['1.2.3,4', 'not_number'],
    ['1,23,4', 'not_number'], ['1.250,50.1', 'not_number'], ['NaN', 'not_number'], ['Infinity', 'not_number'], ['--5', 'not_number'],
    // R2 regressions: separators and currency markers in the wrong place
    ['12 34', 'not_number'], ['1 2345', 'not_number'], ['1  234', 'not_number'], ["1 234'567", 'not_number'],
    ['1грн2', 'not_number'], ['грн 12', 'not_number'], ['1₴2', 'not_number'], ['₴ 330 грн', 'not_number'], ['12 грн 50 коп', 'not_number'],
    ['1.234,567.8', 'not_number'], ['1,234.567,8', 'not_number'], ['1.23.456', 'not_number'], [',', 'not_number'], ['.', 'not_number'],
    ['12,', 'not_number'], ['1 234.', 'not_number'], ['+-5', 'not_number'], ['5-', 'not_number'], ['(5', 'not_number'],
    ['100 USD', 'currency'], ['$100', 'currency'], ['100 €', 'currency'], ['100 руб', 'currency'], ['100 EUR', 'currency'],
    ['1,250', 'ambiguous_format'], ['1.250', 'ambiguous_format'], ['999,999', 'ambiguous_format'],
    ['12.345', 'ambiguous_format'], ['12,500', 'ambiguous_format'], ['1250,505', 'precision'], ['0,001', 'precision'], ['12.3456', 'precision'],
    ['1000000001', 'too_large'], ['1 000 000 000,01', 'too_large'], ['9999999999999', 'too_large'], ['1'.repeat(60), 'not_number']
  ];
  for (const [raw, kind] of cases) {
    const p = parsePrice(raw);
    assert.equal(p.ok, false, `${JSON.stringify(raw)} must be rejected, got ${p.value}`);
    assert.equal(p.kind, kind, `${JSON.stringify(raw)}: expected ${kind}, got ${p.kind}`);
    assert.ok(p.msg.length > 0);
  }
});

// ---------- CSV structure ----------

test('parseCSV: delimiters, BOM, quotes, CRLF, embedded newlines', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(detectDelimiter('sku;price\nA;"1,5"\nB;2,5'), ';');
  const t = parseCSV('﻿sku;name;price\r\nA;"x; ""y""\nz";1,5\r\n\r\nB;q;2\r\n');
  assert.deepEqual(t.headers, ['sku', 'name', 'price']);
  assert.equal(t.rows.length, 2);
  assert.equal(t.rows[0].cells[1], 'x; "y"\nz');
  assert.equal(t.rows[1].line, 5);
  assert.equal(t.fatal, null);
  assert.equal(t.warnings.length, 0);
});

test('parseCSV: fatal files block comparison', () => {
  assert.match(parseCSV('').fatal, /порожній/);
  assert.match(parseCSV('sku;price\n').fatal, /лише заголовок/);
  assert.match(parseCSV('sku\nA\nB\n').fatal, /одну колонку/);
  const uq = parseCSV('sku;name;price\nA;"open quote;1\nB;x;2\n');
  assert.match(uq.fatal, /Незакрита лапка в рядку 2/);
  assert.throws(() => compare(uq, parseCSV('sku;price\nA;1\n'), { old: { sku: 0, price: 2, name: -1 }, new: { sku: 0, price: 1, name: -1 } }, UAH), /Незакрита лапка/);
});

test('parseCSV: bad rows are marked, trailing empty cells tolerated, inch quote literal', () => {
  const t = parseCSV('sku;name;price\nA;x;1\nB;x;2;extra\nC;x\n"D"x;y;3\nE;Монітор 27";4\nF;x;5;\n');
  const bad = Object.fromEntries(t.rows.map((r) => [r.cells[0], r.bad || null]));
  assert.equal(bad.A, null);
  assert.equal(bad.B, 'col_count');
  assert.equal(bad.C, 'col_count');
  assert.equal(bad.Dx, 'quote');
  assert.equal(bad.E, null);
  assert.equal(t.rows.find((r) => r.cells[0] === 'E').cells[1], 'Монітор 27"');
  assert.equal(bad.F, null, 'one trailing empty cell is fine');
  assert.equal(t.warnings.length, 3);
});

test('limits: 5 MB and 50 000 rows (contract v0.1)', () => {
  assert.equal(LIMITS.maxBytes, 5000000);
  assert.equal(LIMITS.maxRows, 50000);
  let big = 'sku;price\n';
  for (let i = 0; i < LIMITS.maxRows + 5; i++) big += `S${i};1\n`;
  assert.throws(() => parseCSV(big), /Забагато рядків/);
  const m = JSON.parse(file('manifest.json'));
  assert.equal(m.inputs[0].max_bytes, LIMITS.maxBytes);
  assert.equal(m.inputs[0].max_rows, LIMITS.maxRows);
});

test('guessColumns: Ukrainian and English headers', () => {
  assert.deepEqual(guessColumns(['Артикул', 'Назва', 'Ціна, грн', 'Залишок']), { sku: 0, price: 2, name: 1, currency: -1 });
  assert.deepEqual(guessColumns(['name', 'price', 'sku']), { sku: 2, price: 1, name: 0, currency: -1 });
  assert.equal(guessColumns(['SKU', 'Ціна', 'Валюта']).currency, 2);
  assert.equal(guessColumns(['SKU', 'price', 'currency']).currency, 2);
  assert.equal(guessColumns(['foo', 'bar']).sku, -1);
});

// ---------- comparison ----------

test('compare: demo data matches demo/EXPECTED.md', () => {
  const r = run(DEMO_OLD, DEMO_NEW);
  const expected = {
    'SP-100': 'same', 'SP-101': 'up', 'RL-200': 'down', 'RL-201': 'up', 'LN-300': 'up', 'LN-301': 'invalid',
    'HK-400': 'invalid', 'HK-401': 'invalid', 'BX-500': 'invalid', 'BX-501': 'invalid', 'WB-600': 'duplicate',
    'JG-700': 'up', 'ab-800 ↔ AB-800': 'ambiguous', 'NT-900': 'uncertain', 'RD-990': 'invalid', 'PR-991': 'invalid',
    'FL-950': 'new', '+380-000': 'new'
  };
  assert.deepEqual(Object.fromEntries(r.rows.map((x) => [x.sku, x.status])), expected);
  const doc = file('demo/EXPECTED.md');
  for (const [sku, st] of Object.entries(expected)) assert.ok(doc.includes(`| ${sku} | ${st} |`), `EXPECTED.md lacks ${sku} ${st}`);
  const up = bySku(r, 'SP-101'); assert.equal(up.diff, 80); assert.equal(up.pct, 5.41);
  const down = bySku(r, 'RL-200'); assert.equal(down.diff, -50); assert.equal(down.pct, -5.56);
  const sharp = bySku(r, 'RL-201'); assert.equal(sharp.pct, 900); assert.match(sharp.note, /Різка зміна/);
  assert.equal(bySku(r, 'WB-600').diff, null, 'duplicates are never auto-compared');
  assert.equal(bySku(r, 'ab-800 ↔ AB-800').diff, null, 'ambiguous SKUs are never auto-compared');
  assert.match(bySku(r, 'RD-990').note, /висновків немає/);
  assert.equal(bySku(r, 'RD-990').oldPrice, null, 'no price shown for an item with a skipped row');
  assert.match(bySku(r, 'PR-991').note, /Не число: «12 34»/);
  assert.equal(r.complete, false);
  assert.equal(r.summary.skippedRows, 2);
  assert.deepEqual(
    { same: r.summary.same, up: r.summary.up, down: r.summary.down, new: r.summary.new, missing: r.summary.missing, uncertain: r.summary.uncertain, duplicate: r.summary.duplicate, ambiguous: r.summary.ambiguous, invalid: r.summary.invalid, alerts: r.summary.alerts, total: r.summary.total },
    { same: 1, up: 4, down: 1, new: 2, missing: 0, uncertain: 1, duplicate: 1, ambiguous: 1, invalid: 7, alerts: 1, total: 18 });
});

test('compare: a skipped row never turns into "missing" or "new"', () => {
  const r = run('sku;price\nA;10\nB;20\n', 'sku;price\nA;10\nB;21;junk\n');
  assert.equal(bySku(r, 'B').status, 'invalid');
  assert.equal(bySku(r, 'B').diff, null);
  assert.equal(r.summary.missing, 0);
  assert.equal(bySku(r, 'A').status, 'same', 'facts about rows read on both sides stay facts');
  const r2 = run('sku;price\nA;10\nC;5;junk\n', 'sku;price\nA;10\nC;5\n');
  assert.equal(bySku(r2, 'C').status, 'invalid', 'only-in-new SKU whose old row was skipped is not "new"');
  assert.equal(r2.summary.new, 0);
  // SKU unreadable in the skipped row: "new"/"missing" verdicts carry an explicit partial-data warning
  const r3 = run('sku;price\nA;10\n"C"x;5\n', 'sku;price\nA;10\nC;5\n');
  assert.equal(r3.complete, false);
  assert.equal(bySku(r3, 'C').status, 'uncertain');
  assert.match(bySku(r3, 'C').note, /«новий» не підтверджено/);
});

test('compare: does not mutate the source tables', () => {
  const A = parseCSV(DEMO_OLD), B = parseCSV(DEMO_NEW);
  const a0 = JSON.stringify(A), b0 = JSON.stringify(B);
  const r = compare(A, B, { old: guessColumns(A.headers), new: guessColumns(B.headers) }, UAH);
  toReportCSV(r);
  compare(A, B, { old: guessColumns(A.headers), new: guessColumns(B.headers) }, UAH);
  assert.equal(JSON.stringify(A), a0);
  assert.equal(JSON.stringify(B), b0);
});

test('compare: kopiyka arithmetic has no float drift', () => {
  const r = run('sku;price\nA;0,10\nB;19,99\nC;100\n', 'sku;price\nA;0,30\nB;20,09\nC;100,01\n');
  assert.equal(bySku(r, 'A').diff, 0.2);
  assert.equal(bySku(r, 'A').pct, 200);
  assert.equal(bySku(r, 'B').diff, 0.1);
  assert.equal(bySku(r, 'C').diff, 0.01);
  assert.equal(bySku(r, 'C').pct, 0.01);
  assert.equal(r.complete, true);
});

test('compare: duplicates in new file, SKU whitespace, loose look-alikes', () => {
  const r = run('sku;price\nA1;10\n B2 ;20\nCC-01;5\n', 'sku;price\nA1;11\nA1;12\nB2;20\nСС01;5\n');
  assert.equal(bySku(r, 'A1').status, 'duplicate');
  assert.match(bySku(r, 'A1').note, /у новому 2 рази/);
  assert.equal(bySku(r, 'B2').status, 'same', 'surrounding spaces are trimmed');
  assert.ok(r.rows.find((x) => x.status === 'ambiguous'), 'Cyrillic СС01 vs Latin CC-01 is flagged, not auto-matched');
  assert.equal(looseKey('СС01'), looseKey('CC-01'));
  assert.equal(looseKey('00123'), looseKey('123'));
});

test('compare: fail-closed on wrong setup', () => {
  const A = parseCSV('sku;price\nA;1\n'), B = parseCSV('sku;price\nA;1\n');
  const m = (o, n) => ({ old: o, new: n });
  const ok = { sku: 0, price: 1, name: -1 };
  assert.throws(() => compare(A, B, m({ sku: -1, price: 1, name: -1 }, ok), UAH), /SKU/);
  assert.throws(() => compare(A, B, m({ sku: 0, price: -1, name: -1 }, ok), UAH), /ціни/);
  assert.throws(() => compare(A, B, m({ sku: 0, price: 7, name: -1 }, ok), UAH), /ціни/);
  assert.throws(() => compare(A, B, m({ sku: 1, price: 1, name: -1 }, ok), UAH), /одна колонка вибрана для різних ролей/);
  assert.throws(() => compare(A, null, m(ok, ok), UAH), /обидва/);
  assert.throws(() => compare(A, B, m(ok, ok), { ...UAH, alertPct: 0 }), /Поріг/);
  assert.throws(() => compare(A, B, m(ok, ok), { ...UAH, alertPct: NaN }), /Поріг/);
  const A2 = parseCSV('sku;name;price\nA;x;1\nB;y;2\nC;z;3\nD;w;4\n');
  const r2 = compare(A2, A2, { old: { sku: 0, price: 1, name: -1 }, new: { sku: 0, price: 2, name: -1 } }, UAH);
  assert.ok(r2.issues.some((i) => i.code === 'price_col_suspect' && i.side === 'old'));
});

// ---------- report ----------

test('safeText: CSV injection prefixes incl. fullwidth, numeric exception', () => {
  for (const v of ['=1+1', '+380', '@SUM(A1)', '\tX', '\rX', ' =cmd', '-cmd', '＝1+1', '＋380', '－5', '＠SUM', '-48 грн', '-1,2,3']) assert.equal(safeText(v)[0], "'", JSON.stringify(v));
  for (const v of ['SP-100', 'Назва', '12', '', 'a=b', '-48', '-12,50', '3.5']) assert.equal(safeText(v), v);
});

test('toReportCSV: BOM, ; delimiter, quoting, injection-safe, re-parsable, completeness', () => {
  const r = run(DEMO_OLD, DEMO_NEW);
  const csv = toReportCSV(r);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const back = parseCSV(csv);
  assert.equal(back.delimiter, ';');
  assert.equal(back.warnings.length, 0);
  assert.equal(back.fatal, null);
  // 1 completeness row + every comparison row + every issue (skipped rows and warnings)
  assert.equal(back.rows.length, 1 + r.rows.length + r.issues.length);
  assert.match(back.rows[0].cells[11], /НЕПОВНИЙ РЕЗУЛЬТАТ: пропущено рядків — 2/);
  const skipped = back.rows.filter((x) => x.cells[0] === 'Пропущений рядок');
  assert.equal(skipped.length, 2);
  assert.ok(skipped.some((x) => x.cells[1] === 'RD-990' && x.cells[10] === '18'));
  assert.ok(skipped.some((x) => /порожній SKU/.test(x.cells[11]) && x.cells[10] === '15'));
  for (const row of back.rows) for (const cell of row.cells) {
    assert.ok(!/^\s*[=+\-@\t\r＝＋－＠]/.test(cell) || /^-?\d+([.,]\d+)?$/.test(cell), 'unsafe cell: ' + JSON.stringify(cell));
  }
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+380-000"));
  assert.ok(csv.includes("'@SUM(1+1)"));
  assert.ok(csv.includes('"Шнур Demo 0,12 мм; 150 м"'));
  assert.equal(parseCSV(toReportCSV(r, { statuses: ['up'] })).rows.length, 4);
  const full = run('sku;price\nA;1\n', 'sku;price\nA;2\n');
  assert.match(parseCSV(toReportCSV(full)).rows[0].cells[11], /усі рядки прочитано/);
  const dot = toReportCSV(r, { delimiter: ',', decimalComma: false, bom: false });
  assert.notEqual(dot.charCodeAt(0), 0xfeff);
  assert.ok(dot.includes('1480.00,1560.00,80.00,5.41'));
});

// ---------- contract / privacy ----------

test('privacy: no cross-window, network, storage or HTML-injection APIs in product code', () => {
  for (const f of ['app.js', 'engine.js']) {
    const src = file(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const bad of ['postMessage', 'window.parent', 'window.opener', 'window.top', '.opener', 'BroadcastChannel', 'SharedWorker',
      'fetch(', 'XMLHttpRequest', 'WebSocket', 'sendBeacon', 'localStorage', 'sessionStorage', 'indexedDB', 'document.cookie',
      'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) {
      assert.ok(!src.includes(bad), `${f} must not use ${bad}`);
    }
  }
  const html = file('index.html');
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes('content="noindex"'));
  assert.ok(!/<script[^>]+src="https?:/i.test(html));
});

test('manifest.json is strict JSON for contract yuvi.mp/v0.1', () => {
  const m = JSON.parse(file('manifest.json'));
  assert.equal(m.schema, 'yuvi.mp/v0.1');
  assert.equal(m.id, 'MP-001');
  assert.equal(m.slug, 'price-guard');
  assert.ok(['draft', 'preview', 'candidate'].includes(m.status));
  for (const k of ['processing', 'network', 'ai', 'storage', 'payment']) assert.ok(m[k] === 'none' || (k === 'processing' && m[k] === 'local'), k);
  assert.equal(m.data, 'synthetic-only');
  assert.equal(m.pricing.confirmed, false);
});

test('demo-data.js matches demo CSV files', () => {
  assert.equal(DEMO_OLD, file('demo/old.csv'));
  assert.equal(DEMO_NEW, file('demo/new.csv'));
});

test('performance: 2 x 50 000 rows (the limit) under 3 s', () => {
  const N = 50000;
  let a = 'sku;name;price\n', b = 'sku;name;price\n';
  for (let i = 0; i < N; i++) {
    a += `SKU-${i};Товар ${i};${(100 + i % 900).toFixed(2).replace('.', ',')}\n`;
    b += `SKU-${i + 100};Товар ${i};${(101 + i % 900).toFixed(2).replace('.', ',')}\n`;
  }
  const t0 = performance.now();
  const r = run(a, b);
  toReportCSV(r);
  const ms = performance.now() - t0;
  assert.equal(r.summary.new, 100);
  assert.equal(r.summary.missing, 100);
  assert.ok(ms < 3000, `took ${ms.toFixed(0)} ms`);
  console.log(`# perf: 2 x ${N} rows compared + report in ${ms.toFixed(0)} ms (Node)`);
});
