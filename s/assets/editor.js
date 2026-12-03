// Owner design editor. Loaded only when the server says the signed-in user is the owner (rpc is_owner).
// It edits the same PageSpec the site renders; every change is a validated patch (patch.js). No code can be injected.
import { h, L, t, LANG, BASE, ownerKV, store, renderPage, findComp, specHash, mergeGlobal, STYLE_KEYS, PALETTE, TOKEN_COLORS, contrast, rgbToHex, svg } from "./core.js";
import { clone, applyPatch, applyGlobal, parseCommand, countType, TEXT_PROPS, LINK_PROPS, ADDABLE, CONTAINERS } from "./patch.js";

const PAGES = ["home", "tools", "photo", "audio", "thumbnail", "motion", "catalog", "gallery", "account", "owner"];
const DEVICES = [["390", 390], ["820", 820], ["1280", 1280]];   // preview widths, px
const TN = { hero: ["hero blocks", "головні блоки"], section: ["sections", "секції"], heading: ["headings", "заголовки"], text: ["texts", "тексти"], button: ["buttons", "кнопки"],
  grid: ["grids", "сітки"], card: ["cards", "картки"], image: ["images", "зображення"], tool: ["tools", "інструменти"], footer: ["footers", "підвали"] };
const tn = ty => L(...(TN[ty] || [ty, ty]));
let S = null;

export function attach({ page, spec, global, source, root }) {
  S = { page, root, source, spec: clone(spec), global: clone(global || { tokens: {}, typeStyles: {} }), base: null, sel: null, on: false,
    hist: [], fut: [], scope: "el", rec: null, saveT: 0, status: "", others: null, pending: null };
  S.base = mergeGlobal(clone(spec), global);
  loadRec().catch(() => setStatus("⚠️ " + L("Version history not loaded yet; saving will retry.", "Історію версій ще не завантажено; збереження спробує ще раз.")));
  const fab = h("button", { class: "ed-fab", onclick: () => toggle() }, svg("edit"), L("Edit", "Редагувати"));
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
  S.fab.replaceChildren(svg(on ? "check" : "edit"), on ? L("Done", "Готово") : L("Edit", "Редагувати"));
  if (!on) { S.sel = null; clearHandles(); }
  rerender();
}
const display = () => mergeGlobal(S.spec, S.global);
let rT = 0;
function rerender(now = true) {
  clearTimeout(rT);
  const go = async () => { await renderPage(display(), S.root, { editing: S.on }); markSel(); panel(); };
  if (now) go(); else rT = setTimeout(go, 60);
}

// ---------- history
function commit(spec, global = S.global, label = "") {
  S.hist.push({ spec: S.spec, global: S.global }); if (S.hist.length > 100) S.hist.shift(); S.fut = [];
  S.spec = spec; S.global = global; S.lastLabel = label;
  if (S.sel && !findComp(S.spec, S.sel)) S.sel = null;
  rerender(); scheduleSave(global !== S.hist[S.hist.length - 1].global);
}
function undo() { const p = S.hist.pop(); if (!p) return; S.fut.push({ spec: S.spec, global: S.global }); const g = p.global !== S.global; S.spec = p.spec; S.global = p.global; rerender(); scheduleSave(g); }
function redo() { const n = S.fut.pop(); if (!n) return; S.hist.push({ spec: S.spec, global: S.global }); const g = n.global !== S.global; S.spec = n.spec; S.global = n.global; rerender(); scheduleSave(g); }
function tryPatch(ops, label) {
  try {
    const pageOps = ops.filter(o => !o.global), globOps = ops.filter(o => o.global);
    commit(pageOps.length ? applyPatch(S.spec, pageOps) : S.spec, globOps.length ? applyGlobal(S.global, globOps) : S.global, label);
  } catch (e) { setStatus("❌ " + e.message); }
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
    if (globalDirty) { await ownerKV.set("uvt.global", S.global); globalDirty = false; }
    S.source = "draft"; setStatus(L("Draft saved ", "Чернетку збережено ") + new Date().toLocaleTimeString().slice(0, 5));
  } catch (e) { setStatus("❌ " + L("Not saved: ", "Не збережено: ") + e.message); }
}
// Status line. Callers may prefix "⚠️ " (warning) or "❌ " (error); it is shown as a DS icon, never as an emoji.
function setStatus(x) {
  S.status = x; const el = S.bar.querySelector("[data-status]"); if (!el) return;
  const m = /^(⚠️|❌) /.exec(x || ""); el.className = "note" + (m ? " res " + (m[1] === "❌" ? "bad" : "warn") : "");
  el.replaceChildren(...(m ? [svg(m[1] === "❌" ? "x" : "info"), " " + x.slice(m[0].length)] : [x || ""]));
}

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
  if (!contrastOk([S.scope === "el" ? { op: "style", id: c.id, key, value } : { op: "typeStyle", type: c.type, key, value }])) return;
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
// Colour choice = swatches of the agreed palette only (no free colour picker). `allowed` narrows it (theme tokens).
function color(val, on, allowed) {
  const cur = String(val || "").toLowerCase();
  const sw = PALETTE.filter(([hx]) => !allowed || allowed.includes(hx)).map(([hx, tok, en, uk]) => h("button", { type: "button", class: "ed-sw", style: `--sw:${hx}`,
    title: `${L(en, uk)} · ${tok} · ${hx}`, "aria-label": `${L(en, uk)} ${hx}`, "aria-pressed": String(cur === hx), onclick: () => on(hx) }));
  return [h("div", { class: "ed-sws" }, ...sw), sb("∅", () => on(null), { title: L("Clear", "Очистити"), "aria-label": L("Clear", "Очистити") })];
}
// WCAG 2.x guard for text/background pairs: the counterpart colour is read from the rendered element
// (walking up to the first non-transparent background; the page background is black).
const MIN_CONTRAST = 4.5;
function shownBg(el) {
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) if (hasBg(n)) return rgbToHex(getComputedStyle(n).backgroundColor);
  return "#000000";
}
const hasBg = n => { const b = getComputedStyle(n).backgroundColor; const a = b.match(/rgba?\([^)]*,\s*([\d.]+)\)/); return b && b !== "transparent" && !(b.startsWith("rgba") && a && +a[1] === 0); };
// Worst WCAG ratio a colour op would produce on every rendered element it touches (the element and its text-bearing descendants).
// Elements: style op → that component; typeStyle op → every rendered component of that type on this page.
function worstContrast(op) {
  if (op.value == null || (op.key !== "color" && op.key !== "background")) return null;
  const els = op.op === "style" ? [S.root.querySelector(`[data-cid="${CSS.escape(op.id)}"]`)] : op.op === "typeStyle" ? [...S.root.querySelectorAll(`[data-type="${CSS.escape(op.type)}"]`)] : [];
  let worst = null;
  for (const el of els.filter(Boolean)) {
    const nodes = op.key === "color" ? [el] : [el, ...[...el.querySelectorAll("*")].filter(d => [...d.childNodes].some(c => c.nodeType === 3 && c.textContent.trim())).slice(0, 40)];
    for (const n of nodes) {
      const fg = op.key === "color" ? op.value : rgbToHex(getComputedStyle(n).color) || "#ffffff";
      let bg = null;
      if (op.key === "background") { for (let m = n; m && m !== el; m = m.parentElement) if (hasBg(m)) { bg = rgbToHex(getComputedStyle(m).backgroundColor); break; } bg = bg || op.value; }
      else bg = shownBg(el);
      const r = contrast(fg, bg); if (!worst || r < worst.r) worst = { r, fg, bg };
    }
  }
  return worst;
}
// Returns true if every colour op keeps text at >= 4.5:1; otherwise reports the worst pair and returns false.
function contrastOk(ops, report = setStatus) {
  for (const op of ops) {
    const w = worstContrast(op); if (!w || w.r >= MIN_CONTRAST) continue;
    report("⚠️ " + L(`Contrast ${w.r}:1 is below ${MIN_CONTRAST}:1 (text ${w.fg} on ${w.bg}). Not applied.`, `Контраст ${w.r}:1 нижчий за ${MIN_CONTRAST}:1 (текст ${w.fg} на ${w.bg}). Не застосовано.`));
    return false;
  }
  return true;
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
    parts.push(row(L("Text colour", "Колір тексту"), ...color(st.color, v => setStyle("color", v))), row(L("Background", "Фон"), ...color(st.background, v => setStyle("background", v))));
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
    parts.push(row(L("Accent", "Акцент"), ...color(tk.accent, v => tok("accent", v), TOKEN_COLORS.accent)), row(L("Background", "Фон"), ...color(tk.bg, v => tok("bg", v), TOKEN_COLORS.bg)), row(L("Text", "Текст"), ...color(tk.fg, v => tok("fg", v), TOKEN_COLORS.fg)));
    parts.push(row(L("Corner radius", "Заокруглення"), ...range(tk.radius, [0, 40], v => tok("radius", v))), row(L("Font", "Шрифт"), sel(tk.font ?? "", [["", "—"], ["system", "System"], ["serif", "Serif"], ["mono", "Mono"], ["rounded", "Rounded"]], v => tok("font", v || null))));
  }
  const addT = h("select", {}, Object.keys(ADDABLE).map(k => h("option", { value: k }, k)));
  parts.push(row(L("Add", "Додати"), addT, sb("+", () => {
    const into = c && CONTAINERS.includes(c.type) && c.type !== "hero" ? c.id : null;
    tryPatch([{ op: "insert", ...(into ? { into } : { after: c?.id || null }), comp: { type: addT.value } }], "add");
  })));
  parts.push(commandBox(c));
  S.bar.replaceChildren(...parts);
  if (S.status) setStatus(S.status);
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
async function approve() {
  const note = prompt(L("Version note (optional)", "Примітка до версії (необов'язково)"), S.lastLabel || "") ?? null; if (note === null) return;
  let rec; try { rec = await loadRec(); } catch (e) { setStatus("❌ " + L("Version history could not be read; nothing was changed: ", "Не вдалося прочитати історію версій; нічого не змінено: ") + e.message); return; }
  const vs = rec.versions || [];
  const prev = vs.find(v => v.v === rec.approved); const v = (vs.reduce((m, x) => Math.max(m, x.v), 0)) + 1;
  vs.push({ v, spec: S.spec, global: S.global, at: new Date().toISOString(), note, base: prev ? await specHash(prev.spec) : "public", hash: await specHash(S.spec) });
  rec.versions = vs.slice(-30); rec.approved = v; rec.draft = null; S.rec = rec;
  try { await ownerKV.set("uvt.page." + S.page, rec); if (globalDirty) { await ownerKV.set("uvt.global", S.global); globalDirty = false; }
    S.base = display(); S.source = "approved"; setStatus(L(`Approved v${v} (private). Public release goes through a release check.`, `Затверджено v${v} (приватно). Публічний випуск — через релізну перевірку.`)); }
  catch (e) { setStatus("❌ " + e.message); }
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
      out.replaceChildren(h("p", { class: "note" }, r.refused ? L(`“${r.refused}” is outside the agreed palette (black, white, gray, blue, green, red). Nothing changed; saved as a request.`, `«${r.refused}» поза погодженою палітрою (чорний, білий, сірий, синій, зелений, червоний). Нічого не змінено; збережено як запит.`)
        : r.needsTarget ? L("Select an element first (or say “all buttons …”).", "Спершу виберіть елемент (або скажіть «усі кнопки …»).")
        : L("Not a simple design change. Saved as a request: waiting for the executor (manual Claude bridge). See Owner → Requests.", "Це не проста зміна дизайну. Збережено як запит: очікує виконавця (ручний міст Claude). Див. Власник → Запити.")));
      return;
    }
    let cand, candG;
    try { const po = r.ops.filter(o => !o.global), go2 = r.ops.filter(o => o.global); cand = po.length ? applyPatch(S.spec, po) : S.spec; candG = go2.length ? applyGlobal(S.global, go2) : S.global; }
    catch (e) { out.replaceChildren(h("p", { class: "err" }, e.message)); return; }
    let low = null; if (!contrastOk(r.ops, m => { low = m.replace(/^⚠️ /, ""); })) { req.status = "rejected-contrast"; await logReq(req); out.replaceChildren(h("p", { class: "err" }, low)); return; }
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
  catch (e) { setStatus("❌ " + e.message); }
}
