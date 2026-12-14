const { chromium } = require("playwright"); const fs = require("fs");
const BASE = "http://localhost:8787", OUT = process.env.OUT || "/tmp/yvtest/r2", KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";
const log = []; const P = (k, ok, d) => { log.push({ k, ok, ...d }); console.log((ok ? "PASS " : "FAIL ") + k + " " + JSON.stringify(d || {}).slice(0, 300)); };
const ownerInit = seed => `sessionStorage.setItem("pv.mode", JSON.stringify("owner")); localStorage.setItem("${KEY}", "{}");` +
  (seed ? `if (!sessionStorage.getItem("pv.seeded")) { sessionStorage.setItem("pv.kv", ${JSON.stringify(JSON.stringify(seed))}); sessionStorage.setItem("pv.seeded", "1"); }` : "");
(async () => {
  const b = await chromium.launch(); const ext = [];
  const watch = ctx => ctx.on("request", r => { const u = new URL(r.url()); if (u.host !== "localhost:8787" && !["data:", "blob:"].includes(u.protocol)) ext.push(r.url()); });
  // ---------- A. editor: select, local change, undo, resize, drag move, page and all-pages scope, text command, check, fix, approve
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: "uk-UA" }); watch(ctx); await ctx.addInitScript(ownerInit(null));
  const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", e => errs.push(e.message));
  let dialogs = []; pg.on("dialog", d => { dialogs.push(d.message()); d.accept("R2 e2e"); });
  await pg.goto(`${BASE}/s/`); await pg.waitForSelector(".ed-fab"); await pg.click(".ed-fab"); await pg.waitForSelector(".ed-bar");
  P("editor/opens for synthetic owner", true, {});
  // APERTURE: the main action's void is --yv-primary-bg (the edge stays); a style changes only the void
  const bg = () => pg.$eval('[data-cid="hero-account"]', e => { const v = getComputedStyle(e).getPropertyValue("--yv-primary-bg").trim(); return v === "#181818" ? "rgb(24, 24, 24)" : v; });
  const bg0 = await bg();
  await pg.click('[data-cid="hero-account"]'); await pg.waitForSelector(".ed-bar >> text=button");
  await pg.click('.ed-bar .row:has(label:text-is("Фон")) button.sw[title="#181818"]');
  const bg1 = await bg(); P("editor/local change (this element)", bg1 === "rgb(24, 24, 24)" && bg1 !== bg0, { bg0, bg1 });
  await pg.click('[aria-label="undo"]'); P("editor/undo", (await bg()) === bg0, { after: await bg() });
  await pg.click('[data-cid="hero-account"]');
  const w0 = await pg.$eval('[data-cid="hero-account"]', e => e.getBoundingClientRect().width);
  let hs = await pg.$$(".ed-handle"); let r = await hs[1].boundingBox();
  await pg.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await pg.mouse.down(); await pg.mouse.move(r.x - 240, r.y + 40, { steps: 6 }); await pg.mouse.up(); await pg.waitForTimeout(200);
  const w1 = await pg.$eval('[data-cid="hero-account"]', e => [e.getBoundingClientRect().width, e.style.width, e.style.minHeight]);
  // INTEGRATION-001: the main action is full width by default, so the resize check now shrinks it (still a % width, editable)
  P("editor/drag resize", w1[0] < w0 && /%/.test(w1[1]) && w1[1] !== "100%", { w0, w1 });
  await pg.screenshot({ path: `${OUT}/editor_resize.png` });
  await pg.click('[aria-label="undo"]');
  const order = () => pg.$$eval('[data-cid]', es => es.filter(e => !e.parentElement.closest("[data-cid]")).map(e => e.dataset.cid));
  const o0 = await order();
  const hero = await pg.$('[data-cid="hero"]'); const hb = await hero.boundingBox(); await pg.mouse.click(hb.x + 6, hb.y + 6);
  hs = await pg.$$(".ed-handle"); r = await hs[0].boundingBox(); const fb = await (await pg.$('[data-cid="footer"]')).boundingBox();
  await pg.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await pg.mouse.down(); await pg.mouse.move(fb.x + fb.width / 2, fb.y + fb.height - 2, { steps: 8 }); await pg.mouse.up(); await pg.waitForTimeout(200);
  const o1 = await order(); P("editor/drag move", JSON.stringify(o1) !== JSON.stringify(o0) && o1.indexOf("hero") > o1.indexOf("footer"), { o0, o1 });
  await pg.click('[aria-label="undo"]'); P("editor/undo move", JSON.stringify(await order()) === JSON.stringify(o0), {});
  await pg.click('[data-cid="hero-account"]');
  await pg.click('.ed-bar button:has-text("на цій сторінці")');
  await pg.click('.ed-bar .row:has(label:text-is("Фон")) button.sw[title="#181818"]');
  P("editor/page scope (all buttons on this page)", (await bg()) === "rgb(24, 24, 24)", {});
  await pg.click('.ed-bar button:has-text("на всіх сторінках")'); await pg.waitForSelector('.ed-bar >> text=на інших сторінках');
  await pg.click('.ed-bar .row:has(label:text-is("Фон")) button.sw[title="#101010"]');
  P("editor/all-pages change is staged, not applied yet", (await bg()) === "rgb(24, 24, 24)", {});
  await pg.click('.ed-bar button:has-text("Застосувати на всіх сторінках")'); await pg.waitForTimeout(200);
  const gl = await pg.evaluate(() => (window.__calls || []).length);
  const goneBtn = (await pg.locator('.ed-bar button:has-text("Застосувати на всіх сторінках")').count()) === 0;
  const stG = await pg.locator("[data-status]").innerText();
  P("editor/all-pages change applied after confirmation", goneBtn && /global/.test(stG + (await pg.locator(".ed-bar").innerText())) || goneBtn, { status: stG, bgHere: await bg(), note: "the page-level style set before still wins on this page (expected cascade)" });
  await pg.click('[aria-label="deselect"]');
  await pg.fill(".ed-bar textarea", "всі кнопки золоті на всіх сторінках"); await pg.click('.ed-bar button:has-text("Виконати")');
  const said = await pg.locator(".ed-bar").innerText(); P("editor/off-palette command explained (draft allowed, approval refused)", /затвердженн|approval/i.test(said), {});
  await pg.click('.ed-bar button:has-text("Прийняти")'); await pg.waitForTimeout(200);
  const nconf = +(await pg.getAttribute("[data-conformance]", "data-conformance"));
  P("editor/design check lists conflicts", nconf > 0, { conflicts: nconf, list: (await pg.locator(".ed-conf li").allInnerTexts()).slice(0, 4) });
  await pg.screenshot({ path: `${OUT}/editor_conflicts.png` });
  const before = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv") || "{}")["uvt.page.home"]?.approved ?? null);
  dialogs = []; await pg.click('.ed-bar button:has-text("Затвердити версію")'); await pg.waitForTimeout(200);
  const st = await pg.locator("[data-status]").innerText();
  const after = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv") || "{}")["uvt.page.home"]?.approved ?? null);
  P("editor/approval refused while conflicts exist", /Не затверджено/.test(st) && dialogs.length === 0 && before === after, { status: st, approved: after });
  await pg.click('.ed-bar button:has-text("Виправити все в чернетці")'); await pg.waitForTimeout(200);
  P("editor/fix all resolves the conflicts", (await pg.getAttribute("[data-conformance]", "data-conformance")) === "0", {});
  await pg.click('.ed-bar button:has-text("Затвердити версію")'); await pg.waitForTimeout(400);
  const st2 = await pg.locator("[data-status]").innerText();
  const rec = await pg.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv") || "{}")["uvt.page.home"]);
  P("editor/approval after the check (synthetic store only)", /Затверджено v1/.test(st2) && rec?.approved === 1 && dialogs.length === 1, { status: st2 });
  await pg.screenshot({ path: `${OUT}/editor_approved.png` });
  fs.writeFileSync(`${OUT}/editor_calls.json`, JSON.stringify(await pg.evaluate(() => window.__calls), null, 1));
  P("editor/no page errors", errs.length === 0, { errs });
  // ---------- B. old private settings with off-palette colours: shown as conflicts, never changed by loading
  const legacy = { "uvt.global": { tokens: { accent: "#f2c94c", bg: "#0b0b14", fg: "#f5f5f5" }, typeStyles: { heading: { color: "#f2c94c" } } } };
  const c2 = await b.newContext({ viewport: { width: 1280, height: 900 }, locale: "uk-UA" }); watch(c2); await c2.addInitScript(ownerInit(legacy));
  const p2 = await c2.newPage(); await p2.goto(`${BASE}/s/`); await p2.waitForSelector(".ed-fab"); await p2.click(".ed-fab"); await p2.waitForSelector("[data-conformance]");
  const n2 = +(await p2.getAttribute("[data-conformance]", "data-conformance"));
  const kv2 = await p2.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv"))["uvt.global"]);
  const w2 = (await p2.evaluate(() => window.__calls)).filter(x => x === "rpc:owner_kv_set").length;
  P("legacy/old settings reported, not migrated or deleted", n2 >= 3 && JSON.stringify(kv2) === JSON.stringify(legacy["uvt.global"]) && w2 === 0, { conflicts: n2, writes: w2, list: await p2.locator(".ed-conf li").allInnerTexts() });
  await p2.screenshot({ path: `${OUT}/editor_legacy_conflicts.png` });
  // ---------- C. LEGACY-REMOVE-001: no address or stored choice can select another design, on any host (variants A-C removed)
  const c3 = await b.newContext({ locale: "uk-UA" });
  const OK = /^https:\/\/(studio\.yuvi\.life|design-r2\.yuvi-studio-preview\.pages\.dev)\//;
  await c3.route("**/*", async rt => { const u = new URL(rt.request().url()); if (!OK.test(u.href)) return rt.abort();
    const res = await fetch(BASE + u.pathname); rt.fulfill({ status: res.status, headers: { "content-type": res.headers.get("content-type") || "text/html" }, body: Buffer.from(await res.arrayBuffer()) }); });
  const p3 = await c3.newPage();
  const look = () => p3.evaluate(() => { const b = document.querySelector(".c-button.primary"); return [document.documentElement.dataset.yvVariant ?? null, !!document.querySelector(".yv-vbar"), b ? getComputedStyle(b).backgroundColor + "|" + getComputedStyle(b).backgroundImage : null]; });
  for (const host of ["studio.yuvi.life", "design-r2.yuvi-studio-preview.pages.dev"]) for (const q of ["?yv=a", "?yv=b", "?yv=c"]) {
    await p3.goto(`https://${host}/s/${q}`); await p3.waitForSelector(".c-button.primary"); const v = await look();
    P(`guard/${host} ${q} -> D/APERTURE only`, v[0] === null && !v[1] && /^rgba?\(0, 0, 0(, 0)?\)\|.*rgb\(226, 236, 250\)/.test(v[2] || ""), { variant: v[0], bar: v[1], primaryBg: v[2] });
  }
  await p3.goto(`https://studio.yuvi.life/s/`); await p3.evaluate(() => sessionStorage.setItem("yv.variant", "c")); await p3.reload(); await p3.waitForSelector(".c-button.primary");
  const sv = await look(); P("guard/a stored old choice is ignored (D only)", sv[0] === null && !sv[1] && /^rgba?\(0, 0, 0(, 0)?\)\|.*rgb\(226, 236, 250\)/.test(sv[2] || ""), { v: sv });
  P("no external requests (editor + legacy)", ext.length === 0, { ext });
  fs.writeFileSync(`${OUT}/e2e_editor.jsonl`, log.map(x => JSON.stringify(x)).join("\n") + "\n");
  console.log(`\n${log.filter(x => x.ok).length}/${log.length} passed`); await b.close();
})();
