// YuVi: магазини інфлюенсерів. Перша робоча версія для test.yuvi.life.
// Дані живуть у Supabase (міграція supabase/migrations/20261222190000_shop_test.sql).
// Оплата тестова: гроші не списуються, замовлення позначається test_paid.
import { CFG } from "./config.js";

export const MIN = 300;
export const FEE = 0.013; // орієнтовна комісія банку, лише для показу власнику
const $ = s => document.querySelector(s);
export const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const uah = n => Math.round(Number(n) || 0).toLocaleString("uk-UA") + " грн";
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const IC = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>', bag: '<path d="M5 8h14l-1 12H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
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
  const fee = Math.round(price * FEE * 100) / 100;
  return { supplier: supplierPrice, reward, fee, you: Math.round((price - supplierPrice - reward - fee) * 100) / 100 };
}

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
  if (p[0] === "login") return { page: "login" };
  if (p[0] === "me") return { page: "me", tab: p[1] || "" };
  return { page: "home" };
}

// ---------- стан ----------
const S = { sb: null, me: null, shop: null, shopErr: "", data: {}, q: "", cat: "all", sort: "pop", busy: false, login: { step: 1, email: "" }, mode: (typeof localStorage !== "undefined" && localStorage.getItem("yv-mode")) || "full" };
const HOST_KEY = typeof location !== "undefined" ? shopKeyFromHost(location.hostname) : null;
const cartKey = slug => "yv-cart-" + slug;
const cartOf = slug => { try { return JSON.parse(localStorage.getItem(cartKey(slug)) || "{}"); } catch { return {}; } };
const saveCart = (slug, c) => localStorage.setItem(cartKey(slug), JSON.stringify(c));
const myOrders = () => { try { return JSON.parse(localStorage.getItem("yv-orders") || "[]"); } catch { return []; } };
let tT; const toast = t => { $("#toast").textContent = t; clearTimeout(tT); tT = setTimeout(() => $("#toast").textContent = "", 3200); };
const errText = e => (e && (e.message || e.error_description)) || "Щось пішло не так, спробуйте ще раз";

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
const route = () => { const r = parseRoute(location.hash); if (r.page === "home" && HOST_KEY) return { page: "shop", slug: HOST_KEY, view: "home" }; return r; };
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
      <p class="small">Продавець: ${esc(o.seller)}. Чек надійде від продавця.</p></div></div>${sim.length ? `<h2 style="margin-top:8px">Схожі товари</h2><div class="grid">${sim.map(z => pcard(sh, z)).join("")}</div>` : ""}</div>`;
    }
  } else if (v === "cart" || v === "checkout") {
    const ls = Object.entries(c).map(([id, q]) => ({ o: offs.find(x => x.id === id), q })).filter(x => x.o && x.q > 0);
    const total = sum(ls, x => x.o.price * x.q), sellers = [...new Set(ls.map(x => x.o.supplier))].length;
    if (!ls.length) body = `<div class="narrow"><div class="empty">Кошик порожній.<div style="margin-top:12px"><a class="btn p" href="${shopHref(sh.slug)}">До товарів</a></div></div></div>`;
    else if (v === "cart") body = `<div class="narrow stack"><h2>Кошик</h2><div class="stack">${ls.map(({ o, q }) => `<div class="card line"><div class="thumb">${photo(o)}</div><div style="flex:1"><div style="font-weight:500">${esc(o.name)}</div><div class="row sb" style="margin-top:6px"><span class="qty"><button data-a="cq" data-x="${o.id}" data-n="-1" aria-label="Менше">−</button><b>${q}</b><button data-a="cq" data-x="${o.id}" data-n="1" aria-label="Більше">+</button></span><b>${uah(o.price * q)}</b></div></div></div>`).join("")}</div>
      <div class="card"><div class="sum"><span>Товари</span><span>${uah(total)}</span></div><div class="sum"><span>Доставка</span><span style="color:var(--ok)">уже в ціні</span></div><div class="sum t"><span>До сплати</span><span>${uah(total)}</span></div>
      ${sellers > 1 ? `<p class="note" style="margin-top:10px">Товари від ${sellers} продавців, тож прийдуть ${sellers} посилками. Платите один раз, доставку вже оплачено.</p>` : ""}
      <a class="btn p w cw" style="margin-top:12px" href="${shopHref(sh.slug, "/checkout")}">Оформити замовлення</a></div></div>`;
    else body = `<div class="narrow"><form id="co" class="card stack"><h2>Оформлення</h2><div><label for="cn">Ім'я та прізвище</label><input id="cn" required autocomplete="name" minlength="2"></div><div><label for="cp">Телефон</label><input id="cp" required type="tel" autocomplete="tel" placeholder="+380"></div><div><label for="cc">Місто й відділення Нової пошти</label><input id="cc" required minlength="3"></div>
      <div class="sum t"><span>До сплати</span><span>${uah(total)}</span></div><p class="note">Це тестова адреса: оплата поки не справжня, гроші не списуються.</p><button class="btn p w cw" ${S.busy ? "disabled" : ""}>Оформити за ${uah(total)}</button></form></div>`;
  } else if (v === "orders") {
    const mine = myOrders().filter(o => o.slug === sh.slug).reverse();
    body = `<div class="narrow stack"><h2>Мої замовлення</h2><p class="small">Замовлення, оформлені з цього пристрою.</p>${mine.map(o => `<a class="card row sb" href="#/o/${esc(o.code)}/${esc(o.token)}"><b>${esc(o.code)}</b><span>${uah(o.total)}</span></a>`).join("") || '<p class="empty">Замовлень поки немає.</p>'}</div>`;
  }
  return h + `<main>${body}</main>`;
}

async function orderPage(r) {
  let d = S.data.order;
  if (!d || d.code !== r.code.toUpperCase()) { try { d = await rpc("shop_order_status", { p_code: r.code, p_token: r.token }); } catch (e) { d = null; } S.data.order = d; }
  if (!d) return `<main><div class="narrow"><div class="card c" style="margin-top:24px"><h2>Замовлення не знайдено</h2><p class="muted">Перевірте посилання з листа.</p></div></div></main>`;
  const st = { new: "Готують до відправки", sent: "Відправлено", got: "Отримано", returned: "Повернено" };
  return `<header class="top"><div class="wrap"><a class="brand" href="#/s/${esc(d.shop)}"><span class="ava">Y</span><span><b>Замовлення ${esc(d.code)}</b><small>${esc(d.shop)}.yuvi.life</small></span></a><span style="flex:1"></span>${modeBtn()}</div></header>
  <main><div class="narrow stack">${d.status === "test_paid" ? '<p class="note">Тестове замовлення: гроші не списувалися.</p>' : ""}<div class="card"><div class="sum t"><span>Разом</span><span>${uah(d.total)}</span></div></div>
  ${(d.parcels || []).map(p => `<div class="card stack"><b>Посилка від ${esc(p.seller)}</b><div class="small">${(p.items || []).map(i => esc(i.name) + " × " + i.qty).join(", ")}</div><div class="steps"><div class="on">Оплачено</div><div class="${p.status !== "new" ? "on" : ""}">Відправлено${p.ttn ? ": ТТН " + esc(p.ttn) : ""}</div><div class="${p.status === "got" ? "on" : ""}">Отримано</div></div><span class="pill">${st[p.status] || p.status}</span></div>`).join("")}</div></main>`;
}

function landing() {
  return `<header class="top"><div class="wrap"><span class="brand"><span class="ava">Y</span><span><b>YuVi</b><small>Магазини, тестова адреса</small></span></span><span style="flex:1"></span>${modeBtn()}<a class="btn s" href="#/login">Увійти</a></div></header>
  <main><div class="narrow stack" style="margin-top:24px"><div class="card stack c"><h1>Тестова адреса магазинів YuVi</h1><p class="muted">Відкрийте посилання магазину, яке вам надіслали, або увійдіть до свого кабінету за запрошенням.</p><a class="btn p w cw" href="#/login">Увійти до кабінету</a></div></div></main>`;
}

// ================= ВХІД =================
function loginPage() {
  const L = S.login;
  return `<header class="top"><div class="wrap"><a class="brand" href="#/"><span class="ava">Y</span><span><b>YuVi</b><small>Вхід до кабінету</small></span></a><span style="flex:1"></span>${modeBtn()}</div></header>
  <main><div class="narrow" style="max-width:460px;margin-top:24px">${L.step === 1
    ? `<form id="lg1" class="card stack"><h2>Вхід за запрошенням</h2><p class="small">Пароля немає. Ми надішлемо код на вашу пошту.</p><div><label for="em">Ваша пошта</label><input id="em" type="email" required autocomplete="email" value="${esc(L.email)}"></div><button class="btn p w cw" ${S.busy ? "disabled" : ""}>Надіслати код</button></form>`
    : `<form id="lg2" class="card stack"><h2>Введіть код з листа</h2><p class="small">Лист надіслано на ${esc(L.email)}. Можна також просто натиснути посилання в листі.</p><div><label for="cd">Код</label><input id="cd" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6,8}"></div><button class="btn p w cw" ${S.busy ? "disabled" : ""}>Увійти</button><button type="button" class="btn w cw" data-a="relogin">Інша пошта</button></form>`}</div></main>`;
}

// ================= КАБІНЕТИ =================
const tabs = (list, cur) => `<nav class="tabs" aria-label="Розділи"><div class="in">${list.map(([k, l, i, bd]) => `<a href="#/me/${k}" aria-current="${cur === k}">${ic(i)}${l}${bd ? `<span class="badge">${bd}</span>` : ""}</a>`).join("")}</div></nav>`;
const head = (title, sub) => `<header class="top"><div class="wrap"><div class="brand"><span class="ava">${esc((title || "Y")[0])}</span><span><b>${esc(title)}</b><small>${esc(sub)}</small></span></div><span style="flex:1"></span>${modeBtn()}<button class="btn s" data-a="logout">Вийти</button></div></header>`;
const kpi = (l, v, i) => `<div class="kpi"><span>${l}</span><b>${v}</b>${i ? `<i>${i}</i>` : ""}</div>`;
const fmtD = d => new Date(d).toLocaleString("uk-UA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

async function cabinet(r) {
  if (!S.me) return `<main><div class="narrow"><p class="empty">Завантаження…</p></div></main>`;
  const role = S.me.role;
  if (!role) return head(S.me.email, "Немає запрошення") + `<main><div class="narrow"><div class="card c stack" style="margin-top:24px"><h2>Для цієї пошти ще немає запрошення</h2><p class="muted">Доступ дає власник YuVi. Якщо вам надсилали запрошення на іншу пошту, увійдіть з неї.</p></div></div></main>`;
  try {
    if (role === "supplier") return await supCab(r.tab || "ship");
    if (role === "influencer") return await infCab(r.tab || "home");
    if (role === "owner") return await ownCab(r.tab || "q");
    return head(S.me.email, "Менеджер команди YuVi") + `<main><div class="narrow"><p class="empty">Кабінет менеджера з'явиться в наступному кроці.</p></div></main>`;
  } catch (e) { return head(S.me.email, "Кабінет") + `<main><div class="narrow"><p class="note">${esc(errText(e))}</p></div></main>`; }
}

async function supCab(t) {
  const d = await rpc("shop_sup_dash"); S.data.sup = d;
  const ps = d.parcels || [], wait = ps.filter(p => p.status === "new"), NAV = [["ship", "Відправити", "truck", wait.length || ""], ["all", "Посилки", "box"], ["goods", "Товари", "grid"], ["money", "Гроші", "money"]];
  const items = p => (p.items || []).map(i => esc(i.name) + " × " + i.qty).join(", ");
  let b = "";
  if (t === "ship") b = `<h2>Чекають відправки</h2>${wait.map(p => `<form class="card stack" data-f="ship" data-x="${p.id}"><div class="row sb"><b>${esc(p.code)}</b><span class="small">${fmtD(p.created)}</span></div><div>${items(p)}</div><div class="small">${esc(p.buyer)}, ${esc(p.phone)}<br>${esc(p.city)}</div>${p.test ? '<span class="pill">тестове замовлення</span>' : ""}<div><label for="ttn-${p.id}">Номер ТТН Нової пошти</label><input id="ttn-${p.id}" name="ttn" inputmode="numeric" pattern="[0-9]{14}" required placeholder="14 цифр"></div><button class="btn p">Відправлено</button></form>`).join("") || '<p class="empty">Усе відправлено.</p>'}`;
  else if (t === "all") b = `<h2>Усі посилки</h2>${ps.map(p => `<div class="card stack"><div class="row sb"><b>${esc(p.code)}</b><span class="pill ${p.status === "got" ? "ok" : ""}">${{ new: "чекає", sent: "в дорозі", got: "отримано", returned: "повернено" }[p.status]}</span></div><div class="small">${items(p)}${p.ttn ? " · ТТН " + esc(p.ttn) : ""}</div>${p.status === "sent" ? `<button class="btn s" data-a="got" data-x="${p.id}">Покупець отримав</button><p class="small">Поки вручну. Пізніше статус прийде від Нової пошти сам.</p>` : ""}</div>`).join("") || '<p class="empty">Посилок поки немає.</p>'}`;
  else if (t === "goods") b = `<h2>Товари</h2>${(d.products || []).map(p => `<form class="card row sb" data-f="stock" data-x="${p.id}"><span><b>${esc(p.name)}</b><span class="small" style="display:block">${uah(p.price)} з доставкою${p.active ? "" : " · чекає погодження"}</span></span><span class="row"><label class="sr" for="st-${p.id}">Залишок</label><input id="st-${p.id}" name="stock" type="number" min="0" value="${p.stock}" style="width:90px"><button class="btn s">Зберегти</button></span></form>`).join("") || '<p class="empty">Товарів поки немає.</p>'}
    <form class="card stack" data-f="newprod"><h3>Додати товар</h3><div><label for="np-n">Назва</label><input id="np-n" name="name" required minlength="2"></div><div><label for="np-c">Категорія</label><input id="np-c" name="cat" placeholder="Наприклад, Текстиль"></div><div><label for="np-d">Опис</label><textarea id="np-d" name="desc" rows="3"></textarea></div><div class="row"><div style="flex:1"><label for="np-p">Ваша ціна з доставкою, грн</label><input id="np-p" name="price" type="number" min="1" required></div><div style="flex:1"><label for="np-s">Залишок</label><input id="np-s" name="stock" type="number" min="0" value="0"></div></div><p class="small">Товар з'явиться в магазинах після погодження YuVi.</p><button class="btn p">Надіслати на погодження</button></form>`;
  else { const got = ps.filter(p => p.status === "got"), rest = ps.filter(p => p.status !== "got" && p.status !== "returned"); b = `<h2>Гроші</h2><div class="kpis">${kpi("Отримано", uah(sum(got, p => p.sum)))}${kpi("Прийде після вручення", uah(sum(rest, p => p.sum)))}</div><p class="small c">Гроші за товар приходять вам напряму від банку. Поки замовлення тестові, суми лише показують, як це працюватиме.</p>`; }
  return head(d.supplier?.name || "Постачальник", "Кабінет постачальника") + tabs(NAV, t) + `<main><div class="narrow stack">${b}</div></main>`;
}

async function infCab(t) {
  const d = await rpc("shop_inf_dash"); S.data.inf = d; const sh = d.shop;
  if (sh.status === "invited") return head(sh.name, "Кабінет інфлюенсера") + `<main><div class="narrow"><div class="card stack c" style="margin-top:24px"><span class="pill acc" style="justify-self:center">Запрошення</span><h2>Ваш магазин ${esc(sh.slug)}.yuvi.life готовий</h2><p class="muted">Строк співпраці ${esc(sh.term)}, ${sh.videos} відео на тиждень. Винагороду за кожен товар видно до того, як ви його погодите.</p><button class="btn p w cw" data-a="accept">Прийняти запрошення</button></div></div></main>`;
  const prop = d.offers.filter(o => o.status === "proposed"), live = d.offers.filter(o => o.status === "live");
  const ready = d.orders.filter(o => o.ready), pend = d.orders.filter(o => !o.ready);
  const NAV = [["home", "Головна", "home"], ["goods", "Товари", "grid", prop.length || ""], ["orders", "Продажі", "receipt"]];
  let b = "";
  if (t === "home") b = `<h2>Огляд</h2><div class="kpis">${kpi("Чекає", uah(sum(pend, o => o.reward)), "вручення й 14 днів")}${kpi("Доступно", uah(sum(ready, o => o.reward)), "виплата щопонеділка")}${kpi("Товарів у магазині", live.length)}${kpi("Відвідини", d.visits, "за 28 днів")}</div>
    <div class="card row sb"><span>Ваш магазин<span class="small" style="display:block">${esc(sh.slug)}.yuvi.life${sh.domain ? " · " + esc(sh.domain) : ""}</span></span><a class="btn s" href="#/s/${esc(sh.slug)}">Відкрити</a></div>${prop.length ? `<p class="note">На погодження чекає ${prop.length} ${plural(prop.length, "товар", "товари", "товарів")}. <a href="#/me/goods">Подивитись</a></p>` : ""}`;
  else if (t === "goods") b = `${prop.length ? `<h2>Чекають вашого погодження</h2>${prop.map(o => `<div class="card stack"><div class="row sb"><b>${esc(o.name)}</b><span>${uah(o.price)}</span></div><div class="small">Ваша винагорода за кожен продаж: <b style="color:var(--ok)">${uah(o.reward)}</b></div><div class="row"><button class="btn p" data-a="offer" data-x="${o.id}" data-n="1">Погодити</button><button class="btn" data-a="offer" data-x="${o.id}" data-n="0">Відхилити</button></div></div>`).join("")}` : ""}
    <h2>У магазині</h2>${live.map(o => `<div class="card row sb"><span>${esc(o.name)}<span class="small" style="display:block">ціна ${uah(o.price)}</span></span><b style="color:var(--ok)">+${uah(o.reward)}</b></div>`).join("") || '<p class="empty">Товарів поки немає.</p>'}`;
  else b = `<h2>Продажі</h2><div class="card stack"><h3>За що нараховано</h3>${d.orders.map(o => `<div class="row sb"><span>${esc(o.code)}<span class="small" style="display:block">${esc(o.items)}</span></span><span><b>${uah(o.reward)}</b> <span class="pill ${o.ready ? "ok" : "acc"}">${o.ready ? "доступно" : "чекає"}</span></span></div>`).join("") || `<p class="muted c" style="margin:0">Продажів поки немає, тому нараховано 0 грн. Після першого продажу тут з'явиться рядок із сумою.</p>`}</div><p class="small c">Виплата йде як оплата реклами від ФОП YuVi.</p>`;
  return head(sh.name, "Кабінет інфлюенсера") + tabs(NAV, t) + `<main><div class="narrow stack">${b}</div></main>`;
}

async function ownCab(t) {
  const NAV = [["q", "Черга", "inbox"], ["orders", "Замовлення", "receipt"], ["offers", "Пропозиції", "money"], ["shops", "Магазини", "home"], ["goods", "Товари", "grid"], ["sups", "Постачальники", "truck"], ["access", "Доступ", "users"], ["log", "Журнал", "clock"]];
  const [queue, shops, sups, prods] = await Promise.all([tbl("shop_queue", q => q.eq("status", "wait").order("created_at")), tbl("shop_shops", q => q.order("created_at")), tbl("shop_suppliers", q => q.order("name")), tbl("shop_products", q => q.order("name"))]);
  S.data.own = { shops, sups, prods };
  NAV[0][3] = queue.length || "";
  const P = id => prods.find(p => p.id === id) || {}, SU = id => sups.find(s => s.id === id) || {}, SH = id => shops.find(s => s.id === id) || {};
  const opts = (list, lab) => list.map(x => `<option value="${x.id}">${esc(lab(x))}</option>`).join("");
  let b = "";
  if (t === "q") b = `<h2>Черга погоджень</h2>${queue.map(q => `<div class="card stack"><b>${esc(q.text)}</b><span class="small">${esc(q.created_by)} · ${fmtD(q.created_at)}</span><div class="row"><button class="btn p" data-a="qok" data-x="${q.id}">Погодити</button><button class="btn" data-a="qno" data-x="${q.id}">Відхилити</button></div></div>`).join("") || '<p class="empty">Усе погоджено.</p>'}`;
  else if (t === "orders") {
    const [orders, lines, parcels] = await Promise.all([tbl("shop_orders", q => q.order("created_at", { ascending: false }).limit(100)), tbl("shop_order_lines"), tbl("shop_parcels")]);
    const m = o => { const ls = lines.filter(l => l.order_id === o.id); const tot = sum(ls, l => l.price * l.qty), sp = sum(ls, l => l.supplier_price * l.qty), rw = sum(ls, l => l.reward * l.qty), fee = tot * FEE; return { ls, tot, sp, rw, fee, you: tot - sp - rw - fee }; };
    const all = orders.map(m);
    b = `<h2>Замовлення</h2><div class="kpis">${kpi("Продажі", uah(sum(all, x => x.tot)))}${kpi("Тобі після виплат", uah(sum(all, x => x.you)))}${kpi("Постачальникам", uah(sum(all, x => x.sp)))}${kpi("Інфлюенсерам", uah(sum(all, x => x.rw)))}</div>
    ${orders.map((o, k) => { const x = all[k]; return `<details class="card"><summary class="row sb" style="justify-content:space-between"><b>${esc(o.code)}</b><span>${esc(SH(o.shop_id).slug)} · ${uah(x.tot)}${o.status === "test_paid" ? ' <span class="pill">тест</span>' : ""}</span></summary><div class="stack small" style="margin-top:8px"><div>${x.ls.map(l => esc(l.name) + " × " + l.qty).join(", ")}</div><div>${esc(o.buyer_name)}, ${esc(o.buyer_phone)}, ${esc(o.buyer_city)}</div><div class="money"><div><span>Постачальникам</span><b>${uah(x.sp)}</b></div><div><span>Інфлюенсеру</span><b>${uah(x.rw)}</b></div><div><span>Банк, орієнтовно</span><b>${uah(x.fee)}</b></div><div><span>Тобі</span><b style="color:var(--ok)">${uah(x.you)}</b></div></div><div>${parcels.filter(p => p.order_id === o.id).map(p => esc(SU(p.supplier_id).name) + ": " + p.status + (p.ttn ? " (" + esc(p.ttn) + ")" : "")).join(" · ")}</div></div></details>`; }).join("") || '<p class="empty">Замовлень поки немає.</p>'}`;
  } else if (t === "offers") {
    const offers = await tbl("shop_offers", q => q.neq("status", "removed").order("created_at", { ascending: false }));
    b = `<h2>Пропозиції товарів</h2><form class="card stack" data-f="offer"><div class="row"><div style="flex:1"><label for="of-s">Магазин</label><select id="of-s" name="shop" required>${opts(shops, s => s.name + " (" + s.slug + ")")}</select></div><div style="flex:1"><label for="of-p">Товар</label><select id="of-p" name="prod" required>${opts(prods.filter(p => p.active), p => p.name + ", постачальнику " + p.supplier_price + " грн")}</select></div></div><div class="row"><div style="flex:1"><label for="of-pr">Ціна на сайті, грн</label><input id="of-pr" name="price" type="number" min="${MIN}" required></div><div style="flex:1"><label for="of-rw">Винагорода інфлюенсеру, грн</label><input id="of-rw" name="reward" type="number" min="0" required></div></div><div id="of-split" class="money small"></div><p class="small">Ціна на сайті від ${MIN} грн. Інфлюенсер побачить лише ціну й свою винагороду і погодить сам.</p><button class="btn p">Запропонувати</button></form>
    ${offers.map(o => `<div class="card row sb"><span>${esc(P(o.product_id).name)}<span class="small" style="display:block">${esc(SH(o.shop_id).name)} · ${uah(o.price)} · винагорода ${uah(o.reward)}</span></span><span class="row"><span class="pill ${o.status === "live" ? "ok" : ""}">${{ proposed: "чекає інфлюенсера", live: "у магазині", declined: "відхилено" }[o.status]}</span>${o.status !== "declined" ? `<button class="btn s" data-a="offoff" data-x="${o.id}">Зняти</button>` : ""}</span></div>`).join("")}`;
  } else if (t === "shops") { const infm = await tbl("shop_members", q => q.eq("role", "influencer")); b = `<h2>Магазини</h2>${shops.map(s => `<div class="card stack"><div class="row sb"><span><b>${esc(s.name)}</b><span class="small" style="display:block">${s.custom_domain ? esc(s.custom_domain) : esc(s.slug) + " · свого домену ще немає"} · ${esc(infm.filter(m => m.ref_id === s.id).map(m => m.email).join(", ") || "без інфлюенсера")}</span></span><span class="row"><a class="btn s" href="#/s/${esc(s.slug)}">Відкрити</a><label class="sr" for="ss-${s.id}">Стан</label><select id="ss-${s.id}" data-ch="shopstatus" data-x="${s.id}" style="width:auto">${[["invited", "запрошено"], ["active", "працює"], ["paused", "на паузі"]].map(([k, l]) => `<option value="${k}" ${s.status === k ? "selected" : ""}>${l}</option>`).join("")}</select></span></div>
    <details><summary>Замінити інфлюенсера</summary><form class="stack" data-f="replinf" data-x="${s.id}" style="margin-top:8px"><p class="small">Магазин і домен лишаються. Попередній інфлюенсер втратить доступ, а товари знову чекатимуть погодження нового.</p><div class="row"><div style="flex:1"><label for="ri-n-${s.id}">Ім'я нового інфлюенсера</label><input id="ri-n-${s.id}" name="name" required minlength="2"></div><div style="flex:1"><label for="ri-e-${s.id}">Пошта для входу</label><input id="ri-e-${s.id}" name="email" type="email" required></div></div><button class="btn">Замінити</button></form></details></div>`).join("") || '<p class="empty">Магазинів поки немає.</p>'}
    <form class="card stack" data-f="newshop"><h3>Новий магазин</h3><div class="row"><div style="flex:1"><label for="ns-n">Ім'я інфлюенсера</label><input id="ns-n" name="name" required></div><div style="flex:1"><label for="ns-s">Адреса магазину</label><input id="ns-s" name="slug" required pattern="[a-z0-9][a-z0-9\\-]{1,30}[a-z0-9]" placeholder="marta"></div></div><div><label for="ns-e">Пошта інфлюенсера для входу</label><input id="ns-e" name="email" type="email" required></div><div class="row"><div style="flex:1"><label for="ns-t">Строк</label><select id="ns-t" name="term"><option>1 місяць</option><option>3 місяці</option><option>6 місяців</option></select></div><div style="flex:1"><label for="ns-v">Відео на тиждень</label><input id="ns-v" name="videos" type="number" min="2" value="2"></div></div><div><label for="ns-d">Домен .com магазину (можна додати пізніше, коли купиш)</label><input id="ns-d" name="domain" placeholder="olenasad.com"></div><button class="btn p">Створити й запросити</button><p class="small">Лист сам не надсилається: передай інфлюенсеру посилання на вхід.</p></form>`; }
  else if (t === "goods") b = `<h2>Товари</h2>${prods.map(p => `<div class="card row sb"><span><b>${esc(p.name)}</b><span class="small" style="display:block">${esc(SU(p.supplier_id).name)} · ${uah(p.supplier_price)} з доставкою · ${p.stock} шт.</span></span><button class="btn s" data-a="pact" data-x="${p.id}" data-n="${p.active ? 0 : 1}">${p.active ? "Сховати" : "Показувати"}</button></div>`).join("") || '<p class="empty">Товарів поки немає.</p>'}
    <form class="card stack" data-f="newprodown"><h3>Додати товар</h3><div><label for="pp-s">Постачальник</label><select id="pp-s" name="sup" required>${opts(sups, s => s.name)}</select></div><div><label for="pp-n">Назва</label><input id="pp-n" name="name" required></div><div class="row"><div style="flex:1"><label for="pp-c">Категорія</label><input id="pp-c" name="cat"></div><div style="flex:1"><label for="pp-f">Посилання на фото</label><input id="pp-f" name="photo" type="url" placeholder="https://"></div></div><div><label for="pp-d">Опис</label><textarea id="pp-d" name="desc" rows="2"></textarea></div><div class="row"><div style="flex:1"><label for="pp-p">Ціна постачальника з доставкою</label><input id="pp-p" name="price" type="number" min="1" required></div><div style="flex:1"><label for="pp-k">Залишок</label><input id="pp-k" name="stock" type="number" min="0" value="0"></div></div><button class="btn p">Додати</button></form>`;
  else if (t === "sups") b = `<h2>Постачальники</h2>${sups.map(s => `<div class="card"><b>${esc(s.name)}</b><span class="small" style="display:block">${esc(s.fop_name)}${s.phone ? " · " + esc(s.phone) : ""}</span></div>`).join("") || '<p class="empty">Постачальників поки немає.</p>'}
    <form class="card stack" data-f="newsup"><h3>Новий постачальник</h3><div class="row"><div style="flex:1"><label for="nu-n">Назва</label><input id="nu-n" name="name" required></div><div style="flex:1"><label for="nu-f">ФОП, як у чеку</label><input id="nu-f" name="fop" required placeholder="ФОП Прізвище Ім'я"></div></div><div class="row"><div style="flex:1"><label for="nu-e">Пошта для входу</label><input id="nu-e" name="email" type="email" required></div><div style="flex:1"><label for="nu-p">Телефон</label><input id="nu-p" name="phone" type="tel"></div></div><button class="btn p">Додати й запросити</button></form>`;
  else if (t === "access") { const ms = await tbl("shop_members", q => q.order("invited_at")); b = `<h2>Доступ</h2>${ms.map(m => `<div class="card row sb"><span>${esc(m.email)}<span class="small" style="display:block">${{ owner: "власник", influencer: "інфлюенсер", supplier: "постачальник", manager: "менеджер" }[m.role]}</span></span>${m.email !== S.me.email ? `<button class="btn s" data-a="unmember" data-x="${esc(m.email)}">Забрати доступ</button>` : '<span class="small">це ти</span>'}</div>`).join("")}
    <form class="card stack" data-f="member"><h3>Дати доступ команді</h3><div class="row"><div style="flex:1"><label for="mb-e">Пошта</label><input id="mb-e" name="email" type="email" required></div><div style="flex:1"><label for="mb-r">Роль</label><select id="mb-r" name="role"><option value="manager">менеджер</option><option value="owner">власник</option></select></div></div><button class="btn p">Дати доступ</button></form>`; }
  else { const log = await tbl("shop_log", q => q.order("at", { ascending: false }).limit(100)); b = `<h2>Журнал дій</h2><div class="card stack small">${log.map(l => `<div class="row sb"><span>${esc(l.actor)}: ${esc(l.action)}</span><span>${fmtD(l.at)}</span></div>`).join("") || "Порожньо"}</div>`; }
  return head("YuVi", "Кабінет власника · " + S.me.email) + tabs(NAV, t) + `<main><div class="wrap stack" style="max-width:900px">${b}</div></main>`;
}

// ================= РЕНДЕР І ДІЇ =================
let renderNo = 0;
export async function render() {
  const n = ++renderNo, r = route(); applyMode();
  let html;
  if (r.page === "shop") { await loadShop(r.slug); html = buyer(r); }
  else if (r.page === "order") html = await orderPage(r);
  else if (r.page === "login") html = S.me ? (location.hash = "#/me", "") : loginPage();
  else if (r.page === "me") { if (!S.me) { location.hash = "#/login"; return; } html = await cabinet(r); }
  else html = landing();
  if (n !== renderNo || !html) return;
  $("#app").innerHTML = html;
  if (r.page === "me" && r.tab === "offers") updSplit();
}
function updSplit() {
  const f = document.querySelector('[data-f="offer"]'); if (!f) return; const box = $("#of-split"), p = S.data.own?.prods.find(x => x.id === f.elements.prod.value);
  const price = +f.elements.price.value, rw = +f.elements.reward.value; if (!p || !price) { box.innerHTML = ""; return; }
  const s = split(price, p.supplier_price, rw || 0);
  box.innerHTML = `<div><span>Постачальнику</span><b>${uah(s.supplier)}</b></div><div><span>Інфлюенсеру</span><b>${uah(s.reward)}</b></div><div><span>Банк, орієнтовно</span><b>${uah(s.fee)}</b></div><div><span>Тобі</span><b style="color:${s.you > 0 ? "var(--ok)" : "var(--soft)"}">${uah(s.you)}</b></div>`;
}
async function refreshMe() { S.me = null; const { data } = await S.sb.auth.getSession(); if (data.session) { try { S.me = await rpc("shop_me"); } catch { S.me = { email: data.session.user.email, role: null }; } } }

async function act(a, x, n) {
  const r = route(), slug = r.slug || S.shop?.slug;
  if (a === "mode") { S.mode = full() ? "mob" : "full"; localStorage.setItem("yv-mode", S.mode); return render(); }
  if (a === "cat") { S.cat = x; if (r.view !== "home") location.hash = shopHref(slug); return render(); }
  if (a === "add" || a === "buynow") { const c = cartOf(slug); c[x] = (c[x] || 0) + (a === "add" || !c[x] ? 1 : 0); saveCart(slug, c); if (a === "add") toast("Додано в кошик"); else location.hash = shopHref(slug, "/checkout"); return render(); }
  if (a === "cq") { const c = cartOf(slug); c[x] = Math.max(0, (c[x] || 0) + n); if (!c[x]) delete c[x]; saveCart(slug, c); return render(); }
  if (a === "relogin") { S.login = { step: 1, email: "" }; return render(); }
  if (a === "logout") { await S.sb.auth.signOut(); S.me = null; S.login = { step: 1, email: "" }; S.data = {}; location.hash = "#/"; return render(); }
  if (a === "accept") await rpc("shop_inf_accept");
  else if (a === "offer") { await rpc("shop_inf_offer", { p_offer: x, p_accept: n === 1 }); toast(n === 1 ? "Товар додано в магазин" : "Відхилено"); }
  else if (a === "got") await rpc("shop_sup_parcel", { p_parcel: x, p_status: "got" });
  else if (a === "qok" || a === "qno") {
    const q = (await tbl("shop_queue", z => z.eq("id", x)))[0];
    if (a === "qok" && q?.kind === "product" && q.payload?.product) { const { error } = await S.sb.from("shop_products").update({ active: true }).eq("id", q.payload.product); if (error) throw error; }
    const { error } = await S.sb.from("shop_queue").update({ status: a === "qok" ? "ok" : "no", decided_at: new Date().toISOString() }).eq("id", x); if (error) throw error;
    await logAct(a === "qok" ? "погоджено" : "відхилено", { queue: x }); toast(a === "qok" ? "Погоджено" : "Відхилено");
  } else if (a === "offoff") { const { error } = await S.sb.from("shop_offers").update({ status: "removed" }).eq("id", x); if (error) throw error; await logAct("товар знято", { offer: x }); }
  else if (a === "pact") { const { error } = await S.sb.from("shop_products").update({ active: n === 1 }).eq("id", x); if (error) throw error; }
  else if (a === "unmember") { if (!confirm("Забрати доступ у " + x + "?")) return; const { error } = await S.sb.from("shop_members").delete().eq("email", x); if (error) throw error; await logAct("доступ забрано", { email: x }); }
  return render();
}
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
    const { error } = await S.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname + "#/me", shouldCreateUser: true } }); if (error) throw error;
    S.login = { step: 2, email }; return render();
  }
  if (f.id === "lg2") {
    const { error } = await S.sb.auth.verifyOtp({ email: S.login.email, token: $("#cd").value.trim(), type: "email" }); if (error) throw error;
    S.login = { step: 1, email: "" }; await refreshMe(); location.hash = "#/me"; return;
  }
  const t = f.dataset.f, id = f.dataset.x;
  if (t === "ship") { await rpc("shop_sup_parcel", { p_parcel: id, p_status: "sent", p_ttn: String(v.ttn).replace(/\D/g, "") }); toast("Позначено як відправлене"); }
  else if (t === "stock") { await rpc("shop_sup_stock", { p_product: id, p_stock: +v.stock }); toast("Залишок збережено"); }
  else if (t === "newprod") { await rpc("shop_sup_new_product", { p_name: v.name, p_desc: v.desc, p_cat: v.cat, p_price: +v.price, p_stock: +v.stock }); toast("Надіслано на погодження"); }
  else if (t === "offer") { if (+v.price < MIN) throw new Error("Товар на сайті має коштувати від " + MIN + " грн"); await ins("shop_offers", { shop_id: v.shop, product_id: v.prod, price: +v.price, reward: +v.reward }); await logAct("запропоновано товар", { shop: v.shop, product: v.prod, price: +v.price, reward: +v.reward }); toast("Запропоновано інфлюенсеру"); }
  else if (t === "newshop") { const sh = await ins("shop_shops", { name: v.name.trim(), slug: v.slug.trim().toLowerCase(), term: v.term, videos_per_week: +v.videos || 2, custom_domain: v.domain.trim().toLowerCase() || null }); await ins("shop_members", { email: v.email.trim().toLowerCase(), role: "influencer", ref_id: sh.id }); await logAct("створено магазин", { slug: sh.slug }); toast("Магазин створено"); }
  else if (t === "newsup") { const su = await ins("shop_suppliers", { name: v.name.trim(), fop_name: v.fop.trim(), phone: v.phone || null }); await ins("shop_members", { email: v.email.trim().toLowerCase(), role: "supplier", ref_id: su.id }); await logAct("додано постачальника", { name: su.name }); toast("Постачальника додано"); }
  else if (t === "newprodown") { await ins("shop_products", { supplier_id: v.sup, name: v.name.trim(), category: v.cat.trim() || "інше", description: v.desc, photo_url: v.photo || null, supplier_price: +v.price, stock: +v.stock || 0 }); await logAct("додано товар", { name: v.name }); toast("Товар додано"); }
  else if (t === "replinf") { if (!confirm("Замінити інфлюенсера в цьому магазині? Попередній втратить доступ.")) return; await rpc("shop_own_replace_influencer", { p_shop: id, p_email: v.email, p_name: v.name }); toast("Інфлюенсера замінено, нового запрошено"); }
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
    e.preventDefault(); if (S.busy) return; S.busy = true; const f = e.target, btn = f.querySelector("button:not([type=button])"); if (btn) btn.disabled = true;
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
  await render();
}
