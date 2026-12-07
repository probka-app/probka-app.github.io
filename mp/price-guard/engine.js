/*
 * Price Guard engine (YUVI-MP-001), contract yuvi.mp/v0.1.
 * Pure logic, no DOM, no network, no dependencies. Compares two CSV price lists (UAH only) by SKU.
 * Never mutates its inputs. Fail-closed: anything it cannot read with certainty is excluded from
 * the comparison and reported, never silently guessed.
 *
 * Invariants (checked at runtime by compare(), and by property tests):
 *  I1 coverage: every data row of both files appears in exactly one result row (oldLines/newLines)
 *     or in the exclusion list (issues with skipped=true). Otherwise compare() throws.
 *  I2 keys: SKUs are handled only through Map/Set, so names like constructor, __proto__, toString
 *     are ordinary values.
 *  I3 facts vs. assumptions: "new" / "missing" are verdicts about absence. They are issued only
 *     when the other file was read completely; otherwise the row gets status "uncertain".
 *  I4 currency: comparison requires the caller to confirm that both sources are in UAH; a currency
 *     column, a price-header currency or a currency marker inside a cell that is not UAH blocks
 *     the row (or the file), never converted.
 */

var VERSION = '0.3.0';
// MVP limits (contract yuvi.mp/v0.1): 200k rows peaked ~0.7 GB heap in Node, too risky on iPhone.
var LIMITS = { maxBytes: 5000000, maxRows: 50000, maxCols: 200, maxPrice: 1e9 };

// ---------- CSV parsing (RFC 4180 + common real-world variants) ----------

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function utf8Bytes(text) {
  var n = 0;
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; }
    else n += 3;
  }
  return n;
}

var DELIMS = [';', ',', '\t', '|'];
var DELIM_UA = { ';': '«;»', ',': '«,»', '\t': 'TAB', '|': '«|»' };

/**
 * detectDelimiter(text) -> {delimiter, ambiguous}
 * A candidate is "consistent" when it occurs the same non-zero number of times (outside quotes) on
 * every one of the first 20 non-empty lines. Two consistent candidates with the same count are
 * ambiguous: the caller must not guess.
 */
function analyseDelimiter(text) {
  var sample = text.slice(0, 64 * 1024);
  var lines = [];
  var cur = '', inQ = false;
  for (var i = 0; i < sample.length && lines.length < 20; i++) {
    var ch = sample[i];
    if (ch === '"') inQ = !inQ;
    if (!inQ && (ch === '\n' || ch === '\r')) {
      if (cur.trim() !== '') lines.push(cur);
      cur = '';
      if (ch === '\r' && sample[i + 1] === '\n') i++;
      continue;
    }
    cur += ch;
  }
  if (cur.trim() !== '' && lines.length < 20) lines.push(cur);
  var scored = DELIMS.map(function (d) {
    var counts = lines.map(function (l) { return countOutsideQuotes(l, d); });
    var first = counts.length ? counts[0] : 0;
    var same = counts.filter(function (c) { return c === first; }).length;
    return { d: d, first: first, consistent: first > 0 && same === counts.length, score: first > 0 ? same * 1000 + first : -1 };
  }).sort(function (a, b) { return b.score - a.score; });
  var best = scored[0].score >= 0 ? scored[0] : { d: ',', first: 0, consistent: false };
  var rivals = scored.filter(function (s) { return s.consistent && s.d !== best.d && s.first === best.first; });
  return { delimiter: best.d, ambiguous: best.consistent && rivals.length > 0 ? [best.d].concat(rivals.map(function (s) { return s.d; })) : null };
}

function detectDelimiter(text) { return analyseDelimiter(text).delimiter; }

function countOutsideQuotes(line, d) {
  var n = 0, inQ = false;
  for (var i = 0; i < line.length; i++) {
    if (line[i] === '"') inQ = !inQ;
    else if (!inQ && line[i] === d) n++;
  }
  return n;
}

/**
 * parseCSV(text, {delimiter}) -> {headers, rows, delimiter, warnings, fatal}
 * rows: [{line, cells[], bad?: 'quote'|'col_count'}]; line = 1-based physical line where the record starts.
 * fatal: null or a message; when set, the file must not be compared at all.
 * Fatal: empty file, header only, one column, ambiguous delimiter, damaged or duplicate headers,
 * unclosed quote, more than half of the rows damaged, limits exceeded.
 * Rows with a wrong number of cells or text after a closing quote are kept but marked `bad`;
 * compare() excludes them and reports each one.
 */
function parseCSV(text, opts) {
  opts = opts || {};
  if (typeof text !== 'string') throw new Error('CSV має бути текстом');
  var bytes = utf8Bytes(text);
  if (bytes > LIMITS.maxBytes) throw new Error('Завеликий файл: ' + (bytes / 1e6).toFixed(1) + ' МБ (ліміт ' + LIMITS.maxBytes / 1e6 + ' МБ)');
  text = stripBom(text);
  var fatal = null;
  var d = opts.delimiter;
  if (!d) {
    var an = analyseDelimiter(text);
    d = an.delimiter;
    if (an.ambiguous) fatal = 'Неоднозначний роздільник: ' + an.ambiguous.map(function (x) { return DELIM_UA[x]; }).join(' чи ') + ' однаково можливі. Збережіть файл з роздільником «;».';
  }
  var records = [];
  var warnings = [];
  var field = '', rec = [], inQ = false, line = 1, recLine = 1, quoted = false, afterQuote = false, recBadQuote = false;
  function endField() { rec.push(field); field = ''; quoted = false; afterQuote = false; }
  function endRecord() {
    if (rec.some(function (c) { return c.trim() !== ''; })) {
      records.push({ line: recLine, cells: rec, badQuote: recBadQuote });
      if (records.length > LIMITS.maxRows + 1) throw new Error('Забагато рядків: понад ' + LIMITS.maxRows + ' (ліміт)');
    }
    rec = []; recBadQuote = false;
  }
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { inQ = false; afterQuote = true; }
      } else {
        if (ch === '\n') line++;
        else if (ch === '\r' && text[i + 1] !== '\n') line++;
        field += ch;
      }
      continue;
    }
    if (ch === d) { endField(); continue; }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      endField();
      endRecord();
      line++; recLine = line;
      continue;
    }
    if (ch === '"' && field === '' && !quoted) { inQ = true; quoted = true; continue; }
    if (afterQuote) recBadQuote = true; // text after a closing quote: "a"b (a lone " inside a field, e.g. 27", stays literal)
    field += ch;
  }
  if (inQ) {
    fatal = fatal || 'Незакрита лапка в рядку ' + recLine + ': решта файлу зсунулась, тому порівняння заблоковано. Виправте лапки й завантажте файл знову.';
    warnings.push({ code: 'unclosed_quote', line: recLine, msg: 'Незакрита лапка в рядку ' + recLine });
  }
  if (field !== '' || rec.length || quoted) { endField(); endRecord(); }
  if (!records.length) {
    return { headers: [], rows: [], delimiter: d, warnings: warnings, fatal: fatal || 'Файл порожній' };
  }
  var head = records[0];
  if (head.badQuote) fatal = fatal || 'Пошкоджений заголовок (рядок ' + head.line + '): текст після закривальної лапки. Виправте назви колонок.';
  if (head.cells.length > LIMITS.maxCols) throw new Error('Забагато колонок: ' + head.cells.length + ' (ліміт ' + LIMITS.maxCols + ')');
  var headers = head.cells.map(function (h, idx) {
    h = h.trim();
    return h === '' ? 'Колонка ' + (idx + 1) : h;
  });
  var seenHead = new Map();
  var dupHead = [];
  headers.forEach(function (h) {
    var k = h.toLowerCase();
    if (seenHead.has(k) && dupHead.indexOf(h) === -1) dupHead.push(h);
    seenHead.set(k, true);
  });
  if (dupHead.length) fatal = fatal || 'Дублікати назв колонок: «' + dupHead.join('», «') + '». Перейменуйте колонки, щоб вибір був однозначним.';
  if (headers.length < 2) fatal = fatal || 'Знайдено лише одну колонку. Перевірте роздільник (; , або TAB).';
  var badN = 0;
  var rows = records.slice(1).map(function (r) {
    var cells = r.cells;
    // tolerate trailing empty cells (e.g. "a;b;" exports), nothing else
    while (cells.length > headers.length && cells[cells.length - 1].trim() === '') cells = cells.slice(0, -1);
    if (cells.length > LIMITS.maxCols) cells = cells.slice(0, LIMITS.maxCols + 1);
    var row = { line: r.line, cells: cells };
    if (r.badQuote) {
      row.bad = 'quote';
      badN++;
      warnings.push({ code: 'bad_quote', line: r.line, msg: 'Рядок ' + r.line + ': текст після закривальної лапки — рядок не порівнюється' });
    } else if (cells.length !== headers.length) {
      row.bad = 'col_count';
      badN++;
      warnings.push({ code: 'col_count', line: r.line, msg: 'Рядок ' + r.line + ': ' + cells.length + ' колонок замість ' + headers.length + ' — рядок не порівнюється' });
    }
    return row;
  });
  if (!rows.length) fatal = fatal || 'У файлі є лише заголовок, рядків з даними немає';
  if (rows.length >= 4 && badN * 2 > rows.length) fatal = fatal || 'Пошкоджено ' + badN + ' з ' + rows.length + ' рядків: структура не відповідає заголовку. Перевірте роздільник і заголовок.';
  return { headers: headers, rows: rows, delimiter: d, warnings: warnings, fatal: fatal };
}

// ---------- Column auto-detection ----------

var HINTS = {
  sku: ['sku', 'артикул', 'арт', 'код товару', 'код', 'article', 'item', 'id товару', 'vendor code', 'part number', 'модель'],
  price: ['ціна', 'цена', 'price', 'вартість', 'роздріб', 'retail', 'cost', 'сума', 'грн'],
  name: ['назва', 'найменування', 'наименование', 'название', 'name', 'товар', 'title', 'опис'],
  currency: ['валюта', 'currency', 'вал.', 'ccy', 'cur', 'curr']
};

function guessColumns(headers) {
  var out = { sku: -1, price: -1, name: -1, currency: -1 };
  var used = new Set();
  ['currency', 'sku', 'price', 'name'].forEach(function (kind) {
    var best = -1, bestScore = 0;
    headers.forEach(function (h, idx) {
      if (used.has(idx)) return;
      var low = h.toLowerCase().trim();
      HINTS[kind].forEach(function (hint, rank) {
        var score = 0;
        if (low === hint) score = 100 - rank;
        else if (kind !== 'currency' && low.indexOf(hint) !== -1) score = 50 - rank;
        if (score > bestScore) { bestScore = score; best = idx; }
      });
    });
    out[kind] = best;
    if (best >= 0) used.add(best);
  });
  return out;
}

// ---------- Price parsing (strict grammar) ----------

/*
 * Accepted (after trimming; UAH only):
 *   [₴|UAH] [+|-] NUMBER [₴|грн|грн.|UAH]     at most one currency marker, only at an edge
 *   or a negative written as (NUMBER)
 * NUMBER is exactly one of:
 *   digits [ (. or ,) digits ]                           1250   1250,5   1250.50
 *   1-3 digits ( SEP 3 digits )+ [ (. or ,) digits ]     SEP = one kind of space or apostrophe, consistent
 *   1-3 digits ( . 3 digits )+ [ , digits ]              1.250.000,50
 *   1-3 digits ( , 3 digits )+ [ . digits ]              1,250,000.50
 * Refused with a reason: empty, zero, negative, other currency, more than 2 significant decimals,
 * above LIMITS.maxPrice, and "1,250" / "1.250" (thousands or decimals? we do not guess).
 */
var OTHER_CURRENCY = /(\$|€|£|¥|usd|eur|gbp|pln|chf|cny|руб|rub|₽|zł|дол|євро|евро)/i;
var UAH_CODE = /^(uah|грн\.?|₴|гривн[яіьи]*|hryvni?a)$/i;

function parsePrice(raw) {
  if (raw === null || raw === undefined) return bad('empty', 'Ціна відсутня');
  var orig = String(raw);
  var shown = orig.trim();
  var s = orig.replace(/[−‒–—]/g, '-')
    .replace(/[    ]/g, ' ')
    .trim();
  if (s === '') return bad('empty', 'Ціна відсутня');
  if (OTHER_CURRENCY.test(s)) return bad('currency', 'Інша валюта або позначка: «' + shown + '». Порівнюються лише гривні');
  var markers = 0;
  var pre = s.match(/^(₴|uah)\s*/i);
  if (pre) { markers++; s = s.slice(pre[0].length); }
  var suf = s.match(/\s*(₴|грн\.?|uah)$/i);
  if (suf) { markers++; s = s.slice(0, s.length - suf[0].length); }
  if (markers > 1) return bad('not_number', 'Дві позначки валюти: «' + shown + '»');
  var neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  else if (s[0] === '-') { neg = true; s = s.slice(1); }
  else if (s[0] === '+') { s = s.slice(1); }
  s = s.replace(/^ /, ''); // allow "- 48"
  var n = parseNumberBody(s);
  if (n.kind !== 'ok') return bad(n.kind, n.kind === 'ambiguous_format' ? ambiguousMsg(shown, n) : 'Не число: «' + shown + '»');
  var value = n.value;
  if (n.decimals.replace(/0+$/, '').length > 2) return bad('precision', 'Більше двох знаків після коми: «' + shown + '». Копійки неоднозначні');
  if (value > LIMITS.maxPrice) return bad('too_large', 'Завелика ціна: «' + shown + '» (більше 1 000 000 000 грн)');
  if (value === 0) return { ok: false, value: 0, kind: 'zero', msg: 'Нульова ціна' };
  if (neg) return { ok: false, value: -value, kind: 'negative', msg: 'Від’ємна ціна: ' + shown };
  return { ok: true, value: value, kind: 'ok', msg: '' };
}

function ambiguousMsg(shown, n) {
  if (!n.a) return 'Неоднозначне число «' + shown + '»: крапка — це тисячі чи копійки? Запишіть з копійками, напр. 1250,00';
  return 'Неоднозначне число «' + shown + '»: ' + n.a + n.b + ' грн чи ' + n.a + ',' + n.b.replace(/0$/, '') + ' грн? Запишіть з копійками, напр. ' + n.a + n.b + ',00';
}

function parseNumberBody(s) {
  var m;
  if (s.length > 40) return { kind: 'not_number' };
  if (/^\d+$/.test(s)) return num(s, '');
  if ((m = s.match(/^(\d*)([.,])(\d+)$/))) {
    var a = m[1], b = m[3];
    if (a === '') return num('0', b);
    if (b.length === 3 && a.length <= 3 && a !== '0') return { kind: 'ambiguous_format', a: a, b: b };
    return num(a, b);
  }
  if ((m = s.match(/^(\d{1,3}(?:([ '’])\d{3})(?:\2\d{3})*)(?:[.,](\d+))?$/))) {
    return num(m[1].replace(/[ '’]/g, ''), m[3] || '');
  }
  if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+)(?:,(\d+))?$/))) {
    return num(m[1].replace(/\./g, ''), m[2] || '');
  }
  if ((m = s.match(/^(\d{1,3}(?:,\d{3})+)(?:\.(\d+))?$/))) {
    return num(m[1].replace(/,/g, ''), m[2] || '');
  }
  return { kind: 'not_number' };
}

function num(intDigits, decDigits) {
  if (intDigits.replace(/^0+/, '').length > 12) return { kind: 'too_large' };
  var v = Number(intDigits + (decDigits ? '.' + decDigits : ''));
  if (!isFinite(v)) return { kind: 'not_number' };
  return { kind: 'ok', value: v, decimals: decDigits };
}

function bad(kind, msg) { return { ok: false, value: null, kind: kind, msg: msg }; }

// Currency cell from an explicit currency column: only UAH spellings pass; empty is "unknown".
function checkCurrencyCell(raw) {
  var s = String(raw == null ? '' : raw).replace(/[  ]/g, ' ').trim();
  if (s === '') return { ok: false, msg: 'Валюта не вказана в колонці валюти' };
  if (UAH_CODE.test(s)) return { ok: true };
  return { ok: false, msg: 'Валюта «' + s + '» — порівнюються лише гривні, без конвертації' };
}

// ---------- SKU normalisation ----------

function exactKey(sku) {
  return String(sku == null ? '' : sku).replace(/[  ]/g, ' ').trim();
}

// Loose key: case-insensitive, no spaces/dashes/dots/underscores/slashes, leading zeros removed,
// Cyrillic look-alikes mapped to Latin. Used only to FLAG possible matches, never to auto-match.
var LOOKALIKE = new Map([['а', 'a'], ['в', 'b'], ['е', 'e'], ['к', 'k'], ['м', 'm'], ['н', 'h'], ['о', 'o'], ['р', 'p'], ['с', 'c'], ['т', 't'], ['у', 'y'], ['х', 'x'], ['і', 'i']]);
function looseKey(sku) {
  var s = exactKey(sku).toLowerCase().replace(/[\s\-_.\/\\]/g, '');
  s = s.replace(/[авекмнорстухі]/g, function (c) { return LOOKALIKE.get(c); });
  s = s.replace(/^0+(?=.)/, '');
  return s;
}

// ---------- Comparison ----------

var SIDE_UA = { old: 'Старий', new: 'Новий' };

function pushTo(map, key, val) {
  var list = map.get(key);
  if (!list) { list = []; map.set(key, list); }
  list.push(val);
}

/**
 * compare(oldTable, newTable, map, options)
 *  map: {old:{sku,price,name,currency}, new:{...}} column indexes (name, currency optional = -1)
 *  options: {alertPct: number (default 30), currencyConfirmed: true (required)}
 * Returns {rows, summary, issues, complete, coverage}
 * Throws (fail-closed) if a table is fatal, columns are missing/invalid, the currency is not
 * confirmed or contradicts a header, or the coverage invariant I1 fails.
 */
function compare(oldTable, newTable, map, options) {
  options = options || {};
  var alertPct = options.alertPct == null ? 30 : Number(options.alertPct);
  if (!(alertPct > 0)) throw new Error('Поріг різкої зміни має бути більшим за 0');
  if (!oldTable || !newTable) throw new Error('Потрібні обидва прайси');
  if (oldTable.fatal) throw new Error('Старий прайс: ' + oldTable.fatal);
  if (newTable.fatal) throw new Error('Новий прайс: ' + newTable.fatal);
  if (options.currencyConfirmed !== true) throw new Error('Підтвердіть, що ціни в обох прайсах — у гривнях (UAH). Інші валюти не порівнюються і не конвертуються.');
  if (!map || !map.old || !map.new) throw new Error('Не вибрано колонки');
  var tables = { old: oldTable, new: newTable };
  ['old', 'new'].forEach(function (side) {
    var t = tables[side], m = map[side];
    ['sku', 'price'].forEach(function (k) {
      var v = m[k];
      if (!(Number.isInteger(v) && v >= 0 && v < t.headers.length)) throw new Error('Не вибрано колонку ' + (k === 'sku' ? 'SKU' : 'ціни') + ' у файлі «' + SIDE_UA[side] + '»');
    });
    ['name', 'currency'].forEach(function (k) {
      var v = m[k] == null ? -1 : m[k];
      if (!(Number.isInteger(v) && v >= -1 && v < t.headers.length)) throw new Error('Неправильна колонка «' + k + '» у файлі «' + SIDE_UA[side] + '»');
    });
    var picked = [m.sku, m.price].concat(m.currency >= 0 ? [m.currency] : []);
    if (new Set(picked).size !== picked.length) throw new Error('У файлі «' + SIDE_UA[side] + '» одна колонка вибрана для різних ролей (SKU, ціна, валюта)');
    if (OTHER_CURRENCY.test(t.headers[m.price])) throw new Error('У файлі «' + SIDE_UA[side] + '» назва колонки ціни «' + t.headers[m.price] + '» вказує на іншу валюту. Порівнюються лише гривні.');
    if (m.currency < 0) {
      // a currency-looking column that the user did not select is not ignored silently
      var g = guessColumns(t.headers).currency;
      if (g >= 0) throw new Error('У файлі «' + SIDE_UA[side] + '» є колонка «' + t.headers[g] + '», схожа на валюту. Виберіть її як колонку валюти.');
    }
  });

  var issues = [];
  function sideMsg(side) {
    return function (w) { issues.push(copy(w, { side: side, msg: SIDE_UA[side] + ' файл, ' + w.msg.charAt(0).toLowerCase() + w.msg.slice(1) })); };
  }
  oldTable.warnings.forEach(sideMsg('old'));
  newTable.warnings.forEach(sideMsg('new'));
  var A = index(oldTable, map.old, 'old', issues);
  var B = index(newTable, map.new, 'new', issues);
  // I3: is each file fully readable? Any excluded row means absence on that side is not a fact.
  var gaps = { old: A.excludedLines, new: B.excludedLines };

  var rows = [];
  var handled = new Set();

  // 1) SKUs touched by an excluded row on either side: no verdict at all.
  var touched = new Set();
  A.skipped.forEach(function (_, k) { touched.add(k); });
  B.skipped.forEach(function (_, k) { touched.add(k); });
  touched.forEach(function (k) {
    var row = baseRow(k, A.map.get(k) || [], B.map.get(k) || []);
    var parts = [];
    if (A.skipped.has(k)) { parts.push('у старому рядок ' + A.skipped.get(k).join(', ')); row.oldLines = row.oldLines.concat(A.skipped.get(k)); }
    if (B.skipped.has(k)) { parts.push('у новому рядок ' + B.skipped.get(k).join(', ')); row.newLines = row.newLines.concat(B.skipped.get(k)); }
    row.status = 'invalid';
    row.note = 'Рядок пошкоджено (' + parts.join('; ') + ') — товар не порівнюється, висновків немає';
    rows.push(row);
    handled.add(k);
  });

  // 2) Loose groups: one-sided SKUs that look like another SKU are ambiguous, never auto-matched.
  var groups = new Map();
  A.order.concat(B.order).forEach(function (k) { if (!handled.has(k)) pushTo(groups, looseKey(k), k); });
  groups.forEach(function (list) {
    var uniq = Array.from(new Set(list));
    if (uniq.length < 2) return;
    var oldOnly = uniq.filter(function (k) { return A.map.has(k) && !B.map.has(k); });
    var newOnly = uniq.filter(function (k) { return B.map.has(k) && !A.map.has(k); });
    if (!oldOnly.length && !newOnly.length) return; // every variant matched exactly on both sides
    var oldE = [], newE = [];
    oldOnly.forEach(function (k) { oldE = oldE.concat(A.map.get(k)); handled.add(k); });
    newOnly.forEach(function (k) { newE = newE.concat(B.map.get(k)); handled.add(k); });
    var row = baseRow(oldOnly.concat(newOnly).join(' ↔ '), oldE, newE);
    if (oldE.length === 1 && oldE[0].price.ok) row.oldPrice = oldE[0].price.value;
    if (newE.length === 1 && newE[0].price.ok) row.newPrice = newE[0].price.value;
    var others = uniq.filter(function (k) { return oldOnly.indexOf(k) === -1 && newOnly.indexOf(k) === -1; });
    row.status = 'ambiguous';
    row.note = 'Схожі SKU без точного збігу: у старому «' + (oldOnly.join('», «') || '—') + '», у новому «' + (newOnly.join('», «') || '—') + '»' +
      (others.length ? '; схожі також «' + others.join('», «') + '» (є в обох файлах)' : '') +
      ' (різниця в регістрі, пробілах, дефісах, нулях або схожих літерах). Автоматично не зіставлено — перевірте вручну.';
    rows.push(row);
  });

  // 3) Everything else, by exact SKU.
  var keys = [];
  var seen = new Set();
  A.order.concat(B.order).forEach(function (k) { if (!seen.has(k)) { seen.add(k); keys.push(k); } });
  keys.forEach(function (k) {
    if (handled.has(k)) return;
    handled.add(k);
    var a = A.map.get(k) || [], b = B.map.get(k) || [];
    var row = baseRow(k, a, b);
    if (a.length > 1 || b.length > 1) {
      var dupNote = [];
      if (a.length > 1) dupNote.push('у старому ' + a.length + ' рази (рядки ' + row.oldLines.join(', ') + ')');
      if (b.length > 1) dupNote.push('у новому ' + b.length + ' рази (рядки ' + row.newLines.join(', ') + ')');
      row.status = 'duplicate';
      row.note = 'Дублікат SKU: ' + dupNote.join('; ') + '. Порівняння не виконано — залиште один рядок.';
      rows.push(row);
      return;
    }
    var ea = a[0], eb = b[0];
    if (ea && !eb) {
      if (ea.price.ok) row.oldPrice = ea.price.value;
      if (gaps.new.length) {
        row.status = 'uncertain';
        row.note = 'Не знайдено в новому, але там є нечитабельні рядки (' + gaps.new.join(', ') + '). Можливо, товар серед них — «відсутній» не підтверджено';
      } else { row.status = 'missing'; row.note = 'Товар зник із нового прайсу'; }
      rows.push(row);
      return;
    }
    if (!ea && eb) {
      if (eb.price.ok) row.newPrice = eb.price.value;
      if (!eb.price.ok) { row.status = 'invalid'; row.note = 'Немає в старому; ціна в новому з помилкою: ' + eb.price.msg; }
      else if (gaps.old.length) {
        row.status = 'uncertain';
        row.note = 'Не знайдено в старому, але там є нечитабельні рядки (' + gaps.old.join(', ') + '). Можливо, товар серед них — «новий» не підтверджено';
      } else { row.status = 'new'; row.note = 'Новий товар'; }
      rows.push(row);
      return;
    }
    if (!ea.price.ok || !eb.price.ok) {
      var msgs = [];
      if (!ea.price.ok) msgs.push('старий: ' + ea.price.msg);
      if (!eb.price.ok) msgs.push('новий: ' + eb.price.msg);
      if (ea.price.ok) row.oldPrice = ea.price.value;
      if (eb.price.ok) row.newPrice = eb.price.value;
      row.status = 'invalid';
      row.note = 'Помилка ціни — ' + msgs.join('; ');
      rows.push(row);
      return;
    }
    row.oldPrice = ea.price.value;
    row.newPrice = eb.price.value;
    var oldK = Math.round(ea.price.value * 100), newK = Math.round(eb.price.value * 100);
    row.diff = (newK - oldK) / 100;
    row.pct = Math.round(((newK - oldK) / oldK) * 10000) / 100;
    if (newK === oldK) { row.status = 'same'; }
    else {
      row.status = newK > oldK ? 'up' : 'down';
      if (Math.abs(row.pct) >= alertPct) row.note = 'Різка зміна ≥ ' + alertPct + '% — перевірте, чи це не помилка';
    }
    rows.push(row);
  });

  [['old', A], ['new', B]].forEach(function (p) {
    var all = 0, badN = 0;
    p[1].map.forEach(function (list) { list.forEach(function (e) { all++; if (!e.price.ok) badN++; }); });
    if (all >= 4 && badN / all > 0.5) {
      issues.push({ code: 'price_col_suspect', side: p[0], msg: SIDE_UA[p[0]] + ' файл: ' + badN + ' з ' + all + ' цін не розпізнано — можливо, вибрано не ту колонку ціни' });
    }
  });

  // stable report order: as in the old file, then new-only rows as in the new file
  function pos(r) { return r.oldLines.length ? Math.min.apply(null, r.oldLines) : 1e9 + (r.newLines.length ? Math.min.apply(null, r.newLines) : 0); }
  rows.sort(function (x, y) { return pos(x) - pos(y); });

  var coverage = checkCoverage(tables, rows, issues);

  var summary = { total: rows.length, same: 0, up: 0, down: 0, new: 0, missing: 0, uncertain: 0, duplicate: 0, ambiguous: 0, invalid: 0, alerts: 0 };
  rows.forEach(function (r) {
    summary[r.status]++;
    if ((r.status === 'up' || r.status === 'down') && r.note) summary.alerts++;
  });
  summary.oldRows = oldTable.rows.length;
  summary.newRows = newTable.rows.length;
  summary.skippedRows = gaps.old.length + gaps.new.length;
  summary.warnings = issues.length;
  return { rows: rows, summary: summary, issues: issues, complete: summary.skippedRows === 0, coverage: coverage };
}

// I1: every data row is in exactly one result row or in the exclusion list. Throws otherwise.
function checkCoverage(tables, rows, issues) {
  var cov = {};
  ['old', 'new'].forEach(function (side) {
    var count = new Map();
    function hit(line) { count.set(line, (count.get(line) || 0) + 1); }
    rows.forEach(function (r) { (side === 'old' ? r.oldLines : r.newLines).forEach(hit); });
    var inResult = count.size;
    var excluded = 0;
    issues.forEach(function (i) { if (i.side === side && i.skipped && !i.inRow) { hit(i.line); excluded++; } });
    var missingLines = [], doubleLines = [];
    tables[side].rows.forEach(function (r) {
      var c = count.get(r.line) || 0;
      if (c === 0) missingLines.push(r.line);
      if (c > 1) doubleLines.push(r.line);
    });
    if (missingLines.length || doubleLines.length || count.size !== tables[side].rows.length) {
      throw new Error('Внутрішня помилка покриття (' + SIDE_UA[side] + ' файл): ' +
        (missingLines.length ? 'не враховано рядки ' + missingLines.slice(0, 10).join(', ') : '') +
        (doubleLines.length ? ' двічі враховано рядки ' + doubleLines.slice(0, 10).join(', ') : '') +
        '. Звіт не сформовано.');
    }
    cov[side] = { rows: tables[side].rows.length, inResult: inResult, excludedOnly: excluded };
  });
  return cov;
}

function baseRow(sku, a, b) {
  return {
    sku: sku,
    name: pickName(b) || pickName(a),
    oldRaw: a.map(function (e) { return e.raw; }).join(' | '),
    newRaw: b.map(function (e) { return e.raw; }).join(' | '),
    oldPrice: null, newPrice: null, diff: null, pct: null,
    status: '', note: '', oldLines: a.map(lineOf), newLines: b.map(lineOf)
  };
}

function copy(o, extra) { var r = {}; Object.keys(o).forEach(function (k) { r[k] = o[k]; }); Object.keys(extra).forEach(function (k) { r[k] = extra[k]; }); return r; }
function lineOf(e) { return e.line; }
function pickName(list) { for (var i = 0; i < list.length; i++) if (list[i].name) return list[i].name; return ''; }

/*
 * index(): every data row ends up in exactly one place:
 *  - map (SKU -> entries) for readable rows, or
 *  - skipped (SKU -> lines) for damaged rows whose SKU cell is non-empty (their SKU gets an
 *    "invalid, no verdict" row; the issue is marked inRow so coverage counts it once), or
 *  - the exclusion list only (damaged row without SKU, or empty SKU).
 * excludedLines lists every damaged/empty-SKU line: they make absence on that side uncertain.
 */
function index(table, cols, side, issues) {
  var map = new Map(), order = [], skipped = new Map(), excludedLines = [];
  var byLine = new Map();
  issues.forEach(function (i) { if (i.side === side && (i.code === 'col_count' || i.code === 'bad_quote')) byLine.set(i.line, i); });
  table.rows.forEach(function (r) {
    var k = exactKey(r.cells[cols.sku]);
    if (r.bad) {
      excludedLines.push(r.line);
      var iss = byLine.get(r.line);
      iss.skipped = true;
      iss.sku = k;
      if (k !== '') { pushTo(skipped, k, r.line); iss.inRow = true; }
      return;
    }
    if (k === '') {
      excludedLines.push(r.line);
      issues.push({ code: 'empty_sku', side: side, line: r.line, skipped: true, sku: '', msg: SIDE_UA[side] + ' файл, рядок ' + r.line + ': порожній SKU — рядок не порівнюється' });
      return;
    }
    var raw = r.cells[cols.price];
    var e = { line: r.line, raw: raw == null ? '' : String(raw).trim(), price: parsePrice(raw), name: cols.name >= 0 ? String(r.cells[cols.name] || '').trim() : '' };
    if (e.price.ok && cols.currency >= 0) {
      var cc = checkCurrencyCell(r.cells[cols.currency]);
      if (!cc.ok) e.price = bad('currency', cc.msg);
    }
    if (!map.has(k)) order.push(k);
    pushTo(map, k, e);
  });
  return { map: map, order: order, skipped: skipped, excludedLines: excludedLines };
}

// ---------- Report ----------

var STATUS_UA = {
  same: 'Без змін', up: 'Подорожчало', down: 'Подешевшало', new: 'Новий', missing: 'Відсутній',
  uncertain: 'Не підтверджено', duplicate: 'Дублікат', ambiguous: 'Неоднозначно', invalid: 'Помилка даних',
  skipped: 'Пропущений рядок', warning: 'Попередження'
};

// Neutralise spreadsheet formula injection (OWASP CSV Injection guidance):
// any text cell starting with = + - @ TAB CR or their fullwidth forms ＝ ＋ － ＠ (also after leading
// whitespace) gets a leading apostrophe.
function safeText(v) {
  var s = v == null ? '' : String(v);
  if (/^-?\d+([.,]\d+)?$/.test(s)) return s; // plain number: allowed exception (contract v0.1 §4.4)
  if (/^\s*[=+\-@\t\r＝＋－＠]/.test(s)) s = "'" + s;
  return s;
}

function quote(s, d) {
  if (s.indexOf('"') !== -1 || s.indexOf(d) !== -1 || /[\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function fmtNum(n, decComma) {
  if (n === null || n === undefined) return '';
  var s = (Math.round(n * 100) / 100).toFixed(2);
  return decComma ? s.replace('.', ',') : s;
}

/**
 * toReportCSV(result, {delimiter: ';', decimalComma: true, bom: true, statuses: [...]})
 * Default is Excel-friendly for Ukrainian locale. Every user-provided text cell goes through safeText().
 * The first data row states completeness and coverage; every excluded row and warning is listed.
 */
function toReportCSV(result, opts) {
  opts = opts || {};
  var d = opts.delimiter || ';';
  var dc = opts.decimalComma !== false;
  var only = opts.statuses ? new Set(opts.statuses) : null;
  var head = ['Статус', 'SKU', 'Назва', 'Стара ціна, грн', 'Нова ціна, грн', 'Зміна, грн', 'Зміна, %', 'Старе значення (як у файлі)', 'Нове значення (як у файлі)', 'Рядки старого', 'Рядки нового', 'Примітка'];
  var out = [head.map(function (h) { return quote(h, d); }).join(d)];
  function push(cells) { out.push(cells.map(function (c) { return quote(String(c), d); }).join(d)); }
  var s = result.summary, c = result.coverage;
  if (!only) {
    var cov = ' Покриття: старий ' + c.old.rows + ' рядків, новий ' + c.new.rows + ' рядків — кожен рядок є у звіті. Валюта: гривні (підтверджено користувачем).';
    push([STATUS_UA.warning, '', '', '', '', '', '', '', '', '', '',
      (result.complete
        ? 'Повнота: усі рядки прочитано. Товарів у звіті: ' + s.total + '.'
        : 'НЕПОВНИЙ РЕЗУЛЬТАТ: пропущено рядків — ' + s.skippedRows + '. «Новий»/«Відсутній» для сторони з пропусками замінено на «' + STATUS_UA.uncertain + '». Товарів у звіті: ' + s.total + '.') + cov]);
  }
  result.rows.forEach(function (r) {
    if (only && !only.has(r.status)) return;
    push([
      STATUS_UA[r.status] || r.status,
      safeText(r.sku), safeText(r.name),
      fmtNum(r.oldPrice, dc), fmtNum(r.newPrice, dc), fmtNum(r.diff, dc), fmtNum(r.pct, dc),
      safeText(r.oldRaw), safeText(r.newRaw),
      r.oldLines.join(' '), r.newLines.join(' '),
      safeText(r.note)
    ]);
  });
  result.issues.forEach(function (i) {
    var st = i.skipped ? 'skipped' : 'warning';
    if (only && !only.has(st)) return;
    push([STATUS_UA[st], safeText(i.sku || ''), '', '', '', '', '', '', '',
      i.side === 'old' && i.line ? i.line : '', i.side === 'new' && i.line ? i.line : '', safeText(i.msg)]);
  });
  return (opts.bom === false ? '' : '﻿') + out.join('\r\n') + '\r\n';
}

export {
  VERSION, LIMITS, STATUS_UA, parseCSV, detectDelimiter, analyseDelimiter, guessColumns, parsePrice, checkCurrencyCell,
  exactKey, looseKey, compare, toReportCSV, safeText, utf8Bytes
};
