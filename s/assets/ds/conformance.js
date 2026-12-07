// YuVi Design System — conformance check for PageSpec (YUVI-DESIGN-IMPLEMENT-001-R2). Pure module: no DOM, no network.
// D-06: the owner edits a DRAFT freely; this check runs before approval (editor) and before release (tests/design).
// It never changes, migrates or deletes stored data. It only lists conflicts and, for each, a suggested fix as a normal
// PageSpec patch op that the owner may apply to the draft with one tap. Old approved versions stay exactly as stored.
//
// Roles (UVT-CTX-0009 palette; DS v0.1 tokens; variants A-D):
//   page background  : always black #000000
//   surfaces         : #000000 #101010 #141414 #181818 #1f1f1f   (backgrounds of sections, cards, grids …)
//   text             : #ffffff #a3a3a3                           (#767676 is for non-text marks only)
//   main action      : #60a5fa (blue) or #ffffff (white, variants B/D) — button background / accent token only
//   on main action   : #000000 text on a blue or white button
//   status           : #4ade80 green, #f87171 red — set by the site's own status components, not by page styles
export const SURFACES = ["#000000", "#101010", "#141414", "#181818", "#1f1f1f"];
export const TEXT = ["#ffffff", "#a3a3a3"];
export const ACTION = ["#60a5fa", "#ffffff"];
export const PALETTE = [...new Set([...SURFACES, "#292929", "#333333", ...TEXT, "#767676", ...ACTION, "#4ade80", "#f87171"])];
const MIN_TEXT = 4.5;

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

// allowed values and a safe suggestion for one style key on one component type, with its effective background
function checkStyle(type, st, add) {
  const bg = norm(st.background), fg = norm(st.color);
  if (bg != null) {
    const ok = isButton(type) ? [...SURFACES, ...ACTION] : SURFACES;
    if (!ok.includes(bg)) add("background", bg, isButton(type) ? "button background must be a surface or the main-action colour" : "background must be black or a dark surface", nearest(bg, ok));
  }
  if (fg != null) {
    const ok = isButton(type) && bg && ACTION.includes(bg) ? ["#000000"] : isButton(type) ? [...TEXT, "#60a5fa"] : TEXT;
    if (!ok.includes(fg)) add("color", fg, fg === "#60a5fa" ? "blue text is reserved for actions and links" : ["#4ade80", "#f87171"].includes(fg) ? "green/red are status colours, set by status components" : fg === "#767676" ? "#767676 is for small marks, not text (4.06-4.19:1 on cards)" : PALETTE.includes(fg) ? "this palette colour is not a text colour here" : "text colour is outside the palette", nearest(fg, ok));
    else {
      const behind = bg && (SURFACES.includes(bg) || ACTION.includes(bg)) ? [bg] : SURFACES;   // unknown background: worst surface
      const worst = Math.min(...behind.map(b => contrast(fg, b)));
      if (worst < MIN_TEXT) add("color", fg, `contrast ${worst.toFixed(2)}:1 is below ${MIN_TEXT}:1`, nearest(fg, TEXT.filter(t => behind.every(b => contrast(t, b) >= MIN_TEXT))) || "#ffffff");
    }
  }
  if (st.border === "accent" && !isButton(type)) add("border", "accent", "blue border is reserved for the main action", "line");
}
function checkTokens(tokens, where, add) {
  if (!tokens) return;
  const want = { bg: ["#000000"], fg: ["#ffffff"], accent: ACTION };
  for (const [k, ok] of Object.entries(want)) {
    const v = norm(tokens[k]); if (v == null) continue;
    if (!ok.includes(v)) add(where, k, v, k === "bg" ? "page background must be black" : k === "fg" ? "page text must be white" : "accent must be blue or white", nearest(v, ok));
  }
}

// spec: a PageSpec; global: the owner's global design ({tokens, typeStyles}) or null. Returns a list of conflicts.
export function checkSpec(spec, global = null) {
  const out = [];
  checkTokens(global?.tokens, "global", (where, key, value, rule, fix) => out.push({ where: "token (all pages)", key, value, rule, fix: { op: "token", key, value: fix, global: true } }));
  checkTokens(spec?.tokens, "page", (where, key, value, rule, fix) => out.push({ where: "token (this page)", key, value, rule, fix: { op: "token", key, value: fix } }));
  for (const [scope, ts, g] of [["all pages", global?.typeStyles, true], ["this page", spec?.typeStyles, false]])
    for (const [type, st] of Object.entries(ts || {}))
      checkStyle(type, st || {}, (key, value, rule, fix) => out.push({ where: `all ${type} (${scope})`, key, value, rule, fix: { op: "typeStyle", type, key, value: fix, ...(g ? { global: true } : {}) } }));
  const walk = list => (list || []).forEach(c => {
    if (c?.style) checkStyle(c.type, c.style, (key, value, rule, fix) => out.push({ where: `${c.type} “${c.id}”`, key, value, rule, fix: { op: "style", id: c.id, key, value: fix } }));
    walk(c?.children);
  });
  walk(spec?.components);
  return out;
}
// palette name for a hex (for short messages)
export const inPalette = v => PALETTE.includes(norm(v));
