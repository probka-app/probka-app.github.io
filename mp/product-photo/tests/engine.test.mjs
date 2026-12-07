// node --test mp/product-photo/tests  (no npm dependencies)
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as E from "../engine.js";
const HERE = new URL("../", import.meta.url);
const read = f => readFileSync(new URL(f, HERE), "utf8");

test("fitRect contain keeps the whole photo inside the box (no crop)", () => {
  const f = E.fitRect(4000, 3000, 1000, 1000);
  assert.deepEqual([f.dw, f.dh, f.dx, f.dy], [1000, 750, 0, 125]);
  assert.equal(f.cropped, false);
  const p = E.fitRect(3000, 4000, 1080, 1350);
  assert.ok(p.dw <= 1080 && p.dh <= 1350 && p.dx >= 0 && p.dy >= 0);
});
test("fitRect cover fills the box and reports cropping", () => {
  const f = E.fitRect(4000, 3000, 1000, 1000, { mode: "cover" });
  assert.deepEqual([f.dw, f.dh], [1333, 1000]);
  assert.equal(f.cropped, true);
});
test("fitRect does not upscale small photos unless allowed", () => {
  const f = E.fitRect(320, 240, 1000, 1000);
  assert.deepEqual([f.dw, f.dh, f.dx, f.dy, f.small], [320, 240, 340, 380, true]);
  const u = E.fitRect(320, 240, 1000, 1000, { allowUpscale: true });
  assert.equal(u.dw, 1000); assert.equal(u.upscaled, true);
});
test("fitRect padding shrinks the drawable area", () => {
  const f = E.fitRect(1000, 1000, 1000, 1000, { padPct: 10 });
  assert.deepEqual([f.dw, f.dx], [800, 100]);
});
test("sizes over the 16.7 MP canvas cap are refused, never silently shrunk", () => {
  assert.deepEqual(E.parseSize("4096x4096"), { w: 4096, h: 4096, label: "4096x4096" });
  assert.equal(E.parseSize("4097x4096"), null);
  assert.equal(E.parseSize("8000x8000"), null);
  assert.equal(E.sizeLabel(1080, 1350), "1080x1350");
});
test("memory limits: 50 photos, 40 MB/file, 500 MB/batch, 4 sizes, 300 MB results, 24 MP class", () => {
  assert.equal(E.LIMITS.maxFiles, 50); assert.equal(E.LIMITS.maxFileBytes, 40 * 1048576); assert.equal(E.LIMITS.maxBatchBytes, 500 * 1048576);
  assert.equal(E.LIMITS.maxSizes, 4); assert.equal(E.LIMITS.maxOutputBytes, 300 * 1048576); assert.equal(E.LIMITS.maxSourcePixels, 24500000);
  assert.ok(5712 * 4284 <= E.LIMITS.maxSourcePixels);
  assert.ok(8064 * 6048 > E.LIMITS.maxSourcePixels);
});
test("parseSize", () => {
  assert.deepEqual(E.parseSize("1500x1500"), { w: 1500, h: 1500, label: "1500x1500" });
  assert.deepEqual(E.parseSize(" 1080 × 1350 "), { w: 1080, h: 1350, label: "1080x1350" });
  assert.equal(E.parseSize("10x10"), null); assert.equal(E.parseSize("abc"), null); assert.equal(E.parseSize("9000x100"), null);
});

test("SKU list parsing: lines, CSV, header, duplicates", () => {
  const r = E.parseSkuList("sku;name\nABC-1;Mug\n\"XYZ 2\",Cup\nabc-1\n\n  Q-9  \n");
  assert.deepEqual(r.skus, ["ABC-1", "XYZ 2", "Q-9"]);
  assert.deepEqual(r.duplicates, ["abc-1"]);
});
test("matchSku with list: longest prefix + separator, case-insensitive", () => {
  const list = ["ABC-1", "ABC-12", "X"];
  const m = E.matchSku("abc-12_3.JPG", list);
  assert.deepEqual([m.sku, m.view, m.candidates], ["ABC-12", 3, ["ABC-12"]]);
  const a = E.matchSku("ABC-1 (2).png", list);
  assert.deepEqual([a.sku, a.view], ["ABC-1", 2]);
  assert.deepEqual([E.matchSku("ABC-1.jpg", list).sku, E.matchSku("ABC-1.jpg", list).view], ["ABC-1", 0]);
  assert.deepEqual(E.matchSku("ABC-1-2.jpg", ["ABC", "ABC-1"]).candidates, ["ABC-1", "ABC"]);   // ambiguous: both fit
  assert.equal(E.matchSku("ABC-123.jpg", list), null);       // not ABC-12 / ABC-1: next char is a digit
  assert.equal(E.matchSku("holiday.jpg", list), null);
  assert.equal(E.matchSku("folder/sub/X_1.jpg", list).sku, "X");
});
test("matchSku without list keeps hyphens and digits inside the SKU", () => {
  const pick = m => [m.sku, m.view];
  assert.deepEqual(pick(E.matchSku("ABC-123_2.jpg")), ["ABC-123", 2]);
  assert.deepEqual(pick(E.matchSku("ABC-123 (4).jpg")), ["ABC-123", 4]);
  assert.deepEqual(pick(E.matchSku("ABC-123.jpg")), ["ABC-123", 0]);
  assert.equal(E.matchSku("ABC-123_b.jpg").sku, "ABC-123");
  assert.equal(E.matchSku("_1.jpg").sku, "_1");
});
test("classify: SKU first, duplicates only within one SKU; identical photos of different SKUs are kept", () => {
  const recs = [
    { id: 1, name: "A_1.jpg", hash: "h1" }, { id: 2, name: "A_2.jpg", hash: "h1" },   // same SKU, same bytes → duplicate
    { id: 3, name: "B_1.jpg", hash: "h1" },                                            // other SKU, same bytes → kept
    { id: 4, name: "C_1.jpg", hash: "h2" }, { id: 5, name: "zzz.jpg", hash: "h3" },
  ];
  const r = E.classify(recs, ["A", "B", "C"]);
  assert.equal(r.decisions.get(1).status, "queued");
  assert.deepEqual([r.decisions.get(2).status, r.decisions.get(2).dupOf], ["duplicate", "A_1.jpg"]);
  assert.equal(r.decisions.get(3).status, "queued");
  assert.equal(r.decisions.get(5).status, "unmatched");
  assert.equal(r.crossSku.length, 1);
  assert.deepEqual(r.crossSku[0].map(x => x.sku).sort(), ["A", "B"]);
});
test("classify reports ambiguous matches and case-only SKU differences", () => {
  const amb = E.classify([{ id: 1, name: "ABC-1-2.jpg", hash: "x" }], ["ABC", "ABC-1"]);
  assert.deepEqual(amb.ambiguous, [{ file: "ABC-1-2.jpg", chosen: "ABC-1", candidates: ["ABC-1", "ABC"] }]);
  const cs = E.classify([{ id: 1, name: "abc_1.jpg", hash: "x" }, { id: 2, name: "ABC_2.jpg", hash: "y" }], null);
  assert.deepEqual(cs.caseMerged, [["abc", "ABC"]]);
  assert.equal(cs.decisions.get(2).sku, "abc");   // one spelling per SKU
});
test("safeName removes unsafe characters and reserved Windows names", () => {
  assert.equal(E.safeName("A/B:C*?"), "A_B_C");
  assert.equal(E.safeName("  my  sku "), "my_sku");
  assert.equal(E.safeName("CON"), "_CON");
  assert.equal(E.safeName("..."), "photo");
  assert.equal(E.safeName("Чашка 1"), "Чашка_1");
  assert.ok(E.safeName("x".repeat(300)).length <= 80);
});
test("planNames numbers views and resolves name conflicts without overwriting", () => {
  const { plan, conflicts } = E.planNames([
    { id: 1, sku: "SKU 600", view: 1, name: "SKU 600_1.jpg" },
    { id: 2, sku: "SKU_600", view: 1, name: "SKU_600_1.jpg" },
    { id: 3, sku: "A", view: 2, name: "a_2.jpg" },
    { id: 4, sku: "a", view: 1, name: "A_1.jpg" },
    { id: 5, sku: "A", view: 0, name: "A.jpg" },
  ]);
  assert.equal(plan.get(1), "SKU_600_1");
  assert.equal(plan.get(2), "SKU_600__2_1");
  assert.equal(conflicts.length, 1);
  assert.deepEqual([plan.get(5), plan.get(4), plan.get(3)], ["A_1", "A_2", "A_3"]);  // same SKU, case-insensitive
  const names = [...plan.values()].map(s => s.toLowerCase());
  assert.equal(new Set(names).size, names.length);
});

test("report counts and missing SKUs; CSV is Excel-safe", () => {
  const files = [
    { name: "A_1.jpg", status: "ok", sku: "A", outputs: ["1000x1000/A_1.jpg"] },
    { name: "A copy.jpg", status: "duplicate", dupOf: "A_1.jpg" },
    { name: "=HYPERLINK(1).jpg", status: "unmatched" },
    { name: "bad.jpg", status: "unreadable", reason: "damaged; \"x\"" },
  ];
  const rep = E.buildReport({ files, skuList: ["A", "B"], results: [1], settings: {} });
  assert.deepEqual(rep.missingSkus, ["B"]);
  assert.equal(rep.counts.duplicates, 1); assert.equal(rep.counts.unreadable, 1); assert.equal(rep.counts.unmatched, 1);
  const csv = E.reportCsv(rep);
  assert.ok(csv.startsWith("﻿file;status;"));
  assert.ok(csv.includes(`"'=HYPERLINK(1).jpg"`));
  assert.ok(csv.includes(`"damaged; ""x"""`));
  assert.ok(csv.includes("missing_sku"));
});
test("CSV injection rules of yuvi.mp/v0.1 §4.4", () => {
  const rep = E.buildReport({ files: [
    { name: "+cmd.jpg", status: "unmatched" }, { name: "\uff1dSUM(1).jpg", status: "unmatched" }, { name: "@x.jpg", status: "unmatched" },
    { name: "ok.jpg", status: "ok", width: -12, height: "3,5", outputs: [] }], skuList: null, results: [], settings: {} });
  const csv = E.reportCsv(rep);
  assert.ok(csv.includes(`"'+cmd.jpg"`) && csv.includes(`"'\uff1dSUM(1).jpg"`) && csv.includes(`"'@x.jpg"`));
  assert.ok(csv.includes(";-12;") && csv.includes(`;"3,5";`) === false && csv.includes(";3,5;"));
});

// --- contract yuvi.mp/v0.1 static checks
test("manifest.json is strict JSON with the v0.1 schema and safe flags", () => {
  const m = JSON.parse(read("manifest.json"));
  assert.equal(m.schema, "yuvi.mp/v0.1"); assert.equal(m.id, "MP-002"); assert.equal(m.slug, "product-photo");
  for (const [k, v] of Object.entries({ processing: "local", network: "none", ai: "none", storage: "none", payment: "none", data: "synthetic-only" })) assert.equal(m[k], v, k);
  assert.ok(["draft", "preview", "candidate"].includes(m.status));
  assert.equal(m.inputs[0].count, E.LIMITS.maxFiles); assert.equal(m.inputs[0].max_pixels, E.LIMITS.maxSourcePixels);
});
test("no network, cross-window, storage or HTML-injection APIs in product code", () => {
  const banned = /postMessage|window\.(parent|opener|top)\b|\bparent\.|\bopener\b|BroadcastChannel|SharedWorker|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie|importScripts|https?:\/\//;
  for (const f of ["app.js", "engine.js", "demo/demo.js"]) {
    const code = read(f).split("\n").filter(l => !/^\s*\/\//.test(l)).join("\n");
    const m = code.match(banned); assert.equal(m, null, `${f}: ${m && m[0]}`);
  }
});
test("index.html has the required CSP, noindex and no external resources", () => {
  const html = read("index.html");
  assert.ok(html.includes(`content="default-src 'self'; img-src 'self' data: blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"`));
  assert.ok(/<meta name="robots" content="noindex">/.test(html)); assert.ok(/<html lang="uk">/.test(html));
  assert.equal(/(src|href)="(https?:)?\/\//.test(html), false);
});
test("size budget: ≤ 300 KB without demo/", () => {
  const n = ["index.html", "manifest.json", "engine.js", "app.js", "style.css", "README.md"].reduce((a, f) => a + statSync(new URL(f, HERE)).size, 0);
  assert.ok(n <= 300 * 1024, String(n));
});

// --- binary formats
function fakeJpeg(w, h) { return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]); }
test("EXIF orientation read/write and SOF size", () => {
  const j = fakeJpeg(4032, 3024);
  assert.equal(E.jpegOrientation(j), 1);
  for (const o of [1, 3, 6, 8]) assert.equal(E.jpegOrientation(E.withExifOrientation(j, o)), o);
  assert.deepEqual(E.jpegSize(E.withExifOrientation(j, 6)), { w: 4032, h: 3024 });
  assert.equal(E.swapsAxes(6), true); assert.equal(E.swapsAxes(3), false);
});
test("EXIF parser survives truncated and garbage input", () => {
  const e = E.withExifOrientation(fakeJpeg(10, 10), 6);
  for (let n = 0; n < e.length; n++) { E.jpegOrientation(e.slice(0, n)); E.jpegSize(e.slice(0, n)); }
  assert.equal(E.jpegOrientation(new Uint8Array([1, 2, 3, 4, 5])), 1);
  assert.equal(E.jpegSize(new Uint8Array(0)), null);
});
test("imageSize reads PNG / GIF / WebP headers without decoding", () => {
  const png = new Uint8Array(24); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x1f, 0x80, 0, 0, 0x17, 0xa0]);
  assert.deepEqual(E.imageSize(png, "image/png"), { w: 8064, h: 6048 });
  assert.deepEqual(E.imageSize(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x20, 0x03, 0x58, 0x02]), "image/gif"), { w: 800, h: 600 });
  const vp8x = new Uint8Array(30); vp8x.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58]);
  vp8x.set([0x7f, 0x1f, 0x00, 0x9f, 0x17, 0x00], 24);   // 8064-1, 6048-1
  assert.deepEqual(E.imageSize(vp8x, "image/webp"), { w: 8064, h: 6048 });
  assert.equal(E.imageSize(new Uint8Array(4), "image/heic"), null);
});
test("sniff detects real type regardless of extension", () => {
  assert.equal(E.sniff(fakeJpeg(1, 1)), "image/jpeg");
  assert.equal(E.sniff(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(E.sniff(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63])), "image/heic");
  assert.equal(E.sniff(new TextEncoder().encode("hello world, not an image")), "");
});

test("looksTruncated flags cut-off JPEG/PNG", () => {
  const j = fakeJpeg(1, 1);
  assert.equal(E.looksTruncated(j, "image/jpeg"), false);
  assert.equal(E.looksTruncated(j.slice(0, j.length - 5), "image/jpeg"), true);
  const pad = new Uint8Array(j.length + 10); pad.set(j);
  assert.equal(E.looksTruncated(pad, "image/jpeg"), false);
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);
  assert.equal(E.looksTruncated(png, "image/png"), false);
  assert.equal(E.looksTruncated(png.slice(0, 10), "image/png"), true);
});
test("CSV: formulas hidden behind spaces / control characters are neutralised; real CSV reader round-trip", () => {
  const nasty = [" =1+1", "\u00a0+cmd", "\u0001@x", "\u3000-y", "\t=t", "\r=r", "\uff1dz", "a;b", 'q"uote', "line\nbreak", " pad ", "-12", "3,5", "-", "normal"];
  for (const v of nasty.slice(0, 7)) assert.ok(E.csvCell(v).startsWith(`"'`), JSON.stringify(v) + " → " + E.csvCell(v));
  assert.equal(E.csvCell("-12"), "-12"); assert.equal(E.csvCell("3,5"), "3,5"); assert.equal(E.csvCell("normal"), "normal");
  const rep = { files: nasty.map(n => ({ name: n, status: "ok", reason: "", sku: n, duplicateOf: "", width: 1, height: 1, exifOrientation: 1, transparent: false, outputs: [] })), missingSkus: [], issues: [] };
  const dir = mkdtempSync(join(tmpdir(), "pp-csv-")); const p = join(dir, "r.csv"); writeFileSync(p, E.reportCsv(rep));
  const out = JSON.parse(execFileSync("python3", ["-I", "-c", `
import csv,sys,json
rows=list(csv.reader(open(sys.argv[1],encoding="utf-8-sig",newline=""),delimiter=";"))
print(json.dumps([r[0] for r in rows[1:]]))`, p]).toString());
  const expect = nasty.map(v => (/^[\s\u0000-\u001f\u00a0\u3000]*[=+\-@\uff1d]/.test(v) || /^[\t\r]/.test(v)) && !/^-?\d+([.,]\d+)?$/.test(v) ? "'" + v : v);
  assert.deepEqual(out, expect);
});
test("crc32 known vector", () => {
  assert.equal(E.crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
});
test("ZIP: valid archive with UTF-8 names, verified by an independent reader (python zipfile)", () => {
  const enc = new TextEncoder();
  const big = new Uint8Array(300000); for (let i = 0; i < big.length; i++) big[i] = (i * 7) & 255;
  const z = E.zipBytes([
    { name: "1000x1000/SKU-1_1.jpg", data: big },
    { name: "1000x1000/Чашка_1.jpg", data: enc.encode("кириличне ім'я") },
    { name: "report.csv", data: enc.encode("﻿a;b\r\n") },
    { name: "empty.txt", data: new Uint8Array(0) },
  ], new Date(2026, 11, 7, 14, 50, 0));
  const dir = mkdtempSync(join(tmpdir(), "pp-zip-")); const p = join(dir, "t.zip"); writeFileSync(p, z);
  const out = execFileSync("python3", ["-I", "-c", `
import zipfile,sys,hashlib
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print("|".join(i.filename+":"+str(i.file_size) for i in z.infolist()))
d=z.read("1000x1000/SKU-1_1.jpg"); print(len(d), all(d[i]==(i*7)&255 for i in range(len(d))))
print(z.infolist()[0].date_time)`, p]).toString().trim().split("\n");
  assert.equal(out[0], "1000x1000/SKU-1_1.jpg:300000|1000x1000/Чашка_1.jpg:26|report.csv:8|empty.txt:0");
  assert.equal(out[1], "300000 True");
  assert.equal(out[2], "(2026, 12, 7, 14, 50, 0)");
});
test("ZIP refuses duplicate entry names (case-insensitive) instead of overwriting", () => {
  assert.throws(() => E.zipBytes([{ name: "a/X.jpg", data: new Uint8Array(1) }, { name: "a/x.jpg", data: new Uint8Array(1) }]), /duplicate/);
});
