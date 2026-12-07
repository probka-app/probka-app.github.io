// Browser end-to-end check for YUVI-MP-002 (headless Chromium + Playwright; NOT real iPhone Safari).
// Usage: node mp/product-photo/tests/e2e.browser.mjs <out-dir>
// Needs Playwright available to `require` and python3 + Pillow. Not part of `node --test`.
// Every test photo is synthetic, drawn inside the page; produced ZIPs are re-checked by an independent reader (python zipfile + Pillow).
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
let failures = 0, passes = 0;
const check = (ok, what) => { say(ok ? "PASS" : "FAIL", what); if (ok) passes++; else failures++; };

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
const browser = await chromium.launch();

async function newPage(ctxOpts = {}) {
  const ctx = await browser.newContext({ ...devices["iPhone 13"], acceptDownloads: true, ...ctxOpts });
  const page = await ctx.newPage();
  page.on("console", m => { if (m.type() === "error") say("console.error:", m.text()); });
  page.on("pageerror", e => say("pageerror:", e.message));
  await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(e.violatedDirective + " " + e.blockedURI)); });
  await page.goto(BASE + "/mp/product-photo/index.html");
  await page.waitForSelector("text=Обробити фото");
  return { ctx, page };
}
const py = (code, ...args) => execFileSync("python3", ["-I", "-c", code, ...args]).toString().trim();
const zipFromPage = async (page, path) => {
  const b64 = await page.evaluate(async () => { const z = window.__pp.buildZip(); const u = new Uint8Array(await z.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); });
  await writeFile(path, Buffer.from(b64, "base64")); return path;
};
const near = (px, rgb, tol = 40) => px.every((c, i) => i > 2 || Math.abs(c - rgb[i]) <= tol);
const loadDemo = async page => { await page.getByRole("button", { name: "Демо-набір (синтетичні фото)" }).click(); await page.waitForFunction(() => window.__pp.st.files.length === 10 && !window.__pp.st.busy); };
// in-page helper: synthetic JPEG of w×h with a seed so files differ
const MK = `async (w, h, seed, q = 0.85) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, w, h); g.addColorStop(0, "#335"); g.addColorStop(1, "#c96"); x.fillStyle = g; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 300; i++) { x.fillStyle = "hsl(" + ((i * 37 + seed * 53) % 360) + " 60% 50%)"; x.fillRect((i * 997 + seed * 131) % w, (i * 613 + seed * 71) % h, w / 30, h / 30); }
  const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", q))).arrayBuffer()); c.width = c.height = 0; return b; }`;

// ---------- 1. demo set, JPG, two sizes, iPhone 13 viewport (regression of R1 checks)
{
  const { ctx, page } = await newPage();
  await loadDemo(page);
  await page.getByRole("button", { name: "1080×1350" }).click();
  await page.evaluate(async () => {   // + a truncated JPEG (valid header, cut at 55%)
    const c = document.createElement("canvas"); c.width = 1200; c.height = 900; const x = c.getContext("2d"); x.fillStyle = "#3a8"; x.fillRect(0, 0, 1200, 900);
    const b = new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", 0.9))).arrayBuffer());
    window.__pp.setFiles([...window.__pp.st.files, new File([b.slice(0, Math.floor(b.length * 0.55))], "SKU-100_9.jpg", { type: "image/jpeg" })]);
  });
  await page.screenshot({ path: join(OUT, "01_setup_iphone13.png"), fullPage: true });
  await page.getByRole("button", { name: "Обробити фото" }).click();
  await page.waitForSelector("#results h2", { timeout: 60000 });
  const rep = await page.evaluate(() => window.__pp.st.result.report);
  await writeFile(join(OUT, "demo_report.json"), JSON.stringify(rep, null, 1));
  const by = n => rep.files.find(f => f.name === n);
  check(rep.counts.input === 11, `11 input files (got ${rep.counts.input})`);
  check(by("SKU-300 copy.png").status === "duplicate" && by("SKU-300 copy.png").duplicateOf === "SKU-300.png", "duplicate within the same SKU detected by content hash");
  check(by("SKU-400_1.jpg").status === "unreadable", "broken file reported as unreadable, batch continues");
  check(by("IMG_0042.jpg").status === "unmatched", "file without SKU reported, not exported");
  check(JSON.stringify(rep.missingSkus) === JSON.stringify(["SKU-400", "SKU-500"]), "missing SKUs: " + rep.missingSkus.join(","));
  check(rep.nameConflicts.length === 1 && rep.nameConflicts[0].resolvedAs === "SKU_600__2", "name conflict SKU 600 / SKU_600 resolved and reported");
  check(by("SKU-200.jpg").exifOrientation === 6 && by("SKU-200.jpg").width === 900 && by("SKU-200.jpg").height === 1400, "EXIF 6 photo read as 900×1400 portrait");
  check(by("SKU-300.png").transparent === true, "transparency detected in PNG");
  check(by("SKU-100_9.jpg").possiblyTruncated === true && by("SKU-100_9.jpg").status === "ok", "truncated JPEG flagged (still exported for review)");
  check(by("sku-100 (3).jpg").outputs[0] === "1000x1000/SKU-100_3.jpg", "views ordered and numbered");
  check(rep.outputs.every(o => o.path.startsWith(`${o.width}x${o.height}/`)), "every output folder name equals its real pixel size");
  check((await page.evaluate(() => window.__csp)).length === 0, "no CSP violations");
  await page.screenshot({ path: join(OUT, "02_results_iphone13.png"), fullPage: true });
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Завантажити ZIP" }).click()]);
  const zipPath = join(OUT, "demo_jpg.zip"); await dl.saveAs(zipPath);
  check(/^product-photos-\d{8}-\d{4}\.zip$/.test(dl.suggestedFilename()), "ZIP downloaded through the button: " + dl.suggestedFilename());
  const o = JSON.parse(py(`
import zipfile,sys,io,json
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
names=z.namelist(); out={"names":names}
def im(n): return Image.open(io.BytesIO(z.read(n)))
out["formats"]=sorted({im(n).format for n in names if n.endswith(".jpg")})
out["sizes_ok"]=all(im(n).size==tuple(int(v) for v in n.split("/")[0].split("x")) for n in names if "/" in n)
a=im("1000x1000/SKU-100_1.jpg").convert("RGB")
out["a_corner_tl"]=a.getpixel((6,194)); out["a_corner_br"]=a.getpixel((993,806)); out["a_top_bar"]=a.getpixel((500,190)); out["a_pad"]=a.getpixel((500,60))
r=im("1000x1000/SKU-200_1.jpg").convert("RGB"); out["r_top_bar"]=r.getpixel((500,4)); out["r_side_pad"]=r.getpixel((60,500))
p=im("1000x1000/SKU-300_1.jpg"); out["p_mode"]=p.mode; out["p_corner"]=p.convert("RGB").getpixel((150,500))
s=im("1000x1000/SKU-100_3.jpg").convert("RGB"); out["s_outside"]=s.getpixel((300,500))
out["csv_head"]=z.read("report.csv")[:40].decode("utf-8-sig")
out["exif"]=[n for n in names if n.endswith(".jpg") and b"Exif" in z.read(n)[:200]]
print(json.dumps(out))`, zipPath));
  await writeFile(join(OUT, "demo_zip_check.json"), JSON.stringify(o, null, 1));
  check(o.names.length === 2 * 8 + 2, `ZIP has 18 entries (8 photos × 2 sizes + 2 reports), got ${o.names.length}`);
  check(JSON.stringify(o.formats) === '["JPEG"]' && o.sizes_ok, "every image in ZIP is really JPEG and its pixel size equals its folder name");
  check(o.names.includes("1000x1000/SKU_600_1.jpg") && o.names.includes("1000x1000/SKU_600__2_1.jpg"), "both conflicting SKUs exported under distinct names");
  check(near(o.a_corner_tl, [17, 170, 102]) && near(o.a_corner_br, [17, 170, 102]), "contain: corner markers intact (no crop)");
  check(near(o.a_top_bar, [221, 34, 34]) && near(o.a_pad, [255, 255, 255], 6), "contain: top bar visible, letterbox is white");
  check(near(o.r_top_bar, [221, 34, 34]) && near(o.r_side_pad, [255, 255, 255], 6), "EXIF 6: output upright, portrait letterboxed");
  check(near(o.p_corner, [255, 255, 255], 6) && o.p_mode === "RGB", "transparent PNG → JPG flattened on white");
  check(near(o.s_outside, [255, 255, 255], 6), "small 320×240 photo not upscaled");
  check(o.csv_head.startsWith("file;status;reason;sku"), "report.csv with BOM and ';'");
  check(o.exif.length === 0, "no EXIF/GPS metadata left in exported JPGs");
  await ctx.close();
}

// ---------- 2. PNG (transparent, cover) and WEBP: real output MIME
for (const fmt of ["PNG", "WEBP"]) {
  const { ctx, page } = await newPage();
  await loadDemo(page);
  await page.getByRole("button", { name: fmt, exact: true }).click();
  if (fmt === "PNG") { await page.getByText("Зберегти прозорий фон").click(); await page.getByRole("button", { name: "Заповнити (обрізає краї)" }).click(); }
  await page.getByRole("button", { name: "Обробити фото" }).click();
  await page.waitForSelector("#results h2", { timeout: 60000 });
  const zipPath = await zipFromPage(page, join(OUT, `demo_${fmt.toLowerCase()}.zip`));
  const ext = fmt.toLowerCase();
  const o = JSON.parse(py(`
import zipfile,sys,io,json
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
imgs=[n for n in z.namelist() if "/" in n]
out={"formats":sorted({Image.open(io.BytesIO(z.read(n))).format for n in imgs}),"exts":sorted({n.rsplit(".",1)[1] for n in imgs})}
if sys.argv[2]=="png":
  p=Image.open(io.BytesIO(z.read("1000x1000/SKU-300_1.png"))).convert("RGBA"); a=Image.open(io.BytesIO(z.read("1000x1000/SKU-100_1.png"))).convert("RGBA")
  out.update({"corner":p.getpixel((150,500)),"center":p.getpixel((500,600)),"a_corner":a.getpixel((2,2))})
print(json.dumps(out))`, zipPath, ext));
  check(JSON.stringify(o.formats) === JSON.stringify([fmt]) && JSON.stringify(o.exts) === JSON.stringify([ext]), `${fmt}: every output is really ${fmt} (Chromium encoder)`);
  if (fmt === "PNG") {
    check(o.corner[3] === 0 && o.center[3] === 255, "PNG keeps transparency (empty area alpha 0, product opaque)");
    check(o.a_corner[3] === 255, "cover mode fills the whole frame");
    await page.screenshot({ path: join(OUT, "03_png_transparent_cover.png"), fullPage: true });
  }
  await ctx.close();
}

// ---------- 3. EXIF orientations 1–8: browser path (pipeline) and the tool's own rotation (drawOriented)
{
  const { ctx, page } = await newPage();
  const res = await page.evaluate(async () => {
    const E = window.__pp.engine;
    const DW = 300, DH = 200;                      // display pattern: grey, red top bar, green top-left, blue bottom-right
    const D = document.createElement("canvas"); D.width = DW; D.height = DH; const dx = D.getContext("2d");
    dx.fillStyle = "#808080"; dx.fillRect(0, 0, DW, DH); dx.fillStyle = "#e00000"; dx.fillRect(0, 0, DW, 20);
    dx.fillStyle = "#00c000"; dx.fillRect(0, 20, 60, 60); dx.fillStyle = "#0000e0"; dx.fillRect(240, 140, 60, 60);
    const dd = dx.getImageData(0, 0, DW, DH).data;
    const F = (o, x, y, sw, sh) => ({ 1: [x, y], 2: [sw - 1 - x, y], 3: [sw - 1 - x, sh - 1 - y], 4: [x, sh - 1 - y], 5: [y, x], 6: [sh - 1 - y, x], 7: [sh - 1 - y, sw - 1 - x], 8: [y, sw - 1 - x] })[o];
    const pts = { red: [150, 10], green: [30, 50], blue: [270, 170], grey: [150, 100] };
    const files = [], manual = {};
    for (let o = 1; o <= 8; o++) {
      const sw = E.swapsAxes(o) ? DH : DW, sh = E.swapsAxes(o) ? DW : DH;
      const S = document.createElement("canvas"); S.width = sw; S.height = sh; const sx = S.getContext("2d");
      const img = sx.createImageData(sw, sh);
      for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { const [X, Y] = F(o, x, y, sw, sh); const si = (Y * DW + X) * 4, ti = (y * sw + x) * 4; for (let k = 0; k < 4; k++) img.data[ti + k] = dd[si + k]; }
      sx.putImageData(img, 0, 0);
      const raw = new Uint8Array(await (await new Promise(r => S.toBlob(r, "image/jpeg", 0.95))).arrayBuffer());
      files.push(new File([E.withExifOrientation(raw, o)], `EXIF${o}_1.jpg`, { type: "image/jpeg" }));
      // tool's own rotation from the raw (unrotated) pixels
      const T = document.createElement("canvas"); T.width = DW; T.height = DH; const tx = T.getContext("2d");
      window.__pp.drawOriented(tx, S, o, 0, 0, DW, DH);
      const td = tx.getImageData(0, 0, DW, DH).data; manual[o] = {};
      for (const [k, [px, py]] of Object.entries(pts)) { const i = (py * DW + px) * 4; manual[o][k] = [td[i], td[i + 1], td[i + 2]]; }
    }
    window.__pp.setFiles(files);
    const rep = await window.__pp.start();
    return { manual, autoOrient: window.__pp.st.autoOrient, outs: rep.files.map(f => [f.name, f.status, f.width, f.height, f.exifOrientation]) };
  });
  const zipPath = await zipFromPage(page, join(OUT, "exif_1_8.zip"));
  const px = JSON.parse(py(`
import zipfile,sys,io,json
from PIL import Image
z=zipfile.ZipFile(sys.argv[1]); out={}
pts={"red":(150,10),"green":(30,50),"blue":(270,170),"grey":(150,100)}
for o in range(1,9):
  im=Image.open(io.BytesIO(z.read(f"1000x1000/EXIF{o}_1.jpg"))).convert("RGB")
  out[o]={k:im.getpixel((350+x,400+y)) for k,(x,y) in pts.items()}
print(json.dumps(out))`, zipPath));
  const want = { red: [224, 0, 0], green: [0, 192, 0], blue: [0, 0, 224], grey: [128, 128, 128] };
  const okAll = m => Object.entries(want).every(([k, rgb]) => near(m[k], rgb, 45));
  check(res.autoOrient === true, "probe: Chromium applies EXIF orientation on decode");
  check(res.outs.every(([, s, w, hh]) => s === "ok" && w === 300 && hh === 200), "EXIF 1–8: all read as 300×200 display size");
  for (let o = 1; o <= 8; o++) check(okAll(px[o]), `EXIF ${o}: pipeline output upright and not mirrored`);
  for (let o = 1; o <= 8; o++) check(okAll(res.manual[o]), `EXIF ${o}: tool's own rotation (fallback for browsers that ignore EXIF) correct`);
  await writeFile(join(OUT, "exif_1_8_pixels.json"), JSON.stringify({ pipeline: px, manual: res.manual }, null, 1));
  await ctx.close();
}

// ---------- 4. SKU rules: identical photo in two SKUs kept; duplicate inside a SKU skipped; ambiguous and case reported
{
  const { ctx, page } = await newPage();
  const rep = await page.evaluate(async MKs => {
    const mk = eval(MKs);
    const same = await mk(800, 600, 1), other = await mk(800, 600, 2), third = await mk(800, 600, 3);
    window.__pp.set("skuText", "A\nB\nABC\nABC-1");
    window.__pp.setFiles([new File([same], "A_1.jpg"), new File([same], "A_2.jpg"), new File([same], "B_1.jpg"), new File([other], "ABC-1-2.jpg"), new File([third], "abc_9.jpg")]);
    return await window.__pp.start();
  }, MK);
  const by = n => rep.files.find(f => f.name === n);
  check(by("A_1.jpg").status === "ok" && by("B_1.jpg").status === "ok", "identical photo under two different SKUs: both exported");
  check(by("A_2.jpg").status === "duplicate" && by("A_2.jpg").duplicateOf === "A_1.jpg", "identical photo inside one SKU: duplicate skipped");
  check(rep.issues.some(i => i.type === "same_photo_different_sku" && /A_1\.jpg → A/.test(i.text) && /B_1\.jpg → B/.test(i.text)), "cross-SKU identical photo shown in the report");
  // R3 CHANGE: "-2" is a single view token of ABC-1, "-1-2" is not one of ABC → a clean prefix match, not ambiguous
  check(by("ABC-1-2.jpg").sku === "ABC-1" && by("ABC-1-2.jpg").match === "prefix" && by("ABC-1-2.jpg").status === "ok", "prefix match with a clean view token is not ambiguous (ABC-1 vs ABC)");
  check(by("abc_9.jpg").sku === "ABC" && by("abc_9.jpg").match === "normalized" && by("abc_9.jpg").outputs[0] === "1000x1000/ABC_1.jpg", "unique case-insensitive match uses the list spelling and is labelled normalized");
  const rep2 = await page.evaluate(async MKs => {
    const mk = eval(MKs);
    window.__pp.set("skuText", "");
    window.__pp.setFiles([new File([await mk(600, 600, 7)], "mug_1.jpg"), new File([await mk(600, 600, 8)], "MUG_2.jpg")]);
    return await window.__pp.start();
  }, MK);
  // R3 CHANGE: no merging by case without a user policy; both are inferred (assumed) SKUs and their names do not collide
  const m1 = rep2.files.find(f => f.name === "mug_1.jpg"), m2 = rep2.files.find(f => f.name === "MUG_2.jpg");
  check(m1.sku === "mug" && m2.sku === "MUG" && m1.match === "inferred" && m2.match === "inferred" && m1.outputs[0] !== m2.outputs[0].replace(/^.*\//, m1.outputs[0].replace(/[^/]*$/, "")) && rep2.nameConflicts.length === 1,
    "without a list, case-only differences stay separate inferred SKUs; file names kept distinct");
  await ctx.close();
}

// ---------- 5. snapshot, run lock, invalidation, cancel with atomic partial result
{
  const { ctx, page } = await newPage();
  const r = await page.evaluate(async MKs => {
    const mk = eval(MKs), P = window.__pp;
    const files = []; for (let i = 1; i <= 12; i++) files.push(new File([await mk(3000, 2000, 20 + i)], `P-${i}_1.jpg`, { type: "image/jpeg" }));
    P.setFiles(files); P.set("sizes", [{ w: 2000, h: 2000, label: "2000x2000" }, { w: 1000, h: 1000, label: "1000x1000" }]);
    const run = P.start();
    await new Promise(r => setTimeout(r, 30));
    const second = await P.start().then(() => "started", e => e.message);
    const changed = P.setFiles([]);
    const filesAfter = P.st.files.length;
    P.st.sizes.push({ w: 800, h: 800, label: "800x800" });          // simulate a stale handler mutating state mid-run
    const goDisabled = [...document.querySelectorAll("button")].find(b => b.textContent === "Обробити фото").disabled;
    const chipDisabled = [...document.querySelectorAll(".chip")].every(b => b.disabled);
    // cancel once the 4th photo is being processed
    await new Promise(res => { const t = setInterval(() => { if (/Обробляю (4|5) /.test(document.querySelector(".prog p").textContent)) { clearInterval(t); P.cancel(); res(); } }, 5); });
    const rep = await run;
    const zipOk = !!P.buildZip();
    const cancelBtn = [...document.querySelectorAll("button")].find(b => /Скасу/.test(b.textContent));
    const cancelShownIdle = getComputedStyle(cancelBtn).display !== "none";
    const afterRun = { result: !!P.st.result, results: document.getElementById("results").textContent.length > 0 };
    P.set("q", 0.6);
    const afterChange = { result: !!P.st.result, results: document.getElementById("results").textContent.length };
    P.st.sizes.pop();
    return { second, changed, filesAfter, goDisabled, chipDisabled, rep, zipOk, afterRun, afterChange, cancelShownIdle };
  }, MK);
  check(r.second.startsWith("busy"), "second start during a run is refused");
  check(r.changed === false && r.filesAfter === 12, "changing files during a run is refused");
  check(r.goDisabled && r.chipDisabled, "controls are locked during a run");
  check(JSON.stringify(r.rep.settings.sizes) === '["2000x2000","1000x1000"]' && r.rep.outputs.every(o => o.width !== 800), "run used the snapshot: a size added mid-run was ignored");
  const ok = r.rep.files.filter(f => f.status === "ok");
  check(r.rep.cancelled === true && ok.length >= 3 && ok.length < 12, `cancel: partial result with ${ok.length} complete photos`);
  check(ok.every(f => f.outputs.length === 2) && r.rep.outputs.length === ok.length * 2, "cancel: every exported photo has all sizes (atomic), no stray files");
  check(r.rep.files.filter(f => f.status === "skipped").every(f => /скасовано/.test(f.reason)), "cancel: the rest is reported as cancelled");
  check(r.afterRun.result && r.afterRun.results, "result shown after the run");
  check(r.cancelShownIdle === false, "Cancel button is hidden when no run is active (regression: CSS display overrode [hidden])");
  check(!r.afterChange.result && r.afterChange.results === 0, "a settings change after the run invalidates the old result and previews");
  await ctx.close();
}

// ---------- 6. result limit checked before each Blob; photos stay atomic
{
  const { ctx, page } = await newPage();
  await loadDemo(page);
  const r = await page.evaluate(async () => {
    const P = window.__pp; P.set("sizes", [{ w: 2000, h: 2000, label: "2000x2000" }, { w: 1000, h: 1000, label: "1000x1000" }]);
    const keep = P.engine.LIMITS.maxOutputBytes; P.engine.LIMITS.maxOutputBytes = 250 * 1024;
    try { return await P.start(); } finally { P.engine.LIMITS.maxOutputBytes = keep; }
  });
  const total = r.outputs.reduce((a, o) => a + o.bytes, 0);
  const ok = r.files.filter(f => f.status === "ok");
  check(r.stoppedByLimit && total <= 250 * 1024, `result limit respected (${total} B ≤ 250 KB), stopped cleanly`);
  check(ok.every(f => f.outputs.length === 2) && r.outputs.length === 2 * ok.length, "result limit: no photo with only some sizes");
  check(r.files.some(f => f.status === "skipped" && /ліміт результатів/.test(f.reason)), "result limit: skipped photos explain why");
  await page.screenshot({ path: join(OUT, "05_partial_by_limit.png"), fullPage: true });
  await ctx.close();
}

// ---------- 7. input limits: 48 MP refused before decoding, 40 MB file, 50 files, 4 sizes, oversize custom size
{
  const { ctx, page } = await newPage();
  const r = await page.evaluate(async MKs => {
    const mk = eval(MKs), P = window.__pp;
    P.setFiles([new File([await mk(8064, 6048, 5, 0.5)], "HUGE_1.jpg", { type: "image/jpeg" })]);
    const rep = await P.start();
    const inp = document.getElementById("pick"); const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(41 * 1048576)], "BIG-FILE_1.jpg", { type: "image/jpeg" }));
    for (let i = 0; i < 60; i++) dt.items.add(new File([new Uint8Array(10)], `F-${i}_1.jpg`, { type: "image/jpeg" }));
    P.setFiles([]); inp.files = dt.files; inp.dispatchEvent(new Event("change"));
    return { huge: rep.files[0], n: P.st.files.length, err: document.querySelector(".err").textContent, bigIn: P.st.files.some(f => f.name === "BIG-FILE_1.jpg") };
  }, MK);
  check(r.huge.status === "skipped" && /8064×6048/.test(r.huge.reason) && r.huge.sizeCheckedBeforeDecode, "48 MP photo refused from its header, before decoding");
  check(r.n === 50 && /50/.test(r.err), "batch capped at 50 files with a message");
  check(!r.bigIn && /40 МБ/.test(r.err), "file over 40 MB refused with a message");
  for (const n of ["1200×1200", "2000×2000", "800×800", "1080×1350"]) await page.getByRole("button", { name: n, exact: true }).click();
  check(await page.evaluate(() => window.__pp.st.sizes.length) === 4, "no more than 4 output sizes per batch");
  await page.getByRole("button", { name: "1000×1000", exact: true }).click();
  await page.getByLabel("Свій розмір").fill("5000x5000");
  await page.getByRole("button", { name: "Додати", exact: true }).click();
  check(await page.evaluate(() => !window.__pp.st.sizes.some(s => s.label === "5000x5000") && /16,7/.test(document.querySelector(".err").textContent)), "5000×5000 refused (over 16.7 MP), not silently shrunk");
  await ctx.close();
}

// ---------- 8. speed / memory on Linux Chromium (NOT an iPhone measurement)
{
  const { ctx, page } = await newPage();
  await page.evaluate(async MKs => {
    const mk = eval(MKs), E = window.__pp.engine, files = [];
    for (let i = 1; i <= 3; i++) files.push(new File([E.withExifOrientation(await mk(5712, 4284, i), 6)], `BIG-${i}_1.jpg`, { type: "image/jpeg" }));
    for (let i = 1; i <= 20; i++) files.push(new File([await mk(4032, 3024, 100 + i)], `MID-${i}_1.jpg`, { type: "image/jpeg" }));
    window.__pp.setFiles(files); window.__pp.set("sizes", [{ w: 2000, h: 2000, label: "2000x2000" }, { w: 1000, h: 1000, label: "1000x1000" }]);
  }, MK);
  let peak = 0, on = true;
  const sampler = (async () => { while (on) { try { peak = Math.max(peak, execSync("ps -eo rss=,args= | grep -- '--type=renderer' | grep -v grep || true").toString().split("\n").reduce((a, x) => Math.max(a, parseInt(x) || 0), 0)); } catch {} await new Promise(r => setTimeout(r, 200)); } })();
  const { rep, ms } = await page.evaluate(async () => { const t = performance.now(); const rep = await window.__pp.start(); return { rep, ms: performance.now() - t }; });
  on = false; await sampler;
  check(rep.counts.exported === 23 && rep.counts.outputFiles === 46, "23 photos (3×24 MP EXIF-6, 20×12 MP) → 46 outputs");
  const m = { photos: 23, seconds: +(ms / 1000).toFixed(1), peak_rss_largest_renderer_mb: Math.round(peak / 1024), note: "headless Chromium, Linux container; not an iPhone measurement" };
  say("MEASURE", JSON.stringify(m)); await writeFile(join(OUT, "speed_memory_linux_chromium.json"), JSON.stringify(m, null, 1));
  await ctx.close();
}

// ---------- 9. sandboxed iframe: processing works, download blocked, nothing posted to the parent
{
  const ctx = await browser.newContext({ ...devices["Desktop Chrome"], acceptDownloads: true });
  const page = await ctx.newPage();
  let downloads = 0; page.on("download", () => downloads++);
  await page.goto(BASE + "/__host");
  const f = page.frameLocator("#f");
  await f.getByRole("button", { name: "Демо-набір (синтетичні фото)" }).click();
  await f.getByRole("button", { name: "Обробити фото" }).click({ timeout: 20000 });
  await f.locator("#results h2").waitFor({ timeout: 60000 });
  await f.getByRole("button", { name: "Завантажити ZIP" }).click();
  await page.waitForTimeout(1500);
  check(downloads === 0, "sandboxed iframe: download blocked (expected)");
  check((await page.evaluate(() => window.msgs)).length === 0, "sandboxed iframe: nothing posted to the parent window");
  check(await f.locator(".grid img").count() === 7, "sandboxed iframe: previews visible on screen");
  await page.screenshot({ path: join(OUT, "04_sandboxed_iframe.png") });
  await ctx.close();
}

// ---------- 10. R3: SKU list parsing in the UI, REVIEW, inferred SKUs, coverage of every input, originals untouched
{
  const { ctx, page } = await newPage();
  // a CSV upload sets the CSV format; the quoted "AB,12" survives
  await page.setInputFiles("#skufile", { name: "skus.csv", mimeType: "text/csv", buffer: Buffer.from('﻿SKU;name\n"AB,12";Item\nABC;x\nABC-1;y\n"<img src=x onerror=window.__xss=1>";z\n"=HYPERLINK(""x"")";f\nBAD"Q;g\n', "utf8") });
  await page.waitForFunction(() => window.__pp.st.skuFormat === "csv" && window.__pp.st.skuText.includes("AB,12"));
  check(await page.locator("select[aria-label='Формат списку SKU']").inputValue() === "csv", "CSV upload switches the list format to CSV (no guessing)");
  const res = await page.evaluate(async MKs => {
    const mk = eval(MKs);
    const files = [new File([await mk(500, 400, 21)], "AB,12_1.jpg"), new File([await mk(500, 400, 22)], "ABC-1.jpg"),
      new File([await mk(500, 400, 23)], "ABC-1-front_x.jpg"), new File([await mk(500, 400, 24)], "<img src=x onerror=window.__xss=1>_1.jpg"),
      new File([await mk(500, 400, 25)], "=HYPERLINK(\"x\")_1.jpg"), new File([new Uint8Array([1, 2, 3])], "broken.jpg"), new File([await mk(500, 400, 26)], "nomatch.jpg")];
    const before = await Promise.all(files.map(async f => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].join(",")));
    window.__pp.setFiles(files);
    const rep = await window.__pp.start();
    const after = await Promise.all(files.map(async f => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await f.arrayBuffer()))].join(",")));
    return { rep, same: before.every((h, i) => h === after[i]), names: files.map(f => f.name), xss: window.__xss || 0,
      imgs: [...document.querySelectorAll("#results img")].filter(i => i.getAttribute("src") === "x").length, ui: document.querySelector("#results").textContent };
  }, MK);
  const rep = res.rep, by = n => rep.files.find(f => f.name === n);
  check(by("AB,12_1.jpg").sku === "AB,12" && by("AB,12_1.jpg").status === "ok", "SKU \"AB,12\" from CSV kept whole and matched");
  check(by("ABC-1.jpg").match === "exact" && by("ABC-1.jpg").sku === "ABC-1" && !rep.issues.some(i => i.type === "sku_review" && i.file === "ABC-1.jpg"), "exact match is not ambiguous because of the shorter prefix ABC");
  check(by("ABC-1-front_x.jpg").status === "review" && by("ABC-1-front_x.jpg").outputs.length === 0 && /REVIEW/.test(res.ui) && res.ui.includes("ABC-1-front_x.jpg"), "real ambiguity → REVIEW, not exported, shown in the UI");
  check(res.xss === 0 && res.imgs === 0 && res.ui.includes("<img src=x onerror"), "SKU and file names rendered as text only (no HTML injection)");
  // coverage: every input exactly once; every exported file has all sizes; ZIP = outputs + 2 reports; originals unchanged
  const names = rep.files.map(f => f.name);
  check(names.length === res.names.length && res.names.every(n => names.filter(x => x === n).length === 1), "coverage: every input file appears exactly once in the report");
  const sizes = rep.settings.sizes.length;
  check(rep.files.every(f => f.status === "ok" ? f.outputs.length === sizes : f.outputs.length === 0), "every exported photo has all sizes; non-exported have none");
  check(res.same, "original input files are byte-identical after processing");
  const zipPath = await zipFromPage(page, join(OUT, "r3_sku.zip"));
  const z = JSON.parse(py(`
import zipfile,sys,json,io,csv
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
rows=list(csv.reader(io.StringIO(z.read("report.csv").decode("utf-8-sig")),delimiter=";"))
print(json.dumps({"names":z.namelist(),"rows":rows,"json":json.loads(z.read("report.json"))["counts"]}))`, zipPath));
  const outs = rep.files.flatMap(f => f.outputs).sort();
  check(JSON.stringify(z.names.filter(n => n.includes("/")).sort()) === JSON.stringify(outs) && z.names.length === outs.length + 2, "ZIP entries = report outputs + report.csv + report.json");
  const hdr = z.rows[0], col = k => hdr.indexOf(k);
  const row = n => z.rows.find(r => r[0] === n || r[0] === "'" + n);
  check(col("sku_match") > 0 && row("ABC-1.jpg")[col("sku_match")] === "exact" && row("ABC-1-front_x.jpg")[col("status")] === "review", "report.csv: sku_match column, review status");
  check(row("=HYPERLINK(\"x\")_1.jpg")[0].startsWith("'=") && row("=HYPERLINK(\"x\")_1.jpg")[col("sku")] === "'=HYPERLINK(\"x\")", "report.csv: formula-like file name and SKU neutralised");
  check(z.json.review === 1 && z.json.unmatched === 1 && z.json.unreadable === 1, "report.json counts: review, unmatched, unreadable");
  check(z.rows.some(r => r[1] === "sku_list_bad_row" && /рядок 7/.test(r[2])), "malformed SKU list row reported with its line number");
  // ambiguous CSV is refused, run blocked, message shown
  await page.evaluate(() => { window.__pp.set("skuFormat", "csv"); window.__pp.set("skuText", "sku\nA;1\nB,2"); });
  const refused = await page.evaluate(() => window.__pp.start().then(() => "ran", e => e.message));
  const errText = (await page.locator("p.err").allTextContents()).join(" ");
  check(/неоднозначний/.test(refused) && /неоднозначний/.test(errText) && await page.evaluate(() => window.__pp.st.result === null && !window.__pp.st.busy), "ambiguous CSV refused with a message; nothing processed, UI unlocked");
  // without a list: inferred SKUs are visible as assumptions
  const inf = await page.evaluate(async MKs => {
    const mk = eval(MKs);
    window.__pp.set("skuText", ""); window.__pp.set("skuFormat", "txt");
    window.__pp.setFiles([new File([await mk(400, 400, 31)], "IMG_0042.jpg")]);
    const rep = await window.__pp.start();
    return { f: rep.files[0], c: rep.counts, ui: document.querySelector("#results").textContent };
  }, MK);
  check(inf.f.sku === "IMG_0042" && inf.f.match === "inferred" && inf.c.inferredSku === 1 && /припущено/.test(inf.ui), "no list: SKU from the file name is marked as an assumption in report and UI");
  await page.screenshot({ path: join(OUT, "05_r3_inferred.png"), fullPage: true });
  await ctx.close();
}

// ---------- 11. R3-FIX-001: a new SKU file drops the old list and result at once and blocks run/export until valid input or clearing
{
  const { ctx, page } = await newPage();
  await page.evaluate(() => { const t = File.prototype.text; File.prototype.text = function () { return this.name === "unreadable.txt" ? Promise.reject(new Error("io")) : t.call(this); }; });
  const goBtn = page.getByRole("button", { name: "Обробити фото" });
  const state = () => page.evaluate(() => ({ result: window.__pp.st.result, text: window.__pp.st.skuText, err: window.__pp.st.skuError,
    results: document.querySelector("#results").textContent.length, go: [...document.querySelectorAll("button")].find(b => b.textContent === "Обробити фото").disabled,
    msg: document.querySelector("p.warn[role=status]")?.hidden === false ? document.querySelector("p.warn[role=status]").textContent : "" }));
  const runWithList = async () => {
    await page.evaluate(async MKs => { const mk = eval(MKs); window.__pp.set("skuFormat", "txt"); window.__pp.set("skuText", "OLD-1"); window.__pp.set("skuError", "");
      window.__pp.setFiles([new File([await mk(400, 400, 41)], "OLD-1_1.jpg"), new File([await mk(400, 400, 42)], "NEW-1_1.jpg")]); await window.__pp.start(); }, MK);
    return (await page.evaluate(() => !!window.__pp.st.result)) && (await page.locator("#results h2").count()) === 1;
  };
  const cases = [
    ["too big", { name: "big.txt", mimeType: "text/plain", buffer: Buffer.alloc(5 * 1048576 + 10, 65) }, /більший за 5 МБ/],
    ["wrong type", { name: "skus.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("NEW-1") }, /\.csv або \.txt/],
    ["unreadable", { name: "unreadable.txt", mimeType: "text/plain", buffer: Buffer.from("NEW-1") }, /не вдалося прочитати/],
    ["no valid SKU", { name: "empty.csv", mimeType: "text/csv", buffer: Buffer.from("sku;name\n;Item\n") }, /немає жодного коректного SKU/],
    ["50 001 CR lines", { name: "cr.txt", mimeType: "text/plain", buffer: Buffer.from(Array.from({ length: 50001 }, (_, i) => "S" + i).join("\r")) }, /50000 рядків/],
  ];
  for (const [label, file, re] of cases) {
    const had = await runWithList();
    await page.setInputFiles("#skufile", file);
    await page.waitForFunction(() => window.__pp.st.skuError && window.__pp.st.skuError !== "файл ще читається" && !window.__pp.st.busy);
    const s = await state();
    const refused = await page.evaluate(() => window.__pp.start().then(() => "ran", e => e.message));
    check(had && s.result === null && s.results === 0 && s.text === "" && re.test(s.err) && s.go === true && /заблокована/.test(s.msg) && /не прийнято/.test(refused) && await page.evaluate(() => window.__pp.st.result === null),
      `bad new SKU file (${label}): old list and result dropped at once, run and export blocked, reason shown`);
  }
  // explicit clearing unblocks; the run then works without a list (inferred)
  await page.getByRole("button", { name: "Очистити список" }).click();
  const cleared = await state();
  await goBtn.click(); await page.waitForSelector("#results h2", { timeout: 30000 });
  const repC = await page.evaluate(() => window.__pp.st.result.report);
  check(cleared.err === "" && cleared.go === false && repC.files.every(f => f.match === "inferred"), "explicit «Очистити список» unblocks; run then uses inferred SKUs, shown as such");
  // a valid new file replaces the old list (50 000 CR lines accepted)
  await page.setInputFiles("#skufile", { name: "cr_ok.txt", mimeType: "text/plain", buffer: Buffer.from(["NEW-1", ...Array.from({ length: 49999 }, (_, i) => "S" + i)].join("\r")) });
  await page.waitForFunction(() => window.__pp.st.skuText.startsWith("NEW-1") && !window.__pp.st.busy);
  const ok = await state();
  await goBtn.click(); await page.waitForSelector("#results h2", { timeout: 30000 });
  const repN = await page.evaluate(() => window.__pp.st.result.report);
  const fn = n => repN.files.find(f => f.name === n);
  check(ok.err === "" && ok.result === null && fn("NEW-1_1.jpg").match === "prefix" && fn("NEW-1_1.jpg").sku === "NEW-1" && fn("NEW-1_1.jpg").status === "ok" && fn("OLD-1_1.jpg").status === "unmatched", "valid new SKU file (50 000 CR lines) replaces the old list; old SKU no longer matches");
  // typed CSV with no valid SKU: refused, no fallback to inferred
  await page.evaluate(() => { window.__pp.set("skuFormat", "csv"); window.__pp.set("skuText", "sku;name\n;Item"); });
  const r3 = await page.evaluate(() => window.__pp.start().then(r => "ran:" + r.files.map(f => f.match).join(","), e => e.message));
  check(/немає жодного коректного SKU/.test(r3) && await page.evaluate(() => window.__pp.st.result === null), "typed CSV «sku;name / ;Item»: refused with the reason, never treated as «no list»");
  await page.screenshot({ path: join(OUT, "06_fix001_blocked.png"), fullPage: false });
  await ctx.close();
}

const external = requests.filter(u => !u.startsWith("/mp/product-photo/") && !u.startsWith("/__host") && u !== "/favicon.ico");
check(external.length === 0, "no requests outside mp/product-photo/ " + JSON.stringify(external));
await browser.close(); server.close();
say(`\nRESULT: ${passes} passed, ${failures} failed`);
await writeFile(join(OUT, "e2e_log.txt"), log.join("\n") + "\n");
process.exit(failures ? 1 : 0);
