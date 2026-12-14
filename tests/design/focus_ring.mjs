// PERCEPTION-AUDIT-002 (F13): the blue frames around titles. Real browser proof, not a string match:
// a heading focused by script (tabindex="-1", after a route change) draws NO ring of any kind (outline, box-shadow, pixels),
// even when the browser's focus-visible heuristic is on (last input was the keyboard); every control still draws one.
// Negative control: the DS as it was in candidate .3 (git: 84c53d2, before this fix) must show the ring, so the check can see
// what it claims to exclude.
// Run: node tests/design/focus_ring.mjs   (Chromium; NOT a proof for Safari, which is checked on the owner's iPhone)
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("../..", import.meta.url).pathname, css = (f) => readFileSync(ROOT + "s/assets/ds/" + f, "utf8");
const old = (f) => execFileSync("git", ["-C", ROOT, "show", "84c53d2:s/assets/ds/" + f], { encoding: "utf8" });
const page = (now) => `<!doctype html><html class="ap-root"><style>${css("tokens.css")}${now ? css("components.css") + css("aperture.css") : old("components.css") + old("aperture.css")}
body{margin:0;background:#000;padding:40px}</style><body><button id="b">x</button><h1 id="t" tabindex="-1" style="font:400 18px sans-serif;color:#edf0f5;display:inline-block;padding:4px 10px">Розробки</h1>
<a class="ap-item" id="i" href="#x" style="display:inline-block;padding:10px">Рішення</a>
<h1 id="n" class="yv-nav__title" tabindex="-1">Назва</h1></body></html>`;
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 390, height: 300 } });
const probe = async (withAperture) => {
  await p.setContent(page(withAperture)); await p.focus("#b"); await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab"); // keyboard modality on
  const out = {};
  for (const id of ["t", "n"]) { await p.evaluate((x) => document.getElementById(x).focus(), id);
    out[id] = await p.evaluate((x) => { const e = document.getElementById(x), c = getComputedStyle(e); return { fv: e.matches(":focus-visible"), outline: c.outlineStyle, shadow: c.boxShadow }; }, id);
    const box = await p.locator("#" + id).boundingBox(), png = await p.screenshot({ clip: { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 } });
    out[id].blue = await p.evaluate(async (u) => { const i = new Image(); await new Promise((r) => { i.onload = r; i.src = "data:image/png;base64," + u; });
      const c = new OffscreenCanvas(i.width, i.height), g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, i.width, i.height).data; let n = 0;
      for (let k = 0; k < d.length; k += 4) if (d[k + 2] > 150 && d[k + 2] - d[k] > 60) n++; return n; }, png.toString("base64")); }
  await p.focus("#b"); await p.keyboard.press("Tab");
  out.control = await p.evaluate(() => { const e = document.activeElement, c = getComputedStyle(e); return { id: e.id, outline: c.outlineStyle, w: c.outlineWidth, shadow: c.boxShadow }; });
  return out;
};
const on = await probe(true), off = await probe(false); await b.close();
const quiet = (x) => x.outline === "none" && x.shadow === "none" && x.blue === 0;
const pass = quiet(on.t) && quiet(on.n) && on.control.id === "i" && (on.control.outline !== "none" || on.control.shadow !== "none")
  && (!quiet(off.t) || !quiet(off.n)); // negative control: without the rule a ring is visible
console.log(JSON.stringify({ test: "programmatic heading focus draws no ring; controls keep one (Chromium)", now: on, negative_control_candidate_3: off, result: pass ? "PASS" : "FAIL" }));
process.exit(pass ? 0 : 1);
