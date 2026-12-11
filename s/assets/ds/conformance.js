// YuVi Design System — conformance check for PageSpec (YUVI-DESIGN-IMPLEMENT-001-R2, R3). Pure module: no DOM, no network.
// D-06: the owner edits a DRAFT freely; this check runs before approval (editor) and before release (tests/design).
// It never changes, migrates or deletes stored data. It only lists conflicts and, where one exists, a suggested fix as a
// normal PageSpec patch op that the owner may apply to the draft with one tap. Old approved versions stay exactly as stored.
//
// R3: the check works on the EFFECTIVE result, not on single declarations. For every component it resolves the same cascade
// the renderer uses (core.js mergeGlobal + applyStyle): CSS defaults of the component type → global typeStyles → page
// typeStyles → the component's own style, plus inheritance from parent components (text colour inherits, a transparent
// background shows the parent's). Each text part is checked against the background really behind it, in Design System D
// (the only design), with the page tokens applied. It also checks readable sizes, button target size and protected
// functions (hidden or missing). The editor adds a DOM check of the rendered draft (editor.js domAudit) on top of this model.
//
// Roles (UVT-CTX-0009 palette; DS v0.1 tokens; Design System D):
//   page background  : always black #000000
//   surfaces         : #000000 #101010 #141414 #181818 #1f1f1f   (backgrounds of sections, cards, grids …)
//   text             : #ffffff #a3a3a3                           (#767676 is for non-text marks only)
//   main action      : APERTURE (DS 0.3.0, APERTURE-004): black void #000000 with the APERTURE edge, white text. Its fill is fixed by
//                      the DS; no page style or token can paint it (a solid white or blue main button is the retired design)
//   accent token     : #8598b4, the APERTURE edge colour, used only for "accent" borders — never a fill
//   links / focus    : #60a5fa
//   status           : #4ade80 green, #f87171 red — set by the site's own status components, not by page styles
//   warning          : neutral text with a symbol, no colour (owner decision 2026-12-08, INTEGRATION-001: no new colour)
export const SURFACES = ["#000000", "#101010", "#141414", "#181818", "#1f1f1f"];
export const TEXT = ["#ffffff", "#a3a3a3"];
export const ACTION = ["#8598b4"];                 // APERTURE: the accent is the edge colour; not a button fill
export const PALETTE = [...new Set([...SURFACES, "#292929", "#333333", ...TEXT, "#767676", ...ACTION, "#60a5fa", "#4ade80", "#f87171"])];
export const MIN_TEXT = 4.5, MIN_FONT = 12, TARGET = 44;
// CSS defaults of Design System D (s/assets/ds/tokens.css + variants.css + app.css): what a component shows when nothing is set.
// D is the only design since LEGACY-REMOVE-001 (owner decision of 2026-12-08); the comparison variants A–C were removed.
export const VARIANTS = {
  d: { card: "#141414", primaryBg: "#000000", primaryFg: "#ffffff" },   // APERTURE main action: black void, white text
};
const ROOT = { bg: "#000000", fg: "#ffffff", mut: "#a3a3a3" };
// default font size in px of each text part (app.css); heading/hero titles use clamp(), the smallest value is taken
const FONT = { heading: 20, text: 14, button: 14, mainButton: 16, footer: 12, hero: 24, card: 14, tool: 16 };
// only these types render their children (core.js renderComponent); children stored under any other type are never shown
export const RENDERS_CHILDREN = ["hero", "section", "grid"];
const kids = c => RENDERS_CHILDREN.includes(c?.type) ? c.children : null;
// protected functions per page (D-06: cannot be removed or hidden by accident). Approval is refused while one is missing or hidden.
export const PROTECTED = {
  home: [{ what: "sign-in link", uk: "посилання на вхід", match: c => c.type === "button" && c.props?.href === "/s/account/" }],
  account: [{ what: "account tool (sign-in, password reset, account)", uk: "інструмент акаунта (вхід, скидання пароля, кабінет)", match: c => c.type === "tool" && c.props?.action === "account" }],
  owner: [{ what: "owner tool", uk: "інструмент власника", match: c => c.type === "tool" && c.props?.action === "owner" }],
};

const HEX = /^#[0-9a-f]{6}$/i;
const norm = v => typeof v === "string" ? v.toLowerCase() : v;
function lum(hex) {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); }
function nearest(hex, list) {                                     // nearest by perceived lightness; ties keep list order
  const l = lum(hex); return list.reduce((best, c) => Math.abs(lum(c) - l) < Math.abs(lum(best) - l) ? c : best, list[0]);
}
const isButton = type => type === "button";
// same validity rules as core.js validStyle: an invalid value is ignored by the renderer, so it is ignored here too
const RANGES = { fontSize: [10, 72], minHeight: [0, 640], width: [20, 100], padding: [0, 64] };
function valid(k, v) {
  if (k === "color" || k === "background") return typeof v === "string" && HEX.test(v);
  if (k === "hidden") return typeof v === "boolean";
  if (RANGES[k]) return typeof v === "number" && v >= RANGES[k][0] && v <= RANGES[k][1];
  return v != null;
}

// ---------- palette roles of single declarations (unchanged from R2; contrast moved to the effective check)
function checkRoles(type, st, add) {
  const bg = norm(st.background), fg = norm(st.color);
  if (bg != null && valid("background", bg)) {
    const ok = SURFACES;   // APERTURE: no solid white/blue button fill; the main action's fill is fixed by the DS
    if (!ok.includes(bg)) add("background", bg, isButton(type) ? "button background must be black or a dark surface (APERTURE: no white or blue fill)" : "background must be black or a dark surface", nearest(bg, ok));
  }
  if (fg != null && valid("color", fg)) {
    const ok = isButton(type) ? [...TEXT, "#60a5fa", "#000000"] : TEXT;
    if (!ok.includes(fg)) add("color", fg, fg === "#60a5fa" ? "blue text is reserved for actions and links" : ["#4ade80", "#f87171"].includes(fg) ? "green/red are status colours, set by status components" : fg === "#767676" ? "#767676 is for small marks, not text (4.06-4.19:1 on cards)" : PALETTE.includes(fg) ? "this palette colour is not a text colour here" : "text colour is outside the palette", nearest(fg, ok));
  }
  if (st.border === "accent" && !isButton(type)) add("border", "accent", "blue border is reserved for the main action", "line");
  // stored values outside the renderer's ranges are ignored on screen today, but must not be approved (e.g. fontSize 8)
  for (const k of Object.keys(RANGES)) if (st[k] != null && !valid(k, st[k]))
    add(k, st[k], "value outside the allowed range (the renderer ignores it)", k === "fontSize" ? MIN_FONT : k === "minHeight" && isButton(type) ? TARGET : null);
}
function checkTokens(tokens, add) {
  if (!tokens) return;
  const want = { bg: ["#000000"], fg: ["#ffffff"], accent: ACTION };
  for (const [k, ok] of Object.entries(want)) {
    const v = norm(tokens[k]); if (v == null || !HEX.test(v)) continue;
    if (!ok.includes(v)) add(k, v, k === "bg" ? "page background must be black" : k === "fg" ? "page text must be white" : "accent is the APERTURE edge colour", nearest(v, ok));
  }
}

// ---------- effective cascade (core.js: mergeGlobal + applyStyle; CSS defaults; inheritance)
// Returns, per key, the winning value and where it was declared: {value, src: "global"|"page"|"el"} or undefined.
function resolve(c, spec, global) {
  const out = {};
  for (const [src, st] of [["global", global?.typeStyles?.[c.type]], ["page", spec?.typeStyles?.[c.type]], ["el", c.style]])
    for (const [k, v] of Object.entries(st || {})) if (valid(k, norm(v))) out[k] = { value: norm(v), src };
  return out;
}
const fixOp = (src, c, key, value) => src === "el" ? { op: "style", id: c.id, key, value }
  : { op: "typeStyle", type: c.type, key, value, ...(src === "global" ? { global: true } : {}) };

// every text part of every component with its effective colour, background and size, for one variant
export function effective(spec, global = null, variant = "d") {
  const V = VARIANTS[variant] || VARIANTS.d;
  const tok = { ...(global?.tokens || {}), ...(spec?.tokens || {}) };
  const rootBg = HEX.test(tok.bg || "") ? norm(tok.bg) : ROOT.bg, rootFg = HEX.test(tok.fg || "") ? norm(tok.fg) : ROOT.fg;
  const primaryBg = V.primaryBg;                                   // APERTURE: tokens cannot repaint the main action
  const parts = [];
  const walk = (list, inh) => (list || []).forEach(c => {
    if (!c || !c.type) return;
    const r = resolve(c, spec, global);
    const primary = c.type === "button" && c.props?.variant === "primary";
    const defBg = c.type === "card" ? { value: V.card, src: "css" } : c.type === "button" ? { value: primary ? primaryBg : V.card, src: "css" } : null;
    const bg = r.background || defBg || inh.bg;                                            // transparent shows the parent
    const hidden = !!r.hidden?.value || inh.hidden;
    const own = r.color;                                                                  // inline colour on the element
    const inheritsColor = own || { value: inh.fg.value, src: inh.fg.src, from: inh.fg.from };
    const size = r.fontSize?.value;
    const add = (part, color, defSize) => parts.push({ c, part, color, bg, size: size ?? defSize, sizeSrc: r.fontSize?.src, hidden, primary, r });
    switch (c.type) {
      case "heading": add("text", inheritsColor, FONT.heading); break;
      case "text": add("text", own || { value: ROOT.mut, src: "css" }, FONT.text); break;
      case "footer": add("text", own || { value: ROOT.mut, src: "css" }, FONT.footer); break;
      case "button": add("label", own || (primary ? { value: V.primaryFg, src: "css" } : inheritsColor), primary ? FONT.mainButton : FONT.button); break;
      case "hero": add("title", inheritsColor, FONT.hero); add("subtitle", { value: ROOT.mut, src: "css" }, 16); break;
      case "card": add("title", inheritsColor, 16); add("text", { value: ROOT.mut, src: "css" }, 14); break;
      case "tool": add("content", inheritsColor, FONT.tool); break;          // the tool UI inherits colour and size from its box
    }
    walk(kids(c), { bg, fg: own ? { ...own, from: c } : inh.fg, hidden });
  });
  walk(spec?.components, { bg: { value: rootBg, src: tok.bg ? "token" : "css" }, fg: { value: rootFg, src: tok.fg ? "token" : "css" }, hidden: false });
  return parts;
}

// spec: a PageSpec; global: the owner's global design ({tokens, typeStyles}) or null; opts.page: page name for protected checks.
// Returns a list of conflicts {where, key, value, rule, fix|null}. Duplicates (same fix) are merged.
export function checkSpec(spec, global = null, opts = {}) {
  const out = [], seen = new Set();
  const push = x => { const k = x.where + "|" + x.key + "|" + JSON.stringify(x.fix); if (!seen.has(k)) { seen.add(k); out.push(x); } };
  checkTokens(global?.tokens, (key, value, rule, fix) => push({ where: "token (all pages)", key, value, rule, fix: { op: "token", key, value: fix, global: true } }));
  checkTokens(spec?.tokens, (key, value, rule, fix) => push({ where: "token (this page)", key, value, rule, fix: { op: "token", key, value: fix } }));
  for (const [scope, ts, g] of [["all pages", global?.typeStyles, true], ["this page", spec?.typeStyles, false]])
    for (const [type, st] of Object.entries(ts || {}))
      checkRoles(type, st || {}, (key, value, rule, fix) => push({ where: `all ${type} (${scope})`, key, value, rule, fix: { op: "typeStyle", type, key, value: fix, ...(g ? { global: true } : {}) } }));
  const walk = list => (list || []).forEach(c => {
    if (c?.style) checkRoles(c.type, c.style, (key, value, rule, fix) => push({ where: `${c.type} “${c.id}”`, key, value, rule, fix: { op: "style", id: c.id, key, value: fix } }));
    walk(c?.children);                                               // stored declarations are checked even where not rendered
  });
  walk(spec?.components);

  // effective contrast and size, worst case over the candidate variants (one entry per problem, listing the variants)
  const roleBad = (key, val, type) => { let bad = false; checkRoles(type, { [key]: val }, () => { bad = true; }); return bad; };
  const declared = src => src === "el" || src === "page" || src === "global";
  const agg = new Map();
  for (const v of Object.keys(VARIANTS)) for (const p of effective(spec, global, v)) {
    const where = `${p.c.type} “${p.c.id}”${p.part !== "text" && p.part !== "label" ? " · " + p.part : ""}`;
    // stored sizes are checked even on hidden elements only for protected ones (they will be shown); other hidden parts are not read
    if (p.c.type === "button" && p.part === "label") {
      const mh = p.r.minHeight;
      if (mh && mh.value < TARGET) push({ where, key: "minHeight", value: mh.value, rule: `a button must stay at least ${TARGET} px tall to be tapped`, fix: fixOp(mh.src, p.c, "minHeight", TARGET) });
    }
    if (p.size < MIN_FONT && valid("fontSize", p.size)) push({ where, key: "fontSize", value: p.size, rule: `text smaller than ${MIN_FONT} px is not readable`, fix: fixOp(p.sizeSrc || "el", p.c, "fontSize", MIN_FONT) });
    if (p.hidden) continue;
    const fg = p.color.value, bg = p.bg.value, ratio = contrast(fg, bg);
    if (ratio >= MIN_TEXT) continue;
    // a declaration that already breaks its palette role is listed above with a role fix; contrast is re-checked after it
    if (declared(p.color.src) && roleBad("color", fg, (p.color.from || p.c).type)) continue;
    if (declared(p.bg.src) && roleBad("background", bg, p.c.type)) continue;
    const best = [...TEXT, ...(p.c.type === "button" ? ["#000000"] : [])].filter(t => contrast(t, bg) >= MIN_TEXT).sort((a, b) => contrast(b, bg) - contrast(a, bg))[0];
    const fixedText = p.part === "subtitle" || (p.c.type === "card" && p.part === "text") || p.c.type === "text" || p.c.type === "footer";
    let fix = null;
    if (p.color.from) fix = best ? fixOp("el", p.c, "color", best) : null;                 // inherited from a container: fix this element only
    else if (declared(p.color.src)) fix = best ? fixOp(p.color.src, p.c, "color", best) : null;
    else if (declared(p.bg.src)) fix = fixedText || !best ? fixOp(p.bg.src, p.c, "background", nearest(bg, SURFACES)) : fixOp(p.bg.src, p.c, "color", best);
    // else: colour and background come from tokens/CSS defaults; token conflicts are listed above with their own fix
    const k = where + "|" + JSON.stringify(fix), a = agg.get(k);
    if (a) { a.vs.push(v.toUpperCase()); if (ratio < a.ratio) Object.assign(a, { ratio, fg, bg }); }
    else agg.set(k, { where, fix, ratio, fg, bg, vs: [v.toUpperCase()] });
  }
  for (const a of agg.values()) push({ where: a.where, key: "contrast", value: `${a.fg} on ${a.bg} = ${a.ratio.toFixed(2)}:1 (variant ${a.vs.join(", ")})`, rule: `text must be at least ${MIN_TEXT}:1 against what is really behind it`, fix: a.fix });
  // protected functions: present and visible
  const page = opts.page || spec?.page;
  for (const req of PROTECTED[page] || []) {
    // h: the components that hide this one (itself or a container above it), each with where its "hidden" is declared
    const found = []; const find = (list, hid) => (list || []).forEach(c => { const r = resolve(c, spec, global); const h = r.hidden?.value ? [...hid, { c, src: r.hidden.src }] : hid; if (req.match(c)) found.push({ c, h }); find(kids(c), h); });   // only what is really rendered counts
    find(spec?.components, []);
    if (!found.length) push({ where: `protected: ${req.what}`, key: "missing", value: page, rule: "a protected function was removed; restore it (undo, or roll back to the approved version)", fix: null });
    else if (found.every(f => f.h.length)) for (const f of found) for (const x of f.h)
      push({ where: `protected: ${req.what}${x.c === f.c ? "" : ` (hidden by ${x.c.type} “${x.c.id}”)`}`, key: "hidden", value: true, rule: "a protected function is hidden", fix: fixOp(x.src, x.c, "hidden", false) });
  }
  return out;
}
// palette name for a hex (for short messages)
export const inPalette = v => PALETTE.includes(norm(v));
