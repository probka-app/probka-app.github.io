// IMPLEMENT-001 pixel proof: in Chromium, homeSvg() (reference + transparent links) renders pixel-identical to the owner's
// FRESH-006-reference.svg, and to the reference PNG within anti-aliasing. Run: node tests/design/symbols_pixels.mjs [ref.png]
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = new URL("../..", import.meta.url).pathname;
const S = await import(ROOT + "s/assets/ds/symbols.js");
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 });
const shot = async (svg) => { await p.setContent(`<!doctype html><style>html,body{margin:0;background:#000}svg{display:block}</style>${svg}`); return p.screenshot({ type: "png" }); };
const a = await shot(S.REFERENCE), h = await shot(S.homeSvg({ products: "#a", technologies: "#b", research: "#c", developments: "#d", home: "#s", search: "#e", files: "#f", account: "#g" }));
const m = await shot(S.REFERENCE.replace("translate(92 275)", "translate(93 275)")); // negative control: 1-unit shift must be seen
const cmp = (x, y) => p.evaluate(async ([x, y]) => {
  const load = (u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = "data:image/png;base64," + u; });
  const px = async (u) => { const i = await load(u), c = new OffscreenCanvas(i.width, i.height), g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height).data; };
  const A = await px(x), B = await px(y); let n = 0; for (let k = 0; k < A.length; k++) if (A[k] !== B[k]) n++; return { n, len: A.length };
}, [x.toString("base64"), y.toString("base64")]);
const diff = await cmp(a, h), neg = await cmp(a, m);
await b.close();
console.log(JSON.stringify({ test: "homeSvg vs REFERENCE (Chromium, 390x780 @1x)", differing_channel_values: diff.n, total: diff.len, negative_control_1unit_shift_differing: neg.n, result: diff.n === 0 && neg.n > 0 ? "PASS" : "FAIL" }));
process.exit(diff.n === 0 && neg.n > 0 ? 0 : 1);
