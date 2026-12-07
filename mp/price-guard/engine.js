/*
 * Price Guard engine (YUVI-MP-001), contract yuvi.mp/v0.
 * Pure logic, no DOM, no network, no dependencies. Compares two CSV price lists by SKU.
 * Never mutates its inputs.
 */

var VERSION = '0.1.0';
var LIMITS = { maxBytes: 20000000, maxRows: 200000, maxCols: 200 };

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
 * parseCSV(text, {delimiter}) -> {headers, rows, delimiter, warnings}
 * rows: array of {line, cells[]}; line is the 1-based physical line of the record start.
 */
function parseCSV(text, opts) {
  opts = opts || {};
  if (typeof text !== 'string') throw new Error('CSV має бути текстом');
  text = stripBom(text);
  var d = opts.delimiter || detectDelimiter(text);
  var records = [];
  var warnings = [];
  var field = '', rec = [], inQ = false, line = 1, recLine = 1, quotedField = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text[i];
    if (inQ) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === '' && !quotedField) { inQ = true; quotedField = true; continue; }
    if (ch === d) { rec.push(field); field = ''; quotedField = false; continue; }
    if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      rec.push(field); field = ''; quotedField = false;
      records.push({ line: recLine, cells: rec });
      rec = []; line++; recLine = line;
      if (records.length > LIMITS.maxRows + 1) throw new Error('Забагато рядків (ліміт ' + LIMITS.maxRows + ')');
      continue;
    }
    field += ch;
  }
  if (inQ) warnings.push({ code: 'unclosed_quote', line: recLine, msg: 'Незакрита лапка, починаючи з рядка ' + recLine });
  if (field !== '' || rec.length) { rec.push(field); records.push({ line: recLine, cells: rec }); }
  // drop fully empty lines
  records = records.filter(function (r) {
    return r.cells.some(function (c) { return c.trim() !== ''; });
  });
  if (!records.length) return { headers: [], rows: [], delimiter: d, warnings: warnings.concat([{ code: 'empty', msg: 'Файл порожній' }]) };
  var headers = records[0].cells.map(function (h, idx) {
    h = h.trim();
    return h === '' ? 'Колонка ' + (idx + 1) : h;
  });
  if (headers.length > LIMITS.maxCols) throw new Error('Забагато колонок (ліміт ' + LIMITS.maxCols + ')');
  var rows = records.slice(1);
  rows.forEach(function (r) {
    if (r.cells.length !== headers.length) {
      warnings.push({ code: 'col_count', line: r.line, msg: 'Рядок ' + r.line + ': ' + r.cells.length + ' колонок замість ' + headers.length });
    }
  });
  return { headers: headers, rows: rows, delimiter: d, warnings: warnings };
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

// ---------- Price parsing ----------

/**
 * parsePrice(raw) -> {ok, value, kind, msg}
 * kind: ok | empty | zero | negative | not_number | ambiguous_format
 * Value is in hryvnias (number, rounded to kopiyky only for display; kept exact here).
 */
function parsePrice(raw) {
  if (raw === null || raw === undefined) return bad('empty', 'Ціна відсутня');
  var s = String(raw);
  // normalise unicode minus/dashes and spaces
  s = s.replace(/[−‒–—]/g, '-')
    .replace(/[    ]/g, ' ')
    .trim();
  if (s === '') return bad('empty', 'Ціна відсутня');
  // strip currency markers
  s = s.replace(/(₴|грн\.?|uah|гривень|гривні|гривня)/gi, '').trim();
  var neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1).trim(); }
  if (s[0] === '-') { neg = true; s = s.slice(1).trim(); }
  else if (s[0] === '+') { s = s.slice(1).trim(); }
  // thousands separators: space, apostrophe
  s = s.replace(/[ '’`]/g, '');
  if (!/^[0-9.,]+$/.test(s) || !/[0-9]/.test(s)) return bad('not_number', 'Не число: «' + String(raw).trim() + '»');
  var dots = (s.match(/\./g) || []).length;
  var commas = (s.match(/,/g) || []).length;
  var num;
  if (dots && commas) {
    var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
    var dec = lastDot > lastComma ? '.' : ',';
    var thou = dec === '.' ? ',' : '.';
    if ((s.match(new RegExp('\\' + dec, 'g')) || []).length > 1) return bad('not_number', 'Незрозумілий формат: «' + String(raw).trim() + '»');
    var parts = s.split(dec);
    if (!validGroups(parts[0], thou)) return bad('not_number', 'Незрозумілий формат: «' + String(raw).trim() + '»');
    num = Number(parts[0].split(thou).join('') + '.' + parts[1]);
  } else if (dots + commas === 0) {
    num = Number(s);
  } else {
    var sep = dots ? '.' : ',';
    var cnt = dots || commas;
    var bits = s.split(sep);
    if (cnt > 1) {
      // 1.234.567 or 1,234,567 → thousands grouping
      if (!validGroups(s, sep)) return bad('not_number', 'Незрозумілий формат: «' + String(raw).trim() + '»');
      num = Number(bits.join(''));
    } else if (bits[1].length === 3 && bits[0].length >= 1 && bits[0].length <= 3 && bits[0] !== '0') {
      // "1.250" / "1,250" may be 1250 or 1.25 — refuse to guess
      return bad('ambiguous_format', 'Неоднозначне число «' + String(raw).trim() + '»: ' + bits[0] + bits[1] + ' грн чи ' + bits[0] + ',' + bits[1] + ' грн? Запишіть з копійками, напр. ' + bits[0] + bits[1] + ',00');
    } else {
      if (bits[0] === '' && bits[1] === '') return bad('not_number', 'Не число');
      num = Number((bits[0] || '0') + '.' + bits[1]);
    }
  }
  if (!isFinite(num)) return bad('not_number', 'Не число: «' + String(raw).trim() + '»');
  if (neg && num !== 0) return { ok: false, value: -num, kind: 'negative', msg: 'Від’ємна ціна: ' + String(raw).trim() };
  if (num === 0) return { ok: false, value: 0, kind: 'zero', msg: 'Нульова ціна' };
  return { ok: true, value: num, kind: 'ok', msg: '' };
}

function validGroups(intPart, sep) {
  var g = intPart.split(sep);
  if (g.length === 1) return /^[0-9]+$/.test(g[0]);
  if (!/^[0-9]{1,3}$/.test(g[0])) return false;
  for (var i = 1; i < g.length; i++) if (!/^[0-9]{3}$/.test(g[i])) return false;
  return true;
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

/**
 * compare(oldTable, newTable, map, options)
 *  oldTable/newTable: output of parseCSV
 *  map: {old:{sku,price,name}, new:{sku,price,name}} column indexes (name optional = -1)
 *  options: {alertPct: number (default 30)}
 * Returns {rows, summary, issues}
 */
function compare(oldTable, newTable, map, options) {
  options = options || {};
  var alertPct = options.alertPct == null ? 30 : Number(options.alertPct);
  if (!map || !map.old || !map.new) throw new Error('Не вибрано колонки');
  ['old', 'new'].forEach(function (side) {
    if (map[side].sku < 0) throw new Error('Не вибрано колонку SKU у файлі «' + (side === 'old' ? 'Старий' : 'Новий') + '»');
    if (map[side].price < 0) throw new Error('Не вибрано колонку ціни у файлі «' + (side === 'old' ? 'Старий' : 'Новий') + '»');
  });

  var issues = [];
  var A = index(oldTable, map.old, 'old', issues);
  var B = index(newTable, map.new, 'new', issues);
  var rows = [];
  var seen = {};
  var consumed = {};

  var keys = [];
  A.order.forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } });
  B.order.forEach(function (k) { if (!seen[k]) { seen[k] = 1; keys.push(k); } });

  // loose index for ambiguity detection
  var looseOld = groupLoose(A), looseNew = groupLoose(B);

  keys.forEach(function (k) {
    var a = A.map[k] || [], b = B.map[k] || [];
    var row = {
      sku: k,
      name: pickName(b) || pickName(a),
      oldRaw: a.length ? a.map(function (e) { return e.raw; }).join(' | ') : '',
      newRaw: b.length ? b.map(function (e) { return e.raw; }).join(' | ') : '',
      oldPrice: null, newPrice: null, diff: null, pct: null,
      status: '', note: '', oldLines: a.map(lineOf), newLines: b.map(lineOf)
    };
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
      var cand = candidates(k, looseNew, B).filter(function (c) { return !A.map[c]; });
      if (cand.length) {
        row.status = 'ambiguous';
        row.sku = k + ' ↔ ' + cand.join(', ');
        row.note = 'Точного збігу SKU немає: у старому «' + k + '», у новому схожі «' + cand.join('», «') + '» (різниця в регістрі, пробілах, дефісах, нулях або схожих літерах). Автоматично не зіставлено — перевірте вручну.';
        if (cand.length === 1 && B.map[cand[0]].length === 1) {
          row.newRaw = B.map[cand[0]][0].raw;
          row.newLines = [B.map[cand[0]][0].line];
          if (B.map[cand[0]][0].price.ok) row.newPrice = B.map[cand[0]][0].price.value;
        }
        cand.forEach(function (c) { consumed[c] = 1; });
      } else { row.status = 'missing'; row.note = 'Товар зник із нового прайсу'; }
      if (ea.price.ok) row.oldPrice = ea.price.value;
      rows.push(row);
      return;
    }
    if (!ea && eb) {
      if (consumed[k]) return;
      var candO = candidates(k, looseOld, A).filter(function (c) { return !B.map[c]; });
      if (candO.length) {
        row.status = 'ambiguous';
        row.sku = candO.join(', ') + ' ↔ ' + k;
        row.note = 'Точного збігу SKU немає: у новому «' + k + '», у старому схожі «' + candO.join('», «') + '». Автоматично не зіставлено — перевірте вручну.';
      } else { row.status = 'new'; row.note = 'Новий товар'; }
      if (eb.price.ok) row.newPrice = eb.price.value;
      else if (!candO.length) { row.status = 'invalid'; row.note = 'Новий товар з помилкою ціни: ' + eb.price.msg; }
      rows.push(row);
      return;
    }
    // both exist exactly once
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
    row.pct = oldK === 0 ? null : Math.round(((newK - oldK) / oldK) * 10000) / 100;
    if (newK === oldK) { row.status = 'same'; row.note = ''; }
    else {
      row.status = newK > oldK ? 'up' : 'down';
      if (Math.abs(row.pct) >= alertPct) row.note = 'Різка зміна ≥ ' + alertPct + '% — перевірте, чи це не помилка';
    }
    rows.push(row);
  });

  var summary = { total: rows.length, same: 0, up: 0, down: 0, new: 0, missing: 0, duplicate: 0, ambiguous: 0, invalid: 0, alerts: 0 };
  rows.forEach(function (r) {
    summary[r.status]++;
    if ((r.status === 'up' || r.status === 'down') && r.note) summary.alerts++;
  });
  summary.oldRows = oldTable.rows.length;
  summary.newRows = newTable.rows.length;
  summary.emptySku = issues.filter(function (i) { return i.code === 'empty_sku'; }).length;
  [['old', A], ['new', B]].forEach(function (p) {
    var all = 0, badN = 0;
    p[1].order.forEach(function (k) { p[1].map[k].forEach(function (e) { all++; if (!e.price.ok) badN++; }); });
    if (all >= 4 && badN / all > 0.5) {
      issues.push({ code: 'price_col_suspect', side: p[0], msg: (p[0] === 'old' ? 'Старий' : 'Новий') + ' файл: ' + badN + ' з ' + all + ' цін не розпізнано — можливо, вибрано не ту колонку ціни' });
    }
  });
  return { rows: rows, summary: summary, issues: issues.concat(oldTable.warnings.map(tag('old')), newTable.warnings.map(tag('new'))) };
}

function tag(side) { return function (w) { var o = {}; for (var k in w) o[k] = w[k]; o.side = side; return o; }; }
function lineOf(e) { return e.line; }
function pickName(list) { for (var i = 0; i < list.length; i++) if (list[i].name) return list[i].name; return ''; }

function index(table, cols, side, issues) {
  var map = Object.create(null), order = [];
  table.rows.forEach(function (r) {
    var skuRaw = r.cells[cols.sku];
    var k = exactKey(skuRaw);
    if (k === '') {
      issues.push({ code: 'empty_sku', side: side, line: r.line, msg: (side === 'old' ? 'Старий' : 'Новий') + ', рядок ' + r.line + ': порожній SKU — рядок пропущено' });
      return;
    }
    var raw = r.cells[cols.price];
    var e = { line: r.line, raw: raw == null ? '' : String(raw).trim(), price: parsePrice(raw), name: cols.name >= 0 ? String(r.cells[cols.name] || '').trim() : '' };
    if (!map[k]) { map[k] = []; order.push(k); }
    map[k].push(e);
  });
  return { map: map, order: order };
}

function groupLoose(ix) {
  var g = Object.create(null);
  ix.order.forEach(function (k) { var l = looseKey(k); (g[l] = g[l] || []).push(k); });
  return g;
}

function candidates(k, looseOther, otherIx) {
  var l = looseKey(k);
  var list = (looseOther[l] || []).filter(function (x) { return x !== k; });
  return list;
}

// ---------- Report ----------

var STATUS_UA = {
  same: 'Без змін', up: 'Подорожчало', down: 'Подешевшало', new: 'Новий', missing: 'Відсутній',
  duplicate: 'Дублікат', ambiguous: 'Неоднозначно', invalid: 'Помилка ціни'
};

// Neutralise spreadsheet formula injection (OWASP CSV Injection guidance):
// any text cell starting with = + - @ TAB CR (also after leading spaces) gets a leading apostrophe.
function safeText(v) {
  var s = v == null ? '' : String(v);
  if (/^[\s]*[=+\-@\t\r]/.test(s) || /^[\t\r]/.test(s)) s = "'" + s;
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
 * Default is Excel-friendly for Ukrainian locale. Numbers we compute are written as plain numbers;
 * every user-provided text cell goes through safeText().
 */
function toReportCSV(result, opts) {
  opts = opts || {};
  var d = opts.delimiter || ';';
  var dc = opts.decimalComma !== false;
  var only = opts.statuses ? toSet(opts.statuses) : null;
  var head = ['Статус', 'SKU', 'Назва', 'Стара ціна, грн', 'Нова ціна, грн', 'Зміна, грн', 'Зміна, %', 'Старе значення (як у файлі)', 'Нове значення (як у файлі)', 'Рядки старого', 'Рядки нового', 'Примітка'];
  var out = [head.map(function (h) { return quote(h, d); }).join(d)];
  result.rows.forEach(function (r) {
    if (only && !only[r.status]) return;
    var cells = [
      STATUS_UA[r.status] || r.status,
      safeText(r.sku), safeText(r.name),
      fmtNum(r.oldPrice, dc), fmtNum(r.newPrice, dc), fmtNum(r.diff, dc), fmtNum(r.pct, dc),
      safeText(r.oldRaw), safeText(r.newRaw),
      r.oldLines.join(' '), r.newLines.join(' '),
      safeText(r.note)
    ];
    out.push(cells.map(function (c) { return quote(String(c), d); }).join(d));
  });
  return (opts.bom === false ? '' : '\ufeff') + out.join('\r\n') + '\r\n';
}

function toSet(a) { var o = {}; a.forEach(function (x) { o[x] = 1; }); return o; }

export {
  VERSION, LIMITS, STATUS_UA, parseCSV, detectDelimiter, guessColumns, parsePrice, exactKey, looseKey, compare, toReportCSV, safeText
};
