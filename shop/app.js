// YuVi: магазини інфлюенсерів. Перша робоча версія для test.yuvi.life.
// Дані живуть у Supabase (міграція supabase/migrations/20261222190000_shop_test.sql).
// Оплата тестова: гроші не списуються, замовлення позначається test_paid.
import { CFG, SITES, SITES_OFF } from "./config.js";

export const MIN = 300;
export const FEE = 0.013; // орієнтовна комісія банку, лише для показу власнику
export const TAX = 0.06; // орієнтовно: 5% єдиний податок 3 групи + 1% військовий збір, з усієї суми продажу (уточнити з бухгалтером)
export const MARKUP = 0.35; // мінімальна націнка на ціну постачальника, рішення власника 22.12 (бажано від 50%)
// найнижча дозволена ціна на сайті: від 300 грн і з націнкою не менше мінімальної
export const minPrice = (supplierPrice, markup = MARKUP) => Math.max(MIN, Math.ceil(supplierPrice * (1 + markup)));
const $ = s => document.querySelector(s);
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const uah = n => Math.round(Number(n) || 0).toLocaleString("uk-UA") + " грн";
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const IC = {
  chart: '<path d="M4 19V5"/><path d="M4 19h16"/><path d="m7 15 4-4 3 3 5-6"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  box: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>', truck: '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  check: '<path d="m5 12 5 5 9-10"/>', back: '<path d="m15 5-7 7 7 7"/>', receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>', grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>', inbox: '<path d="M3 13h5l1.5 3h5L16 13h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>'
};
const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || ""}</svg>`;
const THEMES = { calm: ["#2f6fde", "#e9f0fd", "#f6f7f9"], fresh: ["#24845a", "#e6f4ec", "#f5f8f5"], sea: ["#0e7f86", "#e2f3f3", "#f4f8f8"], lilac: ["#6d55d8", "#eeebfc", "#f7f6fb"], sand: ["#9a6418", "#f6eedf", "#faf7f1"], graphite: ["#3d4a56", "#eaedf0", "#f5f6f6"] };
function theme(t) { const th = THEMES[t] || THEMES.calm, r = document.documentElement.style; r.setProperty("--acc", th[0]); r.setProperty("--acc2", th[1]); r.setProperty("--bg", th[2]); }
const photo = o => o.photo ? `<img src="${esc(o.photo)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">`
  : `<svg viewBox="0 0 100 100" aria-hidden="true" style="width:100%;height:100%;display:block"><rect width="100" height="100" fill="var(--acc2)"/><text x="50" y="62" text-anchor="middle" font-size="34" font-weight="600" fill="var(--acc)">${esc((o.name || "?").trim()[0] || "?")}</text></svg>`;
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? b : c;

// ---------- гроші: той самий розрахунок, що в тестовій версії 2 ----------
export function split(price, supplierPrice, reward) {
  const r2 = n => Math.round(n * 100) / 100;
  const fee = r2(price * FEE), tax = r2(price * TAX);
  return { supplier: supplierPrice, reward, fee, tax, markup: Math.round((price / supplierPrice - 1) * 100), you: r2(price - supplierPrice - reward - fee - tax) };
}
const priceErr = (price, sp) => { const mk = S.data.minMarkup ?? MARKUP, lo = minPrice(sp, mk); return price < MIN ? "Товар на сайті має коштувати від " + MIN + " грн" : price < lo ? `Націнка менша за ${Math.round(mk * 100)}%: при закупці ${sp} грн ціна має бути від ${lo} грн` : ""; };

// ---------- адреса: який магазин відкрито ----------
export function shopKeyFromHost(host) {
  host = String(host || "").toLowerCase().replace(/^www\./, "");
  const m = host.match(/^([a-z0-9-]+)\.yuvi\.life$/);
  if (m) return ["test", "www", "studio"].includes(m[1]) ? null : m[1];
  if (!host || host === "yuvi.life" || host === "localhost" || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.endsWith(".pages.dev")) return null;
  return host; // власний домен магазину
}
export function parseRoute(hash) {
  const p = String(hash || "").replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  if (p[0] === "s" && p[1]) return { page: "shop", slug: p[1], view: p[2] === "p" ? "p:" + (p[3] || "") : p[2] || "home" };
  if (p[0] === "o" && p[1] && p[2]) return { page: "order", code: p[1], token: p[2] };
  if (["sup", "inf", "team"].includes(p[0])) return { page: "site", site: p[0], tab: p[1] || "", id: p[2] };
  return { page: "home", rest: p };
}
// який із трьох сайтів відкрито за адресою (адреси власник вписує в config.js, коли купить домени)
export function siteFromHost(host, sites = SITES) {
  host = String(host || "").toLowerCase().replace(/^www\./, "");
  if (sites.team && host === sites.team) return "team";
  if (sites.suppliers && host === sites.suppliers) return "sup";
  if (sites.influencers && host === sites.influencers) return "inf";
  return null;
}

// ---------- стан ----------
const S = { sb: null, me: null, shop: null, shopErr: "", data: {}, q: "", cat: "all", sort: "pop", busy: false, ui: { metric: {}, days: 28 }, chat: { open: false, msgs: [], kind: null }, login: { step: 1, email: "" }, mode: (typeof localStorage !== "undefined" && localStorage.getItem("yv-mode")) || "full" };
const HOST_SITE = typeof location !== "undefined" ? siteFromHost(location.hostname) : null;
const HOST_KEY = typeof location !== "undefined" && !HOST_SITE ? shopKeyFromHost(location.hostname) : null;
const siteHref = (site, tab, id) => (HOST_SITE ? "#/" : "#/" + site + "/") + (tab || "") + (id ? "/" + encodeURIComponent(id) : "");
const cartKey = slug => "yv-cart-" + slug;
const cartOf = slug => { try { return JSON.parse(localStorage.getItem(cartKey(slug)) || "{}"); } catch { return {}; } };
const saveCart = (slug, c) => localStorage.setItem(cartKey(slug), JSON.stringify(c));
const myOrders = () => { try { return JSON.parse(localStorage.getItem("yv-orders") || "[]"); } catch { return []; } };
let tT; const toast = t => { $("#toast").textContent = t; clearTimeout(tT); tT = setTimeout(() => $("#toast").textContent = "", 3200); };
const ERRS = [[/wanted_slug|slug_check/, "Адреса магазину: лише малі латинські літери, цифри й дефіс, від 3 символів"], [/row-level security|permission denied/, "Це може зробити лише власник"], [/duplicate key.*(applications|open)/, "Заявка з цієї пошти вже є"], [/check constraint/, "Перевірте поля форми"]];
const errText = e => { const m = (e && (e.message || e.error_description)) || ""; const hit = ERRS.find(([r]) => r.test(m)); return hit ? hit[1] : m || "Щось пішло не так, спробуйте ще раз"; };

async function rpc(fn, args) { const { data, error } = await S.sb.rpc(fn, args || {}); if (error) throw error; return data; }
async function tbl(name, q = x => x) { const { data, error } = await q(S.sb.from(name).select("*")); if (error) throw error; return data; }

// ---------- повна / мобільна версія (як у тестовій версії 2) ----------
const full = () => S.mode !== "mob";
const modeBtn = () => `<button class="modeb" data-a="mode" aria-label="${full() ? "Перейти на мобільну версію" : "Перейти на повну версію"}">${full() ? "Мобільна версія" : "Повна версія"}</button>`;
function applyMode() {
  const root = document.documentElement, ph = innerWidth < 900, f = ph && full(), app = $("#app");
  root.classList.toggle("phone", ph); root.classList.toggle("full", f); app.style.zoom = f ? innerWidth / 960 : "";
}

// ================= ПОКУПЕЦЬ =================
const route = () => { const r = parseRoute(location.hash); if (r.page === "home" && HOST_SITE) return { page: "site", site: HOST_SITE, tab: r.rest[0] || "", id: r.rest[1] }; if (r.page === "home" && HOST_KEY) return { page: "shop", slug: HOST_KEY, view: "home" }; return r; };
const shopHref = (slug, rest = "") => HOST_KEY ? "#/s/" + slug + rest : "#/s/" + slug + rest;

async function loadShop(slug) {
  if (S.shop && S.shop._key === slug) return;
  S.shop = null; S.shopErr = "";
  try { const d = await rpc("shop_public", { p_key: slug }); if (!d) S.shopErr = "Магазин не знайдено або він ще не відкритий."; else { S.shop = { ...d, _key: slug }; rpc("shop_hit", { p_slug: d.slug }).catch(() => {}); } }
  catch (e) { S.shopErr = errText(e); }
}
const TRUST = `<div class="trust"><div>${ic("shield")}Безпечна оплата<span>Підтвердження у вашому банку</span></div><div>${ic("truck")}Доставка в ціні<span>На пошті нічого не доплачуєте</span></div><div>${ic("undo")}Повернення 14 днів<span>Якщо товар не підійшов</span></div><div>${ic("receipt")}Офіційний чек<span>Від продавця на пошту</span></div></div>`;
function pcard(sh, o) {
  return `<article class="pc"><a class="im" href="${shopHref(sh.slug, "/p/" + o.id)}" aria-label="${esc(o.name)}">${photo(o)}</a><div class="bd"><a class="nm" href="${shopHref(sh.slug, "/p/" + o.id)}">${esc(o.name)}</a><span class="pr">${uah(o.price)}</span><span class="dl">Доставка в ціні</span><div class="add">${o.in_stock ? `<button class="btn p" data-a="add" data-x="${o.id}">${ic("bag")}У кошик</button>` : '<button class="btn" disabled>Немає</button>'}</div></div></article>`;
}
function buyer(r) {
  const sh = S.shop;
  if (!sh) return `<main><div class="narrow"><div class="card c stack" style="margin-top:24px"><h2>${S.shopErr ? "Магазин недоступний" : "Завантаження…"}</h2><p class="muted">${esc(S.shopErr)}</p></div></div></main>`;
  theme(sh.theme);
  const c = cartOf(sh.slug), cn = sum(Object.values(c), q => q), v = r.view, offs = sh.offers || [];
  const ava = sh.avatar ? `<img src="${esc(sh.avatar)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%">` : esc(sh.name.trim()[0] || "Y");
  const h = `<div class="ann"><span>Доставка вже в ціні</span><span>Повернення 14 днів</span><span>Оплата з підтвердженням у вашому банку</span></div><header class="top"><div class="wrap"><a class="brand" href="${shopHref(sh.slug)}"><span class="ava">${ava}</span><span><b>${esc(sh.name)}</b><small>${esc(sh.slug)}.yuvi.life</small></span></a><div class="hsearch">${ic("search")}<label class="sr" for="q">Пошук</label><input id="q" type="search" placeholder="Пошук товарів" value="${esc(S.q)}" data-in="q" autocomplete="off"></div>${modeBtn()}<a class="ibtn lab" href="${shopHref(sh.slug, "/orders")}" aria-label="Мої замовлення" title="Мої замовлення">${ic("box")}<span class="lb">Замовлення</span></a><a class="cartbtn" href="${shopHref(sh.slug, "/cart")}" aria-label="Кошик, ${cn} шт.">${ic("bag")}<span class="cl">Кошик</span>${cn ? `<span class="badge">${cn}</span>` : ""}</a></div></header>`;
  let body = "";
  if (v === "home") {
    const q = S.q.trim().toLowerCase(), cats = ["all", ...new Set(offs.map(o => o.category))];
    const list = offs.filter(o => (S.cat === "all" || o.category === S.cat) && (!q || o.name.toLowerCase().includes(q)))
      .sort((a, b) => S.sort === "cheap" ? a.price - b.price : S.sort === "exp" ? b.price - a.price : 0);
    const tbar = `<div class="tbar"><div><h1>${S.cat === "all" ? "Усі товари" : esc(S.cat)}</h1><span class="small">${list.length} ${plural(list.length, "товар", "товари", "товарів")}</span></div><span><label class="sr" for="sort">Сортування</label><select id="sort" data-ch="sort">${[["pop", "Спочатку популярні"], ["cheap", "Спочатку дешевші"], ["exp", "Спочатку дорожчі"]].map(([k, l]) => `<option value="${k}" ${S.sort === k ? "selected" : ""}>${l}</option>`).join("")}</select></span></div>`;
    body = `<div class="wrap"><div class="shop"><aside class="cats" aria-label="Категорії"><div class="h">Каталог</div>${cats.map(k => `<button data-a="cat" data-x="${esc(k)}" aria-pressed="${S.cat === k}">${k === "all" ? "Усі товари" : esc(k)}</button>`).join("")}<div class="h" style="margin-top:12px">Покупки</div><a class="cl2" href="${shopHref(sh.slug, "/orders")}">Мої замовлення</a></aside>
    <div class="stack">${sh.about ? `<p class="muted">${esc(sh.about)}</p>` : ""}<div class="chips" role="group" aria-label="Категорії">${cats.map(k => `<button data-a="cat" data-x="${esc(k)}" aria-pressed="${S.cat === k}">${k === "all" ? "Усе" : esc(k)}</button>`).join("")}</div>${tbar}
    <div class="grid">${list.map(o => pcard(sh, o)).join("") || '<p class="empty" style="grid-column:1/-1">Нічого не знайдено</p>'}</div>${TRUST}<p class="foot">Магазин ${esc(sh.name)} працює на платформі YuVi.</p></div></div></div>`;
  } else if (v.startsWith("p:")) {
    const o = offs.find(x => x.id === v.slice(2));
    if (!o) body = `<div class="narrow"><p class="empty">Цього товару вже немає. <a href="${shopHref(sh.slug)}">До каталогу</a></p></div>`;
    else {
      const sim = offs.filter(z => z.id !== o.id).sort((a, b) => (b.category === o.category) - (a.category === o.category)).slice(0, 4);
      body = `<div class="wrap stack"><nav class="crumbs" aria-label="Шлях"><a href="${shopHref(sh.slug)}" data-a="cat" data-x="all">Головна</a><i>›</i><a href="${shopHref(sh.slug)}" data-a="cat" data-x="${esc(o.category)}">${esc(o.category)}</a><i>›</i><span>${esc(o.name)}</span></nav><div class="pp"><div class="im">${photo(o)}</div><div class="stack"><span class="pill">${esc(o.category)}</span><h1>${esc(o.name)}</h1><div style="font-size:26px;font-weight:700">${uah(o.price)}</div><p class="small">Доставка вже входить у ціну</p>
      <p style="color:${o.in_stock ? "var(--ok)" : "var(--soft)"};font-weight:500">${o.in_stock ? (o.stock_left ? "Залишилось " + o.stock_left + " шт." : "Є в наявності") : "Немає в наявності"}</p>${o.description ? `<p>${esc(o.description)}</p>` : ""}
      <div class="buyrow"><button class="btn p" data-a="buynow" data-x="${o.id}" ${o.in_stock ? "" : "disabled"}>Купити зараз</button><button class="btn" data-a="add" data-x="${o.id}" ${o.in_stock ? "" : "disabled"}>${ic("bag")}У кошик</button></div>
      <div class="card facts"><div class="fact">${ic("truck")}<span>Доставка Новою поштою, номер посилки прийде після відправки.</span></div><div class="fact">${ic("undo")}<span>Повернення протягом 14 днів, якщо товар не підійшов.</span></div><div class="fact">${ic("shield")}<span>Оплата з підтвердженням у вашому банку.</span></div></div>
      ${o.seller ? `<p class="small">Продавець: ${esc(o.seller)}. Чек надійде від продавця.</p>` : ""}</div></div>${sim.length ? `<h2 style="margin-top:8px">Схожі товари</h2><div class="grid">${sim.map(z => pcard(sh, z)).join("")}</div>` : ""}</div>`;
    }
  } else if (v === "cart" || v === "checkout") {
    const ls = Object.entries(c).map(([id, q]) => ({ o: offs.find(x => x.id === id), q })).filter(x => x.o && x.q > 0);
    const total = sum(ls, x => x.o.price * x.q), sellers = [...new Set(ls.map(x => x.o.supplier))].length;
    if (!ls.length) body = `<div class="narrow"><div class="empty">Кошик порожній.<div style="margin-top:12px"><a class="btn p" href="${shopHref(sh.slug)}">До товарів</a></div></div></div>`;
    else if (v === "cart") body = `<div class="narrow stack"><h2>Кошик</h2><div class="stack">${ls.map(({ o, q }) => `<div class="card line"><div class="thumb">${photo(o)}</div><div style="flex:1"><div style="font-weight:500">${esc(o.name)}</div><div class="row sb" style="margin-top:6px"><span class="qty"><button data-a="cq" data-x="${o.id}" data-n="-1" aria-label="Менше">−</button><b>${q}</b><button data-a="cq" data-x="${o.id}" data-n="1" aria-label="Більше">+</button></span><b>${uah(o.price * q)}</b></div></div></div>`).join("")}</div>
      <div class="card"><div class="sum"><span>Товари</span><span>${uah(total)}</span></div><div class="sum"><span>Доставка</span><span style="color:var(--ok)">уже в ціні</span></div><div class="sum t"><span>До сплати</span><span>${uah(total)}</span></div>
      ${sellers > 1 ? `<p class="note" style="margin-top:10px">Товари прийдуть ${sellers} посилками з різних складів. Платите один раз, доставку вже оплачено.</p>` : ""}
      <a class="btn p w cw" style="margin-top:12px" href="${shopHref(sh.slug, "/checkout")}">Оформити замовлення</a></div></div>`;
    else body = `<div class="narrow"><form id="co" class="card stack"><h2>Оформлення</h2><div><label for="cn">Ім'я та прізвище</label><input id="cn" required autocomplete="name" minlength="2"></div><div><label for="cp">Телефон</label><input id="cp" required type="tel" autocomplete="tel" placeholder="+380"></div><div><label for="cc">Місто й відділення Нової пошти</label><input id="cc" required minlength="3"></div>
      <div class="sum t"><span>До сплати</span><span>${uah(total)}</span></div><p class="note">Це тестова адреса: оплата поки не справжня, гроші не списуються.</p><button class="btn p w cw" ${S.busy ? "disabled" : ""}>Оформити за ${uah(total)}</button></form></div>`;
  } else if (v === "orders") {
    const mine = myOrders().filter(o => o.slug === sh.slug).reverse();
    body = `<div class="narrow stack"><h2>Мої замовлення</h2><p class="small">Замовлення, оформлені з цього пристрою.</p>${mine.map(o => `<a class="card row sb" href="#/o/${esc(o.code)}/${esc(o.token)}"><b>${esc(o.code)}</b><span>${uah(o.total)}</span></a>`).join("") || '<p class="empty">Замовлень поки немає.</p>'}</div>`;
  }
  return h + `<main>${body}</main>` + chatBar("buyer");
}

async function orderPage(r) {
  let d = S.data.order;
  if (!d || d.code !== r.code.toUpperCase()) { try { d = await rpc("shop_order_status", { p_code: r.code, p_token: r.token }); } catch (e) { d = null; } S.data.order = d; }
  if (!d) return `<main><div class="narrow"><div class="card c" style="margin-top:24px"><h2>Замовлення не знайдено</h2><p class="muted">Перевірте посилання з листа.</p></div></div></main>`;
  const st = { new: "Готують до відправки", ordered: "Готують до відправки", sent: "Відправлено", got: "Отримано", returned: "Повернено" };
  return `<header class="top"><div class="wrap"><a class="brand" href="#/s/${esc(d.shop)}"><span class="ava">Y</span><span><b>Замовлення ${esc(d.code)}</b><small>${esc(d.shop)}.yuvi.life</small></span></a><span style="flex:1"></span>${modeBtn()}</div></header>
  <main><div class="narrow stack">${d.status === "test_paid" ? '<p class="note">Тестове замовлення: гроші не списувалися.</p>' : ""}<div class="card"><div class="sum t"><span>Разом</span><span>${uah(d.total)}</span></div></div>
  ${(d.parcels || []).map((p, k, all) => `<div class="card stack"><b>${all.length > 1 ? "Посилка " + (k + 1) + " з " + all.length : "Посилка"}</b><div class="small">${(p.items || []).map(i => esc(i.name) + " × " + i.qty).join(", ")}</div><div class="steps"><div class="on">Оплачено</div><div class="${["sent", "got", "returned"].includes(p.status) ? "on" : ""}">Відправлено${p.ttn ? ": ТТН " + esc(p.ttn) : ""}</div><div class="${p.status === "got" ? "on" : ""}">Отримано</div></div><span class="pill">${st[p.status] || p.status}</span></div>`).join("")}</div></main>`;
}

// ================= ТРИ САЙТИ: постачальники, інфлюенсери, керівництво =================
const SITE_INFO = {
  sup: { name: "YuVi для постачальників", short: "Постачальники", role: "supplier", pitch: "Продавайте свої товари через магазини інфлюенсерів. Ви вказуєте ціну й залишки, відправляєте посилки, гроші приходять вам напряму від банку." },
  inf: { name: "YuVi для інфлюенсерів", short: "Інфлюенсери", role: "influencer", pitch: "Власний магазин під вашим ім'ям. Ви вибираєте товари, робите рекламні відео й бачите заробіток з кожного продажу." },
  team: { name: "YuVi: керівництво", short: "Керівництво", role: "team", pitch: "Закритий сайт для власника й команди. Доступ дає лише власник." }
};
const ROLE_SITE = { supplier: "sup", influencer: "inf", owner: "team", manager: "team" };

function landing() {
  return `<header class="top"><div class="wrap"><span class="brand"><span class="ava">Y</span><span><b>YuVi</b><small>Тестова адреса</small></span></span><span style="flex:1"></span>${modeBtn()}</div></header>
  <main><div class="narrow stack" style="margin-top:24px"><h1 class="c">Тестова адреса YuVi</h1><p class="muted c">Поки власні адреси не підключені, сайти відкриваються звідси.</p>
  ${["sup", "inf", "team"].filter(k => !SITES_OFF.includes(k)).map(k => `<a class="card row sb" href="#/${k}"><span><b>${SITE_INFO[k].name}</b><span class="small" style="display:block">${SITE_INFO[k].pitch}</span></span><span class="btn s">Відкрити</span></a>`).join("")}
  <p class="small c">Магазини для покупців відкриваються за своїми адресами.</p></div></main>`;
}

const siteHead = (site, title, sub) => `<header class="top"><div class="wrap"><a class="brand" href="${siteHref(site, "")}"><span class="ava">${esc((title || "Y")[0])}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span></a><span style="flex:1"></span>${modeBtn()}${S.me ? `<button class="btn s" data-a="logout">Вийти</button>` : ""}</div></header>`;

function loginCard(site) {
  const L = S.login, info = SITE_INFO[site];
  return L.step === 1
    ? `<form id="lg1" class="card stack"><h2>${site === "team" ? "Вхід для команди" : "Вхід або реєстрація"}</h2><p class="small">Пароля немає. Ми надішлемо код на вашу пошту.${site === "team" ? "" : " Якщо акаунта ще немає, після входу ви заповните коротку заявку."}</p><div><label for="em">Ваша пошта</label><input id="em" type="email" required autocomplete="email" value="${esc(L.email)}"></div><button class="btn p w cw" ${S.busy ? "disabled" : ""}>Надіслати код</button></form>`
    : `<form id="lg2" class="card stack"><h2>Введіть код з листа</h2><p class="small">Лист надіслано на ${esc(L.email)}. Можна також просто натиснути посилання в листі.</p><div><label for="cd">Код</label><input id="cd" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6,8}"></div><button class="btn p w cw" ${S.busy ? "disabled" : ""}>Увійти</button><button type="button" class="btn w cw" data-a="relogin">Інша пошта</button></form>`;
}

const tabs = (site, list, cur) => `<nav class="tabs" aria-label="Розділи"><div class="in">${list.map(([k, l, i, bd]) => `<a href="${siteHref(site, k)}" aria-current="${cur === k}">${ic(i)}${l}${bd ? `<span class="badge">${bd}</span>` : ""}</a>`).join("")}</div></nav>`;
const kpi = (l, v, i) => `<div class="kpi"><span>${l}</span><b>${v}</b>${i ? `<i>${i}</i>` : ""}</div>`;
// ---------- графік як у YouTube Studio: показники вгорі, лінія під ними ----------
const dayKey = d => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
const lastDays = n => Array.from({ length: n }, (_, i) => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - (n - 1 - i)); return dayKey(x); });
const shortDay = k => new Date(k + "T12:00:00").toLocaleDateString("uk-UA", { day: "numeric", month: "short" });
export function lineChart(vals, days, fmt = String) {
  const W = 600, H = 180, pl = 44, pr = 8, pt = 10, pb = 22, max = Math.max(1, ...vals), n = vals.length;
  const x = i => pl + (n < 2 ? 0 : i * (W - pl - pr) / (n - 1)), y = v => pt + (H - pt - pb) * (1 - v / max);
  const pts = vals.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const grid = [0, 0.5, 1].map(f => `<line x1="${pl}" x2="${W - pr}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="var(--line,#e5e5e5)" stroke-width="1"/><text x="${pl - 6}" y="${y(max * f) + 4}" text-anchor="end" font-size="11" fill="var(--muted,#777)">${esc(fmt(Math.round(max * f)))}</text>`).join("");
  const xl = [0, Math.floor((n - 1) / 2), n - 1].map(i => `<text x="${x(i)}" y="${H - 4}" text-anchor="${i === 0 ? "start" : i === n - 1 ? "end" : "middle"}" font-size="11" fill="var(--muted,#777)">${esc(shortDay(days[i]))}</text>`).join("");
  return `<svg class="lchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Графік за ${n} днів, найбільше ${esc(fmt(max))}">${grid}<polygon points="${x(0)},${y(0)} ${pts} ${x(n - 1)},${y(0)}" fill="var(--acc,#2f6f4f)" opacity=".08"/><polyline points="${pts}" fill="none" stroke="var(--acc,#2f6f4f)" stroke-width="2" stroke-linejoin="round"/>${xl}</svg>`;
}
// series: { days: [...], visits: [...], orders: [...], sales: [...], reward: [...] }
function statsBlock(id, series, metrics) {
  const cur = S.ui.metric[id] && metrics.some(m => m[0] === S.ui.metric[id]) ? S.ui.metric[id] : metrics[0][0], m = metrics.find(z => z[0] === cur);
  const total = k => sum(series[k] || [], v => +v || 0);
  return `<div class="card stats"><div class="row sb"><b>Аналітика</b><span class="row" role="group" aria-label="Період">${[7, 28, 90].map(n => `<button class="btn s ${S.ui.days === n ? "p" : ""}" data-a="period" data-n="${n}" aria-pressed="${S.ui.days === n}">${n} дн.</button>`).join("")}</span></div>
    <div class="mtabs" role="tablist">${metrics.map(([k, l, f]) => `<button role="tab" class="mtab" data-a="metric" data-x="${id}:${k}" aria-selected="${k === cur}"><span>${l}</span><b>${(f || String)(total(k))}</b></button>`).join("")}</div>
    ${lineChart(series[cur] || [], series.days, m[2] || String)}</div>`;
}
const fmtD = d => new Date(d).toLocaleString("uk-UA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function sitePage(r) {
  const site = r.site, info = SITE_INFO[site];
  if (SITES_OFF.includes(site)) return siteHead(site, info.name, "Незабаром") + `<main><div class="narrow"><div class="card c stack" style="margin-top:24px"><h2>Сайт ще готується</h2><p class="muted">Ми відкриємо його пізніше. Якщо ви постачальник і хочете співпрацювати, напишіть нам.</p></div></div></main>`;
  if (!S.me) return siteHead(site, info.name, "Вхід") + `<main><div class="narrow stack" style="max-width:480px;margin-top:24px"><p class="muted c">${info.pitch}</p>${loginCard(site)}</div></main>`;
  const role = S.me.role;
  try {
    if (role && ROLE_SITE[role] !== site) return siteHead(site, info.name, S.me.email) + `<main><div class="narrow"><div class="card c stack" style="margin-top:24px"><h2>Цей сайт для іншої ролі</h2><p class="muted">Ваш кабінет на сайті «${SITE_INFO[ROLE_SITE[role]].short}».</p><a class="btn p cw" href="${siteHref(ROLE_SITE[role], "")}">Перейти</a></div></div></main>`;
    if (!role && site === "team") return siteHead(site, info.name, S.me.email) + `<main><div class="narrow"><div class="card c stack" style="margin-top:24px"><h2>Немає доступу</h2><p class="muted">Доступ до цього сайту дає лише власник YuVi.</p></div></div></main>`;
    if (!role) return await applyPage(site);
    if (site === "sup") return await supCab(r.tab || "ship");
    if (site === "inf") return await infCab(r.tab || "home");
    return await teamCab(r.tab || "inbox", r.id);
  } catch (e) { return siteHead(site, info.name, S.me.email) + `<main><div class="narrow"><p class="note">${esc(errText(e))}</p></div></main>`; }
}

async function applyPage(site) {
  const app = await rpc("shop_my_application"), info = SITE_INFO[site];
  let b;
  if (app && app.status === "wait") b = `<div class="card c stack"><span class="pill acc" style="justify-self:center">Заявка на розгляді</span><h2>Дякуємо, заявку отримали</h2><p class="muted">YuVi перевірить дані й відкриє доступ. Якщо є питання, напишіть унизу.</p></div>`;
  else b = `${app && app.status === "no" ? '<p class="note">Попередню заявку відхилено. Можна подати нову або написати нам унизу.</p>' : ""}<form id="apply" class="card stack" data-x="${site}"><h2>Заявка ${site === "sup" ? "постачальника" : "інфлюенсера"}</h2>
    <div><label for="ap-n">${site === "sup" ? "Назва магазину чи бренду" : "Ваше ім'я, як у соцмережах"}</label><input id="ap-n" name="name" required minlength="2"></div>
    ${site === "sup" ? `<div><label for="ap-f">ФОП, як у реєстрі</label><input id="ap-f" name="fop" required placeholder="ФОП Прізвище Ім'я По батькові"></div><div><label for="ap-p">Телефон</label><input id="ap-p" name="phone" type="tel" autocomplete="tel"></div><div><label for="ap-a">Що ви продаєте</label><textarea id="ap-a" name="about" rows="3"></textarea></div>`
    : `<div><label for="ap-s">Ваші соцмережі</label><input id="ap-s" name="socials" required placeholder="@ваш_нік у TikTok, Instagram, YouTube"></div><div><label for="ap-u">Бажана адреса магазину</label><input id="ap-u" name="slug" pattern="[a-z0-9][a-z0-9\\-]{1,30}[a-z0-9]" placeholder="латиницею, наприклад olenasad"></div><div><label for="ap-a">Про вас і вашу аудиторію</label><textarea id="ap-a" name="about" rows="3"></textarea></div>`}
    <button class="btn p w cw">Надіслати заявку</button></form>`;
  return siteHead(site, info.name, S.me.email) + `<main><div class="narrow stack" style="margin-top:12px">${b}</div></main>` + chatBar("me");
}

async function supCab(t) {
  const d = await rpc("shop_sup_dash"); S.data.sup = d; const site = "sup";
  const ps = d.parcels || [], wait = ps.filter(p => p.status === "new"), NAV = [["ship", "Відправити", "truck", wait.length || ""], ["all", "Посилки", "box"], ["goods", "Товари", "grid"], ["money", "Гроші", "money"]];
  const items = p => (p.items || []).map(i => esc(i.name) + " × " + i.qty).join(", ");
  let b = "";
  if (t === "ship") b = `<h2>Чекають відправки</h2>${wait.map(p => `<form class="card stack" data-f="ship" data-x="${p.id}"><div class="row sb"><b>${esc(p.code)}</b><span class="small">${fmtD(p.created)}</span></div><div>${items(p)}</div><div class="small">${esc(p.buyer)}, ${esc(p.phone)}<br>${esc(p.city)}</div>${p.test ? '<span class="pill">тестове замовлення</span>' : ""}<div><label for="ttn-${p.id}">Номер ТТН Нової пошти</label><input id="ttn-${p.id}" name="ttn" inputmode="numeric" pattern="[0-9]{14}" required placeholder="14 цифр"></div><button class="btn p">Відправлено</button></form>`).join("") || '<p class="empty">Усе відправлено.</p>'}`;
  else if (t === "all") b = `<h2>Усі посилки</h2>${ps.map(p => `<div class="card stack"><div class="row sb"><b>${esc(p.code)}</b><span class="pill ${p.status === "got" ? "ok" : ""}">${{ new: "чекає", sent: "в дорозі", got: "отримано", returned: "повернено" }[p.status]}</span></div><div class="small">${items(p)}${p.ttn ? " · ТТН " + esc(p.ttn) : ""}</div>${p.status === "sent" ? `<button class="btn s" data-a="got" data-x="${p.id}">Покупець отримав</button><p class="small">Поки вручну. Пізніше статус прийде від Нової пошти сам.</p>` : ""}</div>`).join("") || '<p class="empty">Посилок поки немає.</p>'}`;
  else if (t === "goods") b = `<h2>Товари</h2>${(d.products || []).map(p => `<form class="card row sb" data-f="stock" data-x="${p.id}"><span><b>${esc(p.name)}</b><span class="small" style="display:block">${uah(p.price)} з доставкою${p.active ? "" : " · чекає погодження"}</span></span><span class="row"><label class="sr" for="st-${p.id}">Залишок</label><input id="st-${p.id}" name="stock" type="number" min="0" value="${p.stock}" style="width:90px"><button class="btn s">Зберегти</button></span></form>`).join("") || '<p class="empty">Товарів поки немає.</p>'}
    <form class="card stack" data-f="newprod"><h3>Додати товар</h3><div><label for="np-n">Назва</label><input id="np-n" name="name" required minlength="2"></div><div><label for="np-c">Категорія</label><input id="np-c" name="cat" placeholder="Наприклад, Текстиль"></div><div><label for="np-d">Опис</label><textarea id="np-d" name="desc" rows="3"></textarea></div><div class="row"><div style="flex:1"><label for="np-p">Ваша ціна з доставкою, грн</label><input id="np-p" name="price" type="number" min="1" required></div><div style="flex:1"><label for="np-s">Залишок</label><input id="np-s" name="stock" type="number" min="0" value="0"></div></div><p class="small">Товар з'явиться в магазинах після погодження YuVi.</p><button class="btn p">Надіслати на погодження</button></form>`;
  else { const got = ps.filter(p => p.status === "got"), rest = ps.filter(p => p.status !== "got" && p.status !== "returned"); b = `<h2>Гроші й аналітика</h2><div class="kpis">${kpi("Отримано", uah(sum(got, p => p.sum)))}${kpi("Прийде після вручення", uah(sum(rest, p => p.sum)))}${kpi("Замовлень", ps.length)}${kpi("Товарів", (d.products || []).length)}</div><p class="small c">Гроші за товар приходять вам напряму від банку. Поки замовлення тестові, суми лише показують, як це працюватиме.</p>`; }
  return siteHead(site, d.supplier?.name || "Постачальник", SITE_INFO.sup.name) + tabs(site, NAV, t) + `<main><div class="narrow stack">${b}</div></main>` + chatBar("me");
}

async function infCab(t) {
  const d = await rpc("shop_inf_dash"); S.data.inf = d; const sh = d.shop, site = "inf";
  if (sh.status === "invited") return siteHead(site, sh.name, SITE_INFO.inf.name) + `<main><div class="narrow"><div class="card stack c" style="margin-top:24px"><span class="pill acc" style="justify-self:center">Запрошення</span><h2>Ваш магазин готовий</h2><p class="muted">Строк співпраці ${esc(sh.term)}, ${sh.videos} відео на тиждень. Винагороду за кожен товар видно до того, як ви його додасте.</p><button class="btn p w cw" data-a="accept">Прийняти запрошення</button></div></div></main>` + chatBar("me");
  const prop = d.offers.filter(o => o.status === "proposed"), live = d.offers.filter(o => o.status === "live");
  const ready = d.orders.filter(o => o.ready), pend = d.orders.filter(o => !o.ready);
  const NAV = [["home", "Головна", "home"], ["catalog", "Каталог", "search"], ["goods", "Мої товари", "grid", prop.length || ""], ["videos", "Відео", "box"], ["orders", "Гроші", "money"]];
  const toPay = ready.filter(o => !o.paid);
  let b = "";
  if (t === "home") { const st = await rpc("shop_inf_stats", { p_days: S.ui.days }); const ser = { days: st.map(z => z.day), visits: st.map(z => z.visits), orders: st.map(z => z.orders), sales: st.map(z => z.sales), reward: st.map(z => z.reward) };
    b = `<h2>Огляд</h2>${statsBlock("inf", ser, [["visits", "Відвідування"], ["orders", "Замовлення"], ["sales", "Продажі", uah], ["reward", "Ваш заробіток", uah]])}<div class="kpis">${kpi("Чекає", uah(sum(pend, o => o.reward)), "вручення й 14 днів")}${kpi("До виплати", uah(sum(toPay, o => o.reward)), "виплата щопонеділка")}${kpi("Товарів у магазині", live.length)}${kpi("Відвідини", d.visits, "за 28 днів")}</div>
    <div class="card row sb"><span>Ваш магазин<span class="small" style="display:block">${sh.domain ? esc(sh.domain) : "власна адреса з'явиться, коли YuVi її підключить"}</span></span><a class="btn s" href="#/s/${esc(sh.slug)}">Відкрити</a></div>${prop.length ? `<p class="note">На погодження чекає ${prop.length} ${plural(prop.length, "товар", "товари", "товарів")}. <a href="${siteHref(site, "goods")}">Подивитись</a></p>` : ""}`;
  }
  else if (t === "catalog") {
    const cat = await rpc("shop_inf_catalog");
    const st = { requested: "чекає погодження YuVi", proposed: "у «Мої товари»", live: "уже в магазині" };
    b = `<h2>Каталог товарів</h2><p class="small">Виберіть, що хочете продавати. Ціну на сайті й вашу винагороду видно одразу. YuVi погоджує додані товари.</p><div class="grid">${cat.map(p => `<article class="pc"><div class="im">${photo(p)}</div><div class="bd"><span class="nm">${esc(p.name)}</span><span class="pr">${uah(p.price)}</span><span class="small" style="color:var(--ok)">вам +${uah(p.reward)}</span><div class="add">${p.state && st[p.state] ? `<span class="pill">${st[p.state]}</span>` : `<button class="btn p" data-a="pick" data-x="${p.id}">Додати</button>`}</div></div></article>`).join("") || '<p class="empty" style="grid-column:1/-1">Каталог поки порожній.</p>'}</div>`;
  } else if (t === "goods") b = `${prop.length ? `<h2>Чекають вашого погодження</h2>${prop.map(o => `<div class="card stack"><div class="row sb"><b>${esc(o.name)}</b><span>${uah(o.price)}</span></div><div class="small">Ваша винагорода за кожен продаж: <b style="color:var(--ok)">${uah(o.reward)}</b></div><div class="row"><button class="btn p" data-a="offer" data-x="${o.id}" data-n="1">Погодити</button><button class="btn" data-a="offer" data-x="${o.id}" data-n="0">Відхилити</button></div></div>`).join("")}` : ""}
    <h2>У магазині</h2>${live.map(o => `<div class="card row sb"><span>${esc(o.name)}<span class="small" style="display:block">ціна ${uah(o.price)}</span></span><b style="color:var(--ok)">+${uah(o.reward)}</b></div>`).join("") || `<p class="empty">Товарів поки немає. <a href="${siteHref(site, "catalog")}">Вибрати в каталозі</a></p>`}`;
  else if (t === "videos") {
    const vs = await rpc("shop_inf_videos"), stv = { review: "на погодженні", ok: "погоджено", fix: "треба поправити" };
    b = `<h2>Рекламні відео</h2><form class="card stack" data-f="video"><div><label for="vd-u">Посилання на відео</label><input id="vd-u" name="url" type="url" required placeholder="https://"></div><div><label for="vd-n">Коментар</label><input id="vd-n" name="note" placeholder="Який товар, де опублікуєте"></div><p class="small">Надсилайте відео до публікації: YuVi погодить або напише, що поправити. Потрібно ${sh.videos} на тиждень.</p><button class="btn p">Надіслати на погодження</button></form>
    ${vs.map(v => `<div class="card stack"><div class="row sb"><a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">${esc(v.note || "Відео")}</a><span class="pill ${v.status === "ok" ? "ok" : ""}">${stv[v.status]}</span></div>${v.comment ? `<p class="small">YuVi: ${esc(v.comment)}</p>` : ""}<span class="small">${fmtD(v.at)}</span></div>`).join("")}`;
  } else { const pays = await rpc("shop_inf_payouts");
    b = `<h2>Гроші</h2><div class="kpis">${kpi("До виплати", uah(sum(toPay, o => o.reward)), "у найближчий понеділок")}${kpi("Чекає", uah(sum(pend, o => o.reward)), "доки посилку вручать і мине 14 днів")}${kpi("Виплачено", uah(sum(pays, p => p.amount)))}</div>
    <div class="card stack"><h3>За що нараховано</h3>${d.orders.map(o => `<div class="row sb"><span>${esc(o.code)}<span class="small" style="display:block">${esc(o.items)}</span></span><span><b>${uah(o.reward)}</b> <span class="pill ${o.paid ? "" : o.ready ? "ok" : "acc"}">${o.paid ? "виплачено" : o.ready ? "до виплати" : "чекає"}</span></span></div>`).join("") || `<p class="muted c" style="margin:0">Продажів поки немає, тому нараховано 0 грн. Після першого продажу тут з'явиться рядок із сумою.</p>`}</div>${pays.length ? `<div class="card stack"><h3>Виплати</h3>${pays.map(p => `<div class="row sb"><span>${fmtD(p.at)}<span class="small" style="display:block">${p.orders} ${plural(p.orders, "замовлення", "замовлення", "замовлень")}</span></span><b>${uah(p.amount)}</b></div>`).join("")}</div>` : ""}<p class="small c">Виплата йде як оплата реклами.</p>`; }
  return siteHead(site, sh.name, SITE_INFO.inf.name) + tabs(site, NAV, t) + `<main><div class="narrow stack">${b}</div></main>` + chatBar("me");
}

// ================= ЧАТ УНИЗУ =================
const buyerKey = () => { let k = localStorage.getItem("yv-chat-key"); if (!k) { k = crypto.randomUUID(); localStorage.setItem("yv-chat-key", k); } return k; };
function chatBar(kind) {
  S.chat.kind = kind;
  return `<div class="chatbar" id="chatbar"><div class="chatpanel" id="chatpanel" ${S.chat.open ? "" : "hidden"}><div class="chatmsgs" id="chatmsgs">${chatMsgs()}</div></div><form id="chatform" class="chatin wrap"><button type="button" class="btn s" data-a="chattoggle" aria-expanded="${S.chat.open}">${S.chat.open ? "Сховати" : "Повідомлення"}</button><label class="sr" for="chattext">Повідомлення для YuVi</label><input id="chattext" autocomplete="off" maxlength="2000" placeholder="${kind === "buyer" ? "Питання про товар чи замовлення" : "Напишіть YuVi"}"><button class="btn p s">Надіслати</button></form></div>`;
}
const chatMsgs = () => S.chat.msgs.length ? S.chat.msgs.map(m => `<div class="msg ${m.mine ? "me" : ""}"><span>${esc(m.body)}</span><i>${fmtD(m.at)}</i></div>`).join("") : `<p class="small c">${S.chat.kind === "buyer" ? "Напишіть питання, і вам відповість команда магазину." : "Тут ваша переписка з YuVi. Відповідь прийде сюди."}</p>`;
async function loadChat() {
  if (!S.chat.kind || !$("#chatbar")) return;
  try { S.chat.msgs = S.chat.kind === "buyer" ? await rpc("shop_buyer_chat", { p_key: buyerKey() }) : await rpc("shop_chat"); } catch { return; }
  const box = $("#chatmsgs"); if (box) { box.innerHTML = chatMsgs(); box.scrollTop = box.scrollHeight; }
}
async function sendChat() {
  const inp = $("#chattext"), body = inp.value.trim(); if (!body) return;
  if (S.chat.kind === "buyer") await rpc("shop_buyer_chat_send", { p_slug: S.shop.slug, p_key: buyerKey(), p_body: body });
  else await rpc("shop_chat_send", { p_body: body });
  inp.value = ""; S.chat.open = true; $("#chatpanel").hidden = false; await loadChat();
}

// ряди для графіка з таблиць (сайт керівництва бачить таблиці напряму)
function teamSeries(days, orders, lines, visits, keep = () => true) {
  const ds = lastDays(days), ix = Object.fromEntries(ds.map((k, i) => [k, i])), z = () => ds.map(() => 0);
  const ser = { days: ds, visits: z(), orders: z(), sales: z(), reward: z(), you: z() };
  for (const v of visits) { const k = typeof v.day === "string" ? v.day.slice(0, 10) : dayKey(v.day); if (keep(v.shop_id) && ix[k] != null) ser.visits[ix[k]] += v.n; }
  for (const o of orders) { if (o.status === "cancelled" || !keep(o.shop_id, o)) continue; const i = ix[dayKey(o.created_at)]; if (i == null) continue;
    ser.orders[i]++; for (const l of lines) if (l.order_id === o.id) { const t = l.price * l.qty; ser.sales[i] += t; ser.reward[i] += l.reward * l.qty; ser.you[i] += t - l.supplier_price * l.qty - l.reward * l.qty - t * (FEE + TAX); } }
  ser.you = ser.you.map(Math.round); return ser;
}
async function teamCab(t, id) {
  const site = "team", isOwner = S.me.role === "owner";
  const NAV = [["inbox", "Вхідні", "inbox"], ["buy", "Закупівля", "truck"], ["stats", "Аналітика", "chart"], ["pay", "Виплати", "money"], ["infl", "Інфлюенсери", "users"], ["sups", "Постачальники", "truck"], ["orders", "Замовлення", "receipt"], ["offers", "Пропозиції", "money"], ["shops", "Магазини", "home"], ["goods", "Товари", "grid"], ["access", "Доступ", "users"], ["log", "Журнал", "clock"]];
  const [queue, shops, sups, prods] = await Promise.all([tbl("shop_queue", q => q.eq("status", "wait").order("created_at")), tbl("shop_shops", q => q.order("created_at")), tbl("shop_suppliers", q => q.order("name")), tbl("shop_products", q => q.order("name"))]);
  S.data.own = { shops, sups, prods };
  const settings = (await tbl("shop_settings"))[0] || {}; S.data.minMarkup = settings.min_markup != null ? +settings.min_markup : MARKUP;
  const [apps, msgs, members] = await Promise.all([tbl("shop_applications", q => q.eq("status", "wait").order("created_at")), tbl("shop_messages", q => q.order("created_at")), tbl("shop_members")]);
  const reqOffers = await tbl("shop_offers", q => q.eq("status", "requested"));
  const openParcels = await tbl("shop_parcels", q => q.in("status", ["new", "ordered", "sent"]));
  NAV[1][3] = openParcels.filter(p => p.status === "new").length || "";
  const threads = {}; for (const m of msgs) { const th = threads[m.thread] ||= { thread: m.thread, role: m.thread_role, last: m, unread: 0, n: 0 }; th.last = m; th.n++; if (!m.from_team && !m.read_by_team) th.unread++; }
  const unread = sum(Object.values(threads), x => x.unread);
  NAV[0][3] = (queue.length + apps.length + reqOffers.length + unread + (NAV[1][3] || 0)) || "";
  const roleName = { supplier: "постачальник", influencer: "інфлюенсер", buyer: "покупець", applicant: "заявка", owner: "власник", manager: "менеджер" };
  const who = th => th.startsWith("buyer:") ? "Покупець " + th.slice(6, 12) : th;
  const thread = (th) => `<div class="stack">${msgs.filter(m => m.thread === th).map(m => `<div class="msg ${m.from_team ? "me" : ""}"><span>${esc(m.body)}</span><i>${m.from_team ? esc(m.author) + " · " : ""}${fmtD(m.created_at)}</i></div>`).join("") || '<p class="small c">Повідомлень ще немає.</p>'}</div><form class="stack" data-f="reply" data-x="${esc(th)}"><label class="sr" for="rp-${esc(th)}">Відповідь</label><textarea id="rp-${esc(th)}" name="body" rows="2" required placeholder="Ваша відповідь"></textarea><button class="btn p">Відповісти</button></form>`;
  const P = id => prods.find(p => p.id === id) || {}, SU = id => sups.find(s => s.id === id) || {}, SH = id => shops.find(s => s.id === id) || {};
  const opts = (list, lab) => list.map(x => `<option value="${x.id}">${esc(lab(x))}</option>`).join("");
  let b = "";
  if (t === "inbox") b = `<h2>Вхідні</h2>${NAV[1][3] ? `<a class="card row sb" href="${siteHref(site, "buy")}"><span><b>Треба замовити в постачальників: ${NAV[1][3]}</b><span class="small" style="display:block">Нові замовлення покупців</span></span><span class="btn s">Відкрити</span></a>` : ""}
    ${apps.length ? `<h3>Заявки на реєстрацію</h3>${apps.map(a => `<div class="card stack"><div class="row sb"><b>${esc(a.name)}</b><span class="pill">${roleName[a.role]}</span></div><div class="small">${esc(a.email)}${a.fop_name ? " · " + esc(a.fop_name) : ""}${a.phone ? " · " + esc(a.phone) : ""}${a.socials ? " · " + esc(a.socials) : ""}${a.wanted_slug ? " · магазин " + esc(a.wanted_slug) : ""}</div>${a.about ? `<p class="small">${esc(a.about)}</p>` : ""}<div class="row"><button class="btn p" data-a="appok" data-x="${a.id}">Погодити</button><button class="btn" data-a="appno" data-x="${a.id}">Відхилити</button></div></div>`).join("")}` : ""}
    ${reqOffers.length ? `<h3>Інфлюенсери вибрали товари</h3>${reqOffers.map(o => `<div class="card row sb"><span>${esc(P(o.product_id).name)}<span class="small" style="display:block">${esc(SH(o.shop_id).name)} · ${uah(o.price)} · винагорода ${uah(o.reward)}</span></span><span class="row"><button class="btn p s" data-a="reqok" data-x="${o.id}">Погодити</button><button class="btn s" data-a="reqno" data-x="${o.id}">Відхилити</button></span></div>`).join("")}` : ""}
    <h3>Повідомлення</h3>${Object.values(threads).sort((a, b) => (b.unread - a.unread) || (new Date(b.last.created_at) - new Date(a.last.created_at))).map(th => `<a class="card row sb" href="${siteHref(site, "chat", th.thread)}"><span><b>${esc(who(th.thread))}</b> <span class="pill">${roleName[th.role] || th.role}</span><span class="small" style="display:block">${esc(th.last.body.slice(0, 90))}</span></span>${th.unread ? `<span class="badge" style="position:static">${th.unread}</span>` : `<span class="small">${fmtD(th.last.created_at)}</span>`}</a>`).join("") || '<p class="empty">Повідомлень поки немає.</p>'}
    ${queue.length ? `<h3>Нові товари від постачальників</h3>` : ""}${queue.map(q => `<div class="card stack"><b>${esc(q.text)}</b><span class="small">${esc(q.created_by)} · ${fmtD(q.created_at)}</span><div class="row"><button class="btn p" data-a="qok" data-x="${q.id}">Погодити</button><button class="btn" data-a="qno" data-x="${q.id}">Відхилити</button></div></div>`).join("")}`;
  else if (t === "chat") { await S.sb.from("shop_messages").update({ read_by_team: true }).eq("thread", id); b = `<div><a class="btn s" href="${siteHref(site, "inbox")}">${ic("back")}Вхідні</a></div><h2>${esc(who(id))}</h2>${id.startsWith("buyer:") ? "" : `<p><a href="${siteHref(site, "p", id)}">Сторінка людини</a></p>`}<div class="card">${thread(id)}</div>`; }
  else if (t === "stats") {
    const [orders, lines, visits] = await Promise.all([tbl("shop_orders"), tbl("shop_order_lines"), tbl("shop_visits")]);
    const ser = teamSeries(S.ui.days, orders, lines, visits);
    const rows = shops.map(sh => { const x = teamSeries(S.ui.days, orders, lines, visits, sid => sid === sh.id); return { sh, v: sum(x.visits, Number), o: sum(x.orders, Number), s: sum(x.sales, Number), y: sum(x.you, Number) }; }).sort((a, b) => b.s - a.s || b.v - a.v);
    b = `<h2>Аналітика</h2>${statsBlock("team", ser, [["visits", "Відвідування"], ["orders", "Замовлення"], ["sales", "Продажі", uah], ["you", "Тобі, орієнтовно", uah]])}
    <div class="card stack"><h3>Магазини за ${S.ui.days} дн.</h3><div class="tbl"><div class="row sb small"><b style="flex:2">Магазин</b><b style="flex:1">Відвід.</b><b style="flex:1">Замовл.</b><b style="flex:1">Продажі</b></div>${rows.map(r => `<div class="row sb"><span style="flex:2">${esc(r.sh.name)}</span><span style="flex:1">${r.v}</span><span style="flex:1">${r.o}</span><span style="flex:1">${uah(r.s)}</span></div>`).join("") || '<p class="empty">Магазинів поки немає.</p>'}</div></div>
    <p class="small">«Тобі» рахується після закупки, винагороди, податку ${Math.round(TAX * 100)}% і банку, орієнтовно.</p>`;
  }
  else if (t === "pay") {
    const [orders, lines, parcels, pays, infm] = await Promise.all([tbl("shop_orders", q => q.neq("status", "cancelled")), tbl("shop_order_lines"), tbl("shop_parcels"), tbl("shop_payouts", q => q.order("paid_at", { ascending: false })), tbl("shop_members", q => q.eq("role", "influencer"))]);
    const ready = o => { const ps = parcels.filter(p => p.order_id === o.id); return ps.length && ps.every(p => p.status === "got" && new Date(p.got_at) <= new Date(Date.now() - 14 * 864e5)); };
    const rw = o => sum(lines.filter(l => l.order_id === o.id), l => l.reward * l.qty);
    const people = [...new Set(orders.filter(o => o.influencer_email).map(o => o.shop_id + "|" + o.influencer_email))].map(k => { const [shop, email] = k.split("|"), os = orders.filter(o => o.shop_id === shop && o.influencer_email === email && !o.payout_id);
      return { shop, email, due: sum(os.filter(ready), rw), wait: sum(os.filter(o => !ready(o)), rw), n: os.filter(ready).length }; }).filter(x => x.due || x.wait);
    b = `<h2>Виплати інфлюенсерам</h2><p class="small">Винагорода стає до виплати, коли посилку вручено і минуло 14 днів. Виплата щопонеділка, як оплата реклами.</p>
    <div class="kpis">${kpi("До виплати", uah(sum(people, x => x.due)))}${kpi("Чекає 14 днів", uah(sum(people, x => x.wait)))}${kpi("Виплачено", uah(sum(pays, p => p.amount)))}</div>
    ${people.map(x => `<div class="card stack"><div class="row sb"><span><b>${esc(SH(x.shop).name || x.email)}</b><span class="small" style="display:block">${esc(x.email)}${infm.some(m => m.email === x.email) ? "" : " · уже не працює з магазином"}</span></span><span><b>${uah(x.due)}</b><span class="small" style="display:block">ще чекає ${uah(x.wait)}</span></span></div>${x.due && isOwner ? `<form class="row" data-f="payout" data-x="${esc(x.shop)}|${esc(x.email)}"><label class="sr" for="po-${esc(x.shop)}">Примітка до виплати</label><input id="po-${esc(x.shop)}" name="note" placeholder="примітка, наприклад номер платежу" style="flex:1"><button class="btn p s">Виплачено ${uah(x.due)}</button></form>` : ""}</div>`).join("") || '<p class="empty">Поки нема що виплачувати.</p>'}
    ${pays.length ? `<h3>Історія</h3>${pays.map(p => `<div class="card row sb"><span>${esc(SH(p.shop_id).name)}<span class="small" style="display:block">${esc(p.influencer_email)} · ${fmtD(p.paid_at)}${p.note ? " · " + esc(p.note) : ""}</span></span><b>${uah(p.amount)}</b></div>`).join("")}` : ""}`;
  }
  else if (t === "buy") {
    const [orders, lines] = await Promise.all([tbl("shop_orders", q => q.order("created_at")), tbl("shop_order_lines")]);
    const O = id => orders.find(o => o.id === id) || {};
    const card = pc => { const o = O(pc.order_id), su = SU(pc.supplier_id), ls = lines.filter(l => l.order_id === pc.order_id && l.supplier_id === pc.supplier_id);
      return `<div class="card stack"><div class="row sb"><b>${esc(o.code)} · ${esc(su.name)}</b><span class="pill">${pc.status === "new" ? "треба замовити" : "замовлено"}</span></div>
      <div class="small">${ls.map(l => `${esc(l.name)} × ${l.qty}, закупка ${uah(l.supplier_price * l.qty)}`).join("<br>")}</div>
      <div class="small"><b>Кому:</b> ${esc(o.buyer_name)}, ${esc(o.buyer_phone)}, ${esc(o.buyer_city)}</div>
      <div class="small"><b>Де замовити:</b> ${[su.phone, su.contact].filter(Boolean).map(esc).join(" · ") || "контакт не вказано"}${su.order_url ? ` · <a href="${esc(su.order_url)}" target="_blank" rel="noopener noreferrer">сайт постачальника</a>` : ""}</div>
      ${pc.status === "new" ? `<form class="row" data-f="ordered" data-x="${pc.id}"><label class="sr" for="so-${pc.id}">Номер замовлення в постачальника</label><input id="so-${pc.id}" name="ref" placeholder="номер замовлення в постачальника, якщо є" style="flex:1"><button class="btn p s">Замовлено</button></form>`
        : `<div class="small">Замовлено${pc.supplier_order ? ": " + esc(pc.supplier_order) : ""}${pc.ordered_by ? " · " + esc(pc.ordered_by) : ""}</div><form class="row" data-f="sentttn" data-x="${pc.id}"><label class="sr" for="st-${pc.id}">ТТН Нової пошти</label><input id="st-${pc.id}" name="ttn" inputmode="numeric" placeholder="ТТН, 14 цифр" style="flex:1"><button class="btn p s">Відправлено</button></form>`}</div>`; };
    const nw = openParcels.filter(p => p.status === "new"), od = openParcels.filter(p => p.status === "ordered"), sn = openParcels.filter(p => p.status === "sent");
    b = `<h2>Закупівля</h2><p class="small">Тут кожна посилка, яку треба замовити в постачальника й відправити покупцю.</p>
    <h3>Треба замовити (${nw.length})</h3>${nw.map(card).join("") || '<p class="empty">Нових замовлень немає.</p>'}
    <h3>Чекають ТТН (${od.length})</h3>${od.map(card).join("") || '<p class="empty">Усе відправлено.</p>'}
    <h3>В дорозі (${sn.length})</h3>${sn.map(pc => { const o = O(pc.order_id); return `<div class="card row sb"><span><b>${esc(o.code)} · ${esc(SU(pc.supplier_id).name)}</b><span class="small" style="display:block">ТТН ${esc(pc.ttn)} · ${esc(o.buyer_name)}</span></span><span class="row"><button class="btn s" data-a="pret" data-x="${pc.id}">Повернення</button><button class="btn p s" data-a="pgot" data-x="${pc.id}">Отримано</button></span></div>`; }).join("") || '<p class="empty">Посилок у дорозі немає.</p>'}`;
  }
  else if (t === "infl") { const infm = members.filter(m => m.role === "influencer"); b = `<h2>Інфлюенсери</h2>${infm.map(m => { const sh = SH(m.ref_id), th = threads[m.email]; return `<a class="card row sb" href="${siteHref(site, "p", m.email)}"><span><b>${esc(sh.name || m.email)}</b><span class="small" style="display:block">${esc(m.email)} · ${sh.custom_domain ? esc(sh.custom_domain) : "без домену"} · ${{ invited: "запрошено", active: "працює", paused: "на паузі" }[sh.status] || ""}</span></span>${th && th.unread ? `<span class="badge" style="position:static">${th.unread}</span>` : `<span class="btn s">Відкрити</span>`}</a>`; }).join("") || '<p class="empty">Інфлюенсерів поки немає. Вони з\'являться після погодження заявок.</p>'}`; }
  else if (t === "p") {
    const m = members.find(x => x.email === id); if (!m) { b = '<p class="empty">Людину не знайдено.</p>'; }
    else if (m.role === "influencer") {
      const sh = SH(m.ref_id), [orders, lines, offs, vids] = await Promise.all([tbl("shop_orders", q => q.eq("shop_id", m.ref_id)), tbl("shop_order_lines"), tbl("shop_offers", q => q.eq("shop_id", m.ref_id)), tbl("shop_videos", q => q.eq("shop_id", m.ref_id).order("created_at", { ascending: false }))]);
      const mine = orders.filter(o => o.influencer_email === m.email), ls = lines.filter(l => mine.some(o => o.id === l.order_id));
      const visits = await tbl("shop_visits", q => q.eq("shop_id", m.ref_id)), pser = teamSeries(S.ui.days, orders, lines, visits, (sid, o) => sid === m.ref_id && (!o || o.influencer_email === m.email));
      b = `<div><a class="btn s" href="${siteHref(site, "infl")}">${ic("back")}Інфлюенсери</a></div><h2>${esc(sh.name)}</h2><p class="small">${esc(m.email)} · магазин ${esc(sh.slug)}${sh.custom_domain ? " · " + esc(sh.custom_domain) : ""}</p>
      ${statsBlock("person", pser, [["visits", "Відвідування"], ["orders", "Замовлення"], ["sales", "Продажі", uah], ["reward", "Винагорода", uah]])}
      <div class="kpis">${kpi("Продажі", uah(sum(ls, l => l.price * l.qty)))}${kpi("Замовлень", mine.length)}${kpi("Винагорода", uah(sum(ls, l => l.reward * l.qty)))}${kpi("Відео", vids.length, vids.filter(v => v.status === "review").length + " на погодженні")}</div>
      <h3>Товари в магазині</h3>${offs.filter(o => o.status !== "removed").map(o => `<div class="card row sb"><span>${esc(P(o.product_id).name)}</span><span class="small">${uah(o.price)} · ${{ requested: "вибрав, чекає тебе", proposed: "чекає інфлюенсера", live: "у магазині", declined: "відхилено" }[o.status]}</span></div>`).join("") || '<p class="small">Товарів ще немає.</p>'}
      <h3>Відео</h3>${vids.map(v => `<div class="card stack"><div class="row sb"><a href="${esc(v.url)}" target="_blank" rel="noopener noreferrer">${esc(v.note || "Відео")}</a><span class="pill ${v.status === "ok" ? "ok" : ""}">${{ review: "на погодженні", ok: "погоджено", fix: "на доопрацюванні" }[v.status]}</span></div>${v.status === "review" ? `<form class="row" data-f="vid" data-x="${v.id}"><label class="sr" for="vc-${v.id}">Коментар</label><input id="vc-${v.id}" name="comment" placeholder="Коментар, якщо треба поправити"><button class="btn p s" name="ok" value="1">Погодити</button><button class="btn s" name="ok" value="0">Поправити</button></form>` : v.comment ? `<p class="small">${esc(v.comment)}</p>` : ""}</div>`).join("") || '<p class="small">Відео ще немає.</p>'}
      <h3>Чат</h3><div class="card">${thread(m.email)}</div>`;
    } else if (m.role === "supplier") {
      const su = SU(m.ref_id), [parcels, lines] = await Promise.all([tbl("shop_parcels", q => q.eq("supplier_id", m.ref_id)), tbl("shop_order_lines", q => q.eq("supplier_id", m.ref_id))]);
      const myProds = prods.filter(p => p.supplier_id === m.ref_id);
      b = `<div><a class="btn s" href="${siteHref(site, "sups")}">${ic("back")}Постачальники</a></div><h2>${esc(su.name)}</h2><p class="small">${esc(m.email)} · ${esc(su.fop_name)}${su.phone ? " · " + esc(su.phone) : ""}</p>
      <div class="kpis">${kpi("Продано на", uah(sum(lines, l => l.supplier_price * l.qty)), "за цінами постачальника")}${kpi("Посилок", parcels.length)}${kpi("Чекають відправки", parcels.filter(p => p.status === "new").length)}${kpi("Товарів", myProds.length)}</div>
      <h3>Товари</h3>${myProds.map(p => `<div class="card row sb"><span>${esc(p.name)}</span><span class="small">${uah(p.supplier_price)} · ${p.stock} шт.${p.active ? "" : " · прихований"}</span></div>`).join("") || '<p class="small">Товарів ще немає.</p>'}
      <h3>Чат</h3><div class="card">${thread(m.email)}</div>`;
    } else b = `<h2>${esc(m.email)}</h2><p class="small">${roleName[m.role]}</p>`;
  }
  else if (t === "orders") {
    const [orders, lines, parcels] = await Promise.all([tbl("shop_orders", q => q.order("created_at", { ascending: false }).limit(100)), tbl("shop_order_lines"), tbl("shop_parcels")]);
    const m = o => { const ls = lines.filter(l => l.order_id === o.id); const tot = sum(ls, l => l.price * l.qty), sp = sum(ls, l => l.supplier_price * l.qty), rw = sum(ls, l => l.reward * l.qty), fee = tot * FEE; return { ls, tot, sp, rw, fee, you: tot - sp - rw - fee }; };
    const all = orders.map(m);
    b = `<h2>Замовлення</h2><div class="kpis">${kpi("Продажі", uah(sum(all, x => x.tot)))}${kpi("Тобі після виплат", uah(sum(all, x => x.you)))}${kpi("Постачальникам", uah(sum(all, x => x.sp)))}${kpi("Інфлюенсерам", uah(sum(all, x => x.rw)))}</div>
    ${orders.map((o, k) => { const x = all[k]; return `<details class="card"><summary class="row sb" style="justify-content:space-between"><b>${esc(o.code)}</b><span>${esc(SH(o.shop_id).slug)} · ${uah(x.tot)}${o.status === "test_paid" ? ' <span class="pill">тест</span>' : ""}</span></summary><div class="stack small" style="margin-top:8px"><div>${x.ls.map(l => esc(l.name) + " × " + l.qty).join(", ")}</div><div>${esc(o.buyer_name)}, ${esc(o.buyer_phone)}, ${esc(o.buyer_city)}</div><div class="money"><div><span>Постачальникам</span><b>${uah(x.sp)}</b></div><div><span>Інфлюенсеру</span><b>${uah(x.rw)}</b></div><div><span>Банк, орієнтовно</span><b>${uah(x.fee)}</b></div><div><span>Тобі</span><b style="color:var(--ok)">${uah(x.you)}</b></div></div><div>${parcels.filter(p => p.order_id === o.id).map(p => esc(SU(p.supplier_id).name) + ": " + p.status + (p.ttn ? " (" + esc(p.ttn) + ")" : "")).join(" · ")}</div></div></details>`; }).join("") || '<p class="empty">Замовлень поки немає.</p>'}`;
  } else if (t === "offers") {
    const offers = await tbl("shop_offers", q => q.neq("status", "removed").order("created_at", { ascending: false }));
    b = `<h2>Пропозиції товарів</h2><form class="card stack" data-f="offer"><div class="row"><div style="flex:1"><label for="of-s">Магазин</label><select id="of-s" name="shop" required>${opts(shops, s => s.name + " (" + s.slug + ")")}</select></div><div style="flex:1"><label for="of-p">Товар</label><select id="of-p" name="prod" required>${opts(prods.filter(p => p.active), p => p.name + ", постачальнику " + p.supplier_price + " грн")}</select></div></div><div class="row"><div style="flex:1"><label for="of-pr">Ціна на сайті, грн</label><input id="of-pr" name="price" type="number" min="${MIN}" required></div><div style="flex:1"><label for="of-rw">Винагорода інфлюенсеру, грн</label><input id="of-rw" name="reward" type="number" min="0" required></div></div><div id="of-split" class="money small"></div><p class="small">Ціна на сайті від ${MIN} грн. Інфлюенсер побачить лише ціну й свою винагороду і погодить сам.</p><button class="btn p">Запропонувати</button></form>
    ${offers.map(o => `<div class="card row sb"><span>${esc(P(o.product_id).name)}<span class="small" style="display:block">${esc(SH(o.shop_id).name)} · ${uah(o.price)} · винагорода ${uah(o.reward)}</span></span><span class="row"><span class="pill ${o.status === "live" ? "ok" : ""}">${{ requested: "інфлюенсер вибрав", proposed: "чекає інфлюенсера", live: "у магазині", declined: "відхилено" }[o.status]}</span>${o.status !== "declined" ? `<button class="btn s" data-a="offoff" data-x="${o.id}">Зняти</button>` : ""}</span></div>`).join("")}`;
  } else if (t === "shops") { const infm = await tbl("shop_members", q => q.eq("role", "influencer")); const set = settings; b = `<h2>Магазини</h2>
    <form class="card stack" data-f="seller"><h3>Продавець для покупців</h3><p class="small">Покупці бачать це під кожним товаром. Поки замовлення йдуть через твій ФОП, впиши його так, як у реєстрі.</p><div><label for="sl-n">Назва продавця</label><input id="sl-n" name="name" value="${esc(set.seller_name)}" placeholder="ФОП Прізвище Ім'я По батькові" ${isOwner ? "" : "disabled"}></div><div><label for="sl-d">Реквізити для сторінки «Про продавця»</label><textarea id="sl-d" name="details" rows="2" ${isOwner ? "" : "disabled"}>${esc(set.seller_details)}</textarea></div><div><label for="sl-m">Мінімальна націнка, %</label><input id="sl-m" name="markup" type="number" min="0" max="300" value="${Math.round((S.data.minMarkup ?? MARKUP) * 100)}" style="max-width:120px" ${isOwner ? "" : "disabled"}><p class="small">Система не дасть поставити товар з меншою націнкою.</p></div>${isOwner ? '<button class="btn p">Зберегти</button>' : ""}</form>${shops.map(s => `<div class="card stack"><div class="row sb"><span><b>${esc(s.name)}</b><span class="small" style="display:block">${s.custom_domain ? esc(s.custom_domain) : esc(s.slug) + " · свого домену ще немає"} · ${esc(infm.filter(m => m.ref_id === s.id).map(m => m.email).join(", ") || "без інфлюенсера")}</span></span><span class="row"><a class="btn s" href="#/s/${esc(s.slug)}">Відкрити</a><label class="sr" for="ss-${s.id}">Стан</label><select id="ss-${s.id}" data-ch="shopstatus" data-x="${s.id}" style="width:auto">${[["invited", "запрошено"], ["active", "працює"], ["paused", "на паузі"]].map(([k, l]) => `<option value="${k}" ${s.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></span></div>
    <details><summary>Замінити інфлюенсера</summary><form class="stack" data-f="replinf" data-x="${s.id}" style="margin-top:8px"><p class="small">Магазин і домен лишаються. Попередній інфлюенсер втратить доступ, а товари знову чекатимуть погодження нового.</p><div class="row"><div style="flex:1"><label for="ri-n-${s.id}">Ім'я нового інфлюенсера</label><input id="ri-n-${s.id}" name="name" required minlength="2"></div><div style="flex:1"><label for="ri-e-${s.id}">Пошта для входу</label><input id="ri-e-${s.id}" name="email" type="email" required></div></div><button class="btn">Замінити</button></form></details></div>`).join("") || '<p class="empty">Магазинів поки немає.</p>'}
    <form class="card stack" data-f="newshop"><h3>Новий магазин</h3><div class="row"><div style="flex:1"><label for="ns-n">Ім'я інфлюенсера</label><input id="ns-n" name="name" required></div><div style="flex:1"><label for="ns-s">Адреса магазину</label><input id="ns-s" name="slug" required pattern="[a-z0-9][a-z0-9\\-]{1,30}[a-z0-9]" placeholder="marta"></div></div><div><label for="ns-e">Пошта інфлюенсера для входу</label><input id="ns-e" name="email" type="email" required></div><div class="row"><div style="flex:1"><label for="ns-t">Строк</label><select id="ns-t" name="term"><option>1 місяць</option><option>3 місяці</option><option>6 місяців</option></select></div><div style="flex:1"><label for="ns-v">Відео на тиждень</label><input id="ns-v" name="videos" type="number" min="2" value="2"></div></div><div><label for="ns-d">Домен .com магазину (можна додати пізніше, коли купиш)</label><input id="ns-d" name="domain" placeholder="olenasad.com"></div><button class="btn p">Створити й запросити</button><p class="small">Лист сам не надсилається: передай інфлюенсеру посилання на вхід.</p></form>`; }
  else if (t === "goods") b = `<h2>Товари</h2>${prods.map(p => `<div class="card row sb"><span><b>${esc(p.name)}</b><span class="small" style="display:block">${esc(SU(p.supplier_id).name)} · ${uah(p.supplier_price)} з доставкою · ${p.stock} шт.</span></span><button class="btn s" data-a="pact" data-x="${p.id}" data-n="${p.active ? 0 : 1}">${p.active ? "Сховати" : "Показувати"}</button></div><form class="card row" data-f="catalog" data-x="${p.id}" style="margin-top:-8px"><span class="small" style="flex:1">У каталозі для інфлюенсерів</span><label class="sr" for="cp-${p.id}">Ціна на сайті</label><input id="cp-${p.id}" name="price" type="number" min="${minPrice(p.supplier_price, S.data.minMarkup ?? MARKUP)}" value="${p.catalog_price ?? ""}" placeholder="від ${minPrice(p.supplier_price, S.data.minMarkup ?? MARKUP)}" style="width:100px"><label class="sr" for="cr-${p.id}">Винагорода</label><input id="cr-${p.id}" name="reward" type="number" min="0" value="${p.catalog_reward ?? ""}" placeholder="винагорода" style="width:110px"><button class="btn s">Зберегти</button></form>`).join("") || '<p class="empty">Товарів поки немає.</p>'}
    <form class="card stack" data-f="newprodown"><h3>Додати товар</h3><div><label for="pp-s">Постачальник</label><select id="pp-s" name="sup" required>${opts(sups, s => s.name)}</select></div><div><label for="pp-n">Назва</label><input id="pp-n" name="name" required></div><div class="row"><div style="flex:1"><label for="pp-c">Категорія</label><input id="pp-c" name="cat"></div><div style="flex:1"><label for="pp-f">Посилання на фото</label><input id="pp-f" name="photo" type="url" placeholder="https://"></div></div><div><label for="pp-d">Опис</label><textarea id="pp-d" name="desc" rows="2"></textarea></div><div class="row"><div style="flex:1"><label for="pp-p">Ціна постачальника з доставкою</label><input id="pp-p" name="price" type="number" min="1" required></div><div style="flex:1"><label for="pp-k">Залишок</label><input id="pp-k" name="stock" type="number" min="0" value="0"></div></div><button class="btn p">Додати</button></form>`;
  else if (t === "sups") b = `<h2>Постачальники</h2>${sups.map(s => { const m = members.find(x => x.role === "supplier" && x.ref_id === s.id), th = m && threads[m.email]; return `<a class="card row sb" href="${m ? siteHref(site, "p", m.email) : "#"}"><span><b>${esc(s.name)}</b><span class="small" style="display:block">${[s.phone, s.contact].filter(Boolean).map(esc).join(" · ") || "контакт не вказано"}</span></span>${th && th.unread ? `<span class="badge" style="position:static">${th.unread}</span>` : `<span class="btn s">Відкрити</span>`}</a>`; }).join("") || '<p class="empty">Постачальників поки немає.</p>'}
    <form class="card stack" data-f="newsup"><h3>Новий постачальник</h3><div class="row"><div style="flex:1"><label for="nu-n">Назва</label><input id="nu-n" name="name" required></div><div style="flex:1"><label for="nu-p">Телефон</label><input id="nu-p" name="phone" type="tel"></div></div><div class="row"><div style="flex:1"><label for="nu-c">Контакт для замовлень</label><input id="nu-c" name="contact" placeholder="Telegram, Viber, менеджер"></div><div style="flex:1"><label for="nu-u">Сайт для замовлень</label><input id="nu-u" name="url" type="url" placeholder="https://"></div></div><button class="btn p">Додати</button></form>`;
  else if (t === "access") { const ms = await tbl("shop_members", q => q.order("invited_at")); b = `<h2>Доступ</h2>${ms.map(m => `<div class="card row sb"><span>${esc(m.email)}<span class="small" style="display:block">${{ owner: "власник", influencer: "інфлюенсер", supplier: "постачальник", manager: "менеджер" }[m.role]}</span></span>${m.email !== S.me.email ? `<button class="btn s" data-a="unmember" data-x="${esc(m.email)}">Забрати доступ</button>` : '<span class="small">це ти</span>'}</div>`).join("")}
    <form class="card stack" data-f="member"><h3>Дати доступ команді</h3><div class="row"><div style="flex:1"><label for="mb-e">Пошта</label><input id="mb-e" name="email" type="email" required></div><div style="flex:1"><label for="mb-r">Роль</label><select id="mb-r" name="role"><option value="manager">менеджер</option><option value="owner">власник</option></select></div></div><button class="btn p">Дати доступ</button></form>`; }
  else { const log = await tbl("shop_log", q => q.order("at", { ascending: false }).limit(100)); b = `<h2>Журнал дій</h2><div class="card stack small">${log.map(l => `<div class="row sb"><span>${esc(l.actor)}: ${esc(l.action)}</span><span>${fmtD(l.at)}</span></div>`).join("") || "Порожньо"}</div>`; }
  return siteHead(site, "YuVi", (isOwner ? "Власник · " : "Менеджер · ") + S.me.email) + tabs(site, NAV, t) + `<main><div class="wrap stack" style="max-width:900px">${b}</div></main>`;
}

// ================= РЕНДЕР І ДІЇ =================
let renderNo = 0;
export async function render() {
  const n = ++renderNo, r = route(); applyMode();
  let html; S.chat.kind = null;
  if (r.page === "shop") { await loadShop(r.slug); html = buyer(r); }
  else if (r.page === "order") html = await orderPage(r);
  else if (r.page === "site") html = await sitePage(r);
  else html = landing();
  if (n !== renderNo || !html) return;
  $("#app").innerHTML = html;
  document.documentElement.classList.toggle("haschat", !!$("#chatbar"));
  if (r.page === "site" && r.tab === "offers") updSplit();
  if ($("#chatbar")) loadChat();
}
function updSplit() {
  const f = document.querySelector('[data-f="offer"]'); if (!f) return; const box = $("#of-split"), p = S.data.own?.prods.find(x => x.id === f.elements.prod.value);
  const price = +f.elements.price.value, rw = +f.elements.reward.value; if (!p || !price) { box.innerHTML = ""; return; }
  const s = split(price, p.supplier_price, rw || 0);
  const warn = priceErr(price, p.supplier_price);
  box.innerHTML = `<div><span>Націнка</span><b style="color:${warn ? "var(--soft)" : "inherit"}">${s.markup}%</b></div><div><span>Постачальнику</span><b>${uah(s.supplier)}</b></div><div><span>Інфлюенсеру</span><b>${uah(s.reward)}</b></div><div><span>Податок, орієнтовно</span><b>${uah(s.tax)}</b></div><div><span>Банк, орієнтовно</span><b>${uah(s.fee)}</b></div><div><span>Тобі</span><b style="color:${s.you > 0 ? "var(--ok)" : "var(--soft)"}">${uah(s.you)}</b></div>`;
}
async function refreshMe() { S.me = null; const { data } = await S.sb.auth.getSession(); if (data.session) { try { S.me = await rpc("shop_me"); } catch { S.me = { email: data.session.user.email, role: null }; } } }

async function act(a, x, n) {
  const r = route(), slug = r.slug || S.shop?.slug;
  if (a === "mode") { S.mode = full() ? "mob" : "full"; localStorage.setItem("yv-mode", S.mode); return render(); }
  if (a === "cat") { S.cat = x; if (r.view !== "home") location.hash = shopHref(slug); return render(); }
  if (a === "add" || a === "buynow") { const c = cartOf(slug); c[x] = (c[x] || 0) + (a === "add" || !c[x] ? 1 : 0); saveCart(slug, c); if (a === "add") toast("Додано в кошик"); else location.hash = shopHref(slug, "/checkout"); return render(); }
  if (a === "cq") { const c = cartOf(slug); c[x] = Math.max(0, (c[x] || 0) + n); if (!c[x]) delete c[x]; saveCart(slug, c); return render(); }
  if (a === "relogin") { S.login = { step: 1, email: "" }; return render(); }
  if (a === "logout") { const r0 = route(); await S.sb.auth.signOut(); S.me = null; S.login = { step: 1, email: "" }; S.data = {}; S.chat = { open: false, msgs: [], kind: null }; location.hash = r0.page === "site" ? siteHref(r0.site, "") : "#/"; return render(); }
  if (a === "period") { S.ui.days = n; return render(); }
  if (a === "metric") { const [id, k] = x.split(":"); S.ui.metric[id] = k; return render(); }
  if (a === "chattoggle") { S.chat.open = !S.chat.open; $("#chatpanel").hidden = !S.chat.open; b_label(); if (S.chat.open) await loadChat(); return; }
  if (a === "accept") await rpc("shop_inf_accept");
  else if (a === "pgot" || a === "pret") { await upd("shop_parcels", a === "pgot" ? { status: "got", got_at: new Date().toISOString() } : { status: "returned" }, x); await logAct(a === "pgot" ? "посилку отримано" : "посилку повернено", { parcel: x }); toast(a === "pgot" ? "Позначено: отримано" : "Позначено: повернення"); }
  else if (a === "pick") { await rpc("shop_inf_pick", { p_product: x }); toast("Додано, чекає погодження YuVi"); }
  else if (a === "appok" || a === "appno") { await rpc("shop_own_decide", { p_app: x, p_ok: a === "appok" }); toast(a === "appok" ? "Заявку погоджено, доступ відкрито" : "Заявку відхилено"); }
  else if (a === "reqok" || a === "reqno") { await upd("shop_offers", { status: a === "reqok" ? "live" : "declined" }, x); await logAct(a === "reqok" ? "погоджено вибір інфлюенсера" : "відхилено вибір інфлюенсера", { offer: x }); toast(a === "reqok" ? "Товар у магазині" : "Відхилено"); }
  else if (a === "offer") { await rpc("shop_inf_offer", { p_offer: x, p_accept: n === 1 }); toast(n === 1 ? "Товар додано в магазин" : "Відхилено"); }
  else if (a === "got") await rpc("shop_sup_parcel", { p_parcel: x, p_status: "got" });
  else if (a === "qok" || a === "qno") {
    const q = (await tbl("shop_queue", z => z.eq("id", x)))[0];
    if (a === "qok" && q?.kind === "product" && q.payload?.product) await upd("shop_products", { active: true }, q.payload.product);
    await upd("shop_queue", { status: a === "qok" ? "ok" : "no", decided_at: new Date().toISOString() }, x);
    await logAct(a === "qok" ? "погоджено" : "відхилено", { queue: x }); toast(a === "qok" ? "Погоджено" : "Відхилено");
  } else if (a === "offoff") { await upd("shop_offers", { status: "removed" }, x); await logAct("товар знято", { offer: x }); }
  else if (a === "pact") await upd("shop_products", { active: n === 1 }, x);
  else if (a === "unmember") { if (!confirm("Забрати доступ у " + x + "?")) return; const { error } = await S.sb.from("shop_members").delete().eq("email", x); if (error) throw error; await logAct("доступ забрано", { email: x }); }
  return render();
}
function b_label() { const b = document.querySelector('[data-a="chattoggle"]'); if (b) { b.textContent = S.chat.open ? "Сховати" : "Повідомлення"; b.setAttribute("aria-expanded", S.chat.open); } }
async function upd(table, values, id, col = "id") { const { data, error } = await S.sb.from(table).update(values).eq(col, id).select(); if (error) throw error; if (!data || !data.length) throw new Error("Це може зробити лише власник"); return data; }
async function logAct(action, details) { await S.sb.from("shop_log").insert({ actor: S.me?.email || "власник", action, details }); }
async function ins(table, row) { const { data, error } = await S.sb.from(table).insert(row).select().single(); if (error) throw error; return data; }

async function submit(f) {
  const v = Object.fromEntries(new FormData(f)), r = route(), slug = r.slug || S.shop?.slug;
  if (f.id === "co") {
    const c = cartOf(slug), items = Object.entries(c).filter(([, q]) => q > 0).map(([offer, qty]) => ({ offer, qty }));
    const res = await rpc("shop_place_order", { p_slug: slug, p_items: items, p_name: $("#cn").value, p_phone: $("#cp").value, p_city: $("#cc").value });
    const list = myOrders(); list.push({ slug, code: res.code, token: res.token, total: res.total }); localStorage.setItem("yv-orders", JSON.stringify(list)); saveCart(slug, {});
    S.shop = null; S.data.order = null; location.hash = `#/o/${res.code}/${res.token}`; toast("Замовлення оформлено"); return;
  }
  if (f.id === "lg1") {
    const email = $("#em").value.trim().toLowerCase();
    const { error } = await S.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + location.hash, shouldCreateUser: true } }); if (error) throw error;
    S.login = { step: 2, email }; return render();
  }
  if (f.id === "lg2") {
    const { error } = await S.sb.auth.verifyOtp({ email: S.login.email, token: $("#cd").value.trim(), type: "email" }); if (error) throw error;
    S.login = { step: 1, email: "" }; await refreshMe(); return render();
  }
  if (f.id === "chatform") return sendChat();
  if (f.id === "apply") { const site = f.dataset.x; await rpc("shop_apply", { p_role: site === "sup" ? "supplier" : "influencer", p_name: v.name, p_fop: v.fop || null, p_phone: v.phone || null, p_socials: v.socials || null, p_slug: v.slug || null, p_about: v.about || "" }); toast("Заявку надіслано"); return render(); }
  const t = f.dataset.f, id = f.dataset.x;
  if (t === "ship") { await rpc("shop_sup_parcel", { p_parcel: id, p_status: "sent", p_ttn: String(v.ttn).replace(/\D/g, "") }); toast("Позначено як відправлене"); }
  else if (t === "stock") { await rpc("shop_sup_stock", { p_product: id, p_stock: +v.stock }); toast("Залишок збережено"); }
  else if (t === "newprod") { await rpc("shop_sup_new_product", { p_name: v.name, p_desc: v.desc, p_cat: v.cat, p_price: +v.price, p_stock: +v.stock }); toast("Надіслано на погодження"); }
  else if (t === "offer") { const pe = priceErr(+v.price, (S.data.own?.prods.find(x => x.id === v.prod) || {}).supplier_price || 0); if (pe) throw new Error(pe); await ins("shop_offers", { shop_id: v.shop, product_id: v.prod, price: +v.price, reward: +v.reward }); await logAct("запропоновано товар", { shop: v.shop, product: v.prod, price: +v.price, reward: +v.reward }); toast("Запропоновано інфлюенсеру"); }
  else if (t === "newshop") { const sh = await ins("shop_shops", { name: v.name.trim(), slug: v.slug.trim().toLowerCase(), term: v.term, videos_per_week: +v.videos || 2, custom_domain: v.domain.trim().toLowerCase() || null }); await ins("shop_members", { email: v.email.trim().toLowerCase(), role: "influencer", ref_id: sh.id }); await logAct("створено магазин", { slug: sh.slug }); toast("Магазин створено"); }
  else if (t === "newsup") { const su = await ins("shop_suppliers", { name: v.name.trim(), phone: v.phone || null, contact: v.contact || null, order_url: v.url || null }); await logAct("додано постачальника", { name: su.name }); toast("Постачальника додано"); }
  else if (t === "payout") { const [shop, email] = id.split("|"); const r = await rpc("shop_own_payout", { p_shop: shop, p_email: email, p_note: v.note || "" }); toast("Виплату записано: " + uah(r.amount)); }
  else if (t === "ordered") { await upd("shop_parcels", { status: "ordered", supplier_order: v.ref || null, ordered_at: new Date().toISOString(), ordered_by: S.me.email }, id); await logAct("замовлено в постачальника", { parcel: id }); toast("Позначено: замовлено"); }
  else if (t === "sentttn") { const ttn = (v.ttn || "").replace(/\D/g, ""); if (ttn.length !== 14) throw new Error("ТТН Нової пошти має 14 цифр"); await upd("shop_parcels", { status: "sent", ttn, sent_at: new Date().toISOString() }, id); await logAct("відправлено покупцю", { parcel: id }); toast("Відправлено, покупець побачить ТТН"); }
  else if (t === "seller") { const mk = v.markup === "" ? 35 : +v.markup; if (!(mk >= 0 && mk <= 300)) throw new Error("Націнка від 0 до 300%"); await upd("shop_settings", { seller_name: v.name.trim() || null, seller_details: v.details.trim() || null, min_markup: mk / 100, updated_at: new Date().toISOString() }, true); toast("Збережено"); }
  else if (t === "newprodown") { await ins("shop_products", { supplier_id: v.sup, name: v.name.trim(), category: v.cat.trim() || "інше", description: v.desc, photo_url: v.photo || null, supplier_price: +v.price, stock: +v.stock || 0 }); await logAct("додано товар", { name: v.name }); toast("Товар додано"); }
  else if (t === "replinf") { if (!confirm("Замінити інфлюенсера в цьому магазині? Попередній втратить доступ.")) return; await rpc("shop_own_replace_influencer", { p_shop: id, p_email: v.email, p_name: v.name }); toast("Інфлюенсера замінено, нового запрошено"); }
  else if (t === "video") { await rpc("shop_inf_video_add", { p_url: v.url, p_note: v.note }); toast("Відео надіслано на погодження"); }
  else if (t === "reply") { await ins("shop_messages", { thread: id, thread_role: (await tbl("shop_messages", q => q.eq("thread", id).limit(1)))[0]?.thread_role || "applicant", from_team: true, author: S.me.email, body: v.body.trim(), read_by_team: true }); toast("Відповідь надіслано"); }
  else if (t === "vid") { const ok = (f._submitter?.value ?? "1") === "1"; await upd("shop_videos", { status: ok ? "ok" : "fix", comment: v.comment || "" }, id); toast(ok ? "Відео погоджено" : "Повернуто на доопрацювання"); }
  else if (t === "catalog") { const pr = v.price ? +v.price : null; if (pr !== null) { const pe = priceErr(pr, (S.data.own?.prods.find(x => x.id === id) || {}).supplier_price || 0); if (pe) throw new Error(pe); } await upd("shop_products", { catalog_price: pr, catalog_reward: v.reward ? +v.reward : null }, id); toast(pr ? "Товар у каталозі для інфлюенсерів" : "Прибрано з каталогу"); }
  else if (t === "member") { await ins("shop_members", { email: v.email.trim().toLowerCase(), role: v.role }); await logAct("дано доступ", { email: v.email, role: v.role }); toast("Доступ дано"); }
  return render();
}

export async function start() {
  S.sb = window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "implicit", storageKey: "yv-shop-auth" } });
  S.sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_IN" || ev === "SIGNED_OUT") refreshMe().then(render); });
  await refreshMe();
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-a]"); if (!b) return; e.preventDefault();
    if (S.busy) return; S.busy = true;
    act(b.dataset.a, b.dataset.x, b.dataset.n !== undefined ? +b.dataset.n : undefined).catch(err => toast(errText(err))).finally(() => { S.busy = false; });
  });
  document.addEventListener("submit", e => {
    e.preventDefault(); if (S.busy) return; S.busy = true; const f = e.target; f._submitter = e.submitter; const btn = f.querySelector("button:not([type=button])"); if (btn) btn.disabled = true;
    submit(f).catch(err => toast(errText(err))).finally(() => { S.busy = false; if (btn && btn.isConnected) btn.disabled = false; });
  });
  document.addEventListener("input", e => { if (e.target.dataset.in === "q") { S.q = e.target.value; const pos = e.target.selectionStart; render().then(() => { const q = $("#q"); if (q) { q.focus(); q.setSelectionRange(pos, pos); } }); } if (e.target.closest('[data-f="offer"]')) updSplit(); });
  document.addEventListener("change", e => {
    const k = e.target.dataset.ch; if (!k) { if (e.target.closest('[data-f="offer"]')) updSplit(); return; }
    if (k === "sort") { S.sort = e.target.value; render(); }
    if (k === "shopstatus") { S.sb.from("shop_shops").update({ status: e.target.value }).eq("id", e.target.dataset.x).then(({ error }) => { toast(error ? errText(error) : "Збережено"); if (!error) logAct("стан магазину", { shop: e.target.dataset.x, status: e.target.value }); }); }
  });
  addEventListener("hashchange", () => { scrollTo(0, 0); render(); });
  addEventListener("resize", applyMode);
  setInterval(() => { if (S.chat.kind && document.visibilityState !== "hidden") loadChat(); }, 15000);
  await render();
}
