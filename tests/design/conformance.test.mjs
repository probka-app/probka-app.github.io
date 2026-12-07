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
  assert.deepEqual(r.map(x => [x.key, x.fix.value]).sort(), [["accent", "#60a5fa"], ["bg", "#000000"], ["fg", "#ffffff"]].sort());
  assert.ok(r.every(x => x.fix.op === "token" && x.fix.global === true));
});

test("audit HIGH-2 cases are refused: white grid background, blue headings, decorative blue border", () => {
  const g = { tokens: {}, typeStyles: { grid: { background: "#ffffff" }, heading: { color: "#60a5fa" }, card: { border: "accent" } } };
  const keys = checkSpec({ components: [] }, g).map(x => x.where + ":" + x.key).sort();
  assert.deepEqual(keys, ["all card (all pages):border", "all grid (all pages):background", "all heading (all pages):color"]);
});

test("element styles: off-palette and low contrast are found; the main button may be blue or white", () => {
  const spec = { components: [
    { id: "t1", type: "text", style: { color: "#767676" } },                       // label gray as body text on a card: 4.06:1
    { id: "t2", type: "text", style: { color: "#ec4899" } },                       // pink
    { id: "s1", type: "section", style: { background: "#f2c94c" }, children: [ { id: "t3", type: "text", style: { color: "#4ade80" } } ] },
    { id: "b1", type: "button", style: { background: "#ffffff", color: "#000000" } },
    { id: "b2", type: "button", style: { background: "#60a5fa", color: "#000000" } },
    { id: "h1", type: "heading", style: { color: "#a3a3a3", background: "#101010" } } ] };
  const ids = checkSpec(spec).map(x => x.fix.id + ":" + x.key).sort();
  assert.deepEqual(ids, ["s1:background", "t1:color", "t2:color", "t3:color"]);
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

test("palette text pairs: text tokens >= 4.5:1 on every surface of variants A-D; #767676 is not a text colour", () => {
  for (const t of ["#ffffff", "#a3a3a3"]) for (const s of ["#000000", "#101010", "#141414", "#181818", "#1f1f1f"]) assert.ok(contrast(t, s) >= 4.5, t + " on " + s);
  assert.ok(contrast("#767676", "#101010") < 4.5);
  assert.ok(PALETTE.includes("#767676"));
});
