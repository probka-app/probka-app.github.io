// Owner design editor. Loaded only when the server says the signed-in user is the owner (rpc is_owner).
// It edits the same PageSpec the site renders; every change is a validated patch (patch.js). No code can be injected.
import { h, L, t, LANG, BASE, ownerKV, updateKV, store, renderPage, findComp, specHash, mergeGlobal, STYLE_KEYS, PALETTE, STYLE_COLORS, TEXT_ROLE, BG_ROLE, svg, contrastAudit, MIN_CONTRAST, TYPES, validStyle, safeHref, replaceGlobal } from "./core.js";
import { clone, applyPatch, applyGlobal, parseCommand, countType, TEXT_PROPS, LINK_PROPS, ADDABLE, CONTAINERS, cleanGlobal } from "./patch.js";

const PAGES = ["home", "tools", "photo", "audio", "thumbnail", "motion", "catalog", "gallery", "account", "owner"];
const DEVICES = [["390", 390], ["820", 820], ["1280", 1280]];   // preview widths, px
const TN = { hero: ["hero blocks", "головні блоки"], section: ["sections", "секції"], heading: ["headings", "заголовки"], text: ["texts", "тексти"], button: ["buttons", "кнопки"],
  grid: ["grids", "сітки"], card: ["cards", "картки"], image: ["images", "зображення"], tool: ["tools", "інструменти"], footer: ["footers", "підвали"] };
const tn = ty => L(...(TN[ty] || [ty, ty]));
let S = null;

// Old stored global designs may hold values the current rules refuse (gold accent, blue headings): drop them on load,
// so they are neither shown in the panel nor written back by an unrelated global edit (old versions keep them as history).
export function attach({ page, spec, global, source, root }) {
  S = { page, root, source, spec: clone(spec), global: cleanGlobal(global), base: null, sel: null, on: false,
    hist: [], fut: [], scope: "el", rec: null, saveT: 0, status: "", others: null, pending: null };
  S.base = mergeGlobal(clone(spec), global); S.global0 = clone(S.global);       // what was approved/loaded: the audit baseline for approval
  loadRec().catch(() => setStatus("⚠️ " + L("Version history not loaded yet; saving will retry.", "Історію версій ще не завантажено; збереження спробує ще раз.")));
  const fab = h("button", { class: "ed-fab", onclick: () => toggle() }, svg("edit"), L("Edit", "Редагувати"));
  S.fab = fab; S.bar = h("div", { class: "ed-bar hidden", role: "dialog", "aria-label": "editor" });
  document.body.append(fab, S.bar);
  root.addEventListener("click", onClick, true);
  addEventListener("scroll", placeHandles, { passive: true }); addEventListener("resize", placeHandles);
  window.YS_EDITOR = S;                                            // for tests and debugging
  offerLocalDraft();
}

// ---------- local draft backup (PILOT-001-R2): written on every change, offered back if the server save never finished
// A restored local draft passes the same rules as an editor change (audit R2B-FINISH A-L2): only known types, editable
// props (texts <= 500 chars per language, safe links), allowed styles, unique ids, no new keys. A tool component keeps an
// action only if the account's spec of this page already has a tool with that action: the editor cannot create one.
const sanitize = (spec, server) => {
  const actions = new Set(); const seen = new Set();
  // audit PILOT S-M1: props the editor cannot edit (card icon/tone, …) survive when the account's spec already has the same
  // key with the same value on a component of the same type: nothing new can enter, nothing existing is stripped
  const known = new Set(), J = JSON.stringify;
  const scan = l => (l || []).forEach(c => { if (!c) return; if (c.type === "tool" && c.props?.action) actions.add(c.props.action);
    for (const [k, v] of Object.entries(c.props || {})) known.add(J([c.type, k, v])); scan(c.children); }); scan(server?.components);
  const txt = v => typeof v === "string" ? (v.length <= 500 ? v : null)
    : (v && typeof v === "object") ? Object.fromEntries(["en", "uk"].filter(k => typeof v[k] === "string" && v[k].length <= 500).map(k => [k, v[k]])) : null;
  const keep = c => { if (!(c && TYPES.includes(c.type) && typeof c.id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(c.id)) || seen.has(c.id)) return false; seen.add(c.id); return true; };
  const walk = l => (Array.isArray(l) ? l : []).filter(keep).map(c => {
    const src = (c.props && typeof c.props === "object") ? c.props : {}, props = {};
    for (const k of TEXT_PROPS[c.type] || []) { const v = txt(src[k]); if (v != null) props[k] = v; }
    for (const k of LINK_PROPS[c.type] || []) if (typeof src[k] === "string" && safeHref(src[k]) === src[k]) props[k] = src[k];
    if (c.type === "button" && src.variant === "primary") props.variant = "primary";
    if (c.type === "tool" && actions.has(src.action)) props.action = src.action;
    for (const [k, v] of Object.entries(src)) if (!(k in props) && k !== "action" && known.has(J([c.type, k, v]))) props[k] = v;
    const o = { id: c.id, type: c.type, props };
    if (c.style && typeof c.style === "object") o.style = Object.fromEntries(Object.entries(c.style).filter(([k, v]) => STYLE_KEYS[k] && validStyle(k, v, c.type)));
    if (CONTAINERS.includes(c.type) || c.type === "section") o.children = walk(c.children);
    return o; }).filter(c => c.type !== "tool" || c.props.action);
  const base = (server && typeof server === "object") ? server : {};
  const out = { ...base, components: walk(spec.components) };   // other top-level keys come from the account's spec, never from local storage
  if (spec.typeStyles || spec.tokens) {                          // S-M1: page-level design passes the same rules as the global one
    const g = cleanGlobal({ tokens: spec.tokens, typeStyles: spec.typeStyles });
    if (Object.keys(g.tokens).length) out.tokens = g.tokens; else delete out.tokens;
    if (Object.keys(g.typeStyles).length) out.typeStyles = g.typeStyles; else delete out.typeStyles;
  }
  return out;
};
async function offerLocalDraft() {
  const meta = store.get("ys.draft.meta." + S.page), local = store.get("ys.draft." + S.page);
  if (!meta || meta.saved || !local?.components) return;
  let server, rec; try { rec = await loadRec(); server = rec.draft || S.spec; } catch { return; }    // decide only against what the server really has
  if (JSON.stringify(local) === JSON.stringify(server)) { store.set("ys.draft.meta." + S.page, { ...meta, saved: true }); return; }
  // audit R2B-FINISH A-M1: an account draft saved AFTER this local copy (e.g. on another device) is never overwritten by it.
  // The local copy stays in this browser under ys.draft.superseded.<page>; nothing is deleted.
  if (rec.draftAt && meta.at && Date.parse(rec.draftAt) >= Date.parse(meta.at)) {
    store.set("ys.draft.superseded." + S.page, { at: meta.at, spec: local, global: meta.global || null });
    store.set("ys.draft.meta." + S.page, { ...meta, saved: true, superseded_by: rec.draftAt }); return;
  }
  const box = h("div", { class: "ed-restore note res warn", role: "status", style: "position:fixed;left:12px;right:12px;bottom:72px;z-index:60;background:var(--surface,#101010);padding:12px;border-radius:12px" },
    svg("info"), " ", L(`A local draft from ${new Date(meta.at).toLocaleString()} was not saved to your account.`, `Локальну чернетку від ${new Date(meta.at).toLocaleString()} не було збережено у ваш акаунт.`), " ",
    h("button", { class: "btn primary", "data-restore": "yes", onclick: async () => {
      const spec = sanitize(local, server), g = meta.global ? cleanGlobal(meta.global) : S.global;
      const bad = await auditChange(spec, g, !!meta.global, "edit");
      if (bad) { box.replaceChildren(svg("info"), " ", bad); return; }
      commit(spec, g, "restore local draft"); box.remove();
    } }, L("Restore", "Відновити")), " ",
    h("button", { class: "btn", "data-restore": "no", onclick: () => { store.set("ys.draft.meta." + S.page, { ...meta, saved: true, discarded: true }); box.remove(); } }, L("Discard", "Відкинути")));
  document.body.append(box);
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
  if (global !== S.global) S.others = null;
  S.hist.push({ spec: S.spec, global: S.global }); if (S.hist.length > 100) S.hist.shift(); S.fut = [];
  S.spec = spec; S.global = global; S.lastLabel = label;
  if (S.sel && !findComp(S.spec, S.sel)) S.sel = null;
  rerender(); scheduleSave(global !== S.hist[S.hist.length - 1].global);
}
function undo() { const p = S.hist.pop(); if (!p) return; S.fut.push({ spec: S.spec, global: S.global }); const g = p.global !== S.global; S.spec = p.spec; S.global = p.global; rerender(); scheduleSave(g); }
function redo() { const n = S.fut.pop(); if (!n) return; S.hist.push({ spec: S.spec, global: S.global }); const g = n.global !== S.global; S.spec = n.spec; S.global = n.global; rerender(); scheduleSave(g); }
// Every editor change goes through here: build the candidate, audit contrast on every page it affects, then commit.
function candidate(ops) {
  const pageOps = ops.filter(o => !o.global), globOps = ops.filter(o => o.global);
  return { spec: pageOps.length ? applyPatch(S.spec, pageOps) : S.spec, global: globOps.length ? applyGlobal(S.global, globOps) : S.global, globalChanged: globOps.length > 0 };
}
async function tryPatch(ops, label) {
  let cand; try { cand = candidate(ops); } catch (e) { setStatus("❌ " + e.message); return false; }
  const bad = await auditChange(cand.spec, cand.global, cand.globalChanged);
  if (bad) { setStatus("⚠️ " + bad); return false; }
  commit(cand.spec, cand.global, label); return true;
}

// ---------- contrast audit on all dependent pages (before applying, approving or rolling back)
// Other pages are checked as the owner sees them (draft, else approved private version, else public spec).
async function pageSpecs() {
  if (S.others) return S.others;
  const o = {};
  // fail closed (audit MEDIUM-6): if a page's owner record or public spec cannot be read, the audit cannot vouch for it
  await Promise.all(PAGES.filter(p => p !== S.page).map(async p => {
    const rec = await ownerKV.get("uvt.page." + p);                                   // throws on error → whole audit refuses
    const pick = rec?.draft || (rec?.versions || []).find(v => v.v === rec.approved)?.spec;
    o[p] = pick?.components ? pick : await publicSpec(p);
  }));
  return (S.others = o);                                                               // cached only when every page was read
}
const failKey = f => [f.lang, f.cid, f.text, f.fg, f.bg].join("|");
// A change may not create a new text/background pair below 4.5:1 on any page it reaches. Pairs that already failed before
// the change are reported by the audit tool but do not block (they are not caused by this change).
// `since`: "edit" compares with the current draft. "approval" compares with the PUBLIC spec of each page (no owner design):
// an approved version may not have any low-contrast pair that the public site does not already have.
const pub = {};
async function publicSpec(p) { if (pub[p]) return pub[p]; const r = await fetch(BASE + "specs/" + p + ".json"); if (!r.ok) throw new Error(p + ": " + r.status); return (pub[p] = await r.json()); }
async function auditChange(spec, global, allPages, since = "edit") {
  const before = async (p, sp) => since === "approval" ? publicSpec(p) : mergeGlobal(sp, S.global);
  const pages = [[S.page, spec, await before(S.page, S.spec)]];
  if (allPages) {
    let others; try { others = await pageSpecs(); }
    catch (e) { return L(`Not applied: other pages could not be read for the contrast check (${e.message}).`, `Не застосовано: не вдалося прочитати інші сторінки для перевірки контрасту (${e.message}).`); }
    for (const [p, sp] of Object.entries(others)) pages.push([p, sp, await before(p, sp)]);
  }
  for (const [p, after, beforeMerged] of pages) {
    const before = new Set(contrastAudit(beforeMerged).map(failKey));
    const fresh = contrastAudit(mergeGlobal(after, global)).filter(f => !before.has(failKey(f)));
    if (fresh.length) {
      const f = fresh.sort((a, b) => a.r - b.r)[0];
      const lg = (f.lang || "").toUpperCase();
      return L(`Not applied: contrast ${f.r}:1 < ${MIN_CONTRAST}:1 on page “${p}”, ${lg} version (${f.type || "text"} “${f.text}”, ${f.fg} on ${f.bg}); ${fresh.length} place(s) in total.`,
        `Не застосовано: контраст ${f.r}:1 < ${MIN_CONTRAST}:1 на сторінці «${p}», версія ${lg} (${f.type || "текст"} «${f.text}», ${f.fg} на ${f.bg}); усього місць: ${fresh.length}.`);
    }
  }
  return null;
}

// ---------- autosave (draft) to the owner store + local backup
let globalDirty = false;
function scheduleSave(g) {
  globalDirty = globalDirty || g; store.set("ys.draft." + S.page, S.spec);
  store.set("ys.draft.meta." + S.page, { at: new Date().toISOString(), saved: false, global: globalDirty ? S.global : null });   // A-L1
  setStatus(L("Saving…", "Збереження…"));
  clearTimeout(S.saveT); S.saveT = setTimeout(saveNow, 1000);
}
async function saveNow() { S.saving = saveNow0(); return S.saving; }
// Audit R2B-FINISH A-M2/A-M4: the design being replaced is kept on EVERY global write (autosave and approval alike) unless it
// is exactly what this session itself wrote last; so a design written meanwhile by another tab, device or the cabinet is kept.
async function writeGlobal(reason) {
  const next = clone(S.global);
  await replaceGlobal(next, reason, S.globalWritten); S.globalWritten = next;
}
async function saveNow0() {
  try {
    // S-M2: re-read and re-apply on a conflict (the cabinet may have changed the record meanwhile); never write a stale record
    const spec = S.spec, at = new Date().toISOString();
    const rec = await updateKV("uvt.page." + S.page, cur => ({ ...(cur || { versions: [], approved: null, draft: null }), draft: spec, draftAt: at }), `draft of page ${S.page}`);
    S.rec = rec;
    if (globalDirty) { await writeGlobal(`before editing on page ${S.page}`); globalDirty = false; }
    if (S.spec === spec) store.set("ys.draft.meta." + S.page, { at: rec.draftAt, saved: true, global: null });
    S.source = "draft"; if (Date.now() - (S.warnAt || 0) > 8000) setStatus(L("Draft saved ", "Чернетку збережено ") + new Date().toLocaleTimeString().slice(0, 5));   // a fresh warning stays visible
  } catch (e) {
    if (e.pending) { setStatus("⚠️ " + e.message); clearTimeout(S.saveT); S.saveT = setTimeout(() => saveNow(), 5000); return; }   // A4-L-8: asked again with a fresh read; never doubled
    setStatus("❌ " + L("Not saved: ", "Не збережено: ") + e.message);
  }
}
// Status line. Callers may prefix "⚠️ " (warning) or "❌ " (error); it is shown as a DS icon, never as an emoji.
function setStatus(x) {
  const m = /^(⚠️|❌) /.exec(x || ""); if (m) S.warnAt = Date.now();
  S.status = x; const el = S.bar.querySelector("[data-status]"); if (!el) return; el.className = "note" + (m ? " res " + (m[1] === "❌" ? "bad" : "warn") : "");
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
  if (S.scope === "el") return tryPatch([{ op: "style", id: c.id, key, value }], key);
  if (S.scope === "page") return tryPatch([{ op: "typeStyle", type: c.type, key, value }], key);
  // all pages: staged, applied only after the impact preview; audited on every page already when staged, and again on apply
  const next = { ...(S.pending || {}), [key]: value };
  let cand; try { cand = candidate(Object.entries(next).map(([k, v]) => ({ op: "typeStyle", type: c.type, key: k, value: v, global: true }))); } catch (e) { setStatus("❌ " + e.message); return; }
  return auditChange(cand.spec, cand.global, true).then(bad => { if (bad) { setStatus("⚠️ " + bad); panel(); return; } S.pending = next; panel(); });
}
async function othersCount(type) {
  try { return Object.values(await pageSpecs()).reduce((n, sp) => n + countType(sp, type), 0); } catch { return "?"; }
}

// ---------- panel
const sb = (label, on, attrs = {}) => h("button", { class: "sbtn" + (attrs.on ? " on" : ""), type: "button", onclick: on, ...attrs, on: null }, label);
function row(label, ...kids) { return h("div", { class: "row" }, h("label", {}, label), ...kids); }
function sel(val, opts, on) { return h("select", { onchange: e => on(e.target.value) }, opts.map(([v, l]) => h("option", { value: v, selected: String(v) === String(val) }, l))); }
function range(val, [a, b], on, step = 1) { const o = h("output", {}, val ?? "—"); const i = h("input", { type: "range", min: a, max: b, step, value: val ?? a,
  oninput: e => { o.textContent = e.target.value; }, onchange: e => on(+e.target.value) }); return [i, o]; }
// Colour choice = swatches of the agreed palette only (no free colour picker). `allowed` narrows it (theme tokens).
function color(val, on, allowed = STYLE_COLORS) {
  const cur = String(val || "").toLowerCase();
  const sw = PALETTE.filter(([hx]) => allowed.includes(hx)).map(([hx, tok, en, uk]) => h("button", { type: "button", class: "ed-sw", style: `--sw:${hx}`,
    title: `${L(en, uk)} · ${tok} · ${hx}`, "aria-label": `${L(en, uk)} ${hx}`, "aria-pressed": String(cur === hx), onclick: () => on(hx) }));
  return [h("div", { class: "ed-sws" }, ...sw), sb("∅", () => on(null), { title: L("Clear", "Очистити"), "aria-label": L("Clear", "Очистити") })];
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
    if (c.type !== "tool") parts.push(row(L("Text colour", "Колір тексту"), ...color(st.color, v => setStyle("color", v), TEXT_ROLE[c.type] || TEXT_ROLE.any)),
      row(L("Background", "Фон"), ...color(st.background, v => setStyle("background", v), BG_ROLE[c.type] || BG_ROLE.any)));   // colour roles: blue only on buttons
    parts.push(row(L("Font size", "Розмір шрифту"), ...range(st.fontSize, STYLE_KEYS.fontSize, v => setStyle("fontSize", v))));
    parts.push(row(L("Weight", "Товщина"), sel(st.fontWeight ?? "", [["", "—"], [400, "400"], [600, "600"], [700, "700"], [800, "800"]], v => setStyle("fontWeight", v ? +v : null)),
      sel(st.fontFamily ?? "", [["", L("Font", "Шрифт")], ["system", "System"], ["serif", "Serif"], ["mono", "Mono"], ["rounded", "Rounded"]], v => setStyle("fontFamily", v || null))));
    parts.push(row(L("Align", "Вирівнювання"), ...["left", "center", "right"].map(a => sb({ left: "⟸", center: "≡", right: "⟹" }[a], () => setStyle("textAlign", a), { on: st.textAlign === a }))));
    parts.push(row(L("Padding", "Відступ"), ...range(st.padding, STYLE_KEYS.padding, v => setStyle("padding", v))), row(L("Radius", "Заокруглення"), ...range(st.radius, STYLE_KEYS.radius, v => setStyle("radius", v))));
    parts.push(row(L("Width %", "Ширина %"), ...range(st.width, STYLE_KEYS.width, v => setStyle("width", v), 5)), row(L("Min height", "Мін. висота"), ...range(st.minHeight, STYLE_KEYS.minHeight, v => setStyle("minHeight", v), 8)));
    parts.push(row(L("Shadow", "Тінь"), sel(st.shadow ?? "none", [["none", "—"], ["s", "S"], ["m", "M"], ["l", "L"]], v => setStyle("shadow", v)),
      L("Border", "Рамка"), sel(st.border ?? "none", [["none", "—"], ["line", L("line", "лінія")], ...(c.type === "button" ? [["accent", L("accent", "акцент")]] : [])], v => setStyle("border", v)),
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
    parts.push(h("p", { class: "note" }, svg("info"), " ", L("Theme colours are locked to their meaning: background black, text white, actions blue; green and red only show status. Changing them is a design-system decision, not an editor action.",
      "Кольори теми закріплені за значенням: фон чорний, текст білий, дії сині; зелений і червоний лише для статусів. Їх зміна — рішення дизайн-системи, а не дія редактора.")));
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
  const bad = await auditChange(S.spec, S.global, JSON.stringify(S.global || {}) !== JSON.stringify(S.global0 || {}), "approval");
  if (bad) { setStatus("⚠️ " + bad.replace(/^Not applied/, "Not approved").replace(/^Не застосовано/, "Не затверджено")); return; }
  let rec; try { rec = await loadRec(); } catch (e) { setStatus("❌ " + L("Version history could not be read; nothing was changed: ", "Не вдалося прочитати історію версій; нічого не змінено: ") + e.message); return; }
  // only now, right before the successful write: stop the pending autosave and wait for one in flight, so neither can
  // re-create the draft after approval; on any earlier return the autosave stays scheduled and edits are kept (NEW-B)
  clearTimeout(S.saveT); try { await S.saving; } catch {}
  let v = 0; const spec = S.spec, global = S.global, hash = await specHash(spec), at = new Date().toISOString();
  // S-M2: the new version is computed from the record as it is NOW (re-read on a conflict), all versions kept
  const build = async cur => { const r = cur || { versions: [], approved: null, draft: null }, vs = [...(r.versions || [])];
    const prev = vs.find(x => x.v === r.approved); v = vs.reduce((m, x) => Math.max(m, x.v), r.vmax || 0) + 1;   // R5: vs may be only the newest page
    vs.push({ v, spec, global, at, note, base: prev ? await specHash(prev.spec) : "public", hash });
    return { ...r, versions: vs, approved: v, draft: null }; };
  try { rec = await updateKV("uvt.page." + S.page, build, `approve page ${S.page}`); S.rec = rec; if (globalDirty) { await writeGlobal(`before approving v${v} of page ${S.page}`); globalDirty = false; }
    S.base = display(); S.global0 = clone(S.global); S.source = "approved"; setStatus(L(`Approved v${v} (private). Public release goes through a release check.`, `Затверджено v${v} (приватно). Публічний випуск — через релізну перевірку.`)); }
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
      out.replaceChildren(h("p", { class: "note" }, r.refused ? (r.reason === "semantic" ? L(`“${r.refused}” is reserved for status (success / error), not for design. Nothing changed; saved as a request.`, `«${r.refused}» зарезервовано для статусів (успіх / помилка), а не для оформлення. Нічого не змінено; збережено як запит.`)
        : r.reason === "locked" ? L(`Theme colours are locked (black background, white text, blue actions). “${r.refused}” was not applied; saved as a request.`, `Кольори теми закріплені (чорний фон, білий текст, сині дії). «${r.refused}» не застосовано; збережено як запит.`)
        : L(`“${r.refused}” is outside the agreed palette (black, grays, white, blue). Nothing changed; saved as a request.`, `«${r.refused}» поза погодженою палітрою (чорний, сірі, білий, синій). Нічого не змінено; збережено як запит.`))
        : r.needsTarget ? L("Select an element first (or say “all buttons …”).", "Спершу виберіть елемент (або скажіть «усі кнопки …»).")
        : L("Not a simple design change. Saved as a request: waiting for the executor (manual Claude bridge). See Owner → Requests.", "Це не проста зміна дизайну. Збережено як запит: очікує виконавця (ручний міст Claude). Див. Власник → Запити.")));
      return;
    }
    let k;
    try { k = candidate(r.ops); } catch (e) { out.replaceChildren(h("p", { class: "err" }, e.message)); return; }
    const cand = k.spec, candG = k.global;
    const low = await auditChange(cand, candG, k.globalChanged);
    if (low) { req.status = "rejected-contrast"; req.audit = low; await logReq(req); out.replaceChildren(h("p", { class: "err" }, low)); return; }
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
  try { const all = (await ownerKV.get("uvt.requests")) || []; const i = all.findIndex(x => x.id === r.id); if (i >= 0) all[i] = { ...all[i], ...r }; else all.push(r); await ownerKV.set("uvt.requests", all);   /* no truncation */ }
  catch (e) { setStatus("❌ " + e.message); }
}
