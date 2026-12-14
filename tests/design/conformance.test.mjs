// R2 regression tests for the PageSpec design check (node --test tests/design/). No network, no browser.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { checkSpec, contrast, PALETTE } from "../../s/assets/ds/conformance.js";

const specs = readdirSync(new URL("../../s/specs/", import.meta.url)).filter(f => f.endsWith(".json"));

test("release gate: every public PageSpec in the repo conforms", () => {
  assert.ok(specs.length >= 3);
  for (const f of specs) assert.deepEqual(checkSpec(JSON.parse(readFileSync(new URL("../../s/specs/" + f, import.meta.url)))), [], f);
});

test("old gold / light-theme tokens are reported with a palette fix, not changed", () => {
  const g = { tokens: { accent: "#f2c94c", bg: "#fafaf7", fg: "#151514" }, typeStyles: {} };
  const before = JSON.stringify(g);
  const r = checkSpec({ components: [] }, g);
  assert.equal(JSON.stringify(g), before, "input is not mutated");
  assert.deepEqual(r.map(x => [x.key, x.fix.value]).sort(), [["accent", "#8598b4"], ["bg", "#000000"], ["fg", "#ffffff"]].sort());
  assert.ok(r.every(x => x.fix.op === "token" && x.fix.global === true));
});

test("audit HIGH-2 cases are refused: white grid background, blue headings, decorative blue border", () => {
  const g = { tokens: {}, typeStyles: { grid: { background: "#ffffff" }, heading: { color: "#60a5fa" }, card: { border: "accent" } } };
  const keys = checkSpec({ components: [] }, g).map(x => x.where + ":" + x.key).sort();
  assert.deepEqual(keys, ["all card (all pages):border", "all grid (all pages):background", "all heading (all pages):color"]);
});

test("element styles: off-palette and low contrast are found; APERTURE-004: a white or blue button fill is refused", () => {
  const spec = { components: [
    { id: "t1", type: "text", style: { color: "#767676" } },                       // label gray as body text on a card: 4.06:1
    { id: "t2", type: "text", style: { color: "#ec4899" } },                       // pink
    { id: "s1", type: "section", style: { background: "#f2c94c" }, children: [ { id: "t3", type: "text", style: { color: "#4ade80" } } ] },
    { id: "b1", type: "button", style: { background: "#ffffff", color: "#000000" } },
    { id: "b2", type: "button", style: { background: "#60a5fa", color: "#000000" } },
    { id: "h1", type: "heading", style: { color: "#a3a3a3", background: "#101010" } } ] };
  const ids = checkSpec(spec).map(x => x.fix.id + ":" + x.key).sort();
  assert.deepEqual(ids, ["b1:background", "b2:background", "s1:background", "t1:color", "t2:color", "t3:color"]);
});

test("every suggested fix is itself conformant", () => {
  const spec = { tokens: { accent: "#f97316" }, typeStyles: { button: { color: "#8b5cf6" } }, components: [{ id: "x", type: "card", style: { background: "#ffffff", color: "#22c55e" } }] };
  const fixed = structuredClone(spec);
  for (const { fix } of checkSpec(spec)) {
    if (fix.op === "token") fixed.tokens[fix.key] = fix.value;
    if (fix.op === "typeStyle") fixed.typeStyles[fix.type][fix.key] = fix.value;
    if (fix.op === "style") fixed.components.find(c => c.id === fix.id).style[fix.key] = fix.value;
  }
  assert.deepEqual(checkSpec(fixed), []);
});

test("palette text pairs: text tokens >= 4.5:1 on every D surface (and the DS v0.1 ones); #767676 is not a text colour", () => {
  for (const t of ["#ffffff", "#a3a3a3"]) for (const s of ["#000000", "#101010", "#141414", "#181818", "#1f1f1f"]) assert.ok(contrast(t, s) >= 4.5, t + " on " + s);
  assert.ok(contrast("#767676", "#101010") < 4.5);
  assert.ok(PALETTE.includes("#767676"));
});

// ---------- R3: the effective result (cascade + inheritance + CSS defaults), sizes, protected functions
// applies fix ops the same way patch.js applyOp does (style / typeStyle / token; null deletes) — patch.js needs a browser
function applyFix(spec, global, f) {
  const set = (o, k, v) => { if (v == null) delete o[k]; else o[k] = v; };
  if (f.op === "token") { const t = f.global ? (global.tokens ||= {}) : (spec.tokens ||= {}); set(t, f.key, f.value); }
  else if (f.op === "typeStyle") { const ts = f.global ? (global.typeStyles ||= {}) : (spec.typeStyles ||= {}); set(ts[f.type] ||= {}, f.key, f.value); }
  else if (f.op === "style") { const w = l => l.forEach(c => { if (c.id === f.id) set(c.style ||= {}, f.key, f.value); w(c.children || []); }); w(spec.components); }
}
function fixAll(spec, global, opts) {          // the editor's «Виправити все в чернетці», repeated until stable (max 4 rounds)
  spec = structuredClone(spec); global = structuredClone(global || {});
  for (let i = 0; i < 4; i++) { const l = checkSpec(spec, global, opts).filter(x => x.fix); if (!l.length) break; for (const x of l) applyFix(spec, global, x.fix); }
  return { spec, global, left: checkSpec(spec, global, opts) };
}

test("audit counterexample 1: white type-level text + white element background (1:1) is refused", () => {
  const spec = { typeStyles: { button: { color: "#ffffff" } }, components: [{ id: "b", type: "button", style: { background: "#ffffff" } }] };
  const r = checkSpec(spec);   // APERTURE-004: the white fill itself is refused first (no solid white button), then fixed to a surface
  assert.ok(r.some(x => x.key === "background" && x.value === "#ffffff") || r.some(x => x.key === "contrast" && /1\.00:1/.test(x.value)), JSON.stringify(r));
  assert.deepEqual(fixAll(spec).left, []);
});

test("audit counterexample 2 (APERTURE): a primary button on #101010 without a colour keeps the APERTURE white text", () => {
  // DS 0.2 inherited black text here (1.10:1). APERTURE's main action text is white, so the same draft has no contrast conflict.
  const spec = { components: [{ id: "p", type: "button", props: { variant: "primary", href: "#" }, style: { background: "#101010" } }] };
  assert.deepEqual(checkSpec(spec).filter(x => x.key === "contrast"), []);
  const black = { components: [{ id: "p", type: "button", props: { variant: "primary", href: "#" }, style: { background: "#101010", color: "#000000" } }] };
  assert.ok(checkSpec(black).some(x => x.key === "contrast" && /#000000 on #101010 = 1\.10:1/.test(x.value)));
  const { spec: fixed, left } = fixAll(black); assert.deepEqual(left, []); assert.equal(fixed.components[0].style.color, "#ffffff");
});

test("inheritance: a white button background from the global design with no text colour shows inherited white text", () => {
  const g = { typeStyles: { button: { background: "#ffffff" } } };
  const r = checkSpec({ components: [{ id: "b", type: "button", props: { href: "#" } }] }, g);
  // APERTURE-004: the global white button fill is refused in the global design and fixed there (not per page)
  assert.ok(r.some(x => x.key === "background" && x.fix?.op === "typeStyle" && x.fix.global && x.fix.value !== "#ffffff"), JSON.stringify(r));
  assert.deepEqual(fixAll({ components: [{ id: "b", type: "button", props: { href: "#" } }] }, g).left, []);
});

test("inheritance: a container's text colour reaches its heading and button; fixed in the container", () => {
  const spec = { components: [{ id: "s", type: "section", style: { background: "#1f1f1f", color: "#a3a3a3" }, children: [{ id: "h", type: "heading" }, { id: "b", type: "button", props: { href: "#" }, style: { background: "#ffffff" } }] }] };
  const r = checkSpec(spec);
  assert.ok(r.some(x => x.where.includes("“b”")), "the white button fill (APERTURE-004) / #a3a3a3 on white is refused");
  assert.ok(!r.some(x => x.where.includes("“h”")), "heading #a3a3a3 on #1f1f1f is fine");
  assert.deepEqual(fixAll(spec).left, []);
});

test("APERTURE (D 0.3) only: black text on the black main button is caught; white text is the default", () => {
  assert.deepEqual(checkSpec({ components: [{ id: "p", type: "button", props: { variant: "primary", href: "#" }, style: { color: "#ffffff" } }] }), []);
  const r = checkSpec({ components: [{ id: "p", type: "button", props: { variant: "primary", href: "#" }, style: { color: "#000000" } }] });
  const c = r.filter(x => x.key === "contrast");
  assert.equal(c.length, 1); assert.match(c[0].value, /\(variant D\)$/, "black on black 1:1; no other variant is checked");
  assert.equal(c[0].fix.value, "#ffffff");
});

test("APERTURE-004: a stored old accent (white, blue, gold) is refused at approval and fixed to the APERTURE edge colour", () => {
  for (const accent of ["#ffffff", "#60a5fa", "#f2c94c"]) {
    const r = checkSpec({ components: [] }, { tokens: { accent } });
    assert.deepEqual(r.map(x => [x.key, x.fix.value]), [["accent", "#8598b4"]], accent);
  }
});

test("audit counterexample 3: fontSize 8, minHeight 1 and hidden protected function are refused; allowed drafts stay allowed", () => {
  const home = { page: "home", components: [{ id: "hero", type: "hero", props: {}, children: [{ id: "a", type: "button", props: { href: "/s/account/", variant: "primary" }, style: { fontSize: 8, minHeight: 1, hidden: true } }] }] };
  const keys = checkSpec(home).map(x => x.key).sort();
  assert.deepEqual(keys, ["fontSize", "hidden", "minHeight"], JSON.stringify(checkSpec(home)));
  const fx = fixAll(home); assert.deepEqual(fx.left, []);
  assert.deepEqual(fx.spec.components[0].children[0].style, { fontSize: 12, minHeight: 44, hidden: false });
  // allowed: a hidden ordinary text, a large heading, a tall button
  assert.deepEqual(checkSpec({ page: "home", components: [{ id: "a", type: "button", props: { href: "/s/account/" }, style: { minHeight: 64 } }, { id: "t", type: "text", style: { hidden: true } }, { id: "h", type: "heading", style: { fontSize: 40 } }] }), []);
  // 11 px renders (range 10-72) but is below the readable minimum
  assert.ok(checkSpec({ components: [{ id: "t", type: "text", style: { fontSize: 11 } }] }).some(x => x.key === "fontSize"));
});

test("protected functions: removed or hidden (also through the global design) blocks approval", () => {
  const acc = JSON.parse(readFileSync(new URL("../../s/specs/account.json", import.meta.url)));
  const gone = { ...acc, components: acc.components.filter(c => c.type !== "tool") };
  assert.ok(checkSpec(gone, null, { page: "account" }).some(x => x.key === "missing" && x.fix === null));
  const r = checkSpec(acc, { typeStyles: { tool: { hidden: true } } }, { page: "account" });
  assert.ok(r.some(x => x.key === "hidden" && x.fix?.op === "typeStyle" && x.fix.global), JSON.stringify(r));
  const own = JSON.parse(readFileSync(new URL("../../s/specs/owner.json", import.meta.url)));
  assert.deepEqual(checkSpec(own, null, { page: "owner" }), []);
});

test("fix-all converges: 300 generated drafts end with no fixable conflict, and the fixes never touch protected removal", () => {
  let seed = 7; const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const COL = ["#000000", "#101010", "#1f1f1f", "#ffffff", "#a3a3a3", "#767676", "#60a5fa", "#f2c94c", "#4ade80", "#ec4899", "#fafaf7"];
  const st = () => { const s = {}; if (rnd(2)) s.color = COL[rnd(COL.length)]; if (rnd(2)) s.background = COL[rnd(COL.length)]; if (!rnd(4)) s.fontSize = [8, 11, 14, 30][rnd(4)]; if (!rnd(4)) s.minHeight = [1, 20, 44, 80][rnd(4)]; if (!rnd(6)) s.hidden = true; return s; };
  const comp = (d, i) => { const t = ["heading", "text", "button", "card", "section", "hero", "footer"][rnd(d > 1 ? 4 : 7)];
    const c = { id: `c${d}${i}${rnd(1000)}`, type: t, props: t === "button" ? { href: rnd(3) ? "#" : "/s/account/", variant: rnd(2) ? "primary" : undefined } : {}, style: st() };
    if (["section", "hero"].includes(t)) c.children = [0, 1, 2].slice(0, rnd(3)).map(j => comp(d + 1, j)); return c; };
  for (let n = 0; n < 300; n++) {
    const spec = { page: "home", tokens: rnd(3) ? {} : { accent: COL[rnd(COL.length)] }, typeStyles: { button: st(), heading: st() }, components: [0, 1, 2, 3].map(i => comp(0, i)) };
    const g = rnd(2) ? { typeStyles: { button: st(), text: st() } } : null;
    const { left } = fixAll(spec, g);
    assert.ok(left.every(x => x.fix === null && x.key === "missing"), "case " + n + ": " + JSON.stringify(left));
  }
});

// ---------- R3 audit notes (REFERENCE-001 round): tool styles and children that are never rendered
test("tool box styles reach the tool UI: fontSize 10 on the account tool is refused", () => {
  const acc = JSON.parse(readFileSync(new URL("../../s/specs/account.json", import.meta.url)));
  const s = structuredClone(acc); s.components.find(c => c.type === "tool").style = { fontSize: 10 };
  assert.ok(checkSpec(s, null, { page: "account" }).some(x => x.key === "fontSize" && x.value === 10));
  s.components.find(c => c.type === "tool").style = { color: "#a3a3a3" };
  assert.deepEqual(checkSpec(s, null, { page: "account" }), []);
});

test("a protected link stored under an image (never rendered) does not count as present", () => {
  const spec = { page: "home", components: [{ id: "img", type: "image", props: { src: "/icon-512.png" }, children: [{ id: "a", type: "button", props: { href: "/s/account/" } }] }] };
  assert.ok(checkSpec(spec).some(x => x.key === "missing"));
  const ok = { page: "home", components: [{ id: "s", type: "section", children: [{ id: "a", type: "button", props: { href: "/s/account/" } }] }] };
  assert.ok(!checkSpec(ok).some(x => x.key === "missing"));
});

// ---------- LEGACY-REMOVE-001: nothing in the site can select or render an unapproved design
import { execFileSync } from "node:child_process";
test("legacy gate: no variant switch, no old palette, every asset URL carries the current release stamp", () => {
  const out = execFileSync("python3", [new URL("../../tools/check_legacy.py", import.meta.url).pathname], { encoding: "utf8" });
  assert.match(out, /legacy check: PASS/);
});
