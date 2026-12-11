// YuVi Studio (clean) — core: config, i18n, auth, PageSpec renderer, shell.
// One renderer is used by the public site and by the owner's design editor.
export const BASE = new URL("../", import.meta.url).pathname;           // "/s/"
// LEGACY-REMOVE-001: the release stamp (?v=…) of this file. Every asset URL carries the same stamp (tools/release.py), dynamic
// imports below too, so a browser can never combine new pages with cached files of an earlier design.
export const REL = new URL(import.meta.url).search;
export const CFG = {
  url: "https://zgkrtlpgozqjrmxbksld.supabase.co",
  key: "sb_publishable_LN1adXgbzo154fccPDcMpA_f5L9-rlm",                 // public (publishable) key, same as the current site
  sbLib: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js",
};
const SESSION_KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";               // shared with the current site (same origin)

// ---------- small utils
import { iconSvg, EMOJI } from "./ds/icons.js?v=92c97867bb";
import { PALETTE, ACTION, TEXT, SURFACES } from "./ds/conformance.js?v=92c97867bb";
// YuVi DS icon as an element (fixed SVG strings from ds/icons.js only; never user text)
export function icon(name) { const s = document.createElement("span"); s.innerHTML = iconSvg(name); return s.firstChild; }
// a card icon from content: a known legacy emoji becomes the matching small DS icon, anything else stays short text
export function glyph(v) { const s = String(v ?? ""); return Object.hasOwn(EMOJI, s) ? icon(s) : s.slice(0, 4); }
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
  // D-01a: account functions that so far lived only in the old root page (registration, forgotten password, new password)
  back() { return location.origin + BASE + "account/"; },
  async signUp(email, password) {
    const c = await sb(); const { data, error } = await c.auth.signUp({ email, password, options: { data: { phone: null }, emailRedirectTo: this.back() } });
    if (error) throw new Error(/already/i.test(error.message) ? L("This email is already registered: sign in or reset the password", "Ця пошта вже зареєстрована: увійдіть або відновіть пароль") : error.message);
    await this.refresh(); return { confirm: !data.session };
  },
  async resetPassword(email) {
    const c = await sb(); const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: this.back() });
    if (error) throw new Error(error.message);
  },
  async setPassword(password) {
    const c = await sb(); const { error } = await c.auth.updateUser({ password });
    if (error) throw new Error(error.message);
    try { sessionStorage.removeItem("ys.recovery"); } catch {}
  },
  // a sign-in link (confirmation, recovery) lands anywhere under /s/ (also through the root forwarder): let supabase-js read
  // the hash, then send a recovery to the account page, where a new password is asked for
  // D-01b: the bank returns to /?paid=<id> or /paid.html -> /?paid=1 (pay-create redirectUrl); the root forwarder passes the
  // query to /s/. Nothing is paid or changed here: the account page only READS the status the server webhook wrote.
  fromPaid() {
    const u = new URL(location.href); if (!u.searchParams.has("paid")) return false;
    try { sessionStorage.setItem("ys.paid", "1"); } catch {}
    u.searchParams.delete("paid"); history.replaceState(null, "", u.pathname + u.search + u.hash);
    if (PAGE !== "account") { location.replace(BASE + "account/" + location.hash); return true; }
    return false;
  },
  // D-01b: read-only views of what the server already holds for this account (RLS: own rows / own folder only).
  // Explicit columns: the card token is never requested.
  async billing() {
    const c = await sb();
    const uid = this.user.id;                                            // audit A5-L-4: filtered here too, not by RLS alone
    const s = await c.from("subscriptions").select("current_period_end,auto_renew,card_mask").eq("user_id", uid).maybeSingle();
    const p = await c.from("payments").select("created_at,amount_kop,status,product,kind,provider,reversed_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(20);
    if (s.error || p.error) throw new Error((s.error || p.error).message);
    return { sub: s.data, payments: p.data || [] };
  },
  async files() {
    const c = await sb(), dir = this.user.id, st = c.storage.from("media");
    const ls = async p => { const { data, error } = await st.list(p, { limit: 100, sortBy: { column: "created_at", order: "desc" } }); if (error) throw new Error(error.message); return data || []; };
    const out = [];                                                   // files sit in <uid>/<kind>/<file> (e.g. cine/): two levels
    for (const e of await ls(dir)) {
      if (e.id) out.push({ path: dir + "/" + e.name, e });
      else for (const f of await ls(dir + "/" + e.name)) if (f.id) out.push({ path: dir + "/" + e.name + "/" + f.name, e: f });
    }
    return out.map(({ path, e }) => ({ name: path.slice(dir.length + 1), size: e.metadata?.size || 0, at: e.created_at,
      link: async () => { const r = await st.createSignedUrl(path, 600); if (r.error) throw new Error(r.error.message); return r.data.signedUrl; } }));
  },
  async fromLink() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has("access_token") && !q.has("error_description")) return false;
    const recovery = q.get("type") === "recovery";
    const c = await sb(); await c.auth.getSession();                 // waits until the link's session is stored
    if (q.has("error_description")) { try { sessionStorage.setItem("ys.linkError", q.get("error_description")); } catch {} }
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    if (recovery) { try { sessionStorage.setItem("ys.recovery", "1"); } catch {} }
    if ((recovery || q.has("error_description")) && PAGE !== "account") { location.replace(BASE + "account/"); return true; }
    return false;
  },
};
// owner-only private store (existing owner_kv RPCs; the server checks is_owner)
export const ownerKV = {
  async get(key) { const c = await sb(); const { data, error } = await c.rpc("owner_kv_get", { p_key: key }); if (error) throw error; return data; },
  async set(key, value) { const c = await sb(); const { error } = await c.rpc("owner_kv_set", { p_key: key, p_value: value }); if (error) throw error; },
};

// ---------- PageSpec
export const TYPES = ["hero", "section", "heading", "text", "button", "grid", "card", "image", "tool", "footer"];
export const STYLE_KEYS = {
  color: "color", background: "color", fontSize: [10, 72], fontWeight: [400, 800], textAlign: ["left", "center", "right"],
  padding: [0, 64], radius: [0, 40], shadow: ["none", "s", "m", "l"], width: [20, 100], minHeight: [0, 640], gap: [0, 48],
  border: ["none", "line", "accent"], animation: ["none", "fade", "rise"], fontFamily: ["system", "serif", "mono", "rounded"], hidden: "bool",
};
export const TOOL_ACTIONS = ["account", "owner"];                       // D-01c: the R1 product tools are retired from the active site
const FONTS = { system: "var(--font)", serif: "Georgia, 'Times New Roman', serif", mono: "ui-monospace, Menlo, monospace", rounded: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" };

export function validStyle(k, v) {
  const r = STYLE_KEYS[k]; if (!r) return false;
  if (r === "color") return typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);
  if (r === "bool") return typeof v === "boolean";
  if (Array.isArray(r) && typeof r[0] === "number") return typeof v === "number" && v >= r[0] && v <= r[1];
  return r.includes(v);
}
export function safeHref(u) { return typeof u === "string" && !/^\/[\/\\]/.test(u) && (/^(\/|\.\/|\.\.\/|#)/.test(u) || /^https:\/\//.test(u)) ? u : "#"; }   // no protocol-relative //host
// LEGACY-REMOVE-001: outside the owner's editor only Design System D colours are ever painted. A stored page or global design
// from before the design check (old accent, light background …) is left untouched in the data but cannot show an old design:
// an off-palette colour falls back to the D default. Inside the editor the draft is shown as edited (D-06), and approval is
// refused while it has conflicts (ds/conformance.js).
const inD = v => PALETTE.includes(String(v).toLowerCase());
function applyStyle(el, st = {}, typeSt = {}, editing = false) {
  const s = { ...typeSt, ...st };
  for (const [k, v] of Object.entries(s)) {
    if (!validStyle(k, v)) continue;
    if (!editing && STYLE_KEYS[k] === "color" && !inD(v)) continue;
    // APERTURE-004: a stored style can never bring back a solid white/blue button. The main action keeps its APERTURE edge, halo
    // and pill: a background only changes its void (--yv-primary-bg), and outside the editor only to a D surface.
    const isBtn = el.classList?.contains("c-button"), isMain = isBtn && el.classList.contains("primary");
    if (isMain && k === "background") { if (editing || SURFACES.includes(String(v).toLowerCase())) el.style.setProperty("--yv-primary-bg", v); continue; }
    if (!editing && (isBtn && k === "background" && !SURFACES.includes(String(v).toLowerCase()) || isMain && (k === "border" || k === "radius"))) continue;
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
export function applyTokens(tokens = {}, editing = false) {
  const r = document.documentElement.style;
  for (const k of ["--accent", "--bg", "--fg", "--radius", "--font"]) r.removeProperty(k);
  const ok = (v, list) => /^#[0-9a-f]{6}$/i.test(v || "") && (editing || list.includes(v.toLowerCase()));
  if (ok(tokens.accent, ACTION)) r.setProperty("--accent", tokens.accent);
  if (ok(tokens.bg, ["#000000"])) r.setProperty("--bg", tokens.bg);          // D: the background is always black
  if (ok(tokens.fg, TEXT)) r.setProperty("--fg", tokens.fg);
  if (typeof tokens.radius === "number" && tokens.radius >= 0 && tokens.radius <= 40) r.setProperty("--radius", tokens.radius + "px");
  if (FONTS[tokens.font]) r.setProperty("--font", FONTS[tokens.font]);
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
    case "grid": el = h("div", { class: "c-grid" }, (c.children || []).map(k => renderComponent(k, ctx))); break;
    case "card": el = h(p.href ? "a" : "div", { class: "c-card", href: p.href ? safeHref(p.href) : null },
      p.icon ? h("div", { class: "ico", "aria-hidden": "true" }, glyph(p.icon)) : null, h("h3", {}, t(p.title)), h("p", {}, t(p.text)),
      p.badge ? h("span", { class: "badge " + (["ok", "warn", "bad"].includes(p.tone) ? p.tone : "") }, t(p.badge)) : null); break;
    case "image": el = h("figure", { class: "c-image", style: "margin:0" }, h("img", { src: safeHref(p.src), alt: t(p.alt), loading: "lazy" })); break;
    case "tool": el = h("div", { class: "c-tool" }); if (TOOL_ACTIONS.includes(p.action)) ctx.tools.push([el, p.action, p]); break;
    case "footer": el = h("footer", { class: "c-footer" }, t(p.text)); break;
  }
  el.dataset.cid = c.id; el.dataset.type = c.type;
  applyStyle(el, c.style, (ctx.spec.typeStyles || {})[c.type], ctx.editing);
  if (el.dataset.hidden && !ctx.editing) el.style.display = "none";
  return el;
}
export async function renderPage(spec, root, opts = {}) {
  const ctx = { spec, tools: [], editing: !!opts.editing };
  applyTokens(spec.tokens, ctx.editing);
  root.replaceChildren(...spec.components.map(c => renderComponent(c, ctx)).filter(Boolean));
  for (const [el, action, p] of ctx.tools) {
    try { const m = await import(BASE + "assets/tools/" + action + ".js" + REL); await m.mount(el, { props: p, editing: ctx.editing }); }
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
const NAV = [["", "home", "Home", "Головна"], ["account/", "user", "Account", "Акаунт"]];   // D-01c: no product pages
function shell(page) {
  const here = location.pathname;
  const cur = p => BASE + p === here ? "page" : null;
  const top = h("header", { class: "top" }, h("div", { class: "wrap" },
    h("a", { class: "logo", href: BASE }, "YuVi", h("b", {}, "Studio")),
    h("nav", { "aria-label": "main" }, NAV.map(([p, , en, uk]) => h("a", { href: BASE + p, "aria-current": cur(p) }, L(en, uk)))),
    h("button", { class: "chip", onclick: () => setLang(LANG === "uk" ? "en" : "uk"), "aria-label": "language" }, LANG === "uk" ? "EN" : "UA"),
    auth.owner ? h("a", { class: "chip", href: BASE + "owner/" }, L("Owner", "Власник")) : null));
  const tab = h("nav", { class: "tabbar", "aria-label": "tabs" }, NAV.map(([p, i, en, uk]) => h("a", { href: BASE + p, "aria-current": cur(p) }, icon(i), L(en, uk))));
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
  if (!booted) { try { if (await auth.fromLink()) return; } catch { /* a broken link: public mode */ } if (auth.fromPaid()) return; }
  if (!booted || rerender) { try { await auth.refresh(); } catch { /* offline auth: public mode */ } }
  booted = true;
  const res = await fetch(BASE + "specs/" + page + ".json", { cache: "no-cache" });
  let spec = await res.json();
  let source = "public", global = null, draft = null;
  if (auth.owner) {                                         // owner sees the approved private version; the working draft only in the editor (R3+)
    try {
      const rec = await ownerKV.get("uvt.page." + page);
      const appr = (rec?.versions || []).find(v => v.v === rec.approved)?.spec;
      if (appr?.components) { spec = appr; source = "approved"; }
      if (rec?.draft?.components) draft = rec.draft;
    } catch { /* keep public spec */ }
    try { global = await ownerKV.get("uvt.global"); } catch {}
  }
  const { top, tab } = shell(page);
  const main = h("main", {}, h("div", { class: "wrap", id: "page" }));
  document.body.replaceChildren(top, main, tab);
  await renderPage(mergeGlobal(spec, global), $("#page"), {});
  window.YS = { spec, page, source };
  if (auth.owner) {
    const ed = await import(BASE + "assets/editor.js" + REL);
    ed.attach({ page, spec: draft || spec, approvedSpec: spec, global, source: draft ? "draft" : source, root: $("#page") });
  }
}
if (!window.YS_NO_BOOT) boot().catch(e => { document.body.append(h("p", { class: "err", style: "padding:16px" }, "Error: " + e.message)); });
