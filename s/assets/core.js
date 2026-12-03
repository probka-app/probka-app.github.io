// YuVi Studio (clean) — core: config, i18n, auth, PageSpec renderer, shell.
// One renderer is used by the public site and by the owner's design editor.
import { iconSvg } from "./ds/icons.js";
export const BASE = new URL("../", import.meta.url).pathname;           // "/s/"
export const CFG = {
  url: "https://zgkrtlpgozqjrmxbksld.supabase.co",
  key: "sb_publishable_LN1adXgbzo154fccPDcMpA_f5L9-rlm",                 // public (publishable) key, same as the current site
  sbLib: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js",
};
const SESSION_KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";               // shared with the current site (same origin)

// ---------- small utils
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
export function fmtBytes(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(2) + " MB"; }
export function download(blob, name) {
  const u = URL.createObjectURL(blob); const a = h("a", { href: u, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

// ---------- i18n (EN / UK)
export let LANG = store.get("ys.lang") || ((navigator.language || "en").toLowerCase().startsWith("uk") ? "uk" : "en");
export const t = v => (v && typeof v === "object" && !Array.isArray(v)) ? (v[LANG] ?? v.en ?? v.uk ?? "") : (v ?? "");
// DS icon (SVG, neutral colour); legacy emoji names map to the nearest DS icon
export function svg(name) { const w = document.createElement("span"); w.className = "ic"; w.style.lineHeight = "0"; w.innerHTML = iconSvg(name); return w; }
export function icon(name) { const d = svg(name); d.className = "ico"; d.setAttribute("aria-hidden", "true"); return d; }
export const L = (en, uk) => (LANG === "uk" ? uk : en);
export function setLang(l) { LANG = l; store.set("ys.lang", l); document.documentElement.lang = l; boot(true); }

// ---------- auth (supabase-js loaded only when a session exists or sign-in is requested)
let sbP = null;
export function hasSession() { try { return !!localStorage.getItem(SESSION_KEY); } catch { return false; } }
export function sb() {
  if (!sbP) sbP = new Promise((ok, no) => {
    if (window.supabase) return ok();
    const s = h("script", { src: CFG.sbLib, crossorigin: "anonymous" }); s.onload = ok; s.onerror = () => no(new Error("auth library failed to load")); document.head.append(s);
  }).then(() => window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "implicit" } }));
  return sbP;
}
export const auth = {
  user: null, owner: false,
  async refresh() {
    if (!hasSession()) { this.user = null; this.owner = false; return this; }
    const c = await sb(); const { data } = await c.auth.getSession(); this.user = data.session?.user || null;
    this.owner = false;
    if (this.user) { const r = await c.rpc("is_owner"); this.owner = r.data === true; }   // server decides; never trusted from the page
    return this;
  },
  async signIn(email, password) {
    const c = await sb(); const { error } = await c.auth.signInWithPassword({ email, password });
    if (error) throw new Error(L("Wrong email or password", "Невірна пошта або пароль"));
    return this.refresh();
  },
  async signOut() { const c = await sb(); await c.auth.signOut({ scope: "local" }); this.user = null; this.owner = false; },
};
// owner-only private store (existing owner_kv RPCs; the server checks is_owner)
export const ownerKV = {
  async get(key) { const c = await sb(); const { data, error } = await c.rpc("owner_kv_get", { p_key: key }); if (error) throw error; return data; },
  async set(key, value) { const c = await sb(); const { error } = await c.rpc("owner_kv_set", { p_key: key, p_value: value }); if (error) throw error; },
};
// Replace the design of all pages, keeping the replaced one in uvt.global.history (append-only, never cut). Every writer
// (editor autosave, approval, cabinet rollback and restore) goes through here (audit R2B-FINISH A-M2..A-M4).
// `ownLast`: what this caller itself wrote last; that value is not kept again (no copy per autosave).
// LIMIT: owner_kv has no compare-and-set, so two writers in the same instant can still lose one history entry or design.
// The entry is read back and re-appended if a parallel writer dropped it, which narrows but does not close that window;
// the closing fix is the yuvi-history journal (CAS per stream), not deployed.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export async function replaceGlobal(next, reason, ownLast) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await ownerKV.get("uvt.global");
    if (cur && !same(cur, next) && !(ownLast && same(cur, ownLast))) {
      const entry = { at: new Date().toISOString(), id: Math.random().toString(36).slice(2, 10), reason, global: cur };
      for (let i = 0; i < 3; i++) {
        const hist = (await ownerKV.get("uvt.global.history")) || [];
        if (hist.some(x => x.id === entry.id)) break;
        hist.push(entry); await ownerKV.set("uvt.global.history", hist);
      }
      if (!((await ownerKV.get("uvt.global.history")) || []).some(x => x.id === entry.id)) throw new Error("design history could not be written; the design was not changed");
    }
    if (!same(await ownerKV.get("uvt.global"), cur)) continue;     // someone wrote the design meanwhile: keep that one too
    await ownerKV.set("uvt.global", next); return;
  }
  throw new Error("the design kept changing while saving; nothing was overwritten, try again");
}

// ---------- PageSpec
export const TYPES = ["hero", "section", "heading", "text", "button", "grid", "card", "image", "tool", "footer"];
export const STYLE_KEYS = {
  color: "color", background: "color", fontSize: [10, 72], fontWeight: [400, 800], textAlign: ["left", "center", "right"],
  padding: [0, 64], radius: [0, 40], shadow: ["none", "s", "m", "l"], width: [20, 100], minHeight: [0, 640], gap: [0, 48],
  border: ["none", "line", "accent"], animation: ["none", "fade", "rise"], fontFamily: ["system", "serif", "mono", "rounded"], hidden: "bool",
};
export const TOOL_ACTIONS = ["photo", "audio", "thumbnail", "motion", "catalog", "gallery", "account", "owner"];
const FONTS = { system: "var(--font)", serif: "Georgia, 'Times New Roman', serif", mono: "ui-monospace, Menlo, monospace", rounded: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" };

// The only colours a PageSpec may use: the YuVi DS v0.1 palette (UVT-CTX-0009: black, white, gray, blue, green, red).
// Shades are owner-acceptance CANDIDATES (ds/tokens.css). Anything else is rejected by the validator, so neither the editor,
// a text command, an old draft nor an imported spec can bring back an off-palette colour such as the previous gold.
export const PALETTE = [
  ["#000000", "bg", "Black", "Чорний"], ["#101010", "surface-1", "Surface 1", "Поверхня 1"], ["#181818", "surface-2", "Surface 2", "Поверхня 2"],
  ["#292929", "border", "Line", "Лінія"], ["#ffffff", "text", "White", "Білий"], ["#a3a3a3", "text-2", "Gray", "Сірий"], ["#767676", "text-3", "Gray 2", "Сірий 2"],
  ["#60a5fa", "action", "Blue", "Синій"], ["#4ade80", "success", "Green", "Зелений"], ["#f87171", "danger", "Red", "Червоний"],
];
const PAL = new Set(PALETTE.map(p => p[0]));
export const inPalette = v => typeof v === "string" && PAL.has(v.toLowerCase());
const lum = hx => { const c = [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; }   // WCAG 2.x ratio
export const rgbToHex = s => { const m = String(s).match(/\d+(\.\d+)?/g); return m && m.length >= 3 ? "#" + m.slice(0, 3).map(n => (+n).toString(16).padStart(2, "0")).join("") : null; };

// Semantic colours (success green, danger red) mean status. They are rendered only by status components (badge tone,
// result lines), never as a free style or a theme token, so a global change cannot make every button "danger" red.
export const SEMANTIC_ONLY = ["#4ade80", "#f87171"];
export const STYLE_COLORS = PALETTE.map(p => p[0]).filter(hx => !SEMANTIC_ONLY.includes(hx));
export const styleColor = v => typeof v === "string" && STYLE_COLORS.includes(v.toLowerCase());
// Colour ROLES per component type (independent audit HIGH-1/2): blue means action, so blue text, a blue/white background
// and the accent border exist only on buttons; other components use neutral text and dark surfaces; tools render their
// own DS-coloured UI, so they take no colour styles at all (their content is outside any static contrast audit).
export const TEXT_ROLE = { any: ["#ffffff", "#a3a3a3", "#767676"], button: ["#ffffff", "#a3a3a3", "#767676", "#60a5fa", "#000000"] };
export const BG_ROLE = { any: ["#000000", "#101010", "#181818", "#292929"], button: ["#000000", "#101010", "#181818", "#292929", "#60a5fa", "#ffffff"] };
export function roleOk(type, k, v) {
  if (type === "tool" && (k === "color" || k === "background" || (k === "border" && v !== "none"))) return false;
  const lv = typeof v === "string" ? v.toLowerCase() : v;
  if (k === "color") return (TEXT_ROLE[type] || TEXT_ROLE.any).includes(lv);
  if (k === "background") return (BG_ROLE[type] || BG_ROLE.any).includes(lv);
  if (k === "border" && v === "accent") return type === "button";
  return true;
}
export function validStyle(k, v, type = null) {
  const r = STYLE_KEYS[k]; if (!r) return false;
  if (type && !roleOk(type, k, v)) return false;
  if (r === "color") return styleColor(v);
  if (r === "bool") return typeof v === "boolean";
  if (Array.isArray(r) && typeof r[0] === "number") return typeof v === "number" && v >= r[0] && v <= r[1];
  return r.includes(v);
}
export function safeHref(u) { return typeof u === "string" && !/^\/[\/\\]/.test(u) && (/^(\/|\.\/|\.\.\/|#)/.test(u) || /^https:\/\//.test(u)) ? u : "#"; }   // no protocol-relative //host
function applyStyle(el, st = {}, typeSt = {}, type = null) {
  const s = { ...typeSt, ...st };
  for (const [k, v] of Object.entries(s)) {
    if (!validStyle(k, v, type)) continue;
    if (k === "color") el.style.color = v;
    else if (k === "background") el.style.background = v;
    else if (k === "fontSize") el.style.fontSize = v + "px";
    else if (k === "fontWeight") el.style.fontWeight = v;
    else if (k === "textAlign") el.style.textAlign = v;
    else if (k === "padding") el.style.padding = v + "px";
    else if (k === "radius") el.style.borderRadius = v + "px";
    else if (k === "shadow") { if (v !== "none") el.classList.add("sh-" + v); }
    else if (k === "width") { el.style.width = v + "%"; el.style.maxWidth = "100%"; }
    else if (k === "minHeight") el.style.minHeight = v + "px";
    else if (k === "gap") el.style.gap = v + "px";
    else if (k === "border") el.style.border = v === "none" ? "0" : "1px solid var(--" + (v === "accent" ? "accent" : "line") + ")";
    else if (k === "animation") { if (v !== "none") el.classList.add("an-" + v); }
    else if (k === "fontFamily") el.style.fontFamily = FONTS[v];
    else if (k === "hidden" && v) el.dataset.hidden = "1";
  }
}
// Theme colour tokens are LOCKED to their semantic role: background black, text white, action blue. One value each, so no
// global token can recolour the whole site, swap action for danger, or bring back an old accent (gold) from an old version.
// Changing a role colour is a DS change (ds/tokens.css + owner acceptance), not an editor action.
export const TOKEN_COLORS = { bg: ["#000000"], fg: ["#ffffff"], accent: ["#60a5fa"] };
export function applyTokens(tokens = {}) {
  const r = document.documentElement.style;
  for (const k of ["--accent", "--bg", "--fg", "--radius", "--font"]) r.removeProperty(k);
  if (TOKEN_COLORS.accent.includes(String(tokens.accent).toLowerCase())) r.setProperty("--accent", tokens.accent);
  if (TOKEN_COLORS.bg.includes(String(tokens.bg).toLowerCase())) r.setProperty("--bg", tokens.bg);
  if (TOKEN_COLORS.fg.includes(String(tokens.fg).toLowerCase())) r.setProperty("--fg", tokens.fg);
  if (typeof tokens.radius === "number" && tokens.radius >= 0 && tokens.radius <= 40) r.setProperty("--radius", tokens.radius + "px");
  if (FONTS[tokens.font]) r.setProperty("--font", FONTS[tokens.font]);
}

// Contrast audit of a whole spec as it would render (same CSS, off-screen, tools not mounted). Returns every text element
// below 4.5:1 against the background it actually sits on. Used before applying a global change, before approving and
// before rolling back, on every dependent page, so a change that is fine here cannot break another page.
export const MIN_CONTRAST = 4.5;
// Both languages are audited (PILOT-001-R2): a text may exist, or be longer, in one language only.
export const AUDIT_LANGS = ["uk", "en"];
export function contrastAudit(spec) {
  const keep = LANG, bad = [];
  try { for (const lg of AUDIT_LANGS) { LANG = lg; bad.push(...contrastAudit1(spec).map(f => ({ ...f, lang: lg }))); } }
  finally { LANG = keep; }
  return bad;
}
function contrastAudit1(spec) {
  const host = h("div", { class: "wrap", "aria-hidden": "true", style: "position:absolute;left:-10000px;top:0;width:390px;visibility:hidden" });
  document.body.append(host);
  try {
    const ctx = { spec, tools: [], editing: false };
    host.replaceChildren(...(spec.components || []).map(c => renderComponent(c, ctx)).filter(Boolean));
    const pageBg = rgbToHex(getComputedStyle(document.body).backgroundColor) || "#000000";
    const opaque = n => { const b = getComputedStyle(n).backgroundColor; const a = b.match(/rgba\([^)]*,\s*([\d.]+)\)/); return b && b !== "transparent" && !(a && +a[1] === 0); };
    const bad = [];
    for (const el of host.querySelectorAll("*")) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.closest("[data-hidden]")) continue;   // hidden: not shown to visitors
      let bg = null; for (let m = el; m && m !== host; m = m.parentElement) if (opaque(m)) { bg = rgbToHex(getComputedStyle(m).backgroundColor); break; }
      const fg = rgbToHex(getComputedStyle(el).color), r = contrast(fg, bg || pageBg);
      if (r < MIN_CONTRAST) bad.push({ cid: el.closest("[data-cid]")?.dataset.cid || null, type: el.closest("[data-type]")?.dataset.type || null, fg, bg: bg || pageBg, r, text: el.textContent.trim().slice(0, 40) });
    }
    return bad;
  } finally { host.remove(); }
}

export function renderComponent(c, ctx) {
  if (!c || !TYPES.includes(c.type)) return null;
  const p = c.props || {}; let el;
  switch (c.type) {
    case "hero": el = h("section", { class: "c-hero" }, h("h1", {}, t(p.title)), p.text ? h("p", {}, t(p.text)) : null,
      h("div", { class: "c-row" }, (c.children || []).map(k => renderComponent(k, ctx)))); break;
    case "section": el = h("section", { class: "c-section" }, (c.children || []).map(k => renderComponent(k, ctx))); break;
    case "heading": el = h("h2", { class: "c-heading" }, t(p.text)); break;
    case "text": el = h("p", { class: "c-text" }, t(p.text)); break;
    case "button": el = h("a", { class: "c-button" + (p.variant === "primary" ? " primary" : ""), href: safeHref(p.href) }, t(p.text)); break;
    case "grid": el = h("div", { class: "c-grid compact" }, (c.children || []).map(k => renderComponent(k, ctx))); break;
    case "card": el = h(p.href ? "a" : "div", { class: "c-card", href: p.href ? safeHref(p.href) : null },
      p.icon ? icon(p.icon) : null, h("h3", {}, t(p.title)), h("p", {}, t(p.text)),
      p.badge ? h("span", { class: "badge " + (["ok", "warn", "bad"].includes(p.tone) ? p.tone : "") }, t(p.badge)) : null); break;
    case "image": el = h("figure", { class: "c-image", style: "margin:0" }, h("img", { src: safeHref(p.src), alt: t(p.alt), loading: "lazy" })); break;
    case "tool": el = h("div", { class: "c-tool" }); if (TOOL_ACTIONS.includes(p.action)) ctx.tools.push([el, p.action, p]); break;
    case "footer": el = h("footer", { class: "c-footer" }, t(p.text)); break;
  }
  el.dataset.cid = c.id; el.dataset.type = c.type;
  applyStyle(el, c.style, (ctx.spec.typeStyles || {})[c.type], c.type);
  if (el.dataset.hidden && !ctx.editing) el.style.display = "none";
  return el;
}
export async function renderPage(spec, root, opts = {}) {
  const ctx = { spec, tools: [], editing: !!opts.editing };
  applyTokens(spec.tokens);
  root.replaceChildren(...spec.components.map(c => renderComponent(c, ctx)).filter(Boolean));
  for (const [el, action, p] of ctx.tools) {
    try { const m = await import(BASE + "assets/tools/" + action + ".js"); await m.mount(el, { props: p, editing: ctx.editing }); }
    catch (e) { el.append(h("p", { class: "err" }, L("This tool failed to load: ", "Інструмент не завантажився: ") + e.message)); }
  }
}
export function findComp(spec, id, list = spec.components, parent = null) {
  for (let i = 0; i < list.length; i++) {
    const c = list[i]; if (c.id === id) return { c, list, i, parent };
    if (c.children) { const r = findComp(spec, id, c.children, c); if (r) return r; }
  }
  return null;
}
// global design (all pages) is the default; the page's own tokens/typeStyles are more specific and win
export function mergeGlobal(spec, g) {
  if (!g) return spec;
  const ts = { ...(g.typeStyles || {}) };
  for (const [k, v] of Object.entries(spec.typeStyles || {})) ts[k] = { ...(ts[k] || {}), ...v };
  return { ...spec, tokens: { ...(g.tokens || {}), ...(spec.tokens || {}) }, typeStyles: ts };
}
export async function specHash(spec) {
  const b = new TextEncoder().encode(JSON.stringify(spec));
  const d = await crypto.subtle.digest("SHA-256", b);
  return [...new Uint8Array(d)].slice(0, 8).map(x => x.toString(16).padStart(2, "0")).join("");
}

// ---------- shell
const NAV = [
  ["", "home", "Home", "Головна"], ["tools/", "tools", "Free tools", "Інструменти"], ["catalog/", "lab", "Technologies", "Технології"],
  ["gallery/", "film", "Gallery", "Галерея"], ["account/", "user", "Account", "Кабінет"],
];
function shell(page) {
  const here = location.pathname;
  const cur = p => (BASE + p === here || (p === "tools/" && here.startsWith(BASE + "tools/"))) ? "page" : null;
  const top = h("header", { class: "top" }, h("div", { class: "wrap" },
    h("a", { class: "logo", href: BASE }, "YuVi ", h("b", {}, "Studio")),
    h("nav", { "aria-label": "main" }, NAV.map(([p, , en, uk]) => h("a", { href: BASE + p, "aria-current": cur(p) }, L(en, uk)))),
    h("button", { class: "chip", onclick: () => setLang(LANG === "uk" ? "en" : "uk"), "aria-label": "language" }, LANG === "uk" ? "EN" : "UA"),
    auth.owner ? h("a", { class: "chip", href: BASE + "owner/" }, L("Owner", "Власник")) : null));
  const tab = h("nav", { class: "tabbar", "aria-label": "tabs" }, NAV.map(([p, i, en, uk]) => h("a", { href: BASE + p, "aria-current": cur(p) }, svg(i), L(en, uk))));
  return { top, tab };
}

let booted = false, PAGE = null;
export async function boot(rerender = false) {
  PAGE = PAGE || $("#app")?.dataset.page || "home"; const page = PAGE;
  // preview frames (device preview / before-after) render a spec handed over by the owner's editor in the parent window
  const pv = location.hash.startsWith("#ys-preview=") ? location.hash.slice(12) : null;
  if (pv) {
    let spec = null; try { spec = window.parent !== window && window.parent.YS_PREVIEW?.[pv]; } catch {}
    if (spec) { document.documentElement.lang = LANG; const main = h("main", {}, h("div", { class: "wrap", id: "page" })); document.body.replaceChildren(main); await renderPage(spec, $("#page"), {}); return; }
  }
  document.documentElement.lang = LANG;
  // isolate /s/ from the legacy root service worker (see s/sw.js); the preview iframes above never register anything
  if (!booted && "serviceWorker" in navigator) navigator.serviceWorker.register(BASE + "sw.js", { scope: BASE }).catch(() => {});
  if (!booted || rerender) { try { await auth.refresh(); } catch { /* offline auth: public mode */ } }
  booted = true;
  const res = await fetch(BASE + "specs/" + page + ".json", { cache: "no-cache" });
  let spec = await res.json();
  let source = "public", global = null;
  if (auth.owner) {                                         // owner sees the approved private version (or the working draft)
    try {
      const rec = await ownerKV.get("uvt.page." + page);
      const pick = rec?.draft || (rec?.versions || []).find(v => v.v === rec.approved)?.spec;
      if (pick?.components) { spec = pick; source = rec?.draft ? "draft" : "approved"; }
    } catch { /* keep public spec */ }
    try { global = await ownerKV.get("uvt.global"); } catch {}
  }
  const { top, tab } = shell(page);
  const main = h("main", {}, h("div", { class: "wrap", id: "page" }));
  document.body.replaceChildren(top, main, tab);
  await renderPage(mergeGlobal(spec, global), $("#page"), {});
  window.YS = { spec, page, source };
  if (auth.owner) {
    const ed = await import(BASE + "assets/editor.js");
    ed.attach({ page, spec, global, source, root: $("#page") });
  }
}
if (!window.YS_NO_BOOT) boot().catch(e => { document.body.append(h("p", { class: "err", style: "padding:16px" }, "Error: " + e.message)); });
