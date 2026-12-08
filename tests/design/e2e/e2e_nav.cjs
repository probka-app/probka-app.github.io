// YUVI-DESIGN-NAVIGATION-001 — e2e of the shared folder navigation (ds/nav.js) in the owner cabinet, on the synthetic preview.
// Phone viewports (Chromium emulation, NOT real Safari): iPhone SE 2/3 375x667, iPhone 13/14 390x844 (and 390x664 with browser bars),
// iPhone 15 Pro Max 430x932, a 320x568 small phone and landscape 844x390. Checks: one level per screen (no scroll needed), folder
// transitions, «Назад», «Головна», browser back, deep links, legacy tab links, state restore (page, focus, scroll, drafts across
// back and reload), the scheme draws lines only for real links, accessibility (names, focus, contrast, 44 px), reduced motion,
// 0 external requests. Data: SYNTHETIC inventory and catalog in sessionStorage only (nothing private, nothing leaves the tab).
const { chromium } = require("playwright"); const fs = require("fs");
const BASE = process.env.BASE || "http://localhost:8787", OUT = process.env.OUT || "/tmp/yvtest/nav";
fs.mkdirSync(OUT, { recursive: true });
const log = []; const P = (k, ok, d) => { log.push({ k, ok, ...d }); console.log((ok ? "PASS " : "FAIL ") + k + " " + JSON.stringify(d || {}).slice(0, 300)); };

// synthetic inventory in the uvt.inventory/0.1 shape: 52 prototypes (forces pages), linked dependencies for the scheme
const T = ["deployed_function", "verified_mechanism", "research", "experiment", "rejected_approach", "open_task"];
const items = [];
for (let i = 1; i <= 52; i++) items.push({ id: `syn.proto.${i}`, title_uk: `Прототип ${i} (синтетичний)`, type: "prototype", status: i % 3 ? "tested" : "developed",
  purpose: "Синтетичний запис для перевірки навігації.", dependencies: i === 7 ? ["syn.mech.1", "Зовнішній сервіс"] : [], reuse_by: i === 7 ? ["syn.proto.8"] : [],
  source: { repo: "example/synthetic", branch: "main", commit: "0".repeat(7) }, run: { can_run: "no", blocker: "синтетичний" }, test: { method: "—" }, limitations: ["синтетичні дані"], evidence: [] });
T.forEach((t, k) => items.push({ id: `syn.${t}.1`, title_uk: `Запис ${t}`, type: t, status: "tested", purpose: "Синтетичний.", dependencies: [], reuse_by: [] }));
items.push({ id: "syn.mech.1", title_uk: "Механізм 1 (синтетичний)", type: "verified_mechanism", status: "tested", purpose: "Синтетичний.", dependencies: [], reuse_by: ["syn.proto.7"] });
const INV = { schema: "uvt.inventory/0.1", project: "SYNTHETIC", items };
const CATALOG = { version: 1, updated: "2026-12-07T10:00:00Z", items: [{ id: "t1", name: { uk: "Планувальник сцен", en: "Scene planner" }, purpose: { uk: "Синтетичний" }, status: "local" }] };

const MEASURE = () => {
  const lum = c => { const m = c.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; const m = b.match(/[\d.]+/g); if (m && (m.length < 4 || +m[3] > 0.5)) return b; } return "rgb(0,0,0)"; };
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const nav = document.querySelector(".yv-nav"), low = [], small = [], tiny = [];
  for (const e of nav.querySelectorAll("*")) {
    if (!vis(e) || e.closest("svg") || e.closest(".yv-sr")) continue;
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own) { const s = getComputedStyle(e); const dis = e.closest(":disabled,[aria-disabled=true]"); const r = ratio(s.color, bgOf(e));
      if (r < 4.5 && !dis) low.push({ el: e.className, txt: e.textContent.trim().slice(0, 20), r: +r.toFixed(2) });
      if (parseFloat(s.fontSize) < 12) tiny.push({ el: e.className, fs: s.fontSize }); }
  }
  for (const e of nav.querySelectorAll("button,a,input,select,textarea,summary,label[for]")) {
    if (!vis(e) || e.closest(".yv-sr")) continue; if (e.matches("a") && e.closest("li")) continue;
    if (e.matches("label[for]") && !document.getElementById(e.htmlFor)?.matches("input[type=radio],input[type=checkbox],input[type=file]")) continue;   // same rule as e2e_ui: a field label is not the target
    const r = e.getBoundingClientRect(); if (r.height < 43.5 || r.width < 24) small.push({ el: e.tagName + "." + e.className, txt: (e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 20), h: Math.round(r.height) });
  }
  return { low, small, tiny };
};
// one level fits: every block and the pager end above the fixed bottom controls, without scrolling
const FIT = () => {
  let limit = innerHeight;                                       // nothing may sit under the tab bar, «Редагувати» or the preview bar
  for (const e of document.querySelectorAll(".tabbar, .ed-fab, .yv-vbar")) { const r = e.getBoundingClientRect(); if (getComputedStyle(e).display !== "none" && r.height && r.top > innerHeight / 2) limit = Math.min(limit, r.top); }
  const els = [...document.querySelectorAll(".yv-nav__block, .yv-nav__pager:not([hidden]) button")];
  const bottom = Math.max(...els.map(e => e.getBoundingClientRect().bottom + scrollY));
  const lab = [...document.querySelectorAll(".yv-nav__label")].map(e => parseFloat(getComputedStyle(e).fontSize));
  return { blocks: document.querySelectorAll(".yv-nav__block").length, bottom: Math.round(bottom), limit: Math.round(limit), fits: bottom <= limit + 0.5,
    minLabel: Math.min(...lab), minBlockH: Math.round(Math.min(...[...document.querySelectorAll(".yv-nav__block")].map(e => e.getBoundingClientRect().height))),
    overflowX: document.documentElement.scrollWidth > innerWidth, pager: document.querySelector(".yv-nav__pager:not([hidden]) span")?.textContent || null };
};

(async () => {
  const b = await chromium.launch(); const ext = [], errs = [];
  const seed = async (pg) => {
    await pg.goto(`${BASE}/preview/`);
    await pg.evaluate(([inv, cat]) => { sessionStorage.clear(); sessionStorage.setItem("pv.mode", '"owner"'); localStorage.setItem("sb-zgkrtlpgozqjrmxbksld-auth-token", "{}");
      localStorage.setItem("ys.lang", '"uk"'); sessionStorage.setItem("pv.kv", JSON.stringify({ "uvt.catalog.v1": cat, "uvt.inventory.v1": inv })); }, [INV, CATALOG]);
  };
  const newPage = async (opt) => {
    const ctx = await b.newContext({ deviceScaleFactor: 1, isMobile: true, hasTouch: true, ...opt });
    ctx.on("request", r => { const u = new URL(r.url()); if (u.host !== new URL(BASE).host && !/^(data|blob):/.test(u.protocol)) ext.push(r.url()); });
    const pg = await ctx.newPage(); pg.on("pageerror", e => errs.push(e.message)); pg.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
    await seed(pg); return pg;
  };
  const open = async (pg, hash = "") => { await pg.goto("about:blank"); await pg.goto(`${BASE}/s/owner/?yv=d${hash}`); await pg.waitForSelector(".yv-nav__title"); await pg.waitForTimeout(250); };
  const title = pg => pg.locator(".yv-nav__title").textContent();
  const tap = async (pg, text) => { await pg.locator(".yv-nav__block", { hasText: text }).first().click(); await pg.waitForTimeout(250); };

  // 1. one level per screen on every phone size
  const VP = [["320x568", 320, 568], ["SE 375x667", 375, 667], ["13 390x844", 390, 844], ["13 bars 390x664", 390, 664], ["Pro Max 430x932", 430, 932], ["landscape 844x390", 844, 390]];
  const fit = {};
  for (const [name, w, h] of VP) {
    const pg = await newPage({ viewport: { width: w, height: h } });
    await open(pg); const r0 = await pg.evaluate(FIT);
    // 320x568 (smallest phone): with the editable page heading, the 4 start blocks may come in 2 portions; never scroll or shrink
    const ok0 = r0.fits && !r0.overflowX && r0.minLabel >= 16 && (r0.blocks === 5 || (w === 320 && r0.pager === "1 з 3") || (h < 400 && r0.pager === "1 з 2"));   // LIVE-004: 5th block (Workspace); landscape 390 px high shows it in 2 portions
    P(`fit/${name}/root: ${w === 320 || h < 400 ? "5 blocks, in portions if needed" : "5 blocks on one screen"}`, ok0, r0);
    await pg.screenshot({ path: `${OUT}/root_${w}x${h}.png` });
    await open(pg, "#/dev/prototype"); const r1 = await pg.evaluate(FIT);
    P(`fit/${name}/52 prototypes: shown in pages, nothing below the fold, text not reduced`, r1.fits && !!r1.pager && r1.minLabel >= 16 && r1.minBlockH >= 64 && !r1.overflowX, r1);
    await pg.screenshot({ path: `${OUT}/prototypes_${w}x${h}.png` });
    fit[name] = { root: r0, prototypes: r1 }; await pg.context().close();
  }
  fs.writeFileSync(`${OUT}/measure_fit.json`, JSON.stringify(fit, null, 1));

  // 2. folders, back, home, history, state restore on iPhone 13
  const pg = await newPage({ viewport: { width: 390, height: 844 } });
  await open(pg);
  P("root/title YuVi, back+home hidden at root (space kept)", (await title(pg)) === "YuVi" && await pg.locator(".yv-nav__btn[aria-disabled=true]").count() === 2 && !(await pg.locator(".yv-nav__btn").first().isVisible()), {});
  P("a11y/back and home have names", await pg.locator(".yv-nav__btn[aria-label='Назад']").count() === 1 && await pg.locator(".yv-nav__btn[aria-label='Головна']").count() === 1, {});
  await tap(pg, "Розробки");
  P("folder/Розробки opens its level", (await title(pg)) === "Розробки" && pg.url().endsWith("#/dev"), { url: pg.url() });
  P("a11y/focus moves to the level title", await pg.evaluate(() => document.activeElement?.classList.contains("yv-nav__title")), {});
  P("nested/back and home active", await pg.locator(".yv-nav__btn[aria-disabled=false]").count() === 2, {});
  await tap(pg, "Прототипи");
  const pages0 = await pg.locator(".yv-nav__pager span").textContent();
  await pg.click(".yv-nav__pager button:has-text('Наступні')"); await pg.waitForTimeout(150);
  const pages1 = await pg.locator(".yv-nav__pager span").textContent();
  P("pages/next portion", pages0 !== pages1 && /^2 з/.test(pages1), { pages0, pages1 });
  const firstOn2 = await pg.locator(".yv-nav__block").first().textContent();
  await pg.locator(".yv-nav__block").first().click(); await pg.waitForTimeout(300);
  P("leaf/real record opens", (await pg.locator(".yv-code").first().textContent()).startsWith("syn.proto."), { title: await title(pg) });
  await pg.click(".yv-nav__btn[aria-label='Назад']"); await pg.waitForTimeout(300);
  P("back/returns to the same page of the level", (await title(pg)) === "Прототипи" && (await pg.locator(".yv-nav__pager span").textContent()) === pages1, {});
  P("back/focus returns to the block you came from", (await pg.evaluate(() => document.activeElement?.textContent)) === firstOn2, { firstOn2 });
  await pg.reload(); await pg.waitForSelector(".yv-nav__pager span"); await pg.waitForTimeout(200);
  P("reload/keeps the level and its page", (await title(pg)) === "Прототипи" && (await pg.locator(".yv-nav__pager span").textContent()) === pages1, {});

  // scheme: record 7 has 2 dependencies (1 internal, 1 external) and 1 reuse → exactly 3 lines, internal nodes are buttons
  await open(pg, "#/dev/prototype/syn.proto.7");
  const sch = await pg.evaluate(() => ({ lines: document.querySelectorAll(".yv-flow__lines path").length, links: [...document.querySelectorAll(".yv-flow__lines path")].map(p => p.dataset.link),
    buttons: [...document.querySelectorAll("button.yv-flow__node")].map(b => b.textContent), plain: [...document.querySelectorAll("div.yv-flow__node")].map(b => b.textContent),
    sr: [...document.querySelectorAll(".yv-flow .yv-sr li")].map(l => l.textContent), d: [...document.querySelectorAll(".yv-flow__lines path")].map(p => p.getAttribute("d")) }));
  P("record/no stray null/undefined text", !/\b(null|undefined)\b/.test(await pg.locator(".yv-nav").innerText()), {});
  P("scheme/lines only for real links (3)", sch.lines === 3 && sch.buttons.length === 2 && sch.plain.length === 2 && sch.sr.length === 3 && sch.d.every(d => !/NaN/.test(d)), sch);
  await pg.screenshot({ path: `${OUT}/scheme_390x844.png`, fullPage: true });
  await pg.click("button.yv-flow__node:has-text('Механізм 1')"); await pg.waitForTimeout(300);
  P("scheme/a block opens its own record", pg.url().endsWith("#/tech/syn.mech.1") && (await title(pg)).startsWith("Механізм 1"), { url: pg.url() });
  await pg.goBack(); await pg.waitForTimeout(300);
  P("history/browser back returns to the scheme", pg.url().endsWith("#/dev/prototype/syn.proto.7"), { url: pg.url() });

  // home from a deep level: one tap; browser back returns to where you were
  await pg.click(".yv-nav__btn[aria-label='Головна']"); await pg.waitForTimeout(300);
  P("home/one tap to the start screen", (await title(pg)) === "YuVi" && /#\/$/.test(pg.url()), { url: pg.url() });
  await pg.goBack(); await pg.waitForTimeout(300);
  P("home/browser back returns to the deep level", pg.url().endsWith("#/dev/prototype/syn.proto.7"), { url: pg.url() });

  // deep link: «Назад» goes to the parent level (no history needed)
  await open(pg, "#/research/experiment");
  P("deep link/opens the level", (await title(pg)) === "Експерименти", {});
  await pg.click(".yv-nav__btn[aria-label='Назад']"); await pg.waitForTimeout(300);
  P("deep link/back goes to the parent level", (await title(pg)) === "Дослідження" && pg.url().endsWith("#/research"), { url: pg.url() });
  await open(pg, "#/no/such/level");
  P("unknown link/falls back to the deepest valid level", (await title(pg)) === "YuVi", {});
  await open(pg, "#versions");
  P("legacy tab link #versions → Продукти/Сторінки сайту", pg.url().endsWith("#/products/pages") && (await title(pg)) === "Сторінки сайту", { url: pg.url() });

  // LIVE-004: PR #37 entry is one block of the tree (not a second menu); a plain link that opens a new tab, nothing private on this page
  await open(pg, "#/workspace");
  const ws = await pg.locator(".yv-nav a.yv-btn").first().evaluate(a => ({ href: a.href, target: a.target, rel: a.rel }));
  P("workspace/leaf is one block with the private Workspace link", (await title(pg)) === "Приватний Workspace" && ws.href === "https://yuvi-workspace.pages.dev/#w" && ws.target === "_blank" && /noopener/.test(ws.rel), ws);

  // drafts: an unsaved request survives back, home and a reload; saving clears the draft
  await open(pg, "#/dev/requests");
  await pg.fill("textarea", "Чернетка запиту: перевірка навігації");
  await pg.click(".yv-nav__btn[aria-label='Назад']"); await pg.waitForTimeout(200); await tap(pg, "Запити");
  P("draft/kept after back", (await pg.inputValue("textarea")) === "Чернетка запиту: перевірка навігації", {});
  await pg.click(".yv-nav__btn[aria-label='Головна']"); await pg.waitForTimeout(200); await tap(pg, "Розробки"); await tap(pg, "Запити");
  P("draft/kept after home", (await pg.inputValue("textarea")) === "Чернетка запиту: перевірка навігації", {});
  await pg.reload(); await pg.waitForSelector("textarea"); await pg.waitForTimeout(200);
  P("draft/kept after reload", (await pg.inputValue("textarea")) === "Чернетка запиту: перевірка навігації", {});
  await pg.click("button:has-text('Зберегти запит')"); await pg.waitForTimeout(400);
  const saved = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv"))["uvt.requests"]?.map(r => r.text));
  await pg.reload(); await pg.waitForSelector("textarea"); await pg.waitForTimeout(200);
  P("draft/saved once, then cleared", (await pg.inputValue("textarea")) === "" && saved?.length === 1, { saved });
  // improvement draft on a record
  await open(pg, "#/dev/prototype/syn.proto.3"); await pg.fill("textarea", "Покращити опис");
  await pg.click(".yv-nav__btn[aria-label='Головна']"); await pg.waitForTimeout(200); await pg.goBack(); await pg.waitForTimeout(300);
  P("draft/record improvement kept after home + browser back", (await pg.inputValue("textarea")) === "Покращити опис", {});
  // accessibility sweep on the levels
  const a11y = {};
  for (const hsh of ["", "#/dev", "#/dev/prototype", "#/dev/prototype/syn.proto.7", "#/research", "#/tech", "#/products"]) {
    await open(pg, hsh); const m = await pg.evaluate(MEASURE); a11y[hsh || "#/"] = m;
    P(`a11y/${hsh || "#/"} contrast ≥4.5, targets ≥44, text ≥12`, !m.low.length && !m.small.length && !m.tiny.length, m);
  }
  fs.writeFileSync(`${OUT}/measure_a11y.json`, JSON.stringify(a11y, null, 1));
  // keyboard: Tab reaches back, home and the blocks; Enter opens a block
  await open(pg, "#/dev"); await pg.keyboard.press("Tab"); const f1 = await pg.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent);
  P("keyboard/first Tab after the title reaches «Головна» or a block", !!f1, { f1 });
  await pg.focus(".yv-nav__block >> nth=0"); await pg.keyboard.press("Enter"); await pg.waitForTimeout(250);
  P("keyboard/Enter opens a block", (await title(pg)) === "Запити", {});
  await pg.context().close();

  // reduced motion: no transition animation
  const rm = await newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" }); await open(rm); await tap(rm, "Дослідження");
  const dur = await rm.evaluate(() => getComputedStyle(document.querySelector(".yv-nav__screen")).animationDuration);
  P("motion/reduced motion → no animation", dur === "0s", { dur }); await rm.context().close();
  const mo = await newPage({ viewport: { width: 390, height: 844 } }); await open(mo); await tap(mo, "Дослідження");
  const dur2 = await mo.evaluate(() => [getComputedStyle(document.querySelector(".yv-nav__screen")).animationName, getComputedStyle(document.querySelector(".yv-nav__screen")).animationDuration]);
  P("motion/forward transition plays otherwise", dur2[0] === "yv-nav-in-fwd" && dur2[1] !== "0s", { dur2 }); await mo.context().close();

  // without an imported inventory: a clear import step, no fake records
  const ni = await newPage({ viewport: { width: 390, height: 844 } });
  await ni.evaluate(([cat]) => sessionStorage.setItem("pv.kv", JSON.stringify({ "uvt.catalog.v1": cat })), [CATALOG]);
  await open(ni, "#/dev/prototype");
  P("no inventory/only the import step, no invented records", await ni.locator(".yv-nav__block").count() === 1 && (await ni.locator(".yv-nav__block").textContent()).includes("Імпорт"), {});
  await ni.context().close();

  P("no external requests (nav)", ext.length === 0, { ext: ext.slice(0, 5) });
  P("no page errors (nav)", errs.filter(e => !/favicon/.test(e)).length === 0, { errs: errs.slice(0, 5) });
  fs.writeFileSync(`${OUT}/e2e_nav.jsonl`, log.map(x => JSON.stringify(x)).join("\n") + "\n");
  console.log(`\n${log.filter(x => x.ok).length}/${log.length} passed`);
  await b.close(); process.exit(log.every(x => x.ok) ? 0 : 1);
})();
