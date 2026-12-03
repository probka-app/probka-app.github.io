// PageSpec patches: the only way the editor and text commands change a page.
// Every op is allowlisted and validated; a patch is bound to the hash of the spec it was made for.
import { TYPES, STYLE_KEYS, validStyle, safeHref, findComp, LANG, inPalette, TOKEN_COLORS, SEMANTIC_ONLY } from "./core.js";

export const clone = o => JSON.parse(JSON.stringify(o));
export const TEXT_PROPS = { hero: ["title", "text"], heading: ["text"], text: ["text"], button: ["text"], card: ["title", "text", "badge"], footer: ["text"], image: ["alt"] };
export const LINK_PROPS = { button: ["href"], card: ["href"], image: ["src"] };
export const CONTAINERS = ["hero", "section", "grid"];
export const ADDABLE = {
  heading: () => ({ text: { en: "New heading", uk: "Новий заголовок" } }),
  text: () => ({ text: { en: "New text", uk: "Новий текст" } }),
  button: () => ({ text: { en: "Button", uk: "Кнопка" }, href: "#" }),
  card: () => ({ title: { en: "Card", uk: "Картка" }, text: { en: "Text", uk: "Текст" } }),
  image: () => ({ src: "/icon-512.png", alt: { en: "Image", uk: "Зображення" } }),
  section: () => ({}),
};
const TOKEN_KEYS = { accent: "color", bg: "color", fg: "color", radius: [0, 40], font: ["system", "serif", "mono", "rounded"] };
export const newId = type => type + "-" + Math.random().toString(36).slice(2, 8);
function reId(c) { c.id = newId(c.type); (c.children || []).forEach(reId); return c; }
function count(spec) { let n = 0; const w = l => l.forEach(c => { n++; if (c.children) w(c.children); }); w(spec.components); return n; }

function need(cond, msg) { if (!cond) throw new Error(msg); }
function validToken(k, v) { const r = TOKEN_KEYS[k]; if (!r) return false; if (TOKEN_COLORS[k]) return TOKEN_COLORS[k].includes(String(v).toLowerCase()); return validStyle(r === "color" ? "color" : k === "radius" ? "radius" : "fontFamily", v); }

// apply one op to a (cloned) spec in place; throws on anything not allowlisted
function applyOp(spec, op) {
  const f = op.id ? findComp(spec, op.id) : null;
  switch (op.op) {
    case "style": {
      need(f, "unknown element " + op.id); need(STYLE_KEYS[op.key], "style key not allowed: " + op.key);
      f.c.style = f.c.style || {};
      if (op.value == null) delete f.c.style[op.key]; else { need(validStyle(op.key, op.value, f.c.type), `${op.key} ${op.value} is not allowed for ${f.c.type} (colour roles)`); f.c.style[op.key] = op.value; }
      return;
    }
    case "prop": {
      need(f, "unknown element " + op.id); f.c.props = f.c.props || {};
      if ((TEXT_PROPS[f.c.type] || []).includes(op.key)) {
        need(typeof op.value === "string" && op.value.length <= 500, "text too long"); need(["en", "uk"].includes(op.lang), "lang must be en or uk");
        const cur = f.c.props[op.key]; f.c.props[op.key] = { ...(cur && typeof cur === "object" ? cur : { en: cur || "", uk: cur || "" }), [op.lang]: op.value };
      } else if ((LINK_PROPS[f.c.type] || []).includes(op.key)) {
        need(typeof op.value === "string" && safeHref(op.value) === op.value && op.value !== "#" || op.value === "#", "link must be relative or https://"); f.c.props[op.key] = op.value;
      } else throw new Error("property not editable: " + op.key);
      return;
    }
    case "move": {
      need(f, "unknown element " + op.id); const to = Math.max(0, Math.min(f.list.length - 1, op.to | 0));
      const [c] = f.list.splice(f.i, 1); f.list.splice(to, 0, c); return;
    }
    case "dup": { need(f, "unknown element " + op.id); f.list.splice(f.i + 1, 0, reId(clone(f.c))); return; }
    case "remove": { need(f, "unknown element " + op.id); need(count(spec) > 1, "page cannot be empty"); f.list.splice(f.i, 1); return; }
    case "insert": {
      need(ADDABLE[op.comp?.type], "component type not allowed"); const c = { id: op.comp.id || newId(op.comp.type), type: op.comp.type, props: ADDABLE[op.comp.type]() };
      if (op.comp.type === "section") c.children = [];
      if (op.into) { const p = findComp(spec, op.into); need(p && CONTAINERS.includes(p.c.type), "not a container"); (p.c.children = p.c.children || []).push(c); }
      else if (op.after) { const a = findComp(spec, op.after); need(a, "unknown element " + op.after); a.list.splice(a.i + 1, 0, c); }
      else spec.components.push(c);
      return c.id;
    }
    case "group": {
      need(f, "unknown element " + op.id); need(f.i + 1 < f.list.length, "nothing after this element to group with");
      const parts = f.list.splice(f.i, 2); f.list.splice(f.i, 0, { id: newId("section"), type: "section", children: parts }); return;
    }
    case "typeStyle": {
      need(TYPES.includes(op.type), "unknown type"); need(STYLE_KEYS[op.key], "style key not allowed");
      spec.typeStyles = spec.typeStyles || {}; const ts = spec.typeStyles[op.type] = spec.typeStyles[op.type] || {};
      if (op.value == null) delete ts[op.key]; else { need(validStyle(op.key, op.value, op.type), `${op.key} ${op.value} is not allowed for ${op.type} (colour roles)`); ts[op.key] = op.value; }
      return;
    }
    case "token": {
      need(TOKEN_KEYS[op.key], "token not allowed"); spec.tokens = spec.tokens || {};
      if (op.value == null) delete spec.tokens[op.key]; else { need(validToken(op.key, op.value), "bad token value"); spec.tokens[op.key] = op.value; }
      return;
    }
  }
  throw new Error("operation not allowed: " + op.op);
}
export function applyPatch(spec, ops) { const s = clone(spec); for (const op of ops) applyOp(s, op); return s; }
// global design (uvt.global) accepts only typeStyle and token ops
export function applyGlobal(g, ops) {
  const s = clone(g || { tokens: {}, typeStyles: {} }); s.components = [];
  for (const op of ops) { need(op.op === "typeStyle" || op.op === "token", "only design ops are allowed for all pages"); applyOp(s, op); }
  delete s.components; return s;
}
export function countType(spec, type) { let n = 0; const w = l => l.forEach(c => { if (c.type === type) n++; if (c.children) w(c.children); }); w(spec.components || []); return n; }

// ---------- text commands → patch (deterministic, EN + UK). Unknown requests go to the executor queue.
// Colour words map only to the YuVi DS v0.1 palette (candidates, see ds/tokens.css). Words for colours outside the agreed
// palette (gold, yellow, orange, purple, pink) map to null: the command is refused with a message instead of guessing.
const COLORS = [[/червон|\bred\b/, "#f87171"], [/блакит|light blue|cyan/, "#60a5fa"], [/син[іьяюеи]|\bblue\b/, "#60a5fa"], [/зелен|\bgreen\b/, "#4ade80"],
  [/жовт|золот|yellow|gold/, null], [/біл(?!ьш)|white/, "#ffffff"], [/чорн|black/, "#000000"], [/помаранч|оранж|orange/, null],
  [/фіолет|purple|violet/, null], [/рожев|pink/, null], [/сір|gr[ae]y/, "#a3a3a3"], [/темн|dark/, "#101010"]];
const TYPE_WORDS = [[/кнопк|button/, "button"], [/заголов|heading|title/, "heading"], [/картк|card/, "card"], [/футер|підвал|footer/, "footer"], [/зображ|картинк|image|picture/, "image"], [/абзац|paragraph/, "text"]];
const DEF_SIZE = { hero: 48, heading: 24, text: 16, button: 16, card: 16, footer: 14, image: 16 };

export function parseCommand(text, sel, spec) {
  const quoted = text.match(/[«"“]([^»"”]{1,300})[»"”]/);
  const s = " " + (quoted ? text.replace(quoted[0], " ") : text).toLowerCase() + " ", ops = [], said = [];   // words inside quotes are new text, not commands
  const allPages = /всіх сторінк|усіх сторінк|all pages|everywhere|скрізь|всюди/.test(s);
  let allType = null;
  const m = s.match(/(всі|усі|кожн\S*|all|every)\s+(\S+)/);
  if (m) for (const [re, ty] of TYPE_WORDS) if (re.test(m[2])) allType = ty;
  if (!allType && allPages) for (const [re, ty] of TYPE_WORDS) if (re.test(s)) allType = ty;
  const target = allType ? { scope: allPages ? "global" : "page", type: allType } : sel ? { scope: "el", c: sel } : null;
  const style = (key, value, words) => {
    if (!target) return;
    if (target.scope === "el") ops.push({ op: "style", id: target.c.id, key, value });
    else ops.push({ op: "typeStyle", type: target.type, key, value, global: target.scope === "global" });
    said.push(words);
  };
  const hex = s.match(/#[0-9a-f]{6}\b/);
  let color = hex ? hex[0] : null, refused = null, said0 = color;
  if (!color) for (const [re, c] of COLORS) if (re.test(s)) { color = c; said0 = (s.match(re) || [""])[0].trim(); if (c === null) refused = said0; break; }
  let reason = refused ? "palette" : null;
  if (color && !inPalette(color)) { refused = color; color = null; reason = "palette"; }
  if (color && SEMANTIC_ONLY.includes(color)) { refused = said0; color = null; reason = "semantic"; }   // green/red = status only
  if (color) {
    const tokenCmd = !target && /акцент|accent|тем[аиу]|theme/.test(s);
    if (tokenCmd && !TOKEN_COLORS.accent.includes(color)) { refused = said0; reason = "locked"; }
    else if (/фон|тло|background|bg\b/.test(s)) style("background", color, `background ${color}`);
    else if (tokenCmd) { ops.push({ op: "token", key: "accent", value: color, global: allPages }); said.push(`accent colour ${color}`); }
    else style("color", color, `text colour ${color}`);
  }
  const cur = target?.c ? (target.c.style?.fontSize || (spec.typeStyles?.[target.c.type]?.fontSize) || DEF_SIZE[target.c.type] || 16) : DEF_SIZE[target?.type] || 16;
  const px = s.match(/(\d{2})\s*(px|пкс|пікс)/);
  if (px) style("fontSize", Math.max(10, Math.min(72, +px[1])), `font size ${px[1]} px`);
  else if (/більш|збільш|крупн|bigger|larger|increase/.test(s) && !/відступ|padding|space/.test(s)) { const v = Math.min(72, Math.round(cur * 1.25)); style("fontSize", v, `font size ${cur} → ${v} px`); }
  else if (/менш|зменш|smaller|decrease/.test(s) && !/відступ|padding|space/.test(s)) { const v = Math.max(10, Math.round(cur / 1.25)); style("fontSize", v, `font size ${cur} → ${v} px`); }
  if (/жирн|bold/.test(s)) style("fontWeight", 800, "bold");
  if (/звичайн|не жирн|normal weight|regular/.test(s)) style("fontWeight", 400, "regular weight");
  if (/по центру|центр|center|centre/.test(s)) style("textAlign", "center", "centered");
  if (/ліворуч|зліва|left align|align left/.test(s)) style("textAlign", "left", "left aligned");
  if (/праворуч|справа|right align|align right/.test(s)) style("textAlign", "right", "right aligned");
  if (/заокругл|округл|rounded|round corners/.test(s)) style("radius", 24, "rounded corners 24 px");
  if (/прям\S* кут|square corners|sharp corners/.test(s)) style("radius", 0, "square corners");
  if (/без тін|no shadow|remove shadow/.test(s)) style("shadow", "none", "no shadow"); else if (/тін|shadow/.test(s)) style("shadow", "m", "medium shadow");
  if (/рамк|border|обвід/.test(s)) style("border", /без|no |remove/.test(s) ? "none" : "accent", "border");
  if (/анімац|animat|поява|fade in/.test(s)) style("animation", "rise", "rise-in animation");
  if (/більше відступ|more space|more padding|збільш\S* відступ/.test(s)) style("padding", 32, "padding 32 px");
  if (/менше відступ|less space|less padding|зменш\S* відступ/.test(s)) style("padding", 8, "padding 8 px");
  if (/сховай|приховай|hide/.test(s)) style("hidden", true, "hidden");
  if (/покажи|show it|unhide/.test(s)) style("hidden", false, "visible");
  if (/шрифт|font/.test(s)) { for (const [re, f] of [[/serif|з засічк|класичн/, "serif"], [/mono|моно/, "mono"], [/rounded|округл/, "rounded"], [/system|системн|звичайн/, "system"]]) if (re.test(s)) { style("fontFamily", f, `font ${f}`); break; } }
  if (sel && !allType) {
    const f = findComp(spec, sel.id);
    if (/вище|вгору|\bup\b|move up|раніше/.test(s) && f) { ops.push({ op: "move", id: sel.id, to: f.i - 1 }); said.push("move up"); }
    if (/нижче|вниз|\bdown\b|move down/.test(s) && f) { ops.push({ op: "move", id: sel.id, to: f.i + 1 }); said.push("move down"); }
    if (/дублю|копі|duplicate|copy/.test(s)) { ops.push({ op: "dup", id: sel.id }); said.push("duplicate"); }
    if (/видали|прибер|delete|remove/.test(s) && !/тін|рамк|shadow|border/.test(s)) { ops.push({ op: "remove", id: sel.id }); said.push("remove"); }
    if (quoted && (TEXT_PROPS[sel.type] || []).length && /текст|напиш|назв|заголов|text|title|rename|змін|replace|на /.test(s)) {
      const key = /назв|заголов|title/.test(s) && (TEXT_PROPS[sel.type] || []).includes("title") ? "title" : TEXT_PROPS[sel.type][0];
      ops.push({ op: "prop", id: sel.id, key, lang: LANG, value: quoted[1] }); said.push(`${key} → “${quoted[1]}”`);
    }
  }
  if (/додай|add /.test(s)) for (const [re, ty] of [[/кнопк|button/, "button"], [/заголов|heading/, "heading"], [/картк|card/, "card"], [/текст|text|абзац/, "text"]]) if (re.test(s)) {
    ops.push({ op: "insert", after: sel?.id || null, comp: { type: ty } }); said.push(`add ${ty}`); break;
  }
  if (refused && ops.length) said.push(`colour “${refused}” refused: ${reason === "semantic" ? "reserved for status" : reason === "locked" ? "theme colours are locked" : "outside the agreed palette"}`);
  const where = !target ? (ops.length ? "page" : "") : target.scope === "el" ? `${target.c.type} “${target.c.id}”` : target.scope === "page" ? `all ${target.type}s on this page` : `all ${target.type}s on all pages`;
  return { ops, understood: said.length ? `${said.join(", ")}${where ? " — " + where : ""}` : "", needsTarget: !target && !ops.length && !!(color || px), refused, reason };
}

// Old stored global designs may hold values the current rules refuse (gold accent, blue headings). Used by the editor on
// load and by the cabinet before restoring a kept design (audit R2B-FINISH A-L3), so refused values are never written back.
export function cleanGlobal(g) {
  const out = { tokens: {}, typeStyles: {} }; g = g || {};
  for (const [k, v] of Object.entries(g.tokens || {})) { try { applyGlobal(out, [{ op: "token", key: k, value: v }]); out.tokens[k] = v; } catch {} }
  for (const [ty, st] of Object.entries(g.typeStyles || {})) for (const [k, v] of Object.entries(st || {})) {
    try { applyGlobal({ tokens: {}, typeStyles: {} }, [{ op: "typeStyle", type: ty, key: k, value: v }]); (out.typeStyles[ty] = out.typeStyles[ty] || {})[k] = v; } catch {}
  }
  return out;
}
