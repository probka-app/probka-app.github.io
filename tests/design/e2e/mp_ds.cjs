const { chromium, devices } = require("playwright"); const fs = require("fs");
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

(async () => { const b = await chromium.launch(); const out = {};
  for (const [name, url] of [["own", "http://127.0.0.1:8766/mp/price-guard/"], ["ds", "http://127.0.0.1:8765/mp/price-guard/"]]) {
    const ctx = await b.newContext({ ...devices["iPhone 13"] }); const p = await ctx.newPage(); const ext = [];
    p.on("request", r => { if (!r.url().startsWith(url.slice(0, 22))) ext.push(r.url()); });
    await p.goto(url); await p.screenshot({ path: `${process.env.OUT || "/tmp/yvtest/r2"}/mp_price-guard_${name}_start.png` });
    const m0 = await p.evaluate(MEASURE);
    await p.click("#demo"); await p.check("#uah"); await p.click("#run"); await p.waitForSelector("#step-result:not([hidden])"); await p.waitForTimeout(200);
    await p.screenshot({ path: `${process.env.OUT || "/tmp/yvtest/r2"}/mp_price-guard_${name}_result.png`, fullPage: true });
    const m1 = await p.evaluate(MEASURE);
    const pal = await p.evaluate(() => { const set = new Set(); for (const e of document.querySelectorAll("body *")) { const s = getComputedStyle(e); for (const k of ["color", "backgroundColor", "borderTopColor"]) if (!/rgba\(0, 0, 0, 0\)/.test(s[k])) set.add(s[k]); } return [...set]; });
    out[name] = { start: { minRatio: m0.minRatio, low: m0.low, small: m0.small.filter(x => !x.inline) }, result: { minRatio: m1.minRatio, low: m1.low.slice(0, 6), small: m1.small.filter(x => !x.inline) }, colours: pal, ext };
    console.log(name, "start min", m0.minRatio, "low", m0.low.length, "small", m0.small.filter(x => !x.inline).length, "| result min", m1.minRatio, "low", m1.low.length, "small", m1.small.filter(x => !x.inline).length, "| colours", pal.length, "| ext", ext.length);
    await ctx.close(); }
  fs.writeFileSync(`${process.env.OUT || "/tmp/yvtest/r2"}/mp_price-guard_measure.json`, JSON.stringify(out, null, 1)); await b.close(); })();
