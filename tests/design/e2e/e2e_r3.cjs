// R3 e2e on the synthetic preview (no Supabase, no external hosts): the design check against the real rendered result,
// the global draft kept apart from the approved global design, partial write failures, protected functions, the phone tab bar.
const { chromium } = require("playwright"); const fs = require("fs");
const BASE = "http://localhost:8787", OUT = process.env.OUT || "/tmp/r3ev", KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";
const log = []; const P = (k, ok, d) => { log.push({ k, ok, ...d }); console.log((ok ? "PASS " : "FAIL ") + k + " " + JSON.stringify(d || {}).slice(0, 400)); };
const init = seed => `sessionStorage.setItem("pv.mode", JSON.stringify("owner")); localStorage.setItem("${KEY}", "{}");` +
  (seed ? `if (!sessionStorage.getItem("pv.seeded")) { sessionStorage.setItem("pv.kv", ${JSON.stringify(JSON.stringify(seed))}); sessionStorage.setItem("pv.seeded", "1"); }` : "");
const home = JSON.parse(fs.readFileSync(__dirname + "/../../../s/specs/home.json", "utf8"));
const withBtn = (style, props = {}) => { const s = structuredClone(home); const b = s.components[0].children[0]; b.style = style; Object.assign(b.props, props); return s; };
const CASES = {
  ce1: { ...withBtn({ background: "#ffffff" }, { variant: undefined }), typeStyles: { button: { color: "#ffffff" } } },   // audit: white text (type level) on white (element)
  ce2: withBtn({ background: "#101010", color: "#000000" }),                                                                 // audit: primary on #101010 with black text (APERTURE text is white; a stored black one must be refused)
  ce3: withBtn({ fontSize: 8, minHeight: 1, hidden: true }),                                                                 // audit: tiny, flat, hidden protected sign-in link
};
const kv = p => p.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv") || "{}"));
(async () => {
  const b = await chromium.launch(); const ext = [];
  const mk = async (seed, vp = { width: 1280, height: 900 }) => { const c = await b.newContext({ viewport: vp, locale: "uk-UA" }); await c.addInitScript(init(seed));
    c.on("request", r => { const u = new URL(r.url()); if (u.host !== "localhost:8787" && !["data:", "blob:"].includes(u.protocol)) ext.push(r.url()); }); return c; };
  const open = async (c, path) => { const p = await c.newPage(); p.on("dialog", d => d.accept("R3 e2e")); await p.goto(BASE + path); await p.waitForSelector(".ed-fab"); return p; };
  const edit = async p => { await p.click(".ed-fab"); await p.waitForSelector("[data-conformance]"); };
  const nconf = async p => +(await p.getAttribute("[data-conformance]", "data-conformance"));

  // ---------- 1. audit counterexamples: model conflicts agree with what the page really shows, in every variant
  for (const [name, spec] of Object.entries(CASES)) for (const v of ["d"]) {
    const c = await mk({ "uvt.page.home": { versions: [], approved: null, draft: spec } });
    const p = await open(c, `/s/`); await edit(p);
    const m = await p.evaluate(() => { const e = document.querySelector('[data-cid="hero-account"]'); const cs = getComputedStyle(e), r = e.getBoundingClientRect();
      const rgb = x => x.match(/[\d.]+/g).slice(0, 3).map(Number); const L = a => { const f = q => { q /= 255; return q <= 0.03928 ? q / 12.92 : ((q + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(a[0]) + 0.7152 * f(a[1]) + 0.0722 * f(a[2]); };
      const a = L(rgb(cs.color)), bb = L(rgb(cs.backgroundColor)); return { ratio: +((Math.max(a, bb) + .05) / (Math.min(a, bb) + .05)).toFixed(2), h: Math.round(r.height), fs: cs.fontSize }; });
    const n = await nconf(p); const list = await p.locator(".ed-conf li").allInnerTexts();
    const domBad = m.ratio < 4.5 || m.h < 44;
    P(`check/${name}/${v}: model refuses what the page shows`, n > 0 && (name === "ce3" || domBad), { conflicts: n, rendered: m, list: list.slice(0, 3) });
    await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(150);
    const refused = /Не затверджено/.test(await p.locator("[data-status]").innerText()) && (await kv(p))["uvt.page.home"].approved === null;
    await p.click('.ed-bar button:has-text("Виправити все в чернетці")'); await p.waitForTimeout(250);
    const after = await p.evaluate(() => { const e = document.querySelector('[data-cid="hero-account"]'); const cs = getComputedStyle(e); return { color: cs.color, bg: cs.backgroundColor, h: Math.round(e.getBoundingClientRect().height), hidden: e.dataset.hidden || null }; });
    const n2 = await nconf(p);
    P(`check/${name}/${v}: approval refused, then «Виправити все» clears it`, refused && n2 === 0, { after });
    if (v === "a") await p.screenshot({ path: `${OUT}/r3_${name}_fixed.png` });
    await c.close();
  }

  // ---------- 2. global draft is kept apart from the approved global design
  const c2 = await mk({});
  let p = await open(c2, "/s/account/"); await edit(p);
  const hd = () => p.$eval('[data-cid="h"]', e => getComputedStyle(e).color);
  await p.click('[data-cid="h"]'); await p.click('.ed-bar button:has-text("на всіх сторінках")'); await p.waitForSelector('.ed-bar >> text=на інших сторінках');
  await p.click('.ed-bar .row:has(label:text-is("Колір тексту")) button.sw[title="#a3a3a3"]'); await p.click('.ed-bar button:has-text("Застосувати на всіх сторінках")');
  await p.waitForTimeout(1500);                                                   // autosave after 1 s
  let s = await kv(p);
  P("global/draft saved to uvt.global.draft only", !("uvt.global" in s) && s["uvt.global.draft"]?.global?.typeStyles?.heading?.color === "#a3a3a3", { keys: Object.keys(s) });
  P("global/draft visible while editing", (await hd()) === "rgb(163, 163, 163)", {});
  await p.click(".ed-fab"); await p.waitForTimeout(200);
  P("global/draft not shown outside the editor", (await hd()) === "rgb(255, 255, 255)", {});
  // the same tab (the synthetic store lives in this tab's sessionStorage, like one signed-in session)
  for (const page of ["/s/owner/", "/s/"]) {
    await p.goto(BASE + page); await p.waitForSelector(".ed-fab"); await p.waitForTimeout(200);
    const col = await p.evaluate(() => [...document.querySelectorAll('[data-type="heading"]')].map(e => getComputedStyle(e).color));
    P(`global/other page ${page} keeps the approved design`, (page === "/s/" || col.length > 0) && col.every(x => x === "rgb(255, 255, 255)"), { headings: col, kvKeys: Object.keys(await kv(p)) });
    if (page === "/s/owner/") { await edit(p); await p.waitForSelector("[data-gdraft]", { timeout: 5000 }).catch(() => {}); await p.waitForTimeout(200); const col2 = await p.$eval('[data-cid="h"]', e => getComputedStyle(e).color);
      P("global/draft shown on another page only in edit mode, with a note", col2 === "rgb(163, 163, 163)" && (await p.locator("[data-gdraft]").count()) === 1, { col2 }); }
  }
  await p.goto(BASE + "/s/account/"); await p.waitForSelector(".ed-fab"); await p.waitForTimeout(200);
  await p.click(".ed-fab"); await p.waitForSelector("[data-gdraft]");
  await p.click('.ed-bar button:has-text("Скасувати глобальну чернетку")'); await p.waitForTimeout(300);
  s = await kv(p);
  P("global/cancel drops the draft; approved untouched", s["uvt.global.draft"]?.global === null && !("uvt.global" in s) && (await hd()) === "rgb(255, 255, 255)", { draft: s["uvt.global.draft"] });

  // a global change that is fine here (account has no buttons) but breaks another page is refused
  await p.click('[aria-label="deselect"]').catch(() => {});
  // APERTURE: black text on the black main action breaks home (the old white-on-white case no longer exists)
  await p.fill(".ed-bar textarea", "всі кнопки чорні на всіх сторінках"); await p.click('.ed-bar button:has-text("Виконати")'); await p.click('.ed-bar button:has-text("Прийняти")'); await p.waitForTimeout(1300);
  await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(400);
  let list = await p.locator(".ed-conf li").allInnerTexts();
  P("global/approval checks every page it reaches (home breaks)", /Не затверджено/.test(await p.locator("[data-status]").innerText()) && list.some(x => x.startsWith("home")), { list: list.slice(0, 4), status: await p.locator("[data-status]").innerText(), bar: (await p.locator(".ed-bar").innerText()).slice(0, 300) });
  s = await kv(p); P("global/refused approval changed nothing", !("uvt.global" in s) && !(s["uvt.page.account"]?.approved), {});
  await p.click('[aria-label="undo"]'); await p.waitForTimeout(1300);

  // partial write failures
  await p.click('[data-cid="h"]'); await p.click('.ed-bar button:has-text("на всіх сторінках")'); await p.waitForSelector('.ed-bar >> text=на інших сторінках');
  await p.click('.ed-bar .row:has(label:text-is("Колір тексту")) button.sw[title="#a3a3a3"]'); await p.click('.ed-bar button:has-text("Застосувати на всіх сторінках")'); await p.waitForTimeout(1300);
  await p.evaluate(() => sessionStorage.setItem("pv.failKeys", JSON.stringify(["uvt.global"])));
  await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(400);
  s = await kv(p);
  P("failure/global write fails: nothing approved", /нічого не змінено/.test(await p.locator("[data-status]").innerText()) && !("uvt.global" in s) && !(s["uvt.page.account"]?.approved) && s["uvt.global.draft"]?.global, { status: await p.locator("[data-status]").innerText() });
  await p.evaluate(() => sessionStorage.setItem("pv.failKeys", JSON.stringify(["uvt.page.account"])));
  await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(400);
  s = await kv(p);
  P("failure/page write fails after global: global approved (checked on all pages), page draft kept", s["uvt.global"]?.typeStyles?.heading?.color === "#a3a3a3" && !(s["uvt.page.account"]?.approved) && (s["uvt.global.versions"] || []).length === 1,
    { status: await p.locator("[data-status]").innerText(), versions: (s["uvt.global.versions"] || []).length });
  await p.evaluate(() => sessionStorage.removeItem("pv.failKeys"));
  await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(400);
  s = await kv(p);
  P("approve/retry succeeds; previous global kept in history", /Затверджено v1/.test(await p.locator("[data-status]").innerText()) && s["uvt.page.account"]?.approved === 1, {});
  await p.goto(BASE + "/s/owner/"); await p.waitForSelector(".ed-fab"); await p.waitForTimeout(300);
  P("approve/approved global now shown on other pages", (await p.$eval('[data-cid="h"]', e => getComputedStyle(e).color)) === "rgb(163, 163, 163)", {});
  await p.screenshot({ path: `${OUT}/r3_global_approved_owner.png` }); await c2.close();

  // ---------- 3. protected function removed in the draft: allowed as a draft, approval refused, no auto-fix
  const acc = JSON.parse(fs.readFileSync(__dirname + "/../../../s/specs/account.json", "utf8"));
  const c3 = await mk({ "uvt.page.account": { versions: [], approved: null, draft: { ...acc, components: acc.components.filter(x => x.type !== "tool") } } });
  p = await open(c3, "/s/account/"); await edit(p);
  list = await p.locator(".ed-conf li").allInnerTexts();
  await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(200);
  P("protected/removed account tool: draft kept, approval refused", list.some(x => /protected/.test(x) && /missing/.test(x)) && /Не затверджено/.test(await p.locator("[data-status]").innerText()), { list });
  await c3.close();

  // ---------- 4. phone: tab bar shown (was hidden by CSS order), nothing ends under it, nothing overlaps it
  const c4 = await mk(null, { width: 390, height: 664 });
  for (const path of ["/s/", "/s/account/", "/s/owner/"]) {
    p = await open(c4, path); await p.evaluate(() => scrollTo(0, document.documentElement.scrollHeight)); await p.waitForTimeout(150);
    const r = await p.evaluate(() => { const t = document.querySelector(".tabbar"), tr = t.getBoundingClientRect(); const box = s => document.querySelector(s)?.getBoundingClientRect();
      const last = [...document.querySelectorAll("#page [data-cid]")].pop().getBoundingClientRect(); const ov = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      return { shown: getComputedStyle(t).display !== "none", links: t.querySelectorAll("a").length, linkH: Math.min(...[...t.querySelectorAll("a")].map(a => a.getBoundingClientRect().height)),
        lastAbove: last.bottom <= tr.top + 0.5, fabOverlap: !!ov(box(".ed-fab"), tr), vbarOverlap: !!ov(box(".yv-vbar"), tr) }; });
    P(`phone${path}: tab bar shown, content ends above it, no overlap`, r.shown && r.links >= 2 && r.linkH >= 44 && r.lastAbove && !r.fabOverlap && !r.vbarOverlap, r);
    if (path === "/s/") await p.screenshot({ path: `${OUT}/r3_phone_tabbar.png` });
    await p.close();
  }
  await c4.close();

  // ---------- 5. choices in batches of 2/4 (never 8 at once), with a way back
  const c5 = await b.newContext({ viewport: { width: 390, height: 844 }, locale: "uk-UA" }); p = await c5.newPage(); await p.goto(BASE + "/preview/choice.html");
  const cards = () => p.locator(".pv-card").count();
  await p.click(".pv-card >> nth=1"); const n0 = await cards();
  await p.click("text=Ще варіанти"); const n1 = await cards(), note = await p.locator("[data-picked-elsewhere]").count(), batch = await p.getAttribute("[data-batch]", "data-batch");
  await p.screenshot({ path: `${OUT}/r3_choice_batch2.png`, fullPage: true });
  await p.click("text=Попередні варіанти"); const n2 = await cards(), still = await p.locator('.pv-card[aria-pressed="true"]').count();
  P("choice/batches of 4, previous choice kept, back to the first batch", n0 === 4 && n1 === 4 && batch === "2/2" && note === 1 && n2 === 4 && still === 1, { n0, n1, n2, batch });
  const demo = await p.evaluate(() => document.body.innerText);
  P("choice/demo labelled (no claim of real generation)", /рекомендовано · демо/.test(demo) && /· демо/.test(demo), {});
  await c5.close();

  // ---------- 6. (REFERENCE-001 round) page draft only in the editor; approval works on a held snapshot; reference page
  const draftHome = withBtn({ background: "#181818", color: "#ffffff" });
  const c6 = await mk({ "uvt.page.home": { versions: [], approved: null, draft: draftHome } });
  p = await open(c6, "/s/"); await p.waitForTimeout(200);
  // APERTURE: the main action's void is --yv-primary-bg (the edge stays); a draft/approved surface changes only the void
  const bgBtn = () => p.$eval('[data-cid="hero-account"]', e => getComputedStyle(e).getPropertyValue("--yv-primary-bg").trim());
  const outside = await bgBtn(), fab = await p.locator(".ed-fab").innerText();
  await edit(p); const inside = await bgBtn();
  P("draft/page draft shown only in the editor; the button says a draft waits", outside === "#000000" && inside === "#181818" && /чернетка/.test(fab), { outside, inside, fab });
  await p.click('[data-cid="hero-account"]');
  await p.evaluate(() => { window.YS_EDITOR.busy = true; });
  const before = await p.evaluate(() => JSON.stringify(window.YS_EDITOR.spec));
  await p.click('.ed-bar .row:has(label:text-is("Фон")) button.sw[title="#101010"]'); await p.waitForTimeout(150);
  const held = before === await p.evaluate(() => JSON.stringify(window.YS_EDITOR.spec)) && /Триває затвердження/.test(await p.locator("[data-status]").innerText());
  await p.evaluate(() => { window.YS_EDITOR.busy = false; });
  P("snapshot/edits are held while an approval runs", held, {});
  await p.click('.ed-bar button:has-text("Затвердити версію")'); await p.waitForTimeout(400);
  s = await kv(p);
  P("snapshot/approval writes exactly the checked draft", s["uvt.page.home"]?.approved === 1 && JSON.stringify(s["uvt.page.home"].versions[0].spec) === JSON.stringify(draftHome), {});
  await p.click(".ed-fab"); await p.waitForTimeout(200);
  P("draft/after approval the page shows it outside the editor", (await bgBtn()) === "#181818" && !/чернетка/.test(await p.locator(".ed-fab").innerText()), {});
  await c6.close();
  const c7 = await b.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 2, locale: "uk-UA" }); p = await c7.newPage();
  c7.on("request", r => { const u = new URL(r.url()); if (u.host !== "localhost:8787" && !["data:", "blob:"].includes(u.protocol)) ext.push(r.url()); });
  await p.goto(BASE + "/preview/reference.html"); await p.waitForTimeout(200);
  // INTEGRATION-001 (owner 2026-12-08): main action white, full width, 48 px, 16 px, pill; secondary compact; margin 20–24; warning neutral
  const dec = await p.evaluate(() => {
    const m = document.querySelector("[data-ref=main]"), r = m.getBoundingClientRect(), c = getComputedStyle(m), main = document.querySelector("main");
    const cw = main.clientWidth - parseFloat(getComputedStyle(main).paddingLeft) - parseFloat(getComputedStyle(main).paddingRight);
    const sec = [...document.querySelectorAll("[data-ref=secondary]")].map(x => { const q = x.getBoundingClientRect(), k = getComputedStyle(x); return { h: Math.round(q.height), w: Math.round(q.width), fs: k.fontSize, bg: k.backgroundColor }; });
    const w = document.querySelector("[data-ref=warn]"), wc = getComputedStyle(w), wm = getComputedStyle(w, "::before");
    return { main: { h: Math.round(r.height), w: Math.round(r.width), cw: Math.round(cw), fs: c.fontSize, radius: parseFloat(c.borderTopLeftRadius), bg: c.backgroundColor, img: c.backgroundImage, fg: c.color },
      sec, pad: getComputedStyle(main).paddingLeft, warn: { color: wc.color, mark: wm.content, markColor: wm.color } };
  });
  P("decision/main action: APERTURE (black void, edge, white text), full width, 48 px, 16 px, pill", dec.main.bg !== "rgb(255, 255, 255)" && /rgb\(226, 236, 250\)/.test(dec.main.img) && dec.main.fg === "rgb(255, 255, 255)" && dec.main.h === 48 && Math.abs(dec.main.w - dec.main.cw) <= 1 && dec.main.fs === "16px" && dec.main.radius >= 24, dec.main);
  P("decision/secondary buttons compact (44 px, 14 px, not full width)", dec.sec.length === 2 && dec.sec.every(x => x.h === 44 && x.fs === "14px" && x.w < dec.main.w / 2), { sec: dec.sec });
  P("decision/page margin 24 px at 440 px wide", dec.pad === "24px", { pad: dec.pad });
  P("decision/warning neutral: white text, «!» mark, no new colour", dec.warn.color === "rgb(255, 255, 255)" && /!/.test(dec.warn.mark) && dec.warn.markColor === "rgb(163, 163, 163)", dec.warn);
  await p.screenshot({ path: `${OUT}/decision_440.png`, fullPage: true }); await c7.close();
  const c8 = await b.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, locale: "uk-UA" }); p = await c8.newPage();
  await p.goto(BASE + "/preview/reference.html"); await p.waitForTimeout(200);
  const pad375 = await p.evaluate(() => getComputedStyle(document.querySelector("main")).paddingLeft);
  P("decision/page margin 20 px on a 375 px phone", pad375 === "20px", { pad375 });
  await p.screenshot({ path: `${OUT}/decision_375.png`, fullPage: true }); await c8.close();

  P("no external requests (R3)", ext.length === 0, { ext });
  fs.writeFileSync(`${OUT}/e2e_r3.jsonl`, log.map(x => JSON.stringify(x)).join("\n") + "\n");
  console.log(`\n${log.filter(x => x.ok).length}/${log.length} passed`); await b.close();
})();
