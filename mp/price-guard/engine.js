/*
 * Price Guard engine (YUVI-MP-001), contract yuvi.mp/v0.
 * Pure logic, no DOM, no network, no dependencies. Compares two CSV price lists by SKU.
 * Never mutates its inputs. Fail-closed: anything it cannot read with certainty is excluded
 * from the comparison and reported, never silently guessed.
 */

var VERSION = '0.2.0';
// MVP limits (contract yuvi.mp/v0.1): 200k rows peaked ~0.7 GB heap in Node, too risky on iPhone.
var LIMITS = { maxBytes: 5000000, maxRows: 50000, maxCols: 200, maxPrice: 1e9 };

// ---------- CSV parsing (RFC 4180 + common real-world variants) ----------

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// Count candidate delimiters on the first non-empty lines, outside quotes.
function detectDelimiter(text) {
  var cands = [';', ',', '\t', '|'];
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
  var best = ',', bestScore = -1;
  cands.forEach(function (d) {
    var counts = lines.map(function (l) { return countOutsideQuotes(l, d); });
    if (!counts.length || counts[0] === 0) return;
    var same = counts.filter(function (c) { return c === counts[0]; }).length;
    var score = same * 1000 + counts[0];
    if (score > bestScore) { bestScore = score; best = d; }
  });
  return best;
}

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
 * fatal: null or a message; when set, the file must not be compared at all (e.g. unclosed quote,
 * which shifts every following row).
 * Rows with a wrong number of cells or text after a closing quote are kept but marked `bad`;
 * compare() excludes them and reports each one.
 */
function parseCSV(text, opts) {
  opts = opts || {};
  if (typeof text !== 'string') throw new Error('CSV має бути текстом');
  text = stripBom(text);
  var d = opts.delimiter || detectDelimiter(text);
  var records = [];
  var warnings = [];
  var fatal = null;
  var field = '', rec = [], inQ = false, line = 1, recLine = 1, quoted = false, afterQuote = false, recBadQuote = false;
  function endField() { rec.push(field); field = ''; quoted = false; afterQuote = false; }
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
      records.push({ line: recLine, cells: rec, badQuote: recBadQuote });
      rec = []; recBadQuote = false; line++; recLine = line;
      if (records.length > LIMITS.maxRows + 1) throw new Error('Забагато рядків (ліміт ' + LIMITS.maxRows + ')');
      continue;
    }
    if (ch === '"' && field === '' && !quoted) { inQ = true; quoted = true; continue; }
    if (afterQuote) recBadQuote = true; // text after a closing quote: "a"b (a lone " inside a field, e.g. 27", stays literal)
    field += ch;
  }
  if (inQ) {
    fatal = 'Незакрита лапка в рядку ' + recLine + ': решта файлу зсунулась, тому порівняння заблоковано. Виправте лапки й завантажте файл знову.';
    warnings.push({ code: 'unclosed_quote', line: recLine, msg: fatal });
  }
  if (field !== '' || rec.length || quoted) { endField(); records.push({ line: recLine, cells: rec, badQuote: recBadQuote }); }
  records = records.filter(function (r) {
    return r.cells.some(function (c) { return c.trim() !== ''; });
  });
  if (!records.length) {
    return { headers: [], rows: [], delimiter: d, warnings: warnings, fatal: fatal || 'Файл порожній' };
  }
  var headers = records[0].cells.map(function (h, idx) {
    h = h.trim();
    return h === '' ? 'Колонка ' + (idx + 1) : h;
  });
  if (headers.length > LIMITS.maxCols) throw new Error('Забагато колонок (ліміт ' + LIMITS.maxCols + ')');
  if (headers.length < 2) fatal = fatal || 'Знайдено лише одну колонку. Перевірте роздільник (; , або TAB).';
  var rows = records.slice(1).map(function (r) {
    var cells = r.cells;
    // tolerate trailing empty cells (e.g. "a;b;" exports), nothing else
    while (cells.length > headers.length && cells[cells.length - 1].trim() === '') cells = cells.slice(0, -1);
    var row = { line: r.line, cells: cells };
    if (r.badQuote) {
      row.bad = 'quote';
      warnings.push({ code: 'bad_quote', line: r.line, msg: 'Рядок ' + r.line + ': текст після закривальної лапки — рядок не порівнюється' });
    } else if (cells.length !== headers.length) {
      row.bad = 'col_count';
      warnings.push({ code: 'col_count', line: r.line, msg: 'Рядок ' + r.line + ': ' + cells.length + ' колонок замість ' + headers.length + ' — рядок не порівнюється' });
    }
    return row;
  });
  if (!rows.length) fatal = fatal || 'У файлі є лише заголовок, рядків з даними немає';
  return { headers: headers, rows: rows, delimiter: d, warnings: warnings, fatal: fatal };
}

// ---------- Column auto-detection ----------

var HINTS = {
  sku: ['sku', 'артикул', 'арт', 'код товару', 'код', 'article', 'item', 'id товару', 'vendor code', 'part number', 'модель'],
  price: ['ціна', 'цена', 'price', 'вартість', 'роздріб', 'retail', 'cost', 'сума', 'грн'],
  name: ['назва', 'найменування', 'наименование', 'название', 'name', 'товар', 'title', 'опис']
};

function guessColumns(headers) {
  var out = { sku: -1, price: -1, name: -1 };
  var used = {};
  ['sku', 'price', 'name'].forEach(function (kind) {
    var best = -1, bestScore = 0;
    headers.forEach(function (h, idx) {
      if (used[idx]) return;
      var low = h.toLowerCase().trim();
      HINTS[kind].forEach(function (hint, rank) {
        var score = 0;
        if (low === hint) score = 100 - rank;
        else if (low.indexOf(hint) !== -1) score = 50 - rank;
        if (score > bestScore) { bestScore = score; best = idx; }
      });
    });
    out[kind] = best;
    if (best >= 0) used[best] = true;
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
var OTHER_CURRENCY = /(\$|€|£|usd|eur|gbp|pln|руб|rub|₽|zł|дол|євро)/i;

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
  // plain digits with a single decimal separator
  if ((m = s.match(/^(\d*)([.,])(\d+)$/))) {
    var a = m[1], b = m[3];
    if (a === '') return num('0', b);
    if (b.length === 3 && a.length <= 3 && a !== '0') return { kind: 'ambiguous_format', a: a, b: b };
    return num(a, b);
  }
  // grouped with spaces or apostrophes (one kind), optional decimal part
  if ((m = s.match(/^(\d{1,3}(?:([ '’])\d{3})(?:\2\d{3})*)(?:[.,](\d+))?$/))) {
    return num(m[1].replace(/[ '’]/g, ''), m[3] || '');
  }
  // grouped with dots, comma decimals
  if ((m = s.match(/^(\d{1,3}(?:\.\d{3})+)(?:,(\d+))?$/))) {
    return num(m[1].replace(/\./g, ''), m[2] || '');
  }
  // grouped with commas, dot decimals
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

// ---------- SKU normalisation ----------

function exactKey(sku) {
  return String(sku == null ? '' : sku).replace(/[  ]/g, ' ').trim();
}

// Loose key: case-insensitive, no spaces/dashes/dots/underscores/slashes, leading zeros removed,
// Cyrillic look-alikes mapped to Latin. Used only to FLAG possible matches, never to auto-match.
var LOOKALIKE = { 'а': 'a', 'в': 'b', 'е': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't', 'у': 'y', 'х': 'x', 'і': 'i' };
function looseKey(sku) {
  var s = exactKey(sku).toLowerCase().replace(/[\s\-_.\/\\]/g, '');
  s = s.replace(/[авекмнорстухі]/g, function (c) { return LOOKALIKE[c]; });
  s = s.replace(/^0+(?=.)/, '');
  return s;
}

// ---------- Comparison ----------

var SIDE_UA = { old: 'Старий', new: 'Новий' };

/**
 * compare(oldTable, newTable, map, options)
 *  map: {old:{sku,price,name}, new:{sku,price,name}} column indexes (name optional = -1)
 *  options: {alertPct: number (default 30)}
 * Returns {rows, summary, issues, complete}
 *  complete=false when any input row was skipped: the result is then explicitly partial.
 * Throws if a table is fatal or columns are missing (fail-closed).
 */
function compare(oldTable, newTable, map, options) {
  options = options || {};
  var alertPct = options.alertPct == null ? 30 : Number(options.alertPct);
  if (!(alertPct > 0)) throw new Error('Поріг різкої зміни має бути більшим за 0');
  if (!oldTable || !newTable) throw new Error('Потрібні обидва прайси');
  if (oldTable.fatal) throw new Error('Старий прайс: ' + oldTable.fatal);
  if (newTable.fatal) throw new Error('Новий прайс: ' + newTable.fatal);
  if (!map || !map.old || !map.new) throw new Error('Не вибрано колонки');
  ['old', 'new'].forEach(function (side) {
    var t = side === 'old' ? oldTable : newTable;
    ['sku', 'price'].forEach(function (k) {
      var v = map[side][k];
      if (!(v >= 0 && v < t.headers.length)) throw new Error('Не вибрано колонку ' + (k === 'sku' ? 'SKU' : 'ціни') + ' у файлі «' + SIDE_UA[side] + '»');
    });
    if (map[side].sku === map[side].price) throw new Error('У файлі «' + SIDE_UA[side] + '» SKU і ціна — одна й та сама колонка');
  });

  var issues = [];
  function sideMsg(side) {
    return function (w) { issues.push(copy(w, { side: side, msg: SIDE_UA[side] + ' файл, ' + w.msg.charAt(0).toLowerCase() + w.msg.slice(1) })); };
  }
  oldTable.warnings.forEach(sideMsg('old'));
  newTable.warnings.forEach(sideMsg('new'));
  var A = index(oldTable, map.old, 'old', issues);
  var B = index(newTable, map.new, 'new', issues);
  var rows = [];
  var seen = {};
  var consumed = {};

  var keys = [];
  A.order.forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } });
  B.order.forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } });
  // SKUs that exist only in skipped rows still need an explicit "no verdict" row
  Object.keys(A.skipped).concat(Object.keys(B.skipped)).forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } });

  var looseOld = groupLoose(A), looseNew = groupLoose(B);

  keys.forEach(function (k) {
    var a = A.map[k] || [], b = B.map[k] || [];
    var row = {
      sku: k,
      name: pickName(b) || pickName(a),
      oldRaw: a.map(function (e) { return e.raw; }).join(' | '),
      newRaw: b.map(function (e) { return e.raw; }).join(' | '),
      oldPrice: null, newPrice: null, diff: null, pct: null,
      status: '', note: '', oldLines: a.map(lineOf), newLines: b.map(lineOf)
    };
    // A row of this SKU was skipped on either side → no verdict about price, presence or absence.
    if (A.skipped[k] || B.skipped[k]) {
      var parts = [];
      if (A.skipped[k]) { parts.push('у старому рядок ' + A.skipped[k].join(', ')); row.oldLines = row.oldLines.concat(A.skipped[k]); }
      if (B.skipped[k]) { parts.push('у новому рядок ' + B.skipped[k].join(', ')); row.newLines = row.newLines.concat(B.skipped[k]); }
      row.status = 'invalid';
      row.note = 'Рядок пошкоджено (' + parts.join('; ') + ') — товар не порівнюється, висновків немає';
      rows.push(row);
      return;
    }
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
      var cand = candidates(k, looseNew).filter(function (c) { return !A.map[c]; });
      if (cand.length) {
        row.status = 'ambiguous';
        row.sku = k + ' ↔ ' + cand.join(', ');
        row.note = 'Точного збігу SKU немає: у старому «' + k + '», у новому схожі «' + cand.join('», «') + '» (різниця в регістрі, пробілах, дефісах, нулях або схожих літерах). Автоматично не зіставлено — перевірте вручну.';
        if (cand.length === 1 && B.map[cand[0]].length === 1) {
          var e1 = B.map[cand[0]][0];
          row.newRaw = e1.raw;
          row.newLines = [e1.line];
          if (e1.price.ok) row.newPrice = e1.price.value;
        }
        cand.forEach(function (c) { consumed[c] = 1; });
      } else { row.status = 'missing'; row.note = 'Товар зник із нового прайсу'; }
      if (ea.price.ok) row.oldPrice = ea.price.value;
      rows.push(row);
      return;
    }
    if (!ea && eb) {
      if (consumed[k]) return;
      var candO = candidates(k, looseOld).filter(function (c) { return !B.map[c]; });
      if (candO.length) {
        row.status = 'ambiguous';
        row.sku = candO.join(', ') + ' ↔ ' + k;
        row.note = 'Точного збігу SKU немає: у новому «' + k + '», у старому схожі «' + candO.join('», «') + '». Автоматично не зіставлено — перевірте вручну.';
      } else if (eb.price.ok) {
        row.status = 'new'; row.note = 'Новий товар';
      } else {
        row.status = 'invalid'; row.note = 'Новий товар з помилкою ціни: ' + eb.price.msg;
      }
      if (eb.price.ok) row.newPrice = eb.price.value;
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
    p[1].order.forEach(function (k) { p[1].map[k].forEach(function (e) { all++; if (!e.price.ok) badN++; }); });
    if (all >= 4 && badN / all > 0.5) {
      issues.push({ code: 'price_col_suspect', side: p[0], msg: SIDE_UA[p[0]] + ' файл: ' + badN + ' з ' + all + ' цін не розпізнано — можливо, вибрано не ту колонку ціни' });
    }
  });

  var skippedN = issues.filter(function (i) { return i.skipped; }).length;
  if (skippedN) {
    // presence/absence is uncertain while some rows are unreadable: say so on every such verdict
    rows.forEach(function (r) {
      if (r.status === 'new' || r.status === 'missing') r.note += '. Увага: частину рядків пропущено — перевірте, чи цього товару немає серед них';
    });
  }

  var summary = { total: rows.length, same: 0, up: 0, down: 0, new: 0, missing: 0, duplicate: 0, ambiguous: 0, invalid: 0, alerts: 0 };
  rows.forEach(function (r) {
    summary[r.status]++;
    if ((r.status === 'up' || r.status === 'down') && r.note) summary.alerts++;
  });
  summary.oldRows = oldTable.rows.length;
  summary.newRows = newTable.rows.length;
  summary.skippedRows = skippedN;
  summary.warnings = issues.length;
  return { rows: rows, summary: summary, issues: issues, complete: summary.skippedRows === 0 };
}

function copy(o, extra) { var r = {}, k; for (k in o) r[k] = o[k]; for (k in extra) r[k] = extra[k]; return r; }
function lineOf(e) { return e.line; }
function pickName(list) { for (var i = 0; i < list.length; i++) if (list[i].name) return list[i].name; return ''; }

function index(table, cols, side, issues) {
  var map = Object.create(null), order = [], skipped = Object.create(null);
  table.rows.forEach(function (r) {
    var k = exactKey(r.cells[cols.sku]);
    if (r.bad) {
      // the parser already reported the reason; mark that issue as a skipped row and keep the SKU if readable
      issues.forEach(function (i) {
        if (i.side === side && i.line === r.line && (i.code === 'col_count' || i.code === 'bad_quote')) { i.skipped = true; i.sku = k; }
      });
      if (k !== '') (skipped[k] = skipped[k] || []).push(r.line);
      return;
    }
    if (k === '') {
      issues.push({ code: 'empty_sku', side: side, line: r.line, skipped: true, sku: '', msg: SIDE_UA[side] + ' файл, рядок ' + r.line + ': порожній SKU — рядок не порівнюється' });
      return;
    }
    var raw = r.cells[cols.price];
    var e = { line: r.line, raw: raw == null ? '' : String(raw).trim(), price: parsePrice(raw), name: cols.name >= 0 ? String(r.cells[cols.name] || '').trim() : '' };
    if (!map[k]) { map[k] = []; order.push(k); }
    map[k].push(e);
  });
  return { map: map, order: order, skipped: skipped };
}

function groupLoose(ix) {
  var g = Object.create(null);
  ix.order.forEach(function (k) { var l = looseKey(k); (g[l] = g[l] || []).push(k); });
  return g;
}

function candidates(k, looseOther) {
  var l = looseKey(k);
  return (looseOther[l] || []).filter(function (x) { return x !== k; });
}

// ---------- Report ----------

var STATUS_UA = {
  same: 'Без змін', up: 'Подорожчало', down: 'Подешевшало', new: 'Новий', missing: 'Відсутній',
  duplicate: 'Дублікат', ambiguous: 'Неоднозначно', invalid: 'Помилка даних',
  skipped: 'Пропущений рядок', warning: 'Попередження'
};

// Neutralise spreadsheet formula injection (OWASP CSV Injection guidance):
// any text cell starting with = + - @ TAB CR or their fullwidth forms ＝ ＋ － ＠ (also after leading
// whitespace) gets a leading apostrophe.
function safeText(v) {
  var s = v == null ? '' : String(v);
  if (/^-?\d+([.,]\d+)?$/.test(s)) return s; // plain number: allowed exception (contract v0.1 §4.4)
  if (/^\s*[=+\-@\t\r\uFF1D\uFF0B\uFF0D\uFF20]/.test(s)) s = "'" + s;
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
 * Every skipped row and every warning is exported too (statuses 'skipped' and 'warning'),
 * and the first data row states whether the comparison is complete.
 */
function toReportCSV(result, opts) {
  opts = opts || {};
  var d = opts.delimiter || ';';
  var dc = opts.decimalComma !== false;
  var only = opts.statuses ? toSet(opts.statuses) : null;
  var head = ['Статус', 'SKU', 'Назва', 'Стара ціна, грн', 'Нова ціна, грн', 'Зміна, грн', 'Зміна, %', 'Старе значення (як у файлі)', 'Нове значення (як у файлі)', 'Рядки старого', 'Рядки нового', 'Примітка'];
  var out = [head.map(function (h) { return quote(h, d); }).join(d)];
  function push(cells) { out.push(cells.map(function (c) { return quote(String(c), d); }).join(d)); }
  var s = result.summary;
  if (!only) {
    push([STATUS_UA.warning, '', '', '', '', '', '', '', '', '', '',
      result.complete
        ? 'Повнота: усі рядки прочитано. Товарів у звіті: ' + s.total + '.'
        : 'НЕПОВНИЙ РЕЗУЛЬТАТ: пропущено рядків — ' + s.skippedRows + '. Перелік і причини — у рядках «' + STATUS_UA.skipped + '». Товарів у звіті: ' + s.total + '.']);
  }
  result.rows.forEach(function (r) {
    if (only && !only[r.status]) return;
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
    if (only && !only[st]) return;
    push([STATUS_UA[st], safeText(i.sku || ''), '', '', '', '', '', '', '',
      i.side === 'old' && i.line ? i.line : '', i.side === 'new' && i.line ? i.line : '', safeText(i.msg)]);
  });
  return (opts.bom === false ? '' : '﻿') + out.join('\r\n') + '\r\n';
}

function toSet(a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return o; }

export {
  VERSION, LIMITS, STATUS_UA, parseCSV, detectDelimiter, guessColumns, parsePrice, exactKey, looseKey, compare, toReportCSV, safeText
};
