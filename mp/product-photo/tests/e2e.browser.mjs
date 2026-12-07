// Browser end-to-end check for YUVI-MP-002 (headless Chromium + Playwright; NOT real iPhone Safari).
// Usage: node mp/product-photo/tests/e2e.browser.mjs <out-dir>
// Needs Playwright available to `require` (pre-installed in the agent sandbox). Not part of `node --test`.
// Every test photo is synthetic, drawn inside the page; outputs are re-checked by an independent reader (python zipfile + PIL).
import { createRequire } from "node:module";
import http from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { execFileSync, execSync } from "node:child_process";
import { join, extname, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const OUT = resolve(process.argv[2] || "/tmp/pp-e2e");
await mkdir(OUT, { recursive: true });
const log = [];
const say = (...a) => { const s = a.join(" "); log.push(s); console.log(s); };
let failures = 0;
const check = (ok, what) => { say(ok ? "PASS" : "FAIL", what); if (!ok) failures++; };

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const requests = [];
const server = http.createServer(async (req, res) => {
  requests.push(req.url);
  const p = join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (req.url.startsWith("/__host")) {   // sandboxed iframe host, like Claude artifacts / the /t/ adapter
    res.writeHead(200, { "content-type": "text/html" });
    return res.end(`<!doctype html><body><iframe id=f sandbox="allow-scripts" style="width:390px;height:800px" src="/mp/product-photo/index.html"></iframe>
<script>window.msgs=[];addEventListener("message",e=>{window.msgs.push(typeof e.data)})</script>`);
  }
  try {
    const b = await readFile(p.endsWith("/") ? p + "index.html" : p);
    res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream", "access-control-allow-origin": "*" }); res.end(b);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ["--enable-precise-memory-info"] });

// RSS sampler for all chromium processes (rough proxy for memory pressure; iPhone limits are different)
let peakRss = 0, peakRenderer = 0, sampling = false;
async function sampleRss() {
  sampling = true; peakRss = 0; peakRenderer = 0;
  while (sampling) {
    try { const kb = execSync("ps -eo rss=,args= | grep -i -E 'chrom|headless_shell' | grep -v grep || true").toString().split("\n").reduce((a, x) => a + (parseInt(x) || 0), 0); peakRss = Math.max(peakRss, kb);
      const rk = execSync("ps -eo rss=,args= | grep -- '--type=renderer' | grep -v grep || true").toString().split("\n").reduce((a, x) => Math.max(a, parseInt(x) || 0), 0);
      peakRenderer = Math.max(peakRenderer, rk); } catch {}
    await new Promise(r => setTimeout(r, 150));
  }
}

async function newPage(ctxOpts = {}) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], acceptDownloads: true, ...ctxOpts });
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") say("console.error:", m.text()); });
  page.on("pageerror", e => say("pageerror:", e.message));
  await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(e.violatedDirective + " " + e.blockedURI)); });
  return { ctx, page };
}
const py = (code, ...args) => execFileSync("python3", ["-I", "-c", code, ...args]).toString().trim();

// ---------- 1. demo set, JPG, two sizes, iPhone 13 viewport
{
  const { ctx, page } = await newPage();
  await page.goto(BASE + "/mp/product-photo/index.html");
  await page.getByRole("button", { name: "Демо-набір (синтетичні фото)" }).click();
  await page.waitForFunction(() => window.__pp.st.files.length === 10);
  await page.getByRole("button", { name: "1080×1350" }).click();
  await page.screenshot({ path: join(OUT, "01_setup_iphone13.png"), fullPage: true });
  // add a truncated JPEG (valid header, cut at 55%)
  await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 1200; c.height = 900; const x = c.getContext("2d");
    x.fillStyle = "#3a8"; x.fillRect(0, 0, 1200, 900);
    const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", 0.9))).arrayBuffer());
    window.__pp.st.files.push(new File([b.slice(0, Math.floor(b.length * 0.55))], "SKU-100_9.jpg", { type: "image/jpeg" }));
  });
  await page.getByRole("button", { name: "Обробити фото" }).click();
  await page.waitForSelector("#results h2", { timeout: 60000 });
  const rep = await page.evaluate(() => window.__pp.st.report);
  await writeFile(join(OUT, "demo_report.json"), JSON.stringify(rep, null, 1));
  const by = n => rep.files.find(f => f.name === n);
  check(rep.counts.input === 11, `11 input files (got ${rep.counts.input})`);
  check(by("SKU-300 copy.png").status === "duplicate" && by("SKU-300 copy.png").duplicateOf === "SKU-300.png", "exact duplicate detected by content hash");
  check(by("SKU-400_1.jpg").status === "unreadable", "broken file reported as unreadable, batch continues");
  check(by("IMG_0042.jpg").status === "unmatched", "file without SKU reported, not exported");
  check(JSON.stringify(rep.missingSkus) === JSON.stringify(["SKU-400", "SKU-500"]), "missing SKUs: " + rep.missingSkus.join(","));
  check(rep.nameConflicts.length === 1 && rep.nameConflicts[0].resolvedAs === "SKU_600__2", "name conflict SKU 600 / SKU_600 resolved: " + JSON.stringify(rep.nameConflicts));
  check(by("SKU-200.jpg").exifOrientation === 6 && by("SKU-200.jpg").width === 900 && by("SKU-200.jpg").height === 1400, "EXIF 6 photo read as 900×1400 portrait");
  check(by("SKU-300.png").transparent === true, "transparency detected in PNG");
  check(by("SKU-100_9.jpg").possiblyTruncated === true && by("SKU-100_9.jpg").status === "ok", "truncated JPEG flagged (still exported for review)");
  check(by("sku-100 (3).jpg").outputs[0] === "1000x1000/SKU-100_3.jpg", "views ordered and numbered: " + by("sku-100 (3).jpg").outputs[0]);
  const csp = await page.evaluate(() => window.__csp);
  check(csp.length === 0, "no CSP violations " + JSON.stringify(csp));
  await page.screenshot({ path: join(OUT, "02_results_iphone13.png"), fullPage: true });

  // real download through the ZIP button (normal page)
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Завантажити ZIP" }).click()]);
  const zipPath = join(OUT, "demo_jpg.zip"); await dl.saveAs(zipPath);
  check(/^product-photos-\d{8}-\d{4}\.zip$/.test(dl.suggestedFilename()), "ZIP downloaded: " + dl.suggestedFilename());
  const v = py(`
import zipfile,sys,io,json
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
names=z.namelist(); out={"names":names}
def im(n): return Image.open(io.BytesIO(z.read(n)))
a=im("1000x1000/SKU-100_1.jpg").convert("RGB"); out["a_size"]=a.size
# 1600x1000 fitted into 1000x1000 -> 1000x625 at y=188: corner squares and red top bar must be inside the frame
out["a_corner_tl"]=a.getpixel((6,194)); out["a_corner_br"]=a.getpixel((993,806)); out["a_top_bar"]=a.getpixel((500,190)); out["a_pad"]=a.getpixel((500,60))
r=im("1000x1000/SKU-200_1.jpg").convert("RGB"); out["r_top_bar"]=r.getpixel((500,4)); out["r_bottom"]=r.getpixel((500,996)); out["r_side_pad"]=r.getpixel((60,500))
p=im("1000x1000/SKU-300_1.jpg").convert("RGB"); out["p_corner"]=p.getpixel((150,500)); out["p_mode"]=im("1000x1000/SKU-300_1.jpg").mode
s=im("1000x1000/SKU-100_3.jpg").convert("RGB"); out["s_center"]=s.getpixel((500,500)); out["s_outside"]=s.getpixel((300,500))
t=im("1080x1350/SKU-100_1.jpg"); out["t_size"]=t.size
out["csv_head"]=z.read("report.csv")[:40].decode("utf-8-sig")
out["exif"]=[n for n in names if n.endswith(".jpg") and b"Exif" in z.read(n)[:200]]
print(json.dumps(out))`, zipPath);
  const o = JSON.parse(v);
  await writeFile(join(OUT, "demo_zip_check.json"), JSON.stringify(o, null, 1));
  const near = (px, rgb, tol = 40) => px.every((c, i) => Math.abs(c - rgb[i]) <= tol);
  check(o.names.length === 2 * 8 + 2, `ZIP has 18 entries (8 photos × 2 sizes + 2 reports), got ${o.names.length}`);
  check(o.names.includes("1000x1000/SKU_600_1.jpg") && o.names.includes("1000x1000/SKU_600__2_1.jpg"), "both conflicting SKUs exported under distinct names");
  check(JSON.stringify(o.a_size) === "[1000,1000]" && JSON.stringify(o.t_size) === "[1080,1350]", "exact output sizes");
  check(near(o.a_corner_tl, [17, 170, 102]) && near(o.a_corner_br, [17, 170, 102]), "contain: corner markers intact (no crop) " + o.a_corner_tl + " / " + o.a_corner_br);
  check(near(o.a_top_bar, [221, 34, 34]) && near(o.a_pad, [255, 255, 255], 6), "contain: top bar visible, letterbox is white");
  check(near(o.r_top_bar, [221, 34, 34]) && near(o.r_side_pad, [255, 255, 255], 6), "EXIF 6: output upright (red TOP bar at top), portrait letterboxed");
  check(near(o.p_corner, [255, 255, 255], 6) && o.p_mode === "RGB", "transparent PNG → JPG flattened on white");
  check(near(o.s_outside, [255, 255, 255], 6), "small 320×240 photo not upscaled (white around it)");
  check(o.csv_head.startsWith("file;status;reason;sku"), "report.csv with BOM and ';'");
  check(o.exif.length === 0, "no EXIF/GPS metadata left in exported JPGs");
  await ctx.close();
}

// ---------- 2. PNG with transparent background, cover mode
{
  const { ctx, page } = await newPage();
  await page.goto(BASE + "/mp/product-photo/index.html");
  await page.getByRole("button", { name: "Демо-набір (синтетичні фото)" }).click();
  await page.waitForFunction(() => window.__pp.st.files.length === 10);
  await page.getByRole("button", { name: "PNG", exact: true }).click();
  await page.getByText("Зберегти прозорий фон").click();
  await page.getByRole("button", { name: "Заповнити (обрізає краї)" }).click();
  await page.getByRole("button", { name: "Обробити фото" }).click();
  await page.waitForSelector("#results h2", { timeout: 60000 });
  const b64 = await page.evaluate(async () => { const z = window.__pp.buildZip(); const u = new Uint8Array(await z.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); });
  const zipPath = join(OUT, "demo_png_transparent_cover.zip"); await writeFile(zipPath, Buffer.from(b64, "base64"));
  const o = JSON.parse(py(`
import zipfile,sys,io,json
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
p=Image.open(io.BytesIO(z.read("1000x1000/SKU-300_1.png"))); a=Image.open(io.BytesIO(z.read("1000x1000/SKU-100_1.png"))).convert("RGBA")
print(json.dumps({"mode":p.mode,"corner":p.convert("RGBA").getpixel((150,500)),"center":p.convert("RGBA").getpixel((500,600)),"a_corner":a.getpixel((2,2)),"a_left":a.getpixel((2,500))}))`, zipPath));
  check(o.mode === "RGBA" && o.corner[3] === 0 && o.center[3] === 255, "PNG keeps transparency (corner alpha 0, product opaque)");
  check(o.a_corner[3] === 255, "cover mode fills the whole frame (no transparent letterbox)");
  await page.screenshot({ path: join(OUT, "03_png_transparent_cover.png"), fullPage: true });
  await ctx.close();
}

// ---------- 3. memory / speed: iPhone-sized photos (24 MP and 12 MP, half with EXIF 6)
{
  const { ctx, page } = await newPage();
  await page.goto(BASE + "/mp/product-photo/index.html");
  await page.evaluate(async () => {
    const { withExifOrientation } = window.__pp.engine;
    const mk = async (w, h, q, name, o, seed) => {
      const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
      const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#335"); g.addColorStop(1, "#c96"); x.fillStyle = g; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { x.fillStyle = `hsl(${(i * 37 + seed * 53) % 360} 60% 50%)`; x.fillRect((i * 997 + seed * 131) % w, (i * 613 + seed * 71) % h, w / 30, h / 30); }
      let b = new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", q))).arrayBuffer());
      c.width = c.height = 0; if (o) b = withExifOrientation(b, o);
      return new File([b], name, { type: "image/jpeg" });
    };
    const files = [];
    for (let i = 1; i <= 3; i++) files.push(await mk(5712, 4284, 0.85, `BIG-${i}_1.jpg`, 6, i));
    for (let i = 1; i <= 20; i++) files.push(await mk(4032, 3024, 0.85, `MID-${i}_1.jpg`, i % 2 ? 6 : 1, 100 + i));
    window.__pp.st.files = files;
    window.__pp.st.sizes = [{ w: 2000, h: 2000, label: "2000x2000" }, { w: 1000, h: 1000, label: "1000x1000" }];
  });
  const inBytes = await page.evaluate(() => window.__pp.st.files.reduce((a, f) => a + f.size, 0));
  const runOnce = async (downscale) => {
    await page.evaluate(d => { window.__pp.st.decodeDownscale = d; }, downscale);
    await page.waitForTimeout(1500);
    const sampler = sampleRss();
    const { rep, ms } = await page.evaluate(async () => { const t0 = performance.now(); const rep = await window.__pp.process({ progress() {} }); return { rep, ms: performance.now() - t0 }; });
    sampling = false; await sampler;
    return { rep, ms, rss: peakRss, rend: peakRenderer };
  };
  const B = await runOnce(false);   // baseline: full-size decode
  const A = await runOnce(true);    // experiment: decode-time downscale (off by default in the product)
  const heap = await page.evaluate(() => performance.memory ? performance.memory.usedJSHeapSize : null);
  const zipSize = await page.evaluate(() => window.__pp.buildZip().size);
  const rep = A.rep;
  const bigOk = rep.files.filter(f => f.name.startsWith("BIG")).every(f => f.status === "ok" && f.width === 4284 && f.height === 5712);
  check(rep.counts.exported === 23 && rep.counts.outputFiles === 46, `23 iPhone-sized photos → 46 outputs (got ${rep.counts.exported}/${rep.counts.outputFiles})`);
  check(bigOk, "24 MP EXIF-6 photos read as 4284×5712 portrait");
  check(A.rep.files.filter(f => f.decodedDownscaled).length === 23 && B.rep.files.every(f => !f.decodedDownscaled), "A/B: decode-time downscale on (A) vs off (B)");
  const m = { photos: 23, of_which_24mp: 3, of_which_12mp: 20, sizes: ["2000x2000", "1000x1000"], input_mb: +(inBytes / 1048576).toFixed(1),
    experiment_decode_downscale: { seconds: +(A.ms / 1000).toFixed(1), peak_rss_all_chromium_mb: Math.round(A.rss / 1024), peak_rss_largest_renderer_mb: Math.round(A.rend / 1024) },
    default_full_decode: { seconds: +(B.ms / 1000).toFixed(1), peak_rss_all_chromium_mb: Math.round(B.rss / 1024), peak_rss_largest_renderer_mb: Math.round(B.rend / 1024) },
    js_heap_after_mb: heap && +(heap / 1048576).toFixed(1), zip_mb: +(zipSize / 1048576).toFixed(1),
    note: "Headless Chromium on a Linux container; RSS sums all Chromium processes, sampled every 150 ms. Not an iPhone measurement." };
  say("MEASURE large batch:", JSON.stringify(m));
  await writeFile(join(OUT, "memory_speed.json"), JSON.stringify(m, null, 1));
  await ctx.close();
}

// ---------- 3b. hard limits: 48 MP photo refused before decoding; batch and size caps
{
  const { ctx, page } = await newPage();
  await page.goto(BASE + "/mp/product-photo/index.html");
  const r = await page.evaluate(async () => {
    const c = document.createElement("canvas"); c.width = 8064; c.height = 6048; const x = c.getContext("2d"); x.fillStyle = "#888"; x.fillRect(0, 0, 8064, 6048);
    const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.8)); c.width = c.height = 0;
    window.__pp.st.files = [new File([b], "HUGE_1.jpg", { type: "image/jpeg" })];
    const rep = await window.__pp.process({ progress() {} });
    return rep.files[0];
  });
  check(r.status === "skipped" && /24.5 МП/.test(r.reason), "48 MP photo refused before decoding: " + r.reason);
  const capped = await page.evaluate(() => {
    const inp = document.getElementById("pick"); const dt = new DataTransfer();
    for (let i = 0; i < 60; i++) dt.items.add(new File([new Uint8Array(10)], `F-${i}_1.jpg`, { type: "image/jpeg" }));
    inp.files = dt.files; inp.dispatchEvent(new Event("change"));
    return { n: window.__pp.st.files.length, err: document.querySelector(".err").textContent };
  });
  check(capped.n === 50 && /50/.test(capped.err), "batch capped at 50 files with a message: " + capped.n);
  for (const n of ["1200×1200", "2000×2000", "800×800", "1080×1350"]) await page.getByRole("button", { name: n, exact: true }).click();
  const sizes = await page.evaluate(() => window.__pp.st.sizes.length);
  check(sizes === 4, "no more than 4 output sizes per batch (got " + sizes + ")");
  await ctx.close();
}

// ---------- 4. sandboxed iframe (artifact / /t/ adapter): processing works, download is blocked, nothing is sent to the parent
{
  const { ctx, page } = await newPage({ ...devices["Desktop Chrome"] });
  let downloads = 0; page.on("download", () => downloads++);
  await page.goto(BASE + "/__host");
  const f = page.frameLocator("#f");
  await f.getByRole("button", { name: "Демо-набір (синтетичні фото)" }).click();
  await f.getByRole("button", { name: "Обробити фото" }).click({ timeout: 20000 });
  await f.locator("#results h2").waitFor({ timeout: 60000 });
  await f.getByRole("button", { name: "Завантажити ZIP" }).click();
  await page.waitForTimeout(1500);
  const msgs = await page.evaluate(() => window.msgs);
  check(downloads === 0, "sandboxed iframe: browser download blocked (as expected)");
  check(msgs.length === 0, "sandboxed iframe: no data posted to the parent window " + JSON.stringify(msgs));
  say("iframe results text:", (await f.locator("#results").innerText()).slice(0, 300).replace(/\n/g, " | "));
  check(await f.locator(".grid img").count() === 7, "sandboxed iframe: previews visible on screen");
  await page.screenshot({ path: join(OUT, "04_sandboxed_iframe.png") });
  await ctx.close();
}

const external = requests.filter(u => !u.startsWith("/mp/product-photo/") && !u.startsWith("/__host") && u !== "/favicon.ico");
check(external.length === 0, "no requests outside mp/product-photo/ " + JSON.stringify(external));
await browser.close(); server.close();
say(`\nRESULT: ${failures ? failures + " FAILED" : "all checks passed"}`);
await writeFile(join(OUT, "e2e_log.txt"), log.join("\n") + "\n");
process.exit(failures ? 1 : 0);
