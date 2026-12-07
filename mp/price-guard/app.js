// Price Guard UI (YUVI-MP-001). Local only: no network, no storage, no AI.
import { parseCSV, guessColumns, compare, toReportCSV, STATUS_UA, LIMITS } from './engine.js';
import { DEMO_OLD, DEMO_NEW } from './demo/demo-data.js';

const $ = (s, r = document) => r.querySelector(s);
const SIDE_UA = { old: 'Старий прайс', new: 'Новий прайс' };
const ORDER = ['up', 'down', 'invalid', 'duplicate', 'ambiguous', 'new', 'missing', 'same'];
const SHOW_MAX = 300;

// Ukrainian plural: 1 рядок, 2 рядки, 5 рядків.
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} ${one}`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

const state = { tables: { old: null, new: null }, names: { old: '', new: '' }, result: null, filter: 'problems', csv: '' };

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

// Decode bytes: UTF-8 first; if it is clearly not UTF-8, fall back to Windows-1251 (common for UA exports).
function decode(buf) {
  const u8 = new Uint8Array(buf);
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(u8), enc: 'UTF-8' }; }
  catch (_) { return { text: new TextDecoder('windows-1251').decode(u8), enc: 'Windows-1251' }; }
}

function load(side, text, label) {
  try {
    const t = parseCSV(text);
    if (!t.headers.length || !t.rows.length) throw new Error('У файлі немає рядків з даними');
    state.tables[side] = t;
    state.names[side] = label;
    const d = t.delimiter === '\t' ? 'TAB' : t.delimiter;
    setStatus(side, `${label}: ${plural(t.rows.length, 'рядок', 'рядки', 'рядків')}, ${plural(t.headers.length, 'колонка', 'колонки', 'колонок')}, роздільник «${d}»` + (t.warnings.length ? ` · попереджень: ${t.warnings.length}` : ''), 'ok');
  } catch (e) {
    state.tables[side] = null;
    setStatus(side, `${label}: ${e.message}`, 'err');
  }
  state.result = null;
  $('#step-result').hidden = true;
  renderCols();
}

function readFile(side, file) {
  if (!file) return;
  if (file.size > LIMITS.maxBytes) { setStatus(side, `Файл завеликий: ${(file.size / 1e6).toFixed(1)} МБ (ліміт ${LIMITS.maxBytes / 1e6} МБ)`, 'err'); return; }
  if (/\.xlsx?$/i.test(file.name)) { setStatus(side, 'XLSX поки не підтримується. Збережіть таблицю як CSV (Файл → Зберегти як → CSV UTF-8).', 'err'); return; }
  setStatus(side, 'Читаю…');
  file.arrayBuffer().then((buf) => {
    const { text, enc } = decode(buf);
    load(side, text, `${file.name}${enc !== 'UTF-8' ? ' (' + enc + ')' : ''}`);
  }, () => setStatus(side, 'Не вдалося прочитати файл', 'err'));
}

function colSelect(side, kind, label, headers, value, optional) {
  const s = el('select', { 'data-col': `${side}.${kind}` });
  if (optional) s.append(el('option', { value: '-1', text: '— немає —' }));
  else if (value < 0) s.append(el('option', { value: '-1', text: '— виберіть —' }));
  headers.forEach((h, i) => s.append(el('option', { value: String(i), text: h })));
  s.value = String(value);
  return el('label', { class: 'sel' }, label, s);
}

function preview(t) {
  const tbl = el('table');
  tbl.append(el('tr', null, ...t.headers.map((h) => el('th', { text: h }))));
  t.rows.slice(0, 3).forEach((r) => tbl.append(el('tr', null, ...t.headers.map((_, i) => el('td', { text: r.cells[i] ?? '' })))));
  return el('div', { class: 'preview' }, tbl);
}

function renderCols() {
  const ready = state.tables.old && state.tables.new;
  $('#step-cols').hidden = !ready;
  if (!ready) return;
  const box = $('#cols');
  box.replaceChildren();
  for (const side of ['old', 'new']) {
    const t = state.tables[side];
    const g = guessColumns(t.headers);
    box.append(el('div', { class: 'slot' },
      el('h3', { text: SIDE_UA[side] }),
      colSelect(side, 'sku', 'Артикул (SKU)', t.headers, g.sku),
      colSelect(side, 'price', 'Ціна, грн', t.headers, g.price),
      colSelect(side, 'name', 'Назва (необов’язково)', t.headers, g.name, true),
      preview(t)));
  }
  $('#err').hidden = true;
}

function readMap() {
  const m = { old: {}, new: {} };
  document.querySelectorAll('[data-col]').forEach((s) => {
    const [side, kind] = s.dataset.col.split('.');
    m[side][kind] = Number(s.value);
  });
  return m;
}

function run() {
  const err = $('#err');
  err.hidden = true;
  try {
    const alertPct = Math.max(1, Number($('#alert').value) || 30);
    state.result = compare(state.tables.old, state.tables.new, readMap(), { alertPct });
    state.csv = toReportCSV(state.result);
    state.filter = 'problems';
    renderResult();
    $('#step-result').hidden = false;
    $('#text').hidden = true;
    $('#savehint').hidden = true;
    $('#step-result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
}

// Needs attention: anything except plain same/up/down, plus sharp changes (they carry a note).
function isProblem(r) { return !['same', 'up', 'down'].includes(r.status) || !!r.note; }

function fmt(n) {
  if (n == null) return '—';
  return n.toLocaleString('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function renderResult() {
  const { rows, summary, issues } = state.result;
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
  if (issues.length > 20) ul.append(el('li', { text: `…і ще ${issues.length - 20} попереджень (повний перелік рядків — у звіті)` }));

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

function reportName() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `price-guard-report-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.csv`;
}

// Contract yuvi.mp/v0 §5: try a[download]; inside an iframe also offer the bytes to the host.
function save(name, mime, bytes) {
  let tried = false;
  try {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    tried = true;
  } catch (_) { /* blocked */ }
  let inFrame = false;
  try { inFrame = window.self !== window.top; } catch (_) { inFrame = true; }
  if (inFrame) {
    try { window.parent.postMessage({ type: 'yuvi.mp.save/v0', name, mime, bytes }, '*'); } catch (_) { /* host absent */ }
  }
  return { tried, inFrame };
}

function onSave() {
  const bytes = new TextEncoder().encode(state.csv);
  const r = save(reportName(), 'text/csv;charset=utf-8', bytes);
  const hint = $('#savehint');
  hint.hidden = false;
  hint.textContent = r.inFrame
    ? 'Якщо файл не з’явився (у вбудованому перегляді завантаження можуть бути заблоковані), натисніть «Показати як текст» і скопіюйте звіт.'
    : 'Звіт збережено у «Завантаження». Відкривайте в Excel або Google Таблицях.';
}

function onText() {
  const t = $('#text');
  t.value = state.csv.replace(/^﻿/, '');
  t.hidden = false;
  t.focus();
  t.select();
}

function init() {
  for (const side of ['old', 'new']) {
    $(`[data-input="${side}"]`).addEventListener('change', (e) => readFile(side, e.target.files[0]));
    $(`[data-paste="${side}"]`).addEventListener('click', () => {
      const ta = $(`[data-text="${side}"]`);
      ta.hidden = !ta.hidden;
      if (!ta.hidden) ta.focus();
    });
    $(`[data-text="${side}"]`).addEventListener('input', (e) => {
      const v = e.target.value;
      if (v.trim()) load(side, v, 'Вставлений текст');
    });
  }
  $('#demo').addEventListener('click', () => {
    load('old', DEMO_OLD, 'demo/old.csv');
    load('new', DEMO_NEW, 'demo/new.csv');
    $('#step-cols').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#run').addEventListener('click', run);
  $('#save').addEventListener('click', onSave);
  $('#astext').addEventListener('click', onText);
}

init();
