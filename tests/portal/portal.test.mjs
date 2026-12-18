// Перевірки головної yuvi.life (тека portal/): node --test tests/portal/portal.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "portal");
const read = f => readFileSync(join(dir, f), "utf8");
const html = read("index.html");

test("усі локальні посилання головної ведуть на наявні файли", () => {
  const refs = [...html.matchAll(/(?:href|src)="([^"#]+)"/g)].map(m => m[1])
    .filter(u => !/^https?:/.test(u) && u !== "./");
  assert.ok(refs.length >= 5);
  for (const r of refs) assert.ok(existsSync(join(dir, r.split("?")[0])), `немає файлу ${r}`);
});

test("зовнішні посилання ведуть лише на studio.yuvi.life", () => {
  const ext = [...html.matchAll(/(?:href|src)="(https?:[^"]+)"/g)].map(m => m[1]).filter(u => !u.startsWith("https://yuvi.life/"));
  for (const u of ext) assert.match(u, /^https:\/\/studio\.yuvi\.life\//, u);
});

test("немає вбудованих скриптів і обробників, тож CSP з script-src 'self' не ламає сторінку", () => {
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/);
  assert.doesNotMatch(html, /\son[a-z]+="/);
  assert.match(read("_headers"), /script-src 'self'/);
});

test("позначка «Працює» стоїть лише на напрямах із живим посиланням", () => {
  const cards = html.split('<li class="card').slice(1);
  assert.equal(cards.length, 6);
  for (const c of cards) {
    const live = c.includes('class="st ok"');
    assert.equal(live, c.includes('class="hit" href="https://'), "картка з «Працює» мусить мати посилання, і навпаки");
  }
});

test("маніфест застосунку коректний і всі іконки є", () => {
  const m = JSON.parse(read("manifest.webmanifest"));
  assert.equal(m.display, "standalone");
  assert.equal(m.lang, "uk");
  for (const i of m.icons) assert.ok(existsSync(join(dir, i.src)), i.src);
});

test("тека portal не містить CNAME і не чіпає studio", () => {
  assert.ok(!readdirSync(dir).includes("CNAME"));
  assert.equal(readFileSync(join(dir, "..", "CNAME"), "utf8").trim(), "studio.yuvi.life");
});
