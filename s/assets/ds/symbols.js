// YuVi Design System — APERTURE universal symbol catalogue (YUVI-APERTURE-IMPLEMENT-001, DS 0.3.0-aperture.2 CANDIDATE).
// ONE source of every symbol of every YuVi/YAB UI. Products pin this file (Workspace: design/ds-pin/PIN.json); nobody draws a copy.
//
//   REFERENCE  the owner's visual reference of the home screen, byte for byte: FRESH-006-reference.svg from
//              APERTURE-FRESH-006-reference.zip (owner upload 2026-12-13; zip/svg SHA-256 in DS_VERSION.json "reference").
//              Geometry, gradients, strokes, coordinates and labels are NOT edited here (owner: «Не перемальовуй еталон»).
//   SECTION    the four section symbols cut out of REFERENCE (role "section": colour = section identity, FRESH-004 stops).
//   NAV        the four bottom-navigation symbols cut out of REFERENCE (role "nav": neutral, #dce4ee current / #929baa other).
//   SERVICE    neutral 24x24 service icons moved verbatim from the Workspace (app/app.js ICONS) so no product keeps its own set;
//              the Studio set stays in icons.js and is re-exported here, so one import gives the whole catalogue.
//   homeSvg()  REFERENCE with real links over it: each group and nav item becomes an <a> with an invisible hit area and a focus
//              ring; nothing visible is added, moved or recoloured (proved by tests/design/symbols.test.mjs + the pixel e2e).
// Rules (checked by tools/check_legacy.py and the Workspace gate): section colours only inside this file; inline marks never sit
// on a square tile; a section symbol is never larger than the home-screen ring (42.31 of 60, FRESH-005); status keeps its own colours.
// Status: CANDIDATE for owner acceptance on a real iPhone. Not an approved token set, not production.
import { ICONS as STUDIO_ICONS } from "./icons.js?v=367803cb65";
export { STUDIO_ICONS };
export const REFERENCE = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 390 780\" width=\"390\" height=\"780\" font-family=\"system-ui, -apple-system, sans-serif\">\n<defs><linearGradient id=\"reference60\" x1=\"0\" y1=\"0\" x2=\".9\" y2=\"1\"><stop stop-color=\"#d9f8ff\"/><stop offset=\".55\" stop-color=\"#1b8fa7\"/><stop offset=\"1\" stop-color=\"#7ce7ff\"/></linearGradient><linearGradient id=\"reference61\" x1=\"0\" y1=\"0\" x2=\".9\" y2=\"1\"><stop stop-color=\"#d9e7ff\"/><stop offset=\".55\" stop-color=\"#4e74c9\"/><stop offset=\"1\" stop-color=\"#8fb3ff\"/></linearGradient><linearGradient id=\"reference62\" x1=\"0\" y1=\"0\" x2=\".9\" y2=\"1\"><stop stop-color=\"#e7dfff\"/><stop offset=\".55\" stop-color=\"#6d52d9\"/><stop offset=\"1\" stop-color=\"#b59cff\"/></linearGradient><linearGradient id=\"reference63\" x1=\"0\" y1=\"0\" x2=\".9\" y2=\"1\"><stop stop-color=\"#fff0d9\"/><stop offset=\".55\" stop-color=\"#a96d1e\"/><stop offset=\"1\" stop-color=\"#ffc56a\"/></linearGradient></defs>\n<rect width=\"390\" height=\"780\" fill=\"#000000\"/>\n<text x=\"195\" y=\"55\" fill=\"#edf0f5\" font-size=\"18\" font-weight=\"400\" text-anchor=\"middle\">Робочий простір</text>\n<g transform=\"translate(92 275)\" stroke=\"url(#reference60)\" stroke-width=\"1.1\" stroke-linejoin=\"round\" stroke-linecap=\"round\" fill=\"#000000\"><path d=\"M18 1 34 10V28L18 37 2 28V10Z\"/><path d=\"M2 10 18 19 34 10M18 19V37\" fill=\"none\" opacity=\".8\"/></g>\n<text x=\"110\" y=\"334\" fill=\"#e9ecf1\" text-anchor=\"middle\" font-size=\"14\">Продукти</text>\n<g transform=\"translate(262 275)\" stroke=\"url(#reference61)\" stroke-width=\"1.1\" stroke-linejoin=\"round\" stroke-linecap=\"round\" fill=\"#000000\"><circle cx=\"18\" cy=\"19\" r=\"17\"/><circle cx=\"18\" cy=\"19\" r=\"7\" stroke-width=\".9\"/></g>\n<text x=\"280\" y=\"334\" fill=\"#e9ecf1\" text-anchor=\"middle\" font-size=\"14\">Технології</text>\n<g transform=\"translate(92 425)\" stroke=\"url(#reference62)\" stroke-width=\"1.1\" stroke-linejoin=\"round\" stroke-linecap=\"round\" fill=\"#000000\"><path d=\"M18 1 36 19 18 37 0 19Z\"/><circle cx=\"18\" cy=\"19\" r=\"5\"/></g>\n<text x=\"110\" y=\"484\" fill=\"#e9ecf1\" text-anchor=\"middle\" font-size=\"14\">Дослідження</text>\n<g transform=\"translate(262 425)\" stroke=\"url(#reference63)\" stroke-width=\"1.1\" stroke-linejoin=\"round\" stroke-linecap=\"round\" fill=\"#000000\"><path d=\"M8 3H28L36 19 28 35H8L0 19Z\"/><path d=\"m14 12-7 7 7 7m8-14 7 7-7 7\" fill=\"none\" stroke-width=\".9\"/></g>\n<text x=\"280\" y=\"484\" fill=\"#e9ecf1\" text-anchor=\"middle\" font-size=\"14\">Розробки</text>\n<g transform=\"translate(48 714)\" stroke=\"#dce4ee\" stroke-width=\"1.1\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m-9 0 9-8 9 8M-7-1v11h4V4h6v6h4V-1\"/></g>\n<text x=\"48\" y=\"744\" font-size=\"11\" text-anchor=\"middle\" fill=\"#e9ecf1\">Головна</text>\n<g transform=\"translate(146 714)\" stroke=\"#929baa\" stroke-width=\"1.1\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"-2\" cy=\"-1\" r=\"7\"/><path d=\"m3 4 7 7\"/></g>\n<text x=\"146\" y=\"744\" font-size=\"11\" text-anchor=\"middle\" fill=\"#929baa\">Пошук</text>\n<g transform=\"translate(244 714)\" stroke=\"#929baa\" stroke-width=\"1.1\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M-10-7h8l3 3h9v14h-20Z\"/></g>\n<text x=\"244\" y=\"744\" font-size=\"11\" text-anchor=\"middle\" fill=\"#929baa\">Файли</text>\n<g transform=\"translate(342 714)\" stroke=\"#929baa\" stroke-width=\"1.1\" fill=\"none\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cy=\"-4\" r=\"4\"/><path d=\"M-9 10q0-9 9-9t9 9\"/></g>\n<text x=\"342\" y=\"744\" font-size=\"11\" text-anchor=\"middle\" fill=\"#929baa\">Акаунт</text>\n</svg>\n";
const cut = (re) => { const m = REFERENCE.match(re); if (!m) throw new Error("APERTURE reference: part missing"); return m[0]; };
const grad = (n) => cut(new RegExp(`<linearGradient id="reference${n}"[^]*?</linearGradient>`));
// section symbols: [id, label, gradient #, palette (FRESH-004: light edge, depth, accent), reference group]
export const SECTION = [
  ["products", "Продукти", 60, ["#d9f8ff", "#1b8fa7", "#7ce7ff"]],
  ["technologies", "Технології", 61, ["#d9e7ff", "#4e74c9", "#8fb3ff"]],
  ["research", "Дослідження", 62, ["#e7dfff", "#6d52d9", "#b59cff"]],
  ["developments", "Розробки", 63, ["#fff0d9", "#a96d1e", "#ffc56a"]],
].map(([id, label, n, palette]) => {
  const g = cut(new RegExp(`<g transform="translate\\((\\d+) (\\d+)\\)" stroke="url\\(#reference${n}\\)"[^]*?</g>`));
  const [, x, y] = g.match(/translate\((\d+) (\d+)\)/);
  const text = cut(new RegExp(`<text[^>]*>${label}</text>`));
  return { id, label, role: "section", palette, gradient: grad(n), group: g, text, at: [+x, +y], box: [36, 38] };
});
export const NAV = [["home", "Головна", 48], ["search", "Пошук", 146], ["files", "Файли", 244], ["account", "Акаунт", 342]].map(([id, label, x]) => ({
  id, label, role: "nav", group: cut(new RegExp(`<g transform="translate\\(${x} 714\\)"[^]*?</g>`)), text: cut(new RegExp(`<text x="${x}" y="744"[^>]*>${label}</text>`)), at: [x, 714] }));
export const SERVICE = {
  w: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  overview: '<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  divisions: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  production: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>',
  labs: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/>',
  research: '<path d="M5 4h10l4 4v12H5z"/><path d="M8 11h8M8 15h6"/>',
  releases: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/>',
  decisions: '<path d="M5 12l4 4 10-10"/>',
  problems: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  s: '<path d="M5 12l4 4 10-10"/><circle cx="12" cy="12" r="10"/>',
  ideas: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>',
  design: '<circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10" r="1.2"/><circle cx="12" cy="7.5" r="1.2"/><circle cx="15.5" cy="10" r="1.2"/><path d="M12 21a3 3 0 0 1 0-6h1.5"/>',
  more: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  trust: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  evolution: '<path d="M4 18c3-8 6-8 8-4s5 4 8-4"/><path d="M17 6h3v3"/>',
  // PERCEPTION-AUDIT-002 candidates: plain UI glyphs in the same 24-grid line style (not brand marks)
  run: '<path d="M8 5.5v13l11-6.5z"/>',
  stages: '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><path d="M7 12h3M14 12h3"/>',
  mechanism: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>',
  update: '<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v4h-4"/>',
  pulse: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  rate: '<path d="M12 4l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8z"/>',
  measure: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
};
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// one section symbol on its own (inline mark: no tile, black core, transparent outside); px = rendered size of the 36-unit box
export function sectionSvg(id, px = 36, title = "") {
  const s = SECTION.find((x) => x.id === id); if (!s) throw new Error("unknown section symbol " + id);
  const g = s.group.replace(/translate\(\d+ \d+\)/, "translate(0 0)");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 38" width="${px}" height="${Math.round(px * 38 / 36 * 100) / 100}" class="yv-sym yv-sym--${id}"${title ? ` role="img" aria-label="${esc(title)}"` : ' aria-hidden="true"'}><defs>${s.gradient}</defs>${g}</svg>`;
}
// nav ink, read from REFERENCE (current item = "Головна" in the reference, other items = the rest): stroke of the symbol, fill of the label
const inkOf = (x) => ({ stroke: x.group.match(/stroke="(#[0-9a-f]{6})"/)[1], label: x.text.match(/fill="(#[0-9a-f]{6})"/)[1] });
export const NAV_INK = { current: inkOf(NAV[0]), other: inkOf(NAV[1]) };
// current: true → the reference's "current" ink, false → its "other" ink (one rule for every nav that uses these symbols)
export function navSvg(id, px = 24, current = undefined) {
  const s = NAV.find((x) => x.id === id); if (!s) throw new Error("unknown nav symbol " + id);
  let g = s.group.replace(/translate\([-\d]+ [-\d]+\)/, "translate(0 0)");
  if (current !== undefined) g = g.replace(/stroke="#[0-9a-f]{6}"/, `stroke="${(current ? NAV_INK.current : NAV_INK.other).stroke}"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-12 -12 24 24" width="${px}" height="${px}" class="yv-nav-sym" aria-hidden="true">${g}</svg>`;
}
export function serviceSvg(k, px = 24) {
  const p = SERVICE[k] ?? STUDIO_ICONS[k]; if (!p) throw new Error("unknown service symbol " + k);
  return `<svg viewBox="0 0 24 24" width="${px}" height="${px}" aria-hidden="true">${p}</svg>`;
}
// The home screen = REFERENCE + links. href: { products, technologies, research, developments, home, search, files, account }.
// Hit areas: 112x96 per group (FRESH-006: «зони дотику можуть бути 112×96 і більше»), 80x56 per nav item; transparent, so the
// picture stays the reference. current: id of the nav item for aria-current.
export function homeSvg(href, { current = "home", title = "Робочий простір" } = {}) {
  let s = REFERENCE.replace('<svg xmlns="http://www.w3.org/2000/svg"', `<svg xmlns="http://www.w3.org/2000/svg" class="yv-home" role="group" aria-label="${esc(title)}"`);
  const wrap = (part, id, label, rect) => `<a href="${esc(href[id] ?? "#")}" class="yv-hit" aria-label="${esc(label)}"${id === current ? ' aria-current="page"' : ""}><rect class="yv-hit__area" x="${rect[0]}" y="${rect[1]}" width="${rect[2]}" height="${rect[3]}" rx="18" fill="transparent"/>${part}</a>`;
  for (const x of SECTION) { const part = x.group + "\n" + x.text; s = s.replace(part, wrap(part, x.id, x.label, [x.at[0] + 18 - 56, x.at[1] - 18, 112, 96])); }
  for (const x of NAV) { const part = x.group + "\n" + x.text; s = s.replace(part, wrap(part, x.id, x.label, [x.at[0] - 40, 690, 80, 64])); }
  return s;
}
// ---- PERCEPTION-AUDIT-001: the same home for every person -------------------------------------------------------------
// Ink of the reference (read from REFERENCE, so aperture.css can be checked against it): title, labels, secondary, current nav.
export const INK = {
  title: REFERENCE.match(/<text x="195" y="55" fill="(#[0-9a-f]{6})"/)[1],
  label: SECTION[0].text.match(/fill="(#[0-9a-f]{6})"/)[1],
  secondary: NAV_INK.other.stroke,
  current: NAV_INK.current.stroke,
};
// Accessibility profile of the home screen: the reference picture (SVG) is the standard profile; when the person's text is
// larger than default, or the screen is narrower than 320 CSS px, the same symbols and labels are shown as semantic HTML that
// reflows and grows with the text (WCAG 1.4.4 / 1.4.10). Nothing new is drawn: the symbols are sectionSvg()/navSvg().
export function homeHtml(href, { current = "home", title = "Робочий простір" } = {}) {
  const a = (id, label, svg, cur) => `<li><a href="${esc(href[id] ?? "#")}"${cur ? ' aria-current="page"' : ""}>${svg}<span>${esc(label)}</span></a></li>`;
  return `<div class="ap-home-access">${title ? `<h1>${esc(title)}</h1>` : ""}<ul class="ap-home-sections">${SECTION.map((s) => a(s.id, s.label, sectionSvg(s.id, 36), false)).join("")}</ul>` +
    `<nav aria-label="Навігація"><ul class="ap-home-nav">${NAV.map((n) => a(n.id, n.label, navSvg(n.id, 24, n.id === current), n.id === current)).join("")}</ul></nav></div>`;
}
// The whole home: one title for assistive technology + both profiles; CSS shows one picture (aperture.css .ap-home, [data-ap-profile]).
export function homeScreen(href, opts = {}) {
  const t = opts.title ?? "Робочий простір";
  return `<div class="ap-home"><h1 class="ap-home-title">${esc(t)}</h1>${homeSvg(href, opts)}${homeHtml(href, { ...opts, title: "" })}</div>`;
}
// Sets data-ap-profile on <html>: "access" when text is larger than the platform default or the viewport is < 320 px.
export function apertureProfile(root = globalThis.document?.documentElement) {
  if (!root) return "standard";
  const apple = globalThis.CSS?.supports?.("font", "-apple-system-body") ?? false, base = apple ? 17 : 16;
  const fs = parseFloat(getComputedStyle(root).fontSize) || base, w = globalThis.innerWidth || 390;
  const p = fs > base + 0.5 || w < 320 ? "access" : "standard";
  root.dataset.apProfile = p; return p;
}

// ---- PERCEPTION-AUDIT-002 / NAVIGATION-001: one screen = one level, like folders --------------------------------------------
// Every navigation level has the composition of FRESH-006: the context name at the top, the next directions as compact symbols
// with short labels in open space (reference columns 110/280 of 390, rows 150 apart, symbol box 36), and the same bottom bar
// (Головна = one tap to the start). Only "Назад" is added at the top left. No explanations, states or extra actions here:
// a level offers choices; work screens (lists, documents, tools) are separate and may scroll.
// item: { href, label, sym: section id | SERVICE key, id?, count? }  (count: a number that changes the choice, e.g. decisions waiting)
const itemSym = (k) => SECTION.some((x) => x.id === k) ? sectionSvg(k, 36) :
  `<svg viewBox="0 0 24 24" width="36" height="36" class="yv-sym yv-sym--item" aria-hidden="true" fill="none" stroke="${INK.label}" stroke-width="${Math.round(1.1 * 24 / 36 * 100) / 100}" stroke-linecap="round" stroke-linejoin="round">${SERVICE[k] ?? STUDIO_ICONS[k] ?? ""}</svg>`;
// home: where «Головна» leads when the product has no bottom bar (YAB: its approved home has none); one tap, top right
export function levelHtml({ title, back, items, mark = "", home = "" }) {
  const li = (x) => `<li><a class="ap-item" href="${esc(x.href)}"${x.id ? ` id="${esc(x.id)}"` : ""}>${itemSym(x.sym)}<span class="ap-item-l">${esc(x.label)}${x.count ? ` <span class="ap-count">${esc(x.count)}</span>` : ""}</span></a></li>`;
  return `<div class="ap-level"><header class="ap-level-top">${back ? `<a class="ap-level-back" href="${esc(back)}" aria-label="Назад"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="${INK.secondary}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg></a>` : "<span></span>"}` +
    `<h1 class="ap-level-title">${mark}${esc(title)}</h1>${home ? homeLink(home) : "<span></span>"}</header><ul class="ap-level-items" data-n="${items.length}">${items.map(li).join("")}</ul></div>`;
}
export const homeLink = (href) => `<a class="ap-level-home" href="${esc(href)}" aria-label="Головна">${navSvg("home", 24, false)}</a>`;
// The bottom bar of the reference as HTML, for every level and work screen (visual continuity; Головна = one tap home)
export function navBarHtml(href, current = "home") {
  return NAV.map((n) => { const on = n.id === current, ink = on ? NAV_INK.current : NAV_INK.other;
    return `<a href="${esc(href[n.id] ?? "#")}" class="nav-ref"${on ? ' aria-current="page"' : ""}>${navSvg(n.id, 24, on)}<span style="color:${ink.label}">${esc(n.label)}</span></a>`; }).join("");
}

// ── YAB HOME (NEXT-004): the owner's approved home screen of YAB, YAB-HOME-OWNER-REFERENCE-001 (IMG_4282.webp, 1320x1516,
// SHA-256 in DS_VERSION.json "yab_reference" (served copies carry no 64-hex string), owner upload 2026-12-14 20:33Z). The raster is not
// edited and not embedded; these are VECTOR CANDIDATES fitted to it by least squares (yuvi-workspace design/yab-home/fit_reference.py
// → fit.json; 1 CSS px = 3 raster px, frame width 440). Every number below is a fitted value / 3, rounded to 0.001.
// Status: CANDIDATE for owner acceptance (the raster is the reference; the vectors need comparison and acceptance).
export const YAB_HOME = {
  reference: { file: "YAB-HOME-OWNER-REFERENCE-001.webp", sha256_prefix: "e69cd004bdb8ec51", px: [1320, 1516], css_scale: 3, frame: 440 },
  text: { question: "Що потрібно виконати?", placeholder: "Введи завдання...", run: "Виконати" },
  // centres in the 440-wide frame (CSS px): mark, symbol row, label baseline
  at: { mark: [220.002, 86.852], symbols: [[105.667, 404.432], [220.004, 404.426], [334.349, 404.431]], labelBaseline: 448.67 },
};
// three section symbols of YAB, in their own colours (flat in the raster: median stroke colour of the core pixels)
export const YAB_SYMBOL = {
  tasks: { label: "Завдання", ink: "#97b3ed", sw: 1.072,
    body: '<rect x="4.1" y="3.062" width="31.8" height="33.876" rx="3.261"/><path d="M11.526 14.707H28.409M11.526 22.119H28.409M11.526 29.531H23.121" stroke-width="1.118" stroke-linecap="butt"/>' },
  evolution: { label: "Еволюція", ink: "#ada1e9", sw: 1.079,
    body: '<path d="M4.111 19.533A15.889 15.889 0 1 1 20 35.889A9.515 9.515 0 1 1 29.5 25.841"/><circle cx="20" cy="20.009" r="3.16"/>' },
  capabilities: { label: "Здібності", ink: "#8be1ef", sw: 1.062, // not strictly isometric in the raster: side vertices 8.464 above centre, inner vertex 1.051 below
    body: '<path d="M20 2.009 35.893 11.536V29.527L20 37.991 4.107 29.527V11.536Z"/><path d="M4.107 11.536 20 21.051 35.893 11.536M20 21.051V37.991"/>' },
};
// one YAB section symbol, inline (no tile), 40-unit box centred on the fitted centre; px = rendered size
export function yabSymbolSvg(id, px = 40) {
  const s = YAB_SYMBOL[id]; if (!s) throw new Error("unknown YAB symbol " + id);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="${px}" height="${px}" class="yv-sym yab-sym yab-sym--${id}" aria-hidden="true" fill="none" stroke="${s.ink}" stroke-width="${s.sw}" stroke-linecap="round" stroke-linejoin="round">${s.body}</svg>`;
}
// the HOME ring: thin gradient ring + faint outer ring (radial profile of the raster: peak r 24.37, outer r 26.33). Not the PWA
// icon (docs/yab-pwa ICONS.json stays unchanged): this is the ring drawn in the approved HOME composition.
export function yabMarkSvg(px = 60) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60" width="${px}" height="${px}" class="yab-mark-svg" aria-hidden="true" fill="none">` +
    `<defs><linearGradient id="yab-mark-g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#c8cde8"/><stop offset=".35" stop-color="#a2b2de"/><stop offset=".7" stop-color="#7896d4"/><stop offset="1" stop-color="#8aa2e4"/></linearGradient></defs>` +
    `<circle cx="30" cy="30" r="26.33" stroke="#10121a" stroke-width="1"/><circle cx="30" cy="30" r="24.372" stroke="url(#yab-mark-g)" stroke-width="1.259"/></svg>`;
}
// The YAB home composition as semantic HTML (one question = h1 labelling the one field, one action, three sections). Geometry and
// colours are in aperture.css (.yab-home*). extra: sections after the three (variant B only; not active by default, not approved).
export function yabHomeHtml({ value = "", sections, extra = [], ids = {} } = {}) {
  const t = YAB_HOME.text, I = { form: "yab-form", input: "yab-input", run: "yab-run", q: "yab-q", ...ids };
  const secs = [...sections.map((s) => ({ ...s, svg: yabSymbolSvg(s.sym) })), ...extra.map((s) => ({ ...s, svg: s.svg }))];
  return `<div class="yab-home" data-n="${secs.length}"><span class="yab-home__mark">${yabMarkSvg(60)}</span>` +
    `<form class="yab-home__form" id="${esc(I.form)}" autocomplete="off"><h1 class="yab-home__q" id="${esc(I.q)}">${esc(t.question)}</h1>` +
    `<textarea class="yab-home__field" id="${esc(I.input)}" aria-labelledby="${esc(I.q)}" placeholder="${esc(t.placeholder)}">${esc(value)}</textarea>` +
    `<button class="yab-home__run" id="${esc(I.run)}" type="submit">${esc(t.run)}</button></form>` +
    `<nav class="yab-home__secs" aria-label="Розділи YAB">${secs.map((s) => `<a class="yab-home__sec" href="${esc(s.href)}"${s.id ? ` id="${esc(s.id)}"` : ""}>${s.svg}<span>${esc(s.label)}</span></a>`).join("")}</nav></div>`;
}

// ── Workspace HOME with one universal intent field (NEXT-005 CONSOLIDATED-02, owner 2026-12-14 22:23Z) ─────────────────────
// CANDIDATE for owner acceptance, not approved geometry. The title and the four open symbols 2×2 of FRESH-006 stay; one field
// «Що потрібно відкрити або виконати?» with an outline «Виконати» sits a little below the middle: the free space is split so the
// field's centre lands near 60–65 % of the available height with the keyboard closed (a proportion, not a fixed coordinate,
// aperture.css .ap-wh). With the keyboard open (followVisualViewport) the field and the action sit right above it, the symbols
// give way for the time being; the field is the same element, so typed text is never lost. At most ONE context line above the
// field ({ href, text } + optional { allHref }), never a list of cards; nothing when there is nothing current.
export function intentHomeHtml(href, { title = "Робочий простір", question = "Що потрібно відкрити або виконати?", run = "Виконати", value = "",
  context = null, ids = {} } = {}) {
  const I = { form: "ap-wh-form", input: "ap-wh-input", run: "ap-wh-run", ctx: "ap-wh-ctx", ...ids };
  const sec = (s) => `<li><a class="ap-wh__sec" href="${esc(href[s.id] ?? "#")}">${sectionSvg(s.id, 36)}<span>${esc(s.label)}</span></a></li>`;
  const ctx = context ? `<p class="ap-wh__ctx" id="${esc(I.ctx)}"><a href="${esc(context.href)}">${esc(context.text)}</a>${context.allHref ? `<a class="ap-wh__all" href="${esc(context.allHref)}">${esc(context.allText ?? "Усі роботи")}</a>` : ""}</p>` : "";
  return `<div class="ap-wh" data-kb="0"><h1 class="ap-wh__title">${esc(title)}</h1><ul class="ap-wh__secs" aria-label="Розділи">${SECTION.map(sec).join("")}</ul>` +
    `<form class="ap-wh__form" id="${esc(I.form)}" autocomplete="off">${ctx}<input class="ap-wh__field" id="${esc(I.input)}" type="text" enterkeyhint="go" autocapitalize="sentences" ` +
    `aria-label="${esc(question)}" placeholder="${esc(question)}" value="${esc(value)}"><button class="ap-wh__run" id="${esc(I.run)}" type="submit">${esc(run)}</button></form>` +
    `<div class="ap-wh__rest" aria-hidden="true"></div></div>`;
}
// Keyboard: follows window.visualViewport (Safari shrinks it, not the layout viewport). data-kb="1" only while the field has focus
// AND the visual viewport is at least 120 px shorter than the window (a real on-screen keyboard; a hardware keyboard changes
// nothing). Sets --ap-vvh / --ap-vvt on the root. Stops by itself when the root leaves the document. Returns a stop function.
export function followVisualViewport(root, field, { onChange } = {}) {
  const vv = globalThis.visualViewport, w = globalThis;
  const upd = () => { if (!root.isConnected) return stop();
    const h = vv ? vv.height : w.innerHeight, top = vv ? vv.offsetTop : 0, kb = !!vv && w.document.activeElement === field && w.innerHeight - h >= 120;
    root.style.setProperty("--ap-vvh", h + "px"); root.style.setProperty("--ap-vvt", top + "px");
    if (root.dataset.kb !== (kb ? "1" : "0")) { root.dataset.kb = kb ? "1" : "0"; onChange?.(kb); } };
  const stop = () => { vv?.removeEventListener("resize", upd); vv?.removeEventListener("scroll", upd); w.removeEventListener("resize", upd); field.removeEventListener("focus", upd); field.removeEventListener("blur", upd); };
  vv?.addEventListener("resize", upd); vv?.addEventListener("scroll", upd); w.addEventListener("resize", upd); field.addEventListener("focus", upd); field.addEventListener("blur", upd);
  upd(); return stop;
}
