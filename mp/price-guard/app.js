// Price Guard UI (YUVI-MP-001). Local only: no network, no storage, no AI, no messages to other windows.
//
// State is transactional and fail-closed:
//  - every new input (file, paste, clearing a paste, demo) bumps that side's generation, drops its table
//    and invalidates the result BEFORE any async work starts;
//  - an async file read only applies if its generation is still current (no races);
//  - any error leaves that side empty, so "Порівняти" and the export stay disabled;
//  - changing a column or the threshold invalidates the result as well.
import { parseCSV, guessColumns, compare, toReportCSV, STATUS_UA, LIMITS } from './engine.js';
import { DEMO_OLD, DEMO_NEW } from './demo/demo-data.js';

const $ = (s, r = document) => r.querySelector(s);
const SIDES = ['old', 'new'];
const SIDE_UA = { old: 'Старий прайс', new: 'Новий прайс' };
const ORDER = ['up', 'down', 'invalid', 'uncertain', 'duplicate', 'ambiguous', 'new', 'missing', 'same'];
const SHOW_MAX = 300;

const state = {
  gen: { old: 0, new: 0 },
  tables: { old: null, new: null },
  maps: { old: null, new: null },
  result: null,
  csv: '',
  filter: 'problems'
};

// Ukrainian plural: 1 рядок, 2 рядки, 5 рядків.
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
}

function setStatus(side, msg, kind) {
  const p = $(`[data-status="${side}"]`);
  p.textContent = msg;
  p.className = 'status' + (kind ? ' ' + kind : '');
}

// ---------- transactional state ----------

function invalidateResult() {
  state.result = null;
  state.csv = '';
  $('#step-result').hidden = true;
  $('#list').replaceChildren();
  $('#chips').replaceChildren();
  $('#issues').replaceChildren();
  const t = $('#text');
  t.value = '';
  t.hidden = true;
  $('#savehint').hidden = true;
  syncButtons();
}

// Start a new input transaction for one side: drop the old table and result immediately.
function beginInput(side) {
  const g = ++state.gen[side];
  state.tables[side] = null;
  state.maps[side] = null;
  $('#uah').checked = false; // a new source needs a new currency confirmation
  invalidateResult();
  renderCols();
  return g;
}

function commit(side, g, text, label) {
  if (g !== state.gen[side]) return; // a newer input won; drop this one
  let t;
  try {
    t = parseCSV(text);
  } catch (e) {
    setStatus(side, `${label}: ${e.message}`, 'err');
    return;
  }
  if (t.fatal) {
    setStatus(side, `${label}: ${t.fatal}`, 'err');
    return;
  }
  state.tables[side] = t;
  state.maps[side] = guessColumns(t.headers);
  const d = t.delimiter === '\t' ? 'TAB' : t.delimiter;
  const warn = t.warnings.length ? ` · ${plural(t.warnings.length, 'проблемний рядок', 'проблемні рядки', 'проблемних рядків')} буде пропущено й показано у звіті` : '';
  setStatus(side, `${label}: ${plural(t.rows.length, 'рядок', 'рядки', 'рядків')}, ${plural(t.headers.length, 'колонка', 'колонки', 'колонок')}, роздільник «${d}»${warn}`, t.warnings.length ? 'warn' : 'ok');
  renderCols();
}

function fail(side, g, msg) {
  if (g !== state.gen[side]) return;
  setStatus(side, msg, 'err');
}

// Decode bytes: UTF-8 first; if it is clearly not UTF-8, fall back to Windows-1251 (common for UA exports).
function decode(buf) {
  const u8 = new Uint8Array(buf);
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), enc: 'UTF-8' }; }
  catch (_) { return { text: new TextDecoder('windows-1251').decode(u8), enc: 'Windows-1251' }; }
}

function onFile(side, file) {
  const g = beginInput(side);
  const ta = $(`[data-text="${side}"]`);
  ta.value = '';
  if (!file) { setStatus(side, 'Файл не вибрано'); return; }
  if (/\.(xlsx|xls|xlsm|ods|numbers)$/i.test(file.name)) {
    fail(side, g, `${file.name}: таблиці Excel поки не підтримуються. Збережіть як CSV (Файл → Зберегти як → CSV UTF-8).`);
    return;
  }
  if (file.size > LIMITS.maxBytes) {
    fail(side, g, `${file.name}: завеликий файл, ${(file.size / 1e6).toFixed(1)} МБ (ліміт ${LIMITS.maxBytes / 1e6} МБ)`);
    return;
  }
  setStatus(side, `${file.name}: читаю…`);
  file.arrayBuffer().then((buf) => {
    if (g !== state.gen[side]) return;
    const { text, enc } = decode(buf);
    commit(side, g, text, `${file.name}${enc !== 'UTF-8' ? ' (' + enc + ')' : ''}`);
  }, () => fail(side, g, `${file.name}: не вдалося прочитати файл`));
}

function onPaste(side, value) {
  const g = beginInput(side);
  $(`[data-input="${side}"]`).value = '';
  if (!value.trim()) { setStatus(side, 'Файл не вибрано'); return; }
  if (value.length > LIMITS.maxBytes) { fail(side, g, 'Вставлений текст: завеликий'); return; }
  commit(side, g, value, 'Вставлений текст');
}

// ---------- columns ----------

function colSelect(side, kind, label, headers, value, optional) {
  const s = el('select', { 'data-col': `${side}.${kind}` });
  if (optional) s.append(el('option', { value: '-1', text: '— немає —' }));
  else if (value < 0) s.append(el('option', { value: '-1', text: '— виберіть —' }));
  headers.forEach((h, i) => s.append(el('option', { value: String(i), text: h })));
  s.value = String(value);
  s.addEventListener('change', () => {
    state.maps[side][kind] = Number(s.value);
    invalidateResult();
  });
  return el('label', { class: 'sel' }, label, s);
}

function preview(t) {
  const tbl = el('table');
  tbl.append(el('tr', null, ...t.headers.map((h) => el('th', { text: h }))));
  t.rows.slice(0, 3).forEach((r) => tbl.append(el('tr', null, ...t.headers.map((_, i) => el('td', { text: r.cells[i] ?? '' })))));
  return el('div', { class: 'preview' }, tbl);
}

function renderCols() {
  const ready = !!(state.tables.old && state.tables.new);
  $('#step-cols').hidden = !ready;
  $('#err').hidden = true;
  const box = $('#cols');
  box.replaceChildren();
  if (ready) {
    for (const side of SIDES) {
      const t = state.tables[side], m = state.maps[side];
      box.append(el('div', { class: 'slot' },
        el('h3', { text: SIDE_UA[side] }),
        colSelect(side, 'sku', 'Артикул (SKU)', t.headers, m.sku),
        colSelect(side, 'price', 'Ціна, грн', t.headers, m.price),
        colSelect(side, 'name', 'Назва (необов’язково)', t.headers, m.name, true),
        colSelect(side, 'currency', 'Колонка валюти (якщо є)', t.headers, m.currency, true),
        preview(t)));
    }
  }
  syncButtons();
}

function syncButtons() {
  const ready = !!(state.tables.old && state.tables.new);
  $('#run').disabled = !ready || !$('#uah').checked;
  const has = !!(state.result && state.csv);
  $('#save').disabled = !has;
  $('#astext').disabled = !has;
}

// ---------- compare and render ----------

function run() {
  const err = $('#err');
  err.hidden = true;
  invalidateResult();
  try {
    if (!state.tables.old || !state.tables.new) throw new Error('Потрібні обидва прайси без помилок');
    const alertPct = Number($('#alert').value);
    if (!(alertPct > 0 && alertPct <= 1000)) throw new Error('Поріг різкої зміни: число від 1 до 1000');
    const currencyConfirmed = $('#uah').checked === true;
    state.result = compare(state.tables.old, state.tables.new, { old: { ...state.maps.old }, new: { ...state.maps.new } }, { alertPct, currencyConfirmed });
    state.csv = toReportCSV(state.result);
  } catch (e) {
    invalidateResult();
    err.textContent = e.message;
    err.hidden = false;
    return;
  }
  state.filter = 'problems';
  renderResult();
  $('#step-result').hidden = false;
  syncButtons();
  $('#step-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Needs attention: anything except plain same/up/down, plus sharp changes (they carry a note).
function isProblem(r) { return !['same', 'up', 'down'].includes(r.status) || !!r.note; }

function fmt(n) {
  if (n == null) return '—';
  return n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function renderResult() {
  const { rows, summary, issues, complete } = state.result;
  const banner = $('#complete');
  banner.textContent = complete
    ? `Прочитано всі рядки. Товарів у звіті: ${summary.total}.`
    : `Неповний результат: ${plural(summary.skippedRows, 'рядок пропущено', 'рядки пропущено', 'рядків пропущено')}. Для цих рядків висновків немає, а «новий»/«відсутній» з того боку замінено на «Не підтверджено». Перелік — нижче і у звіті.`;
  banner.className = 'banner ' + (complete ? 'ok' : 'warn');

  const chips = $('#chips');
  chips.replaceChildren();
  const problems = rows.filter(isProblem).length;
  const mk = (key, label, count) => {
    const b = el('button', { type: 'button', class: 'chip', 'aria-pressed': String(state.filter === key), 'data-filter': key }, label, el('b', { text: String(count) }));
    b.addEventListener('click', () => { state.filter = key; renderResult(); });
    chips.append(b);
  };
  mk('problems', 'Потребують уваги', problems);
  mk('all', 'Усі', rows.length);
  ORDER.forEach((s) => { if (summary[s]) mk(s, STATUS_UA[s], summary[s]); });

  const ul = $('#issues');
  ul.replaceChildren();
  issues.slice(0, 20).forEach((i) => ul.append(el('li', { text: i.msg })));
  if (issues.length > 20) ul.append(el('li', { text: `…і ще ${issues.length - 20} (повний перелік — у звіті)` }));

  const list = $('#list');
  list.replaceChildren();
  const shown = rows.filter((r) => state.filter === 'all' ? true : state.filter === 'problems' ? isProblem(r) : r.status === state.filter);
  shown.slice(0, SHOW_MAX).forEach((r) => {
    let prices = `${fmt(r.oldPrice)} → ${fmt(r.newPrice)} грн`;
    if (r.diff != null && r.diff !== 0) prices += `  (${r.diff > 0 ? '+' : ''}${fmt(r.diff)} грн, ${r.pct > 0 ? '+' : ''}${fmt(r.pct)}%)`;
    list.append(el('article', { class: 'item' },
      el('div', { class: 'head' }, el('span', { class: 'sku', text: r.sku }), el('span', { class: `tag s-${r.status}`, text: STATUS_UA[r.status] })),
      r.name ? el('div', { class: 'name', text: r.name }) : null,
      el('div', { class: 'prices', text: prices }),
      r.note ? el('div', { class: 'note', text: r.note }) : null));
  });
  if (!shown.length) list.append(el('p', { class: 'hint', text: 'Тут нічого немає.' }));
  const more = $('#more');
  more.hidden = shown.length <= SHOW_MAX;
  more.textContent = `Показано перші ${SHOW_MAX} з ${shown.length}. Усі рядки — у звіті CSV.`;
}

// ---------- export ----------

function reportName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `price-guard-report-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.csv`;
}

// a[download] only. Result bytes are never sent to window.parent, opener or any other window
// (owner order COORD-002). The page cannot know whether the browser actually saved the file,
// so it never claims success.
function save(name, mime, bytes) {
  try {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return true;
  } catch (_) {
    return false;
  }
}

function onSave() {
  if (!state.result || !state.csv) return;
  const name = reportName();
  const asked = save(name, 'text/csv;charset=utf-8', new TextEncoder().encode(state.csv));
  const hint = $('#savehint');
  hint.hidden = false;
  hint.textContent = asked
    ? `Браузеру передано файл «${name}». Перевірте «Завантаження». Якщо файлу немає (у вбудованому перегляді завантаження блокуються), натисніть «Показати як текст».`
    : 'Браузер не дозволив завантаження. Натисніть «Показати як текст» і скопіюйте звіт.';
}

function onText() {
  if (!state.result || !state.csv) return;
  const t = $('#text');
  t.value = state.csv.replace(/^﻿/, '');
  t.hidden = false;
  t.focus();
  t.select();
}

function init() {
  for (const side of SIDES) {
    $(`[data-input="${side}"]`).addEventListener('change', (e) => onFile(side, e.target.files[0]));
    $(`[data-paste="${side}"]`).addEventListener('click', () => {
      const ta = $(`[data-text="${side}"]`);
      ta.hidden = !ta.hidden;
      if (!ta.hidden) ta.focus();
    });
    $(`[data-text="${side}"]`).addEventListener('input', (e) => onPaste(side, e.target.value));
  }
  $('#demo').addEventListener('click', () => {
    for (const side of SIDES) {
      const g = beginInput(side);
      $(`[data-input="${side}"]`).value = '';
      $(`[data-text="${side}"]`).value = '';
      commit(side, g, side === 'old' ? DEMO_OLD : DEMO_NEW, side === 'old' ? 'demo/old.csv' : 'demo/new.csv');
    }
    $('#step-cols').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#alert').addEventListener('input', invalidateResult);
  $('#uah').addEventListener('change', () => { invalidateResult(); syncButtons(); });
  $('#run').addEventListener('click', run);
  $('#save').addEventListener('click', onSave);
  $('#astext').addEventListener('click', onText);
  syncButtons();
}

init();
