// Owner design editor. Loaded only when the server says the signed-in user is the owner (rpc is_owner).
// It edits the same PageSpec the site renders; every change is a validated patch (patch.js). No code can be injected.
import { h, L, t, LANG, BASE, ownerKV, store, renderPage, findComp, specHash, mergeGlobal, STYLE_KEYS, icon } from "./core.js?v=626a446cfe";
import { clone, applyPatch, applyGlobal, parseCommand, countType, TEXT_PROPS, LINK_PROPS, ADDABLE, CONTAINERS } from "./patch.js?v=626a446cfe";
import { checkSpec, contrast, SURFACES, TEXT, ACTION } from "./ds/conformance.js?v=626a446cfe";

const PAGES = ["home", "account", "owner"];
const DEVICES = [["390", 390], ["820", 820], ["1280", 1280]];   // preview widths, px
const TN = { hero: ["hero blocks", "головні блоки"], section: ["sections", "секції"], heading: ["headings", "заголовки"], text: ["texts", "тексти"], button: ["buttons", "кнопки"],
  grid: ["grids", "сітки"], card: ["cards", "картки"], image: ["images", "зображення"], tool: ["tools", "інструменти"], footer: ["footers", "підвали"] };
const tn = ty => L(...(TN[ty] || [ty, ty]));
let S = null;

export function attach({ page, spec, approvedSpec = spec, global, source, root }) {
  // R3: the global design has two records. "uvt.global" is the APPROVED global design (also every existing record, as it is:
  // nothing is migrated). "uvt.global.draft" holds unapproved global changes. Pages outside the editor always render the
  // approved one; the draft is shown only while editing and becomes approved only through approve() after the check of all pages.
  const approvedG = clone(global || { tokens: {}, typeStyles: {} });
  // R3+: the same split for the page: S.spec is the working draft, S.approvedSpec what the page shows outside the editor
  S = { page, root, source, spec: clone(spec), approvedSpec: clone(approvedSpec), global: clone(approvedG), globalApproved: approvedG, gdraft: false, base: null, sel: null, on: false, busy: false,
    hist: [], fut: [], scope: "el", rec: null, saveT: 0, status: "", others: null, pending: null };
  S.base = mergeGlobal(clone(approvedSpec), approvedG);
  ownerKV.get("uvt.global.draft").then(d => { if (d?.global && !S.hist.length) { S.global = clone(d.global); S.gdraft = gDiff(); if (S.on) rerender(); } }).catch(() => {});
  loadRec().catch(() => setStatus(L("Version history not loaded yet; saving will retry.", "Історію версій ще не завантажено; збереження спробує ще раз.")));
  const fab = h("button", { class: "ed-fab", onclick: () => toggle() }, icon("edit"), fabLabel());
  S.fab = fab; S.bar = h("div", { class: "ed-bar hidden", role: "dialog", "aria-label": "editor" });
  document.body.append(fab, S.bar);
  root.addEventListener("click", onClick, true);
  addEventListener("scroll", placeHandles, { passive: true }); addEventListener("resize", placeHandles);
  window.YS_EDITOR = S;                                            // for tests and debugging
}

// the owner's version record must be read successfully before anything is written back (never overwrite history with an empty record)
async function loadRec() {
  if (S.rec) return S.rec;
  const r = await ownerKV.get("uvt.page." + S.page);                 // throws on network/permission errors
  S.rec = r || { versions: [], approved: null, draft: null }; return S.rec;
}
function toggle(on = !S.on) {
  S.on = on; document.body.classList.toggle("ed-on", on); S.bar.classList.toggle("hidden", !on);
  S.fab.replaceChildren(icon(on ? "check" : "edit"), on ? L("Done", "Готово") : fabLabel());
  if (!on) { S.sel = null; clearHandles(); }
  rerender();
}
// outside the editor the page shows the approved state; the button says when an unapproved draft is waiting
const hasDraft = () => JSON.stringify(S.spec) !== JSON.stringify(S.approvedSpec) || gDiff();
const fabLabel = () => hasDraft() ? L("Edit · draft", "Редагувати · чернетка") : L("Edit", "Редагувати");
const gDiff = () => JSON.stringify(S.global) !== JSON.stringify(S.globalApproved);
const display = () => S.on ? mergeGlobal(S.spec, S.global) : mergeGlobal(S.approvedSpec, S.globalApproved);   // drafts are visible only while editing
let rT = 0;
function rerender(now = true) {
  clearTimeout(rT);
  const go = async () => { await renderPage(display(), S.root, { editing: S.on }); markSel(); panel(); };
  if (now) go(); else rT = setTimeout(go, 60);
}

// ---------- history
function commit(spec, global = S.global, label = "") {
  if (S.busy) { setStatus(L("Approval in progress; the change was not applied.", "Триває затвердження; зміну не застосовано.")); return; }
  S.hist.push({ spec: S.spec, global: S.global }); if (S.hist.length > 100) S.hist.shift(); S.fut = [];
  S.spec = spec; S.global = global; S.lastLabel = label;
  if (S.sel && !findComp(S.spec, S.sel)) S.sel = null;
  rerender(); scheduleSave(global !== S.hist[S.hist.length - 1].global);
}
function undo() { if (S.busy) return; const p = S.hist.pop(); if (!p) return; S.fut.push({ spec: S.spec, global: S.global }); const g = p.global !== S.global; S.spec = p.spec; S.global = p.global; rerender(); scheduleSave(g); }
function redo() { if (S.busy) return; const n = S.fut.pop(); if (!n) return; S.hist.push({ spec: S.spec, global: S.global }); const g = n.global !== S.global; S.spec = n.spec; S.global = n.global; rerender(); scheduleSave(g); }
function tryPatch(ops, label) {
  try {
    const pageOps = ops.filter(o => !o.global), globOps = ops.filter(o => o.global);
    commit(pageOps.length ? applyPatch(S.spec, pageOps) : S.spec, globOps.length ? applyGlobal(S.global, globOps) : S.global, label);
  } catch (e) { setStatus(L("Error: ", "Помилка: ") + e.message); }
}

// ---------- autosave (draft) to the owner store + local backup
let globalDirty = false;
function scheduleSave(g) {
  globalDirty = globalDirty || g; store.set("ys.draft." + S.page, S.spec); setStatus(L("Saving…", "Збереження…"));
  clearTimeout(S.saveT); S.saveT = setTimeout(saveNow, 1000);
}
async function saveNow() {
  try {
    const rec = await loadRec(); rec.draft = S.spec; rec.draftAt = new Date().toISOString(); S.rec = rec;
    await ownerKV.set("uvt.page." + S.page, rec);
    if (globalDirty) {                                             // R3: unapproved global changes go to the draft record only
      await ownerKV.set("uvt.global.draft", gDiff() ? { global: S.global, at: new Date().toISOString(), base: await specHash(S.globalApproved) } : { global: null, cleared: new Date().toISOString() });   // a record, never a bare null
      S.gdraft = gDiff(); globalDirty = false;
    }
    S.source = "draft"; setStatus(L("Draft saved ", "Чернетку збережено ") + new Date().toLocaleTimeString().slice(0, 5));
  } catch (e) { setStatus(L("Not saved: ", "Не збережено: ") + e.message); }
}
function setStatus(x) { S.status = x; const el = S.bar.querySelector("[data-status]"); if (el) el.textContent = x; }

// ---------- selection, drag to move, drag to resize
function onClick(e) {
  if (!S.on) return; const el = e.target.closest("[data-cid]"); if (!el || !S.root.contains(el)) return;
  e.preventDefault(); e.stopPropagation(); S.sel = el.dataset.cid; S.scope = "el"; S.pending = null; markSel(); panel();
}
const selEl = () => S.sel ? S.root.querySelector(`[data-cid="${CSS.escape(S.sel)}"]`) : null;
function markSel() { for (const x of S.root.querySelectorAll(".ed-sel")) x.classList.remove("ed-sel"); const el = selEl(); if (el && S.on) el.classList.add("ed-sel"); placeHandles(); }
function clearHandles() { for (const x of document.querySelectorAll(".ed-handle,.ed-ghost")) x.remove(); }
function placeHandles() {
  clearHandles(); const el = selEl(); if (!el || !S.on) return;
  const r = el.getBoundingClientRect(), sx = scrollX, sy = scrollY;
  const mv = h("button", { class: "ed-handle", "aria-label": L("Drag to move", "Перетягніть, щоб перемістити"), style: `left:${r.left + sx - 10}px;top:${r.top + sy - 10}px;cursor:grab` }, "✥");
  const rs = h("button", { class: "ed-handle", "aria-label": L("Drag to resize", "Перетягніть, щоб змінити розмір"), style: `left:${r.right + sx - 20}px;top:${r.bottom + sy - 20}px;cursor:nwse-resize` }, "⤡");
  document.body.append(mv, rs); dragMove(mv, el); dragResize(rs, el);
}
function dragMove(handle, el) {
  handle.onpointerdown = e => {
    e.preventDefault(); handle.setPointerCapture(e.pointerId);
    const f = findComp(S.spec, S.sel); if (!f) return;
    const sibs = f.list.map(c => S.root.querySelector(`[data-cid="${CSS.escape(c.id)}"]`));
    const ghost = h("div", { class: "ed-ghost" }); document.body.append(ghost); let to = f.i;
    handle.onpointermove = m => {
      let best = 0, bd = Infinity;
      sibs.forEach((s, i) => { if (!s) return; const r = s.getBoundingClientRect(); const d = Math.hypot(m.clientX - (r.left + r.width / 2), m.clientY - (r.top + r.height / 2)); if (d < bd) { bd = d; best = i; } });
      const r = sibs[best].getBoundingClientRect(), sameRow = Math.abs(m.clientY - (r.top + r.height / 2)) < r.height / 3;
      const before = sameRow ? m.clientX < r.left + r.width / 2 : m.clientY < r.top + r.height / 2;
      to = before ? best : best + 1; if (to > f.i) to--;                           // index after removal
      const y = (before ? r.top : r.bottom) + scrollY; ghost.style.cssText = `left:${r.left + scrollX}px;top:${y - 2}px;width:${r.width}px`;
    };
    handle.onpointerup = () => { handle.onpointermove = handle.onpointerup = null; ghost.remove(); if (to !== f.i) tryPatch([{ op: "move", id: S.sel, to }], "move"); else placeHandles(); };
  };
}
function dragResize(handle, el) {
  handle.onpointerdown = e => {
    e.preventDefault(); handle.setPointerCapture(e.pointerId);
    const r0 = el.getBoundingClientRect(), pw = el.parentElement.getBoundingClientRect().width || r0.width, x0 = e.clientX, y0 = e.clientY; let w = null, mh = null;
    handle.onpointermove = m => {
      w = Math.max(20, Math.min(100, Math.round((r0.width + m.clientX - x0) / pw * 20) * 5));
      mh = Math.max(0, Math.min(640, Math.round((r0.height + m.clientY - y0) / 8) * 8));
      el.style.width = w + "%"; el.style.minHeight = mh + "px"; handle.style.left = (el.getBoundingClientRect().right + scrollX - 20) + "px"; handle.style.top = (el.getBoundingClientRect().bottom + scrollY - 20) + "px";
    };
    handle.onpointerup = () => { handle.onpointermove = handle.onpointerup = null; if (w == null) return;
      const ops = [{ op: "style", id: S.sel, key: "width", value: w }]; if (Math.abs(mh - r0.height) > 8) ops.push({ op: "style", id: S.sel, key: "minHeight", value: mh });
      tryPatch(ops, "resize"); };
  };
}

// ---------- style change through the chosen scope
function setStyle(key, value) {
  const c = findComp(S.spec, S.sel)?.c; if (!c) return;
  if (S.scope === "el") return tryPatch([{ op: "style", id: c.id, key, value }], key);
  if (S.scope === "page") return tryPatch([{ op: "typeStyle", type: c.type, key, value }], key);
  S.pending = { ...(S.pending || {}), [key]: value }; panel();                   // all pages: staged, applied only after the impact preview
}
async function othersCount(type) {
  if (!S.others) { S.others = {}; await Promise.all(PAGES.filter(p => p !== S.page).map(async p => { try { S.others[p] = await (await fetch(BASE + "specs/" + p + ".json")).json(); } catch {} })); }
  return Object.values(S.others).reduce((n, sp) => n + countType(sp, type), 0);
}

// ---------- panel
const sb = (label, on, attrs = {}) => h("button", { class: "sbtn" + (attrs.on ? " on" : ""), type: "button", onclick: on, ...attrs, on: null }, label);
function row(label, ...kids) { return h("div", { class: "row" }, h("label", {}, label), ...kids); }
function sel(val, opts, on) { return h("select", { onchange: e => on(e.target.value) }, opts.map(([v, l]) => h("option", { value: v, selected: String(v) === String(val) }, l))); }
function range(val, [a, b], on, step = 1) { const o = h("output", {}, val ?? "—"); const i = h("input", { type: "range", min: a, max: b, step, value: val ?? a,
  oninput: e => { o.textContent = e.target.value; }, onchange: e => on(+e.target.value) }); return [i, o]; }
// R2: palette swatches for the role first; "Other" keeps the free colour of a draft (D-06), checked before approval
function color(val, on, role = TEXT) {
  const sw = role.map(c => h("button", { type: "button", class: "sbtn sw" + (String(val).toLowerCase() === c ? " on" : ""), title: c, "aria-label": c, style: `--sw:${c}`, onclick: () => on(c) }));
  const other = h("input", { type: "color", value: val || "#000000", title: L("Other colour (checked before approval)", "Інший колір (перевіряється перед затвердженням)"), onchange: e => on(e.target.value) });
  return [...sw, other, sb("∅", () => on(null), { title: L("Clear", "Очистити") })];
}
function conformanceBox() {
  const list = [...checkSpec(S.spec, S.global, { page: S.page }), ...(S.lastConflicts || [])];
  const gnote = S.gdraft || gDiff() ? h("p", { class: "note", "data-gdraft": "1" }, L("Global design: unapproved draft (shown only while editing; other pages keep the approved one). ", "Глобальний дизайн: незатверджена чернетка (видно лише під час редагування; інші сторінки показують затверджений). "),
    sb(L("Cancel global draft", "Скасувати глобальну чернетку"), cancelGlobalDraft)) : null;
  if (!list.length) return h("div", {}, gnote, h("p", { class: "note", "data-conformance": "0" }, L("Design check: no conflicts.", "Перевірка дизайну: конфліктів немає.")));
  return h("div", { class: "ed-conf", "data-conformance": String(list.length) }, gnote,
    h("p", { class: "err" }, L(`Design check: ${list.length} conflict(s). The draft is kept; approval waits until they are fixed.`, `Перевірка дизайну: конфліктів ${list.length}. Чернетку збережено; затвердження чекає виправлення.`)),
    h("ul", { class: "note" }, list.slice(0, 10).map(x => h("li", {}, `${x.where} · ${x.key} ${x.value}${x.fix ? " → " + (x.fix.value ?? "—") : ""} (${x.rule})`))),
    h("div", { class: "row" }, sb(L("Fix all in the draft", "Виправити все в чернетці"), () => { const { sp, g } = fixAllCandidate(); S.lastConflicts = null; commit(sp, g, "design-fix"); }),
      sb(L("Preview the fix", "Переглянути виправлення"), () => { try { const { sp, g } = fixAllCandidate(); preview({ before: display(), after: mergeGlobal(sp, g) }); } catch (e) { setStatus(e.message); } })));
}
function panel() {
  if (!S.on) return;
  const c = S.sel ? findComp(S.spec, S.sel)?.c : null;
  const st = c ? (S.scope === "el" ? c.style || {} : { ...((S.scope === "page" ? S.spec.typeStyles : S.global.typeStyles)?.[c.type] || {}), ...(S.scope === "global" ? S.pending || {} : {}) }) : {};
  const top = h("div", { class: "row" },
    sb("↶", undo, { disabled: !S.hist.length, "aria-label": "undo" }), sb("↷", redo, { disabled: !S.fut.length, "aria-label": "redo" }),
    DEVICES.map(([i, w]) => sb(i, () => preview({ cur: display() }, w), { "aria-label": `preview ${w}px` })),
    sb(L("Before / after", "До / після"), () => preview({ before: S.base, after: display() })),
    sb(L("Approve version", "Затвердити версію"), approve), h("span", { class: "note", "data-status": "" }, S.status || (S.source === "public" ? L("Public version", "Публічна версія") : S.source)));
  const parts = [top];
  if (c) {
    parts.push(h("div", { class: "row" }, h("b", {}, c.type), h("span", { class: "note" }, c.id), sb("✕", () => { S.sel = null; markSel(); panel(); }, { "aria-label": "deselect" })));
    parts.push(row(L("Apply to", "Застосувати до"), h("div", { class: "seg" },
      [["el", L("This element", "Цей елемент")], ["page", L(`All ${tn(c.type)} on this page`, `Усі ${tn(c.type)} на цій сторінці`)], ["global", L(`All ${tn(c.type)} on all pages`, `Усі ${tn(c.type)} на всіх сторінках`)]]
        .map(([k, l]) => h("button", { type: "button", "aria-pressed": String(S.scope === k), onclick: () => { S.scope = k; S.pending = null; panel(); highlight(c.type, k); } }, l)))));
    if (S.scope !== "el") parts.push(impact(c));
    for (const k of TEXT_PROPS[c.type] || []) {
      const v = c.props?.[k]; const cur = v && typeof v === "object" ? v[LANG] ?? "" : v ?? "";
      parts.push(row(`${k} (${LANG.toUpperCase()})`, h("textarea", { rows: 2, style: "flex:1", onchange: e => tryPatch([{ op: "prop", id: c.id, key: k, lang: LANG, value: e.target.value }], k) }, cur)));
    }
    for (const k of LINK_PROPS[c.type] || []) parts.push(row(k, h("input", { type: "text", value: c.props?.[k] || "", style: "flex:1", onchange: e => tryPatch([{ op: "prop", id: c.id, key: k, value: e.target.value.trim() }], k) })));
    parts.push(row(L("Text colour", "Колір тексту"), ...color(st.color, v => setStyle("color", v), c.type === "button" ? [...TEXT, "#000000"] : TEXT)),
      row(L("Background", "Фон"), ...color(st.background, v => setStyle("background", v), c.type === "button" ? [...SURFACES, ...ACTION] : SURFACES)));
    parts.push(row(L("Font size", "Розмір шрифту"), ...range(st.fontSize, STYLE_KEYS.fontSize, v => setStyle("fontSize", v))));
    parts.push(row(L("Weight", "Товщина"), sel(st.fontWeight ?? "", [["", "—"], [400, "400"], [600, "600"], [700, "700"], [800, "800"]], v => setStyle("fontWeight", v ? +v : null)),
      sel(st.fontFamily ?? "", [["", L("Font", "Шрифт")], ["system", "System"], ["serif", "Serif"], ["mono", "Mono"], ["rounded", "Rounded"]], v => setStyle("fontFamily", v || null))));
    parts.push(row(L("Align", "Вирівнювання"), ...["left", "center", "right"].map(a => sb({ left: "⟸", center: "≡", right: "⟹" }[a], () => setStyle("textAlign", a), { on: st.textAlign === a }))));
    parts.push(row(L("Padding", "Відступ"), ...range(st.padding, STYLE_KEYS.padding, v => setStyle("padding", v))), row(L("Radius", "Заокруглення"), ...range(st.radius, STYLE_KEYS.radius, v => setStyle("radius", v))));
    parts.push(row(L("Width %", "Ширина %"), ...range(st.width, STYLE_KEYS.width, v => setStyle("width", v), 5)), row(L("Min height", "Мін. висота"), ...range(st.minHeight, STYLE_KEYS.minHeight, v => setStyle("minHeight", v), 8)));
    parts.push(row(L("Shadow", "Тінь"), sel(st.shadow ?? "none", [["none", "—"], ["s", "S"], ["m", "M"], ["l", "L"]], v => setStyle("shadow", v)),
      L("Border", "Рамка"), sel(st.border ?? "none", [["none", "—"], ["line", L("line", "лінія")], ["accent", L("accent", "акцент")]], v => setStyle("border", v)),
      L("Animation", "Анімація"), sel(st.animation ?? "none", [["none", "—"], ["fade", "fade"], ["rise", "rise"]], v => setStyle("animation", v))));
    parts.push(row(L("Hidden", "Приховано"), h("input", { type: "checkbox", checked: !!st.hidden, onchange: e => setStyle("hidden", e.target.checked) })));
    const f = findComp(S.spec, c.id);
    parts.push(h("div", { class: "row" }, sb("↑", () => tryPatch([{ op: "move", id: c.id, to: f.i - 1 }], "up"), { disabled: f.i === 0 }),
      sb("↓", () => tryPatch([{ op: "move", id: c.id, to: f.i + 1 }], "down"), { disabled: f.i === f.list.length - 1 }),
      sb(L("Duplicate", "Дублювати"), () => tryPatch([{ op: "dup", id: c.id }], "dup")), sb(L("Group with next", "Згрупувати з наступним"), () => tryPatch([{ op: "group", id: c.id }], "group")),
      sb(L("Remove", "Видалити"), () => tryPatch([{ op: "remove", id: c.id }], "remove"))));
  } else {
    parts.push(h("p", { class: "note" }, L("Tap any element to select it. Theme below changes all pages (after the impact preview).", "Торкніться елемента, щоб вибрати. Тема нижче змінює всі сторінки (після попереднього перегляду впливу).")));
    const tk = { ...(S.global.tokens || {}) };
    const tok = (k, v) => tryPatch([{ op: "token", key: k, value: v, global: true }], "theme");
    parts.push(row(L("Accent", "Акцент"), ...color(tk.accent, v => tok("accent", v), ACTION)), row(L("Background", "Фон"), ...color(tk.bg, v => tok("bg", v), ["#000000"])), row(L("Text", "Текст"), ...color(tk.fg, v => tok("fg", v), ["#ffffff"])));
    parts.push(row(L("Corner radius", "Заокруглення"), ...range(tk.radius, [0, 40], v => tok("radius", v))), row(L("Font", "Шрифт"), sel(tk.font ?? "", [["", "—"], ["system", "System"], ["serif", "Serif"], ["mono", "Mono"], ["rounded", "Rounded"]], v => tok("font", v || null))));
  }
  const addT = h("select", {}, Object.keys(ADDABLE).map(k => h("option", { value: k }, k)));
  parts.push(row(L("Add", "Додати"), addT, sb("+", () => {
    const into = c && CONTAINERS.includes(c.type) && c.type !== "hero" ? c.id : null;
    tryPatch([{ op: "insert", ...(into ? { into } : { after: c?.id || null }), comp: { type: addT.value } }], "add");
  })));
  parts.push(commandBox(c));
  parts.push(conformanceBox());
  S.bar.replaceChildren(...parts);
}
function highlight(type, scope) { for (const x of S.root.querySelectorAll(".ed-hit")) x.classList.remove("ed-hit"); if (scope !== "el") for (const x of S.root.querySelectorAll(`[data-type="${type}"]`)) x.classList.add("ed-hit"); }
function impact(c) {
  const here = countType(S.spec, c.type), box = h("div", { class: "row note" });
  if (S.scope === "page") box.append(L(`Changes ${here} ${tn(c.type)} on this page (highlighted).`, `Змінить ${tn(c.type)} на цій сторінці: ${here} (підсвічено).`));
  else othersCount(c.type).then(n => {
    box.append(L(`Will change ${here} here + ${n} on other pages. `, `Змінить ${here} тут + ${n} на інших сторінках. `));
    if (S.pending) box.append(sb(L("Apply to all pages", "Застосувати на всіх сторінках"), () => { const p = S.pending; S.pending = null; tryPatch(Object.entries(p).map(([key, value]) => ({ op: "typeStyle", type: c.type, key, value, global: true })), "global"); }),
      sb(L("Cancel", "Скасувати"), () => { S.pending = null; panel(); }));
    else box.append(L("Change a property below, then confirm.", "Змініть властивість нижче, потім підтвердіть."));
  });
  return box;
}

// ---------- preview frames (device sizes, before/after). Same-origin iframes render a spec from window.YS_PREVIEW.
function preview(specs, width) {
  window.YS_PREVIEW = specs;
  const pv = h("div", { class: "ed-pv", role: "dialog" });
  const close = h("button", { class: "btn primary", onclick: () => pv.remove() }, L("Close", "Закрити"));
  const names = Object.keys(specs), avail = innerWidth - 24;
  const w = width || Math.min(1280, Math.max(320, names.length > 1 ? (avail >= 760 ? (avail - 10) / 2 : avail) : avail));
  const scale = Math.min(1, (names.length > 1 && avail >= 760 ? (avail - 10) / 2 : avail) / w), hgt = Math.round((innerHeight * 0.8) / scale);
  const frames = names.map(n => h("figure", {}, h("div", { class: "fw", style: `width:${Math.round(w * scale)}px;height:${Math.round(hgt * scale)}px` },
    h("iframe", { src: location.pathname + "#ys-preview=" + n, style: `width:${w}px;height:${hgt}px;transform:scale(${scale})`, title: n })),
    h("figcaption", {}, n === "before" ? L("Before (approved/public)", "До (затверджене/публічне)") : n === "after" ? L("After (current draft)", "Після (поточна чернетка)") : `${w}px`)));
  pv.append(close, h("div", { class: "frames" }, frames)); document.body.append(pv);
  return pv;
}

// ---------- versions
// R3: the state another page really shows after approval = its approved private version (or the public spec) + the global design
async function approvedSpecOf(p) {
  let spec = null;
  try { const r = await ownerKV.get("uvt.page." + p); spec = (r?.versions || []).find(v => v.v === r.approved)?.spec || null; } catch (e) { throw new Error(p + ": " + e.message); }
  if (!spec?.components) spec = await (await fetch(BASE + "specs/" + p + ".json", { cache: "no-cache" })).json();
  return spec;
}
// every page that the global draft would change, checked with the draft global design. This page is checked twice: its
// current approved version (in case only the global write succeeds) and the draft being approved.
async function checkAllPages(g) {
  const out = [];
  for (const p of PAGES) {
    const specs = p === S.page ? [["approved", await approvedSpecOf(p)]] : [["", await approvedSpecOf(p)]];
    for (const [tag, sp] of specs) for (const x of checkSpec(sp, g, { page: p })) out.push({ ...x, where: `${p}${tag ? " (" + tag + ")" : ""} · ${x.where}`, fix: x.fix?.global ? x.fix : null });
  }
  return out;
}
// R3: DOM check of the draft as it is really rendered (computed colours, sizes, overlaps), in the current variant and width
export function domAudit(root = S.root) {
  const out = [], px = v => parseFloat(v) || 0;
  const rgb = c => { const m = (c.match(/[\d.]+/g) || []).map(Number); return m.length >= 3 && (m.length < 4 || m[3] > 0.5) ? "#" + m.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, "0")).join("") : null; };
  const bgOf = e => { for (let x = e; x; x = x.parentElement) { const b = rgb(getComputedStyle(x).backgroundColor); if (b) return b; } return "#000000"; };
  const tab = document.querySelector(".tabbar"), tabH = tab && getComputedStyle(tab).display !== "none" ? tab.getBoundingClientRect().height : 0;
  const docH = document.documentElement.scrollHeight;
  for (const el of root.querySelectorAll("[data-cid]")) {
    if (el.dataset.hidden) continue;
    const id = el.dataset.cid, type = el.dataset.type, r = el.getBoundingClientRect();
    if (el.closest(".c-tool")) continue;                              // tools have their own tested UI
    for (const t of [el, ...el.querySelectorAll("h1,h3,p,span")]) {
      if (t !== el && t.closest("[data-cid]") !== el) continue;
      if (![...t.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const cs = getComputedStyle(t), fg = rgb(cs.color), bg = bgOf(t);
      if (fg && contrast(fg, bg) < 4.5) out.push({ where: `${type} “${id}”`, key: "contrast (rendered)", value: `${fg} on ${bg} = ${contrast(fg, bg).toFixed(2)}:1`, rule: "measured on the page", fix: null });
      if (px(cs.fontSize) < 12) out.push({ where: `${type} “${id}”`, key: "fontSize (rendered)", value: cs.fontSize, rule: "measured on the page", fix: null });
    }
    if (type === "button" && (r.height < 44 - 0.5 || r.width < 44 - 0.5)) out.push({ where: `button “${id}”`, key: "target (rendered)", value: `${Math.round(r.width)}×${Math.round(r.height)} px`, rule: "a button must be at least 44×44 px", fix: null });
    const bottom = r.bottom + scrollY;
    if (tabH && bottom > docH - tabH + 1) out.push({ where: `${type} “${id}”`, key: "overlap (rendered)", value: "tab bar", rule: "the end of the page stays under the phone tab bar", fix: null });
  }
  return out;
}
// «Виправити все»: fixes are applied, the draft is checked again, up to 4 rounds (a fix may reveal the next layer, e.g. a hidden button)
function fixAllCandidate() {
  let sp = S.spec, g = S.global;
  for (let i = 0; i < 4; i++) {
    const l = checkSpec(sp, g, { page: S.page }).filter(x => x.fix); if (!l.length) break;
    const po = l.filter(x => !x.fix.global).map(x => x.fix), go = l.filter(x => x.fix.global).map(x => x.fix);
    if (po.length) sp = applyPatch(sp, po); if (go.length) g = applyGlobal(g, go);
  }
  return { sp, g };
}
async function cancelGlobalDraft() {
  try { await ownerKV.set("uvt.global.draft", { global: null, cleared: new Date().toISOString() }); } catch (e) { setStatus(L("Not cancelled: ", "Не скасовано: ") + e.message); return; }
  S.hist.push({ spec: S.spec, global: S.global }); S.global = clone(S.globalApproved); S.gdraft = false; S.pending = null;
  setStatus(L("Global draft cancelled. The approved global design is unchanged.", "Глобальну чернетку скасовано. Затверджений глобальний дизайн не змінено.")); rerender();
}

// R3+: approval works on a snapshot taken when it starts; editing, undo and autosave are held until it ends, so what was
// checked is exactly what is written (audit note: no change between the check and the write)
async function approve() {
  if (S.busy) return;
  S.busy = true; clearTimeout(S.saveT); const snap = { spec: S.spec, global: S.global };
  let ok = false;
  try { ok = await approveSnapshot(snap); }
  finally { S.busy = false; if (!ok) { clearTimeout(S.saveT); S.saveT = setTimeout(saveNow, 1000); } }
}
async function approveSnapshot(snap) {
  // D-06: automatic check before approval — the effective model (all variants), the rendered page, and every page a global change reaches
  const own = checkSpec(snap.spec, snap.global, { page: S.page }), dom = S.on ? domAudit() : [];
  let all = [];
  const gChanged = gDiff();
  if (gChanged) { try { all = await checkAllPages(snap.global); } catch (e) { setStatus(L("Other pages could not be checked; nothing was changed: ", "Не вдалося перевірити інші сторінки; нічого не змінено: ") + e.message); return; } }
  const conflicts = [...own, ...dom, ...all];
  S.lastConflicts = [...dom, ...all];
  if (conflicts.length) { setStatus(L(`Not approved: ${conflicts.length} design conflict(s). See the list below; the draft is kept.`, `Не затверджено: конфліктів дизайну ${conflicts.length}. Список нижче; чернетку збережено.`)); panel(); return; }
  const note = prompt(L("Version note (optional)", "Примітка до версії (необов'язково)"), S.lastLabel || "") ?? null; if (note === null) return;
  let rec; try { rec = await loadRec(); } catch (e) { setStatus(L("Version history could not be read; nothing was changed: ", "Не вдалося прочитати історію версій; нічого не змінено: ") + e.message); return; }
  // R3 write order: (1) keep the previous approved global in its history, (2) approve the global, (3) clear its draft, (4) the page.
  // Each record is written whole, so a failure leaves an earlier valid state: before (2) nothing changed; after (2) the new global
  // was already checked against every page's approved version, including this one; the page draft then stays a draft.
  if (gChanged) {
    try {
      const hist = (await ownerKV.get("uvt.global.versions")) || [], hash = await specHash(S.globalApproved);
      if (hist[hist.length - 1]?.hash !== hash) {                  // a retry after a failed write does not add the same entry twice
        hist.push({ at: new Date().toISOString(), global: S.globalApproved, hash });
        await ownerKV.set("uvt.global.versions", hist.slice(-30));
      }
    } catch (e) { setStatus(L("Not approved, nothing changed (global history): ", "Не затверджено, нічого не змінено (історія глобального дизайну): ") + e.message); return; }
    try { await ownerKV.set("uvt.global", snap.global); }
    catch (e) { setStatus(L("Not approved, nothing changed (global design): ", "Не затверджено, нічого не змінено (глобальний дизайн): ") + e.message); return; }
    S.globalApproved = clone(snap.global); S.gdraft = false;
    try { await ownerKV.set("uvt.global.draft", { global: null, cleared: new Date().toISOString() }); } catch { /* the stale draft equals the approved design: harmless */ }
  }
  const vs = rec.versions || [];
  const prev = vs.find(v => v.v === rec.approved); const v = (vs.reduce((m, x) => Math.max(m, x.v), 0)) + 1;
  vs.push({ v, spec: snap.spec, global: snap.global, at: new Date().toISOString(), note, base: prev ? await specHash(prev.spec) : "public", hash: await specHash(snap.spec) });
  const next = { ...rec, versions: vs.slice(-30), approved: v, draft: null };
  try { await ownerKV.set("uvt.page." + S.page, next); S.rec = next; globalDirty = false; S.approvedSpec = clone(snap.spec);
    S.base = mergeGlobal(snap.spec, S.globalApproved); S.source = "approved"; setStatus(L(`Approved v${v} (private). Public release goes through a release check.`, `Затверджено v${v} (приватно). Публічний випуск — через релізну перевірку.`)); panel(); return true; }
  catch (e) { S.rec = null; setStatus(gChanged ? L("The global design is approved (checked on all pages), but this page was not saved; its draft is kept. Try again: ", "Глобальний дизайн затверджено (перевірено на всіх сторінках), але цю сторінку не збережено; чернетку збережено. Спробуйте ще раз: ") + e.message
    : L("Not approved, nothing changed: ", "Не затверджено, нічого не змінено: ") + e.message); }
  panel();
}

// ---------- text commands: understand → show → plan → new version → before/after → accept / refine / reject
function commandBox(c) {
  const ta = h("textarea", { placeholder: L("Text command, e.g. “make the heading bigger and blue” or “всі кнопки червоні”", "Текстова команда, напр. «зроби заголовок більшим і синім» або «all buttons red»") });
  const bind = h("input", { type: "checkbox", checked: !!c, disabled: !c });
  const out = h("div", {});
  const go = async () => {
    const text = ta.value.trim(); if (!text) return;
    const target = bind.checked ? c : null;
    const r = parseCommand(text, target, S.spec); const base = await specHash(S.spec);
    const req = { id: "req-" + Date.now().toString(36), at: new Date().toISOString(), kind: "command", page: S.page, target: target?.id || null, text, understood: r.understood, ops: r.ops, base };
    if (!r.ops.length) {
      req.status = "waiting"; req.executor = "manual-claude-bridge"; await logReq(req);
      out.replaceChildren(h("p", { class: "note" }, r.needsTarget ? L("Select an element first (or say “all buttons …”).", "Спершу виберіть елемент (або скажіть «усі кнопки …»).")
        : L("Not a simple design change. Saved as a request: waiting for the executor (manual Claude bridge). See Owner → Requests.", "Це не проста зміна дизайну. Збережено як запит: очікує виконавця (ручний міст Claude). Див. Власник → Запити.")));
      return;
    }
    let cand, candG;
    try { const po = r.ops.filter(o => !o.global), go2 = r.ops.filter(o => o.global); cand = po.length ? applyPatch(S.spec, po) : S.spec; candG = go2.length ? applyGlobal(S.global, go2) : S.global; }
    catch (e) { out.replaceChildren(h("p", { class: "err" }, e.message)); return; }
    req.status = "proposed"; await logReq(req);
    const after = mergeGlobal(cand, candG);
    out.replaceChildren(h("p", {}, h("b", {}, L("Understood: ", "Зрозуміла так: ")), r.understood),
      h("p", { class: "note" }, L("Plan: ", "План: ") + r.ops.map(o => o.op + (o.key ? " " + o.key : "") + (o.value !== undefined ? "=" + JSON.stringify(o.value) : "")).join("; ")),
      h("div", { class: "row" },
        sb(L("Before / after", "До / після"), () => preview({ before: display(), after })),
        sb(L("Accept", "Прийняти"), async () => { if (await specHash(S.spec) !== base) { out.replaceChildren(h("p", { class: "err" }, L("The page changed since this plan. Run the command again.", "Сторінка змінилася після плану. Запустіть команду ще раз."))); return; }
          commit(cand, candG, text); await logReq({ ...req, status: "applied-to-draft" }); out.replaceChildren(h("p", { class: "note" }, L("Applied to the draft. Approve the version when you are happy.", "Застосовано до чернетки. Затвердьте версію, коли все влаштовує."))); }),
        sb(L("Refine", "Уточнити"), async () => { await logReq({ ...req, status: "refining" }); ta.focus(); }),
        sb(L("Reject", "Відхилити"), async () => { await logReq({ ...req, status: "rejected" }); out.replaceChildren(h("p", { class: "note" }, L("Rejected. Nothing changed.", "Відхилено. Нічого не змінено."))); })));
  };
  return h("div", { style: "border-top:1px solid var(--line);margin-top:8px;padding-top:8px" }, h("b", {}, L("Text command", "Текстова команда")), ta,
    h("div", { class: "row" }, h("label", { style: "min-width:0" }, bind, " ", L("bind to selected element", "прив'язати до вибраного елемента")), sb(L("Run", "Виконати"), go)), out);
}
async function logReq(r) {
  try { const all = (await ownerKV.get("uvt.requests")) || []; const i = all.findIndex(x => x.id === r.id); if (i >= 0) all[i] = { ...all[i], ...r }; else all.push(r); await ownerKV.set("uvt.requests", all.slice(-500)); }
  catch (e) { setStatus(L("Error: ", "Помилка: ") + e.message); }
}
