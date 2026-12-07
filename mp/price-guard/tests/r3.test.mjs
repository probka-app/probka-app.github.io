// R3 (YUVI-MP-001-R3): audit scenarios, parametrized regressions and invariants.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCSV, guessColumns, compare, toReportCSV, utf8Bytes, LIMITS, analyseDelimiter } from '../engine.js';

const UAH = { currencyConfirmed: true };
const cols = (A, B) => ({ old: guessColumns(A.headers), new: guessColumns(B.headers) });
const run = (a, b, opts) => { const A = parseCSV(a), B = parseCSV(b); return compare(A, B, cols(A, B), { ...UAH, ...(opts || {}) }); };
const st = (r) => Object.fromEntries(r.rows.map((x) => [x.sku, x.status]));

// ---------- the four audit scenarios, exactly as recorded in YUVI-MP-001-R3 ----------

test('audit 1: SKU "constructor" does not disappear', () => {
  const r = run('SKU;price\nconstructor;100\nA;10', 'SKU;price\nconstructor;200\nA;10');
  assert.deepEqual(st(r), { constructor: 'up', A: 'same' });
  assert.equal(r.complete, true);
});

test('audit 2: empty-SKU row in new file → A is "uncertain", not "missing"', () => {
  const r = run('SKU;price\nA;100\nB;200', 'SKU;price\n;100\nB;200');
  assert.deepEqual(st(r), { A: 'uncertain', B: 'same' });
  assert.equal(r.complete, false);
  assert.equal(r.summary.missing, 0);
});

test('audit 3: 100 USD vs 100 UAH in a currency column is never "same"', () => {
  const r = run('SKU;price;currency\nA;100;USD', 'SKU;price;currency\nA;100;UAH');
  assert.equal(st(r).A, 'invalid');
  assert.match(r.rows[0].note, /Валюта «USD»/);
});

test('audit 4: damaged header blocks the file', () => {
  const A = parseCSV('"SKU"x;price\nA;100');
  assert.match(A.fatal, /Пошкоджений заголовок/);
  assert.throws(() => run('"SKU"x;price\nA;100', 'SKU;price\nA;200'), /Пошкоджений заголовок/);
});

// ---------- prototype-like keys anywhere (I2) ----------

const PROTO_KEYS = ['constructor', '__proto__', 'toString', 'valueOf', 'hasOwnProperty', 'isPrototypeOf',
  'propertyIsEnumerable', 'toLocaleString', '__defineGetter__', '__lookupSetter__', 'prototype', 'length', '0'];

for (const k of PROTO_KEYS) {
  test(`proto key "${k}": same/up, new, missing, duplicate, skipped, ambiguous`, () => {
    assert.equal(st(run(`SKU;price\n${k};10\n`, `SKU;price\n${k};10\n`))[k], 'same');
    assert.equal(st(run(`SKU;price\n${k};10\n`, `SKU;price\n${k};12\n`))[k], 'up');
    assert.equal(st(run('SKU;price\nZ;1\n', `SKU;price\nZ;1\n${k};5\n`))[k], 'new');
    assert.equal(st(run(`SKU;price\nZ;1\n${k};5\n`, 'SKU;price\nZ;1\n'))[k], 'missing');
    assert.equal(st(run(`SKU;price\n${k};1\n${k};2\n`, `SKU;price\n${k};1\n`))[k], 'duplicate');
    assert.equal(st(run(`SKU;price\n${k};1\n`, `SKU;price\n${k};1;junk\n`))[k], 'invalid');
    const up = k.toUpperCase();
    if (up !== k) {
      const r = run(`SKU;price\n${k};1\n`, `SKU;price\n${up};1\n`);
      assert.equal(r.rows.length, 1);
      assert.equal(r.rows[0].status, 'ambiguous');
    }
  });
}

// ---------- facts vs. assumptions (I3) ----------

const GAP_CASES = [
  ['empty SKU in new', 'SKU;price\nA;1\nB;2\n', 'SKU;price\nB;2\n;9\n', { A: 'uncertain', B: 'same' }],
  ['bad row without SKU in new', 'SKU;price\nA;1\nB;2\n', 'SKU;price\nB;2\n;9;x\n', { A: 'uncertain', B: 'same' }],
  ['bad quote row in old', 'SKU;price\n"Q"z;1\nB;2\n', 'SKU;price\nB;2\nQ;1\n', { 'Qz': 'invalid', B: 'same', Q: 'uncertain' }],
  ['empty SKU in old', 'SKU;price\n;1\nB;2\n', 'SKU;price\nB;2\nC;3\n', { B: 'same', C: 'uncertain' }],
  ['gaps both sides', 'SKU;price\n;1\nA;1\n', 'SKU;price\n;1\nB;1\n', { A: 'uncertain', B: 'uncertain' }],
  ['no gaps', 'SKU;price\nA;1\n', 'SKU;price\nB;1\n', { A: 'missing', B: 'new' }]
];
for (const [name, a, b, want] of GAP_CASES) {
  test(`gaps: ${name}`, () => {
    const r = run(a, b);
    assert.deepEqual(st(r), want);
  });
}

// ---------- structure: headers, delimiter, limits ----------

test('headers: duplicates (case-insensitive) and one column are fatal', () => {
  assert.match(parseCSV('SKU;Ціна;ціна\nA;1;2\n').fatal, /Дублікати назв колонок: «ціна»/);
  assert.match(parseCSV('SKU;SKU\nA;B\n').fatal, /Дублікати/);
  assert.equal(parseCSV('SKU;;\nA;1;2\n').fatal, null, 'empty header names become unique "Колонка N"');
});

test('delimiter: ambiguous is fatal, consistent majority is fine', () => {
  assert.deepEqual(analyseDelimiter('a;b,c\n1;2,3\n').ambiguous, [';', ',']);
  assert.match(parseCSV('a;b,c\n1;2,3\n').fatal, /Неоднозначний роздільник/);
  assert.equal(parseCSV('SKU;Назва, опис;Ціна\nA;x, y;1\n').fatal, null);
  assert.equal(parseCSV('SKU;Назва, опис;Ціна\nA;x, y;1\n').delimiter, ';');
  assert.equal(parseCSV('a;b,c\n1;2,3\n', { delimiter: ';' }).fatal, null, 'explicit delimiter is not second-guessed');
});

test('more than half of the rows damaged → fatal', () => {
  assert.match(parseCSV('a;b\n1;2;3\n1;2;3\n1;2;3\n1;2\n').fatal, /структура не відповідає/);
  assert.equal(parseCSV('a;b\n1;2;3\n1;2\n1;2\n1;2\n').fatal, null);
});

test('limits at the boundaries: rows, columns, bytes', () => {
  const rows = (n) => 'SKU;price\n' + Array.from({ length: n }, (_, i) => `S${i};1`).join('\n') + '\n';
  assert.equal(parseCSV(rows(LIMITS.maxRows)).rows.length, LIMITS.maxRows);
  assert.throws(() => parseCSV(rows(LIMITS.maxRows + 1)), /Забагато рядків/);
  assert.equal(parseCSV(rows(LIMITS.maxRows) + '\n\n\n').rows.length, LIMITS.maxRows, 'blank lines do not count');
  const head = (n) => Array.from({ length: n }, (_, i) => 'c' + i).join(';') + '\n' + Array.from({ length: n }, () => '1').join(';') + '\n';
  assert.equal(parseCSV(head(LIMITS.maxCols)).headers.length, LIMITS.maxCols);
  assert.throws(() => parseCSV(head(LIMITS.maxCols + 1)), /Забагато колонок/);
  const base = 'SKU;price\nA;1\n';
  const pad = (bytes) => base + 'x'.repeat(bytes - utf8Bytes(base));
  assert.equal(utf8Bytes(pad(LIMITS.maxBytes)), LIMITS.maxBytes);
  assert.doesNotThrow(() => parseCSV(pad(LIMITS.maxBytes)));
  assert.throws(() => parseCSV(pad(LIMITS.maxBytes + 1)), /Завеликий файл/);
  assert.equal(utf8Bytes('Ціна'), 8, 'Cyrillic counts 2 bytes, as in the file');
  assert.throws(() => parseCSV('SKU;price\n' + 'Ц'.repeat(LIMITS.maxBytes / 2)), /Завеликий файл/);
});

// ---------- currency (I4) ----------

test('currency: confirmation required, columns and headers checked, no conversion', () => {
  const A = parseCSV('SKU;price\nA;1\n'), B = parseCSV('SKU;price\nA;1\n');
  assert.throws(() => compare(A, B, cols(A, B)), /Підтвердіть, що ціни в обох прайсах — у гривнях/);
  assert.throws(() => compare(A, B, cols(A, B), { currencyConfirmed: 'yes' }), /Підтвердіть/);
  // a currency column that is present but not selected
  const C = parseCSV('SKU;price;Валюта\nA;1;UAH\n');
  const m = cols(C, B); m.old.currency = -1;
  assert.throws(() => compare(C, B, m, UAH), /схожа на валюту/);
  // price header in another currency
  assert.throws(() => run('SKU;Price, USD\nA;1\n', 'SKU;price\nA;1\n'), /вказує на іншу валюту/);
  assert.throws(() => run('SKU;Ціна $\nA;1\n', 'SKU;price\nA;1\n'), /іншу валюту/);
  // cell values
  const vals = [['UAH', 'same'], ['uah', 'same'], ['грн', 'same'], ['грн.', 'same'], ['₴', 'same'], ['гривня', 'same'],
    ['USD', 'invalid'], ['EUR', 'invalid'], ['', 'invalid'], ['UAH/USD', 'invalid'], ['дол', 'invalid']];
  for (const [cur, want] of vals) {
    const r = run(`SKU;price;currency\nA;100;${cur}\n`, 'SKU;price;currency\nA;100;UAH\n');
    assert.equal(st(r).A, want, `currency "${cur}"`);
  }
});

// ---------- coverage invariant (I1), randomized ----------

// Exact 32-bit LCG. Math.imul keeps every low bit; the earlier float multiplication
// (seed * 1103515245 exceeds 2^53) lost them and cycled: only 192 unique pairs out of 3000
// (EVIDENCE-CHECK-001). Output is in [0, 1).
function prng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 0x100000000; }; }
// Kept only to prove that the diversity gate below rejects it.
function legacyFloatPrng(seed) { return () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }; }
const POOL = ['A', 'a', 'A-1', 'a1', 'А1', 'B', '00B', 'B', 'constructor', '__proto__', 'toString', 'C 1', 'c1', 'D', 'E', ''];
const PRICES = ['10', '10,00', '12.5', '0', '-3', 'x', '', '1,250', '1 000', '₴ 5', '7 грн', '99,99'];
function genTable(rnd, withCur) {
  const lines = [withCur ? 'SKU;price;currency' : 'SKU;price'];
  const n = 1 + Math.floor(rnd() * 25);
  for (let i = 0; i < n; i++) {
    const sku = POOL[Math.floor(rnd() * POOL.length)];
    const price = PRICES[Math.floor(rnd() * PRICES.length)];
    const roll = rnd();
    let line = `${sku};${price}` + (withCur ? (rnd() < 0.9 ? ';UAH' : ';USD') : '');
    if (roll < 0.05) line += ';extra';
    else if (roll < 0.08) line = `"${sku}"q;${price}` + (withCur ? ';UAH' : '');
    lines.push(line);
  }
  return lines.join('\n') + '\n';
}

const PAIRS = 3000, SEED = 20261207;
function genPairs(makeRnd, seed, n) {
  const rnd = makeRnd(seed), out = [];
  for (let it = 0; it < n; it++) { const a = genTable(rnd, rnd() < 0.3), b = genTable(rnd, rnd() < 0.3); out.push([a, b]); }
  return out;
}
const uniquePairs = (pairs) => new Set(pairs.map((p) => JSON.stringify(p))).size;

test('test generator: range, no early cycle, uniform buckets', () => {
  const rnd = prng(SEED), N = 200000, states = new Set(), buckets = new Array(10).fill(0);
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const x = rnd();
    assert.ok(Number.isFinite(x) && x >= 0 && x < 1, `value ${x} at step ${i} outside [0, 1)`);
    states.add(x); sum += x; buckets[Math.floor(x * 10)]++;
  }
  assert.equal(states.size, N, 'generator state repeated within 200 000 steps');
  assert.ok(Math.abs(sum / N - 0.5) < 0.01, `mean ${sum / N}`);
  for (const b of buckets) assert.ok(Math.abs(b - N / 10) < N / 100, `bucket ${b} of ${N}`);
});

test('test generator: diversity gate rejects the legacy float generator', () => {
  const legacy = uniquePairs(genPairs(legacyFloatPrng, SEED, PAIRS));
  assert.ok(legacy < PAIRS * 0.99, `legacy generator gave ${legacy} unique pairs; the gate must reject it`);
  console.log(`# diversity gate: legacy float generator ${legacy}/${PAIRS} unique pairs (rejected)`);
});

test(`invariant I1/I3 on ${PAIRS} random table pairs`, () => {
  const pairs = genPairs(prng, SEED, PAIRS);
  const unique = uniquePairs(pairs);
  assert.ok(unique >= PAIRS * 0.99, `only ${unique}/${PAIRS} unique input pairs: generator lacks diversity`);
  let compared = 0, blocked = 0;
  const signatures = new Set();
  for (let it = 0; it < PAIRS; it++) {
    const [a, b] = pairs[it];
    const A = parseCSV(a), B = parseCSV(b);
    if (A.fatal || B.fatal) { assert.throws(() => compare(A, B, cols(A, B), UAH)); blocked++; continue; }
    const r = compare(A, B, cols(A, B), UAH); // throws on any coverage violation
    compared++;
    for (const [side, T, key] of [['old', A, 'oldLines'], ['new', B, 'newLines']]) {
      const seen = new Map();
      r.rows.forEach((x) => x[key].forEach((l) => seen.set(l, (seen.get(l) || 0) + 1)));
      r.issues.filter((i) => i.side === side && i.skipped && !i.inRow).forEach((i) => seen.set(i.line, (seen.get(i.line) || 0) + 1));
      for (const row of T.rows) assert.equal(seen.get(row.line), 1, `${side} line ${row.line} covered once (iteration ${it})`);
      assert.equal(seen.size, T.rows.length);
    }
    const gapOld = r.issues.some((i) => i.side === 'old' && i.skipped);
    const gapNew = r.issues.some((i) => i.side === 'new' && i.skipped);
    if (gapOld) assert.equal(r.summary.new, 0, 'no "new" while old has unreadable rows');
    if (gapNew) assert.equal(r.summary.missing, 0, 'no "missing" while new has unreadable rows');
    const sum = ['same', 'up', 'down', 'new', 'missing', 'uncertain', 'duplicate', 'ambiguous', 'invalid'].reduce((s, k) => s + r.summary[k], 0);
    assert.equal(sum, r.rows.length);
    for (const x of r.rows) {
      if (x.status === 'same' || x.status === 'up' || x.status === 'down') {
        assert.ok(x.oldPrice > 0 && x.newPrice > 0 && x.oldLines.length === 1 && x.newLines.length === 1, 'price verdicts only from one clean row on each side');
      }
    }
    const back = parseCSV(toReportCSV(r));
    assert.equal(back.rows.length, 1 + r.rows.length + r.issues.length);
    signatures.add(`${A.rows.length}|${B.rows.length}|${r.complete}|${Object.values(r.summary).join(',')}`);
  }
  assert.ok(compared > 1000, `compared ${compared}, blocked ${blocked}`);
  assert.ok(blocked > 0, 'no damaged file reached the fatal path: generator lacks diversity');
  assert.ok(signatures.size >= compared * 0.9, `only ${signatures.size} distinct results for ${compared} comparisons`);
  console.log(`# invariants: ${unique}/${PAIRS} unique input pairs, ${compared} compared, ${blocked} blocked as fatal, ${signatures.size} distinct results`);
});
