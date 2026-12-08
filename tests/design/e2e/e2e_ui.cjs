const { chromium } = require("playwright"); const fs = require("fs");
const BASE = "http://localhost:8787", OUT = process.env.OUT || "/tmp/yvtest/r2";
const log = []; const P = (k, ok, d) => { log.push({ k, ok, ...d }); console.log((ok ? "PASS " : "FAIL ") + k + " " + JSON.stringify(d || {}).slice(0, 300)); };
const MEASURE = () => {
  const lum = c => { const m = c.match(/[\d.]+/g).map(Number); const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = el => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; const m = b.match(/[\d.]+/g); if (m && (m.length < 4 || +m[3] > 0.5)) return b; } return "rgb(0,0,0)"; };
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const text = [], low = [];
  for (const e of document.querySelectorAll("body *")) {
    if (!vis(e) || e.closest("svg") || e.closest(".yv-vbar")) continue;
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own) { const s = getComputedStyle(e); const disabled = e.closest(":disabled,[aria-disabled=true]"); const r = ratio(s.color, bgOf(e)); text.push(r); if (r < 4.5 && !disabled) low.push({ el: e.className || e.tagName, txt: e.textContent.trim().slice(0, 30), c: s.color, bg: bgOf(e), r: +r.toFixed(2) }); }
    if (e.matches("input,textarea") && e.placeholder) { const c = getComputedStyle(e, "::placeholder").color; const r = ratio(c, bgOf(e)); text.push(r); if (r < 4.5) low.push({ el: "placeholder " + (e.className), c, bg: bgOf(e), r: +r.toFixed(2) }); }
  }
  const small = []; let targets = 0;
  for (let e of document.querySelectorAll("button,a,input,select,textarea,summary,label[for]")) {
    if (e.closest(".yv-vbar")) continue;
    if (e.matches("input[type=radio],input[type=checkbox]") && getComputedStyle(e).opacity === "0") continue;   // hidden input: its label is the target
    if (e.matches("label[for]") && !document.getElementById(e.htmlFor)?.matches("input[type=radio],input[type=checkbox]")) continue;
    if (!vis(e)) continue;
    const inline = e.matches("a") && getComputedStyle(e).display === "inline" && e.closest("p,li");
    const r = e.getBoundingClientRect(); targets++;
    if (r.height < 44 - 0.5 || r.width < 24) small.push({ el: e.tagName + "." + e.className, txt: (e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 24), h: Math.round(r.height), w: Math.round(r.width), inline: !!inline });
  }
  return { texts: text.length, minRatio: +Math.min(...text).toFixed(2), low, targets, small };
};
(async () => {
  const b = await chromium.launch(); const ext = [];
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  ctx.on("request", r => { const u = new URL(r.url()); if (!["localhost:8787"].includes(u.host) && !u.protocol.startsWith("data") && !u.protocol.startsWith("blob")) ext.push(r.url()); });
  const pg = await ctx.newPage(); const errs = []; pg.on("pageerror", e => errs.push(e.message)); pg.on("console", m => { if (m.type() === "error") errs.push(m.text()); });
  // 1. component gallery, 4 variants x 3 surfaces
  const meas = {};
  for (const v of ["a", "b", "c", "d"]) {
    await pg.goto(`${BASE}/preview/components.html?yv=${v}`); await pg.waitForTimeout(300);
    await pg.evaluate(() => document.querySelectorAll("details").forEach(d => d.open = true));
    const m = await pg.evaluate(MEASURE); meas[v] = m;
    P(`components/${v}/contrast>=4.5`, m.low.length === 0, { texts: m.texts, min: m.minRatio, low: m.low.slice(0, 5) });
    const real = m.small.filter(x => !x.inline);
    P(`components/${v}/targets>=44`, real.length === 0, { targets: m.targets, small: real.slice(0, 6), inlineLinks: m.small.filter(x => x.inline).length });
    await pg.screenshot({ path: `${OUT}/components_${v}.png`, fullPage: true });
  }
  fs.writeFileSync(`${OUT}/measure_components.json`, JSON.stringify(meas, null, 1));
  // 2. choice flow (same example in A-D), 390x664 fit check
  const cm = {};
  for (const v of ["a", "b", "c", "d"]) {
    await pg.setViewportSize({ width: 390, height: 664 });
    await pg.goto(`${BASE}/preview/choice.html?yv=${v}`); await pg.waitForTimeout(300);
    const g = await pg.evaluate(() => { const cs = [...document.querySelectorAll(".pv-card")].map(c => c.getBoundingClientRect()); const grid = document.querySelector(".pv-grid").getBoundingClientRect(); const pad = parseFloat(getComputedStyle(document.querySelector(".pv-choice")).paddingLeft);
      const st = getComputedStyle(document.querySelector(".pv-card"));
      return { cards: cs.length, cardW: Math.round(cs[0].width), cardH: Math.round(cs[0].height), gapX: Math.round(cs[1].left - cs[0].right), gridBottom: Math.round(grid.bottom), pageHeight: document.documentElement.scrollHeight, pagePad: pad, radius: st.borderRadius, bottomBarTop: Math.round(document.querySelector(".pv-bottom").getBoundingClientRect().top),
        freeArea: +(1 - cs.reduce((s, r) => s + r.width * r.height, 0) / (innerWidth * innerHeight)).toFixed(3) }; });
    g.fitsWithoutScroll = g.gridBottom <= g.bottomBarTop; cm[v] = g;
    P(`choice/${v}/4 cards fit on 390x664 above the bottom bar`, g.cards === 4 && g.fitsWithoutScroll, g);
    await pg.screenshot({ path: `${OUT}/choice_step1_${v}.png` });
    P(`choice/${v}/no stray "null"/"undefined" text`, !/\b(null|undefined)\b/.test(await pg.evaluate(() => document.body.innerText)), {});
    const m = await pg.evaluate(MEASURE); P(`choice/${v}/contrast+targets`, m.low.length === 0 && m.small.filter(x => !x.inline).length === 0, { min: m.minRatio, low: m.low.slice(0, 3), small: m.small.slice(0, 4) });
  }
  fs.writeFileSync(`${OUT}/measure_choice.json`, JSON.stringify(cm, null, 1));
  // full flow on D: details, more, delegate, pro, back + change, approve no/yes
  await pg.setViewportSize({ width: 390, height: 844 });
  await pg.goto(`${BASE}/preview/choice.html?yv=d`);
  await pg.click(".pv-card >> nth=1"); const det = await pg.locator(".pv-detail summary").textContent(); await pg.click(".pv-detail summary");
  P("choice/details shows pluses and minuses", (await pg.locator(".pv-detail li").count()) >= 2, { summary: det });
  await pg.click("text=Ще варіанти"); P("choice/more variants -> next batch of 4 (R3: never 8 at once)", (await pg.locator(".pv-card").count()) === 4, {});
  await pg.screenshot({ path: `${OUT}/choice_details_more_d.png`, fullPage: true });
  await pg.click("text=Доручити системі"); P("choice/delegate picks recommended", (await pg.locator('.pv-card[aria-pressed=true] .pv-rec').count()) === 1, {});
  await pg.click(".yv-seg label:has-text('Pro')"); P("choice/pro shows sliders", (await pg.locator(".pv-pro input[type=range]").count()) > 0, {});
  P("choice/pro hides delegate", (await pg.locator("text=Доручити системі").count()) === 0, {});
  await pg.screenshot({ path: `${OUT}/choice_pro_d.png`, fullPage: true });
  await pg.click(".yv-seg label:has-text('Simple')");
  await pg.click("text=Далі"); await pg.click(".pv-card >> nth=0"); await pg.click("text=Далі");
  P("choice/approval step", (await pg.locator("h1").textContent()).includes("Погодити"), {});
  await pg.screenshot({ path: `${OUT}/choice_approve_d.png`, fullPage: true });
  await pg.click("button[aria-label^='Змінити: Як показати']"); await pg.click(".pv-card >> nth=2");
  P("choice/back and change keeps next step + notice", (await pg.locator("[role=status]").count()) === 1, { note: await pg.locator("[role=status]").textContent().catch(() => null) });
  await pg.click("text=Далі"); await pg.click("text=Далі"); await pg.click(".pv-bottom >> text=Ні");
  P("choice/No -> pick what to change", (await pg.locator("text=Оберіть, що змінити").count()) === 1, {});
  await pg.click(".pv-sum button >> nth=1"); await pg.click("text=Далі"); await pg.click(".pv-bottom >> text=Так");
  P("choice/Yes -> approved locally", (await pg.locator("text=План погоджено").count()) === 1, {});
  // 3. start page
  await pg.goto(`${BASE}/preview/`); await pg.screenshot({ path: `${OUT}/start.png`, fullPage: true });
  const bt = await pg.locator("#build").innerText(); P("start/build.json shown (exact HEAD)", /HEAD [0-9a-f]{40}/.test(bt), { build: bt });
  P("no external requests (ui)", ext.length === 0, { ext });
  P("no page errors (ui)", errs.filter(e => !/favicon/.test(e)).length === 0, { errs: errs.slice(0, 5) });
  fs.writeFileSync(`${OUT}/e2e_ui.jsonl`, log.map(x => JSON.stringify(x)).join("\n") + "\n");
  console.log(`\n${log.filter(x => x.ok).length}/${log.length} passed`);
  await b.close();
})();
