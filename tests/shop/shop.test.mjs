// Перевірки магазинів (тека shop/): node --test tests/shop/shop.test.mjs
// Перевірка бази на чистому Postgres: див. tests/shop/scenario.sql.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dir = join(root, "shop");
const read = f => readFileSync(join(dir, f), "utf8");
const app = await import(pathToFileURL(join(dir, "app.js")).href);
const sql = readFileSync(join(root, "supabase", "migrations", "20261222190000_shop_test.sql"), "utf8");

test("адреса магазину: піддомен, тестова адреса, власний домен", () => {
  assert.equal(app.shopKeyFromHost("marta.yuvi.life"), "marta");
  assert.equal(app.shopKeyFromHost("test.yuvi.life"), null);
  assert.equal(app.shopKeyFromHost("studio.yuvi.life"), null);
  assert.equal(app.shopKeyFromHost("yuvi.life"), null);
  assert.equal(app.shopKeyFromHost("shop.pages.dev"), null);
  assert.equal(app.shopKeyFromHost("marta.com.ua"), "marta.com.ua");
  assert.equal(app.shopKeyFromHost("www.olenasad.com"), "olenasad.com"); // власний .com магазину, з www і без
});

test("маршрути", () => {
  assert.deepEqual(app.parseRoute("#/s/marta"), { page: "shop", slug: "marta", view: "home" });
  assert.deepEqual(app.parseRoute("#/s/marta/p/abc"), { page: "shop", slug: "marta", view: "p:abc" });
  assert.deepEqual(app.parseRoute("#/o/YV-1001/tok"), { page: "order", code: "YV-1001", token: "tok" });
  assert.deepEqual(app.parseRoute("#/sup"), { page: "site", site: "sup", tab: "", id: undefined });
  assert.deepEqual(app.parseRoute("#/inf/catalog"), { page: "site", site: "inf", tab: "catalog", id: undefined });
  assert.deepEqual(app.parseRoute("#/team/p/a%40b.ua"), { page: "site", site: "team", tab: "p", id: "a@b.ua" });
  assert.deepEqual(app.parseRoute(""), { page: "home", rest: [] });
});

test("три сайти за адресою", () => {
  const sites = { suppliers: "postach.com", influencers: "creators.com", team: "team.postach.com" };
  assert.equal(app.siteFromHost("postach.com", sites), "sup");
  assert.equal(app.siteFromHost("www.creators.com", sites), "inf");
  assert.equal(app.siteFromHost("team.postach.com", sites), "team");
  assert.equal(app.siteFromHost("olenasad.com", sites), null);
  assert.equal(app.siteFromHost("test.yuvi.life", { suppliers: "", influencers: "", team: "" }), null);
});

test("гроші: постачальник, винагорода, податок, банк, YuVi", () => {
  const s = app.split(990, 620, 200);
  assert.equal(s.fee, 12.87);
  assert.equal(s.tax, 59.4);
  assert.equal(s.markup, 60);
  assert.equal(s.you, 97.73);
  assert.equal(app.MIN, 300);
});

test("найнижча ціна: від 300 грн і націнка від 35%", () => {
  assert.equal(app.MARKUP, 0.35);
  assert.equal(app.minPrice(620), 837);
  assert.equal(app.minPrice(100), 300);
  assert.equal(app.minPrice(1000, 0.5), 1500);
});

test("екранування тексту", () => {
  assert.equal(app.esc(`<b x="1">'&`), "&lt;b x=&quot;1&quot;&gt;&#39;&amp;");
});

test("сторінка не тягне сторонніх скриптів і закрита від пошуку", () => {
  const html = read("index.html");
  for (const m of html.matchAll(/<script[^>]*src="([^"]+)"/g)) assert.ok(!/^https?:/.test(m[1]), m[1]);
  assert.ok(existsSync(join(dir, "vendor", "supabase.js")));
  assert.match(html, /noindex/);
  assert.match(read("robots.txt"), /Disallow: \//);
  const h = read("_headers");
  assert.match(h, /script-src 'self';/);
  assert.match(h, /X-Robots-Tag: noindex/);
});

test("база: правила доступу на кожній таблиці й мінімальна ціна 300 грн", () => {
  const tables = [...sql.matchAll(/create table if not exists public\.(shop_\w+)/g)].map(m => m[1]);
  assert.equal(tables.length, 11);
  for (const t of tables) assert.ok(sql.includes(`'${t}'`), "немає RLS для " + t);
  assert.match(sql, /check \(price >= 300\)/);
  assert.match(sql, /revoke all on public\.%I from anon, authenticated/);
  for (const f of ["shop_public", "shop_place_order", "shop_sup_dash", "shop_inf_dash"]) assert.match(sql, new RegExp(`function public\\.${f}\\([^]*?security definer set search_path = public`));
});
