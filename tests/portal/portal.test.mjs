// Перевірки головної yuvi.life (тека portal/): node --test tests/portal/portal.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "portal");
const read = f => readFileSync(join(dir, f), "utf8");
const html = read("index.html");
const portal = await import(pathToFileURL(join(dir, "portal.js")).href);

test("усі локальні посилання сторінки ведуть на наявні файли", () => {
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map(m => m[1]).filter(u => !/^https?:/.test(u));
  assert.ok(refs.length >= 6);
  for (const r of refs) assert.ok(existsSync(join(dir, r.split("?")[0])), `немає файлу ${r}`);
});

test("дизайн узято з APERTURE без змін: файли ds/ збігаються з PIN.json", () => {
  const pin = JSON.parse(read("ds/PIN.json"));
  assert.equal(pin.version, "0.3.0-aperture.7");
  assert.match(pin.source, /cb25a18/);
  for (const [f, h] of Object.entries(pin.sha256)) assert.equal(createHash("sha256").update(readFileSync(join(dir, "ds", f))).digest("hex"), h, f);
  assert.equal(JSON.parse(read("ds/DS_VERSION.json")).version, pin.version);
});

test("головна: назва, чотири напрями 2×2 (рішення 18.12), поле наміру й «Виконати»", () => {
  const s = portal.screen("");
  assert.equal(s.current, "home");
  assert.match(s.html, /<h1 class="ap-wh__title">YuVi<\/h1>/);
  const labels = [...s.html.matchAll(/class="ap-wh__sec"[^]*?<span>([^<]+)<\/span>/g)].map(m => m[1]);
  assert.deepEqual(labels, ["Робота", "Бізнес", "Продукти", "Розробки"]);
  const hrefs = [...s.html.matchAll(/class="ap-wh__sec" href="([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(hrefs, ["#work", "#business", "#products", "#developments"]);
  assert.match(s.html, /class="yv-sym yv-sym--products"/);
  assert.match(s.html, /class="yv-sym yv-sym--developments"/);
  assert.match(s.html, /placeholder="Що потрібно відкрити або виконати\?"/);
  assert.match(s.html, />Виконати<\/button>/);
});

test("символи Робота й Бізнес: кандидати в геометрії APERTURE, без нових кольорів", () => {
  const ds = read("ds/symbols.js");
  for (const id of ["work", "business"]) {
    const svg = portal.directionSvg(id);
    assert.match(svg, /viewBox="0 0 36 38"/, id);
    for (const [, c] of svg.matchAll(/#[0-9a-f]{6}/gi)) assert.ok(ds.includes(c), `колір ${c} не з ds/`);
  }
});

test("Технології й Дослідження — всередині Розробок", () => {
  const d = portal.screen("#developments").html;
  assert.match(d, /href="#technologies"[^]*?Технології/);
  assert.match(d, /href="#research"[^]*?Дослідження/);
  for (const id of ["technologies", "research"]) assert.match(portal.screen("#" + id).html, /class="ap-level-back" href="#developments"/, id);
});

test("поле наміру веде лише туди, що справді працює", () => {
  assert.equal(portal.route("Підготуй моє відео"), portal.STUDIO);
  assert.equal(portal.route("Хочу створити сервіс для підготовки відео"), "#developments");
  assert.equal(portal.route("Хочу створити свій бізнес"), "#business");
  assert.equal(portal.route("Хочу заробити"), "#work");
  assert.equal(portal.route("Розробити нове"), "#developments");
  assert.equal(portal.route("увійти"), "#account");
  assert.equal(portal.route("погода у Києві"), null);
  assert.equal(portal.route("   "), null);
});

test("рівні: «Назад» на головну, живі посилання лише на studio.yuvi.life", () => {
  for (const id of ["work", "business", "products", "technologies", "research", "developments", "files", "account"]) {
    const s = portal.screen("#" + id);
    assert.match(s.html, /class="ap-level-back" href="#(developments)?"/, id);
    for (const [, u] of s.html.matchAll(/href="(https?:[^"]+)"/g)) assert.match(u, /^https:\/\/studio\.yuvi\.life\//, u);
  }
  assert.match(portal.screen("#products").html, /YuVi Studio/);
  for (const id of ["work", "business", "technologies", "research"]) assert.match(portal.screen("#" + id).html, /ще готується/, id);
});

test("без вбудованих скриптів і жовтого legacy-акценту; CSP з script-src 'self'", () => {
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html + read("portal.css") + read("portal.js"), /\son[a-z]+="|#f2c94c/i);
  assert.match(read("_headers"), /script-src 'self'/);
  assert.doesNotMatch(read("portal.css"), /#[0-9a-f]{3,6}\b/i, "кольори лише з ds/");
});

test("маніфест коректний, тло чорне, іконки є", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.equal(m.display, "standalone");
  assert.equal(m.background_color, "#000000");
  for (const i of m.icons) assert.ok(existsSync(join(dir, i.src.split("?")[0])), i.src);
});

test("тека portal не містить CNAME і не чіпає studio", () => {
  assert.ok(!readdirSync(dir).includes("CNAME"));
  assert.equal(readFileSync(join(dir, "..", "CNAME"), "utf8").trim(), "studio.yuvi.life");
});

test("іконки — затверджений знак YuVi APERTURE, старі «Yu» прибрані, кеш оновлюється", () => {
  const lock = JSON.parse(read("ICONS.json"));
  const sha = f => createHash("sha256").update(readFileSync(join(dir, f))).digest("hex");
  for (const [f, h] of Object.entries(lock.sha256)) {
    assert.equal(sha(f), h, f);
    assert.notEqual(sha(f), lock.retired[f], `стара іконка ${f}`);
  }
  const v = lock.cache_version;
  assert.match(html, new RegExp(`rel="apple-touch-icon" href="apple-touch-icon\\.png\\?v=${v}"`));
  assert.match(html, new RegExp(`rel="manifest" href="manifest\\.webmanifest\\?v=${v}"`));
  for (const i of JSON.parse(read("manifest.webmanifest")).icons) assert.ok(i.src.endsWith(`?v=${v}`), i.src);
  // iPhone: apple-touch-icon 180×180, квадратний і непрозорий (кольоровий тип 2 = RGB без альфа-каналу)
  const png = readFileSync(join(dir, "apple-touch-icon.png"));
  assert.equal(png.readUInt32BE(16), 180); assert.equal(png.readUInt32BE(20), 180); assert.equal(png[25], 2);
});
