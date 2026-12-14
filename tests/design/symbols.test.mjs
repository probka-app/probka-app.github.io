// IMPLEMENT-001: structure of the APERTURE symbol catalogue (s/assets/ds/symbols.js). Proves by construction, not by eye:
// the reference is the owner's file byte for byte, every section symbol is cut from it (no second drawing), inline marks
// carry no tile, a section colour colours only its own section, and homeSvg() adds links without changing the picture.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
const ROOT = new URL("../..", import.meta.url).pathname;
const S = await import(ROOT + "s/assets/ds/symbols.js");
const V = JSON.parse(readFileSync(ROOT + "s/assets/ds/DS_VERSION.json", "utf8"));
const sha = (s) => createHash("sha256").update(s).digest("hex");

test("REFERENCE is the owner's FRESH-006-reference.svg byte for byte", () => assert.equal(sha(S.REFERENCE), V.reference.svg_sha256));
test("DS is a CANDIDATE, kept apart from the approved line", () => { assert.equal(V.channel, "candidate"); assert.match(V.version, /^0\.3\.0-aperture\.7$/); });
test("four section symbols and four nav symbols, all cut from REFERENCE (no second drawing)", () => {
  assert.deepEqual(S.SECTION.map((x) => x.id), ["products", "technologies", "research", "developments"]);
  assert.deepEqual(S.NAV.map((x) => x.id), ["home", "search", "files", "account"]);
  for (const x of [...S.SECTION, ...S.NAV]) { assert.ok(S.REFERENCE.includes(x.group), x.id); assert.ok(S.REFERENCE.includes(x.text), x.id); }
  assert.deepEqual(S.SECTION.map((x) => x.at), [[92, 275], [262, 275], [92, 425], [262, 425]]);
});
test("inline section marks carry no tile and no background fill outside the black core", () => {
  for (const x of S.SECTION) {
    const svg = S.sectionSvg(x.id, 36);
    assert.doesNotMatch(svg, /<rect/, x.id + ": tile");
    assert.doesNotMatch(svg, /fill="#(?!000000)[0-9a-f]{6}"/i, x.id + ": coloured fill");
  }
});
test("symbol scale cap: a section symbol (36-unit box) stays within 67.7/96 of a 60-unit home-icon tile", () => {
  for (const x of S.SECTION) assert.ok(Math.max(...x.box) <= 60 * 67.7 / 96 + 1e-9, x.id);
});
test("each section colour appears only in its own section symbol", () => {
  for (const x of S.SECTION) {
    const own = S.sectionSvg(x.id, 36).toLowerCase();
    for (const c of x.palette) assert.ok(own.includes(c), `${x.id} lacks ${c}`);
    for (const y of S.SECTION) if (y !== x) for (const c of y.palette) assert.ok(!own.includes(c), `${x.id} carries ${y.id} colour ${c}`);
  }
});
test("homeSvg = REFERENCE + transparent links: removing the links gives back the reference byte for byte", () => {
  const href = { products: "#a", technologies: "#b", research: "#c", developments: "#d", home: "#s", search: "#e", files: "#f", account: "#g" };
  const h = S.homeSvg(href);
  assert.equal((h.match(/<a href=/g) || []).length, 8);
  assert.match(h, /aria-current="page"[^>]*>|aria-label="Головна" aria-current="page"/);
  const back = h.replace(' class="yv-home" role="group" aria-label="Робочий простір"', "")
    .replace(/<a href="[^"]*" class="yv-hit" aria-label="[^"]*"(?: aria-current="page")?><rect class="yv-hit__area"[^>]*\/>/g, "").replace(/<\/a>/g, "");
  assert.equal(back, S.REFERENCE);
  for (const m of h.matchAll(/<rect class="yv-hit__area"[^>]*>/g)) assert.match(m[0], /fill="transparent"|fill="none"|opacity="0"/);
});
test("hit areas meet the reference rule (≥112×96 groups) and the 44 pt touch minimum (nav)", () => {
  const h = S.homeSvg({});
  const r = [...h.matchAll(/<rect class="yv-hit__area" x="([-\d.]+)" y="([-\d.]+)" width="(\d+)" height="(\d+)"/g)].map((m) => m.slice(1).map(Number));
  assert.equal(r.length, 8);
  for (const [, , w, hh] of r.slice(0, 4)) assert.ok(w >= 112 && hh >= 96);
  for (const [, , w, hh] of r.slice(4)) assert.ok(w >= 44 && hh >= 44);
});
test("service symbols: one catalogue for every remaining UI glyph", () => {
  assert.ok(Object.keys(S.SERVICE).length >= 16);
  for (const k of Object.keys(S.SERVICE)) assert.match(S.serviceSvg(k), /^<svg viewBox="0 0 24 24"/);
});
test("nav ink comes from REFERENCE: current = «Головна» colours, other = the rest; navSvg(current) uses only those", () => {
  assert.deepEqual(S.NAV_INK, { current: { stroke: "#dce4ee", label: "#e9ecf1" }, other: { stroke: "#929baa", label: "#929baa" } });
  for (const x of S.NAV) { assert.match(S.navSvg(x.id, 24, true), /stroke="#dce4ee"/); assert.match(S.navSvg(x.id, 24, false), /stroke="#929baa"/); }
});
// ---- PERCEPTION-AUDIT-001 -------------------------------------------------------------------------------------------
const APCSS = readFileSync(ROOT + "s/assets/ds/aperture.css", "utf8");
test("aperture.css ink is the reference's own ink (one source: REFERENCE)", () => {
  const v = (n) => APCSS.match(new RegExp(`--ap-${n}:\\s*(#[0-9a-f]{6})`))[1];
  assert.deepEqual({ title: v("ink"), label: v("ink-2"), secondary: v("ink-3"), current: v("ink-cur") }, S.INK);
});
test("aperture.css type scale = reference sizes (18 title, 14 label, 11 caption) in units of the person's text size; no px text", () => {
  for (const [k, n] of [["title", 18], ["label", 14], ["caption", 11]]) assert.match(APCSS, new RegExp(`--ap-${k}: calc\\(${n} \\* var\\(--ap-u\\)\\)`));
  assert.ok([...S.REFERENCE.matchAll(/font-size="(\d+)"/g)].every((m) => ["18", "14", "11"].includes(m[1])), "reference uses only 18/14/11");
  const body = APCSS.replace(/\/\*[\s\S]*?\*\//g, ""); assert.doesNotMatch(body, /font(-size)?:[^;]*\b\d+px/, "text size in px");
  assert.doesNotMatch(body, /font-weight:\s*[6-9]00|font:\s*[6-9]00/, "heavy text weight");
});
test("aperture.css carries no section colour", () => { for (const s of S.SECTION) for (const c of s.palette) assert.ok(!APCSS.toLowerCase().includes(c)); });
test("home accessibility profile: same symbols as the reference, semantic links, one title", () => {
  const href = { products: "#a", technologies: "#b", research: "#c", developments: "#d", home: "#s", search: "#e", files: "#f", account: "#g" };
  const h = S.homeHtml(href); assert.equal((h.match(/<a href=/g) || []).length, 8);
  for (const s of S.SECTION) { assert.ok(h.includes(S.sectionSvg(s.id, 36))); assert.ok(h.includes(`<span>${s.label}</span>`)); }
  const scr = S.homeScreen(href); assert.equal((scr.match(/<h1/g) || []).length, 1); assert.ok(scr.includes(S.homeSvg(href)));
});
// ---- PERCEPTION-AUDIT-002 / NAVIGATION-001 ----------------------------------------------------------------------------
test("a level carries only: Назад, one context name, and the next directions (symbol + short label) — no other text", () => {
  const h = S.levelHtml({ title: "Продукти", back: "#s", items: [{ href: "#a", label: "Запустити", sym: "run" }, { href: "#b", label: "Відео", sym: "production" }, { href: "#c", label: "Розробки", sym: "developments" }] });
  const text = h.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  assert.equal(text, "Продукти Запустити Відео Розробки");
  assert.equal((h.match(/<h1/g) || []).length, 1); assert.match(h, /aria-label="Назад"/);
  assert.equal((h.match(/class="ap-item"/g) || []).length, 3); assert.equal((h.match(/width="36"/g) || []).length, 3);
});
test("level item symbols: section symbols keep their own colours; other glyphs are neutral reference ink at the reference line width", () => {
  const h = S.levelHtml({ title: "x", items: [{ href: "#a", label: "a", sym: "run" }] });
  assert.match(h, new RegExp(`stroke="${S.INK.label}" stroke-width="0.73"`)); for (const s of S.SECTION) for (const c of s.palette) assert.ok(!h.includes(c));
  for (const k of ["run", "stages", "mechanism", "update", "pulse", "lock", "rate", "measure"]) assert.ok(S.SERVICE[k], k);
});
test("the bottom bar on every level is the reference's four items with the reference ink", () => {
  const h = S.navBarHtml({ home: "#s", search: "#f", files: "#g", account: "#h" }, "home");
  assert.equal((h.match(/<a /g) || []).length, 4); assert.match(h, /aria-current="page"[^>]*>[\s\S]*?Головна/);
  for (const n of S.NAV) assert.ok(h.includes(n.label));
});
test("aperture.css: a heading never draws a focus ring; every control keeps a visible keyboard focus", () => {
  assert.match(APCSS, /h1, h2, h3, \.ap-title, \.ap-level-title, \.yv-nav__title\):focus \{ outline: none; box-shadow: none; \}/);
  const C = readFileSync(ROOT + "s/assets/ds/components.css", "utf8"); assert.match(C, /:focus-visible:not\(\[tabindex="-1"\]\) \{/); assert.doesNotMatch(C, /\n:focus-visible \{/); assert.doesNotMatch(C, /nav__title:focus-visible/); assert.match(APCSS, /\.ap-item:focus-visible/); assert.match(APCSS, /outline: 2px solid var\(--ap-ink\)/);
});
test("a level can carry Головна (one tap) where the product has no bottom bar; default stays the reference", () => {
  const h = S.levelHtml({ title: "Еволюція", back: "#y", home: "#y", items: [{ href: "#a", label: "Відкриття", sym: "research" }, { href: "#b", label: "Кандидати", sym: "evolution" }] });
  assert.match(h, /<a class="ap-level-home" href="#y" aria-label="Головна">/); assert.doesNotMatch(S.levelHtml({ title: "x", back: "#s", items: [] }), /ap-level-home/);
});
// ── NEXT-004: YAB HOME vector candidates fitted to YAB-HOME-OWNER-REFERENCE-001 ──
test("YAB HOME: bound to the owner's raster by its SHA-256 (the raster stays the reference)", () => {
  assert.equal(V.yab_reference.sha256, "e69cd004bdb8ec51167fc9add218079ebdf9e1d17f236264615047a3ba4068e5");
  assert.ok(V.yab_reference.sha256.startsWith(S.YAB_HOME.reference.sha256_prefix) && S.YAB_HOME.reference.sha256_prefix.length === 16);
  assert.doesNotMatch(readFileSync(ROOT + "s/assets/ds/symbols.js", "utf8"), /\b[0-9a-f]{64}\b/, "served file carries no 64-hex string");
  assert.deepEqual(S.YAB_HOME.reference.px, [1320, 1516]); assert.equal(S.YAB_HOME.reference.frame * S.YAB_HOME.reference.css_scale, 1320);
  assert.deepEqual(S.YAB_HOME.text, { question: "Що потрібно виконати?", placeholder: "Введи завдання...", run: "Виконати" });
});
test("YAB symbols: exactly the three approved sections, own flat colour, no tile/fill, never in aperture.css", () => {
  assert.deepEqual(Object.entries(S.YAB_SYMBOL).map(([k, v]) => [k, v.label]), [["tasks", "Завдання"], ["evolution", "Еволюція"], ["capabilities", "Здібності"]]);
  for (const k of Object.keys(S.YAB_SYMBOL)) { const svg = S.yabSymbolSvg(k); assert.match(svg, /fill="none"/); assert.doesNotMatch(svg, /<rect[^>]*fill="#|background/);
    assert.ok(!APCSS.toLowerCase().includes(S.YAB_SYMBOL[k].ink)); assert.equal([...svg.matchAll(/#[0-9a-f]{6}/g)].length, 1, "one colour per symbol"); }
  assert.throws(() => S.yabSymbolSvg("discover"));
});
test("YAB home composition: one question labels the one field, one action, three sections; no intent or format buttons", () => {
  const h = S.yabHomeHtml({ sections: [["#t", "Завдання", "tasks"], ["#e", "Еволюція", "evolution"], ["#c", "Здібності", "capabilities"]].map(([href, label, sym]) => ({ href, label, sym })) });
  assert.equal((h.match(/<h1/g) ?? []).length, 1); assert.equal((h.match(/<textarea/g) ?? []).length, 1); assert.equal((h.match(/<button/g) ?? []).length, 1);
  assert.match(h, /<textarea[^>]*aria-labelledby="yab-q"/); assert.match(h, /<h1 class="yab-home__q" id="yab-q">Що потрібно виконати\?<\/h1>/);
  assert.equal((h.match(/class="yab-home__sec"/g) ?? []).length, 3); assert.match(h, /data-n="3"/);
  for (const w of ["Виконай", "Поясни", "Навчи мене", "Коротко", "На прикладі", "Покроково", "disabled"]) assert.ok(!h.includes(w), w);
  const b = S.yabHomeHtml({ sections: [{ href: "#t", label: "Завдання", sym: "tasks" }], extra: [{ href: "#d", label: "Відкриття", svg: "<svg></svg>" }] });
  assert.match(b, /data-n="2"/);
});
test("NEXT-005 Workspace HOME: four open symbols 2×2, one field + one outline action, at most one context line, no fifth symbol", () => {
  const href = { products: "#a", technologies: "#b", research: "#c", developments: "#d" };
  const none = S.intentHomeHtml(href), one = S.intentHomeHtml(href, { context: { href: "#w-item-W1", text: "Потребує твого рішення: X", allHref: "#w-all" }, value: "<b>x</b>" });
  for (const h of [none, one]) {
    assert.equal((h.match(/class="ap-wh__sec"/g) ?? []).length, 4);
    assert.equal((h.match(/<input /g) ?? []).length, 1); assert.equal((h.match(/<button /g) ?? []).length, 1);
    assert.match(h, /aria-label="Що потрібно відкрити або виконати\?"/); assert.doesNotMatch(h, /<script|onclick=|style="/);
  }
  assert.doesNotMatch(none, /ap-wh__ctx/, "nothing current → no context line (the space is not filled)");
  assert.equal((one.match(/class="ap-wh__ctx"/g) ?? []).length, 1);
  assert.match(one, /value="&lt;b&gt;x&lt;\/b&gt;"/, "typed text is escaped");
  const order = ["ap-wh__title", "ap-wh__secs", "ap-wh__form", "ap-wh__rest"].map((c) => none.indexOf(c));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "title, symbols, field, rest — field is not at the top");
});
