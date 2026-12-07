import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseCSV, parsePrice, guessColumns, compare, toReportCSV, safeText, looseKey, detectDelimiter } from '../engine.js';
import { DEMO_OLD, DEMO_NEW } from '../demo/demo-data.js';

const here = dirname(fileURLToPath(import.meta.url));
const demo = (f) => readFileSync(join(here, '..', 'demo', f), 'utf8');
const run = (a, b, opts) => {
  const A = parseCSV(a), B = parseCSV(b);
  return compare(A, B, { old: guessColumns(A.headers), new: guessColumns(B.headers) }, opts);
};
const bySku = (res, sku) => res.rows.find((r) => r.sku === sku);

test('parsePrice: accepted number formats', () => {
  const cases = [
    ['1250', 1250], ['1250.5', 1250.5], ['1250,50', 1250.5], ['1 250,50', 1250.5], ['1 250,50', 1250.5],
    ['1 250,50', 1250.5], ['1.250,50', 1250.5], ['1,250.50', 1250.5], ['1.234.567', 1234567], ['1,234,567', 1234567],
    ['1 234 567,89', 1234567.89], ["1'250.00", 1250], ['₴ 330', 330], ['330 грн', 330], ['330 грн.', 330], ['330 UAH', 330],
    ['  45 ', 45], ['0,5', 0.5], ['.5', 0.5], ['82.5', 82.5], ['+12', 12], ['0.250', 0.25]
  ];
  for (const [raw, v] of cases) {
    const p = parsePrice(raw);
    assert.equal(p.ok, true, `${raw} should parse (${p.msg})`);
    assert.equal(p.value, v, raw);
  }
});

test('parsePrice: rejects wrong prices with reason', () => {
  const cases = [
    ['', 'empty'], ['   ', 'empty'], [null, 'empty'], [undefined, 'empty'],
    ['0', 'zero'], ['0,00', 'zero'], ['-48', 'negative'], ['−48', 'negative'], ['(48)', 'negative'],
    ['ціна за запитом', 'not_number'], ['1e3', 'not_number'], ['12abc', 'not_number'], ['1.2.3,4', 'not_number'],
    ['1,23,4', 'not_number'], ['1.250,50.1', 'not_number'], ['NaN', 'not_number'], ['Infinity', 'not_number'], ['--5', 'not_number'],
    ['1,250', 'ambiguous_format'], ['1.250', 'ambiguous_format'], ['999,999', 'ambiguous_format']
  ];
  for (const [raw, kind] of cases) {
    const p = parsePrice(raw);
    assert.equal(p.ok, false, `${raw} must be rejected`);
    assert.equal(p.kind, kind, `${raw}: expected ${kind}, got ${p.kind}`);
    assert.ok(p.msg.length > 0);
  }
});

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
  const w = parseCSV('a,b\n1,2,3\n');
  assert.equal(w.warnings[0].code, 'col_count');
  const e = parseCSV('');
  assert.equal(e.rows.length, 0);
});

test('guessColumns: Ukrainian and English headers', () => {
  assert.deepEqual(guessColumns(['Артикул', 'Назва', 'Ціна, грн', 'Залишок']), { sku: 0, price: 2, name: 1 });
  assert.deepEqual(guessColumns(['name', 'price', 'sku']), { sku: 2, price: 1, name: 0 });
  assert.equal(guessColumns(['foo', 'bar']).sku, -1);
});

test('compare: demo data gives every expected status', () => {
  const r = run(DEMO_OLD, DEMO_NEW);
  assert.equal(bySku(r, 'SP-100').status, 'same');
  const up = bySku(r, 'SP-101');
  assert.equal(up.status, 'up'); assert.equal(up.diff, 80); assert.equal(up.pct, 5.41);
  const down = bySku(r, 'RL-200');
  assert.equal(down.status, 'down'); assert.equal(down.diff, -50); assert.equal(down.pct, -5.56);
  const sharp = bySku(r, 'RL-201');
  assert.equal(sharp.status, 'up'); assert.equal(sharp.pct, 900); assert.match(sharp.note, /Різка зміна/);
  assert.equal(bySku(r, 'LN-300').newPrice, 330);
  assert.equal(bySku(r, 'LN-301').status, 'invalid');
  assert.match(bySku(r, 'HK-400').note, /Нульова/);
  assert.match(bySku(r, 'HK-401').note, /Від’ємна/);
  assert.match(bySku(r, 'BX-500').note, /відсутня/);
  assert.match(bySku(r, 'BX-501').note, /Неоднозначне число/);
  assert.equal(bySku(r, 'WB-600').status, 'duplicate');
  assert.equal(bySku(r, 'WB-600').diff, null, 'duplicates are never auto-compared');
  const amb = bySku(r, 'ab-800 ↔ AB-800');
  assert.equal(amb.status, 'ambiguous'); assert.equal(amb.diff, null);
  assert.equal(bySku(r, 'NT-900').status, 'missing');
  assert.equal(bySku(r, 'FL-950').status, 'new');
  assert.equal(bySku(r, '+380-000').status, 'new');
  assert.equal(r.summary.emptySku, 1);
  assert.deepEqual(
    { same: r.summary.same, up: r.summary.up, down: r.summary.down, new: r.summary.new, missing: r.summary.missing, duplicate: r.summary.duplicate, ambiguous: r.summary.ambiguous, invalid: r.summary.invalid, alerts: r.summary.alerts },
    { same: 1, up: 4, down: 1, new: 2, missing: 1, duplicate: 1, ambiguous: 1, invalid: 5, alerts: 1 });
});

test('compare: does not mutate the source tables', () => {
  const A = parseCSV(DEMO_OLD), B = parseCSV(DEMO_NEW);
  const a0 = JSON.stringify(A), b0 = JSON.stringify(B);
  const r = compare(A, B, { old: guessColumns(A.headers), new: guessColumns(B.headers) });
  toReportCSV(r);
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
});

test('compare: duplicates in new file, SKU whitespace, loose look-alikes', () => {
  const r = run('sku;price\nA1;10\n B2 ;20\nCC-01;5\n', 'sku;price\nA1;11\nA1;12\nB2;20\nСС01;5\n');
  assert.equal(bySku(r, 'A1').status, 'duplicate');
  assert.match(bySku(r, 'A1').note, /у новому 2 рази/);
  assert.equal(bySku(r, 'B2').status, 'same', 'surrounding spaces are trimmed');
  const amb = r.rows.find((x) => x.status === 'ambiguous');
  assert.ok(amb, 'Cyrillic СС01 vs Latin CC-01 is flagged, not auto-matched');
  assert.equal(looseKey('СС01'), looseKey('CC-01'));
  assert.equal(looseKey('00123'), looseKey('123'));
});

test('compare: missing columns and suspicious price column', () => {
  const A = parseCSV('sku;price\nA;1\n'), B = parseCSV('sku;price\nA;1\n');
  assert.throws(() => compare(A, B, { old: { sku: -1, price: 1, name: -1 }, new: { sku: 0, price: 1, name: -1 } }), /SKU/);
  assert.throws(() => compare(A, B, { old: { sku: 0, price: -1, name: -1 }, new: { sku: 0, price: 1, name: -1 } }), /ціни/);
  const r = run('sku;name;price\nA;x;1\nB;y;2\nC;z;3\nD;w;4\n', 'sku;name;price\nA;x;1\nB;y;2\nC;z;3\nD;w;4\n');
  assert.equal(r.issues.length, 0);
  const A2 = parseCSV('sku;name;price\nA;x;1\nB;y;2\nC;z;3\nD;w;4\n');
  const r2 = compare(A2, A2, { old: { sku: 0, price: 1, name: -1 }, new: { sku: 0, price: 2, name: -1 } });
  assert.ok(r2.issues.some((i) => i.code === 'price_col_suspect' && i.side === 'old'));
});

test('safeText: CSV injection prefixes', () => {
  for (const v of ['=1+1', '+380', '-48', '@SUM(A1)', '\tX', '\rX', ' =cmd']) assert.equal(safeText(v)[0], "'", JSON.stringify(v));
  for (const v of ['SP-100', 'Назва', '12', '', 'a=b']) assert.equal(safeText(v), v);
});

test('toReportCSV: BOM, ; delimiter, quoting, injection-safe, re-parsable', () => {
  const r = run(DEMO_OLD, DEMO_NEW);
  const csv = toReportCSV(r);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  const back = parseCSV(csv);
  assert.equal(back.delimiter, ';');
  assert.equal(back.rows.length, r.rows.length);
  assert.equal(back.warnings.length, 0);
  for (const row of back.rows) for (const cell of row.cells) {
    assert.ok(!/^[=+\-@\t\r]/.test(cell) || /^-?[0-9]+,[0-9]{2}$/.test(cell), 'unsafe cell: ' + JSON.stringify(cell));
  }
  assert.ok(csv.includes("'=HYPERLINK"));
  assert.ok(csv.includes("'+380-000"));
  assert.ok(csv.includes("'@SUM(1+1)"));
  assert.ok(csv.includes('"Шнур Demo 0,12 мм; 150 м"'));
  const onlyUp = parseCSV(toReportCSV(r, { statuses: ['up'] }));
  assert.equal(onlyUp.rows.length, 4);
  const dot = toReportCSV(r, { delimiter: ',', decimalComma: false, bom: false });
  assert.notEqual(dot.charCodeAt(0), 0xfeff);
  assert.ok(dot.includes('1480.00,1560.00,80.00,5.41'));
});

test('demo-data.js matches demo CSV files', () => {
  assert.equal(DEMO_OLD, demo('old.csv'));
  assert.equal(DEMO_NEW, demo('new.csv'));
});

test('performance: 50 000 rows per file under 3 s', () => {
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
  console.log(`# perf: 2 x ${N} rows compared + report in ${ms.toFixed(0)} ms`);
});

test('privacy: UI never posts data to other windows; manifest is strict JSON', () => {
  const app = readFileSync(join(here, '..', 'app.js'), 'utf8');
  assert.ok(!/postMessage|window\.opener|\.opener\b/.test(app), 'app.js must not use postMessage or opener');
  const m = JSON.parse(readFileSync(join(here, '..', 'manifest.json'), 'utf8'));
  assert.equal(m.schema, 'yuvi.mp/v0');
  assert.equal(m.network, 'none');
  assert.equal(m.payment, 'none');
  assert.equal(m.pricing.confirmed, false);
});
