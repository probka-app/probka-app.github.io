// Renders the APERTURE app icons from s/assets/ds/aperture-mark.svg (YUVI-DESIGN-APERTURE-004). One source, no hand-drawn copies.
//   node tools/aperture_icons.mjs <out-dir> [prefix]   → <prefix>180.png (apple-touch, full-bleed square: iOS draws its own corners),
//   <prefix>192.png / <prefix>512.png (any, rounded tile, transparent corners), <prefix>maskable.png (512, full-bleed), <prefix>32.png
// Uses the Chromium of the environment through Playwright; the output is checked by tools/check_legacy.py (APERTURE icon hashes).
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
const svg = readFileSync(fileURLToPath(new URL("../s/assets/ds/aperture-mark.svg", import.meta.url)), "utf8");
const out = process.argv[2] || "."; const pre = process.argv[3] ?? "aperture-"; mkdirSync(out, { recursive: true });
const square = svg.replace('rx="23"', 'rx="0"');
const jobs = [[180, square, "180"], [192, svg, "192"], [512, svg, "512"], [512, square, "maskable"], [32, svg, "32"]];
const b = await chromium.launch(); const p = await b.newPage({ deviceScaleFactor: 1 });
for (const [n, s, name] of jobs) {
  await p.setViewportSize({ width: n, height: n });
  await p.setContent(`<html><body style="margin:0;background:transparent">${s.replace('width="96" height="96"', `width="${n}" height="${n}"`)}</body></html>`);
  await p.locator("svg").screenshot({ path: `${out}/${pre}${name}.png`, omitBackground: true });
}
await b.close(); console.log("APERTURE icons written to", out);
