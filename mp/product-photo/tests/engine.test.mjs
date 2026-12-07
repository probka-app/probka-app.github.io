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
  // R3 CHANGE: format is explicit; case variants are separate SKUs (reported), not duplicates. Old input was a mix of
  // CSV and plain lines — exactly the "guess the format" behaviour R3 forbids.
  const t = E.parseSkuList("ABC-1\nXYZ 2\nabc-1\n\n  Q-9  \nABC-1\n", "txt");
  assert.deepEqual(t.skus, ["ABC-1", "XYZ 2", "abc-1", "Q-9"]);
  assert.deepEqual(t.duplicates, ["ABC-1"]);
  assert.deepEqual(t.caseVariants, [["ABC-1", "abc-1"]]);
  assert.deepEqual(t.empty, [4]);
  const c = E.parseSkuList("sku;name\nABC-1;Mug\n\"XYZ 2\";Cup\n", "csv");
  assert.deepEqual([c.skus, c.delimiter, c.error], [["ABC-1", "XYZ 2"], ";", ""]);
});
test("matchSku with list: exact > prefix > case-insensitive; separator required", () => {
  // R3 CHANGE: case-sensitive first; a case-only match is labelled "normalized"; real ambiguity is "review", not "longest wins".
  const list = ["ABC-1", "ABC-12", "X"];
  const m = E.matchSku("abc-12_3.JPG", list);
  assert.deepEqual([m.sku, m.view, m.match, m.candidates], ["ABC-12", 3, "normalized", ["ABC-12"]]);
  const a = E.matchSku("ABC-1 (2).png", list);
  assert.deepEqual([a.sku, a.view, a.match], ["ABC-1", 2, "prefix"]);
  assert.deepEqual([E.matchSku("ABC-1.jpg", list).sku, E.matchSku("ABC-1.jpg", list).view, E.matchSku("ABC-1.jpg", list).match], ["ABC-1", 0, "exact"]);
  const two = E.matchSku("ABC-1-2.jpg", ["ABC", "ABC-1"]);   // "-2" is a view of ABC-1; "-1-2" is not a single view of ABC
  assert.deepEqual([two.sku, two.match, two.candidates], ["ABC-1", "prefix", ["ABC", "ABC-1"]]);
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
test("classify: REVIEW for real ambiguity, normalized and inferred are reported, case is never merged", () => {
  // R3 CHANGE: was "longest prefix chosen" + "case spellings merged"; both are now forbidden without a user policy.
  const amb = E.classify([{ id: 1, name: "ABC-1-front_x.jpg", hash: "x" }], ["ABC", "ABC-1"]);
  assert.deepEqual(amb.review, [{ file: "ABC-1-front_x.jpg", candidates: ["ABC-1", "ABC"] }]);
  assert.equal(amb.decisions.get(1).status, "review");
  const cs = E.classify([{ id: 1, name: "abc_1.jpg", hash: "x" }, { id: 2, name: "ABC_2.jpg", hash: "y" }], null);
  assert.deepEqual([cs.decisions.get(1).sku, cs.decisions.get(2).sku], ["abc", "ABC"]);
  assert.deepEqual(cs.inferred.map(i => i.sku), ["abc", "ABC"]);
  assert.ok([...cs.decisions.values()].every(d => d.match === "inferred"));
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
  assert.equal(conflicts.length, 2);
  // R3 CHANGE: "A" and "a" are different SKUs; their names collide on case-insensitive disks, so "a" gets "__2" and a conflict.
  assert.deepEqual([plan.get(5), plan.get(3), plan.get(4)], ["A_1", "A_2", "a__2_1"]);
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

// ---------- R3: SKU list parsing class (quotes, escaped quotes, BOM, bad records, empty values), no format guessing
test("R3 CSV: quoted delimiter is kept — SKU;name / \"AB,12\";Item → AB,12 (independent counterexample)", () => {
  const r = E.parseSkuList('SKU;name\n"AB,12";Item', "csv");
  assert.deepEqual([r.skus, r.error, r.delimiter], [["AB,12"], "", ";"]);
  // the same with "," as the delimiter: a quoted ";" and "," survive
  assert.deepEqual(E.parseSkuList('sku,name\n"AB,12",Item\n"C;D",x', "csv").skus, ["AB,12", "C;D"]);
  // typographic quotes are not CSV quotes: kept literally, never cut at the comma
  assert.deepEqual(E.parseSkuList("SKU;name\n”AB,12”;Item", "csv").skus, ["”AB,12”"]);
});
test("R3 CSV: escaped quotes, CRLF, quoted newline, BOM, TAB, sku column not first", () => {
  const r = E.parseSkuList('﻿name;SKU;price\r\nMug;"A""B";1\r\nCup;"X\nY";2\r\n', "csv");
  assert.deepEqual([r.skus, r.bad, r.error], [['A"B', "X\nY"], [], ""]);
  assert.deepEqual(E.parseSkuList("sku\tname\nT-1\tTea\n", "csv").skus, ["T-1"]);
  assert.deepEqual(E.parseSkuList("﻿ABC\n", "txt").skus, ["ABC"]);   // BOM never becomes part of a SKU
});
test("R3 CSV: bad records and empty values are skipped and reported with line numbers, never repaired", () => {
  const r = E.parseSkuList('sku;name\nOK-1;a\n"BAD;b\nOK-2;c', "csv");
  assert.deepEqual(r.skus, ["OK-1"]);                                     // unclosed quote swallows the rest: reported
  assert.deepEqual(r.bad.map(b => b.line), [3]);
  const q = E.parseSkuList('sku;name\nA"B;x\n"C"D;y\nE;1;extra\nF\n;empty\n"";e2\nG;ok\n', "csv");
  assert.deepEqual(q.skus, ["G"]);
  assert.deepEqual(q.bad.map(b => b.line), [2, 3, 4, 5]);
  assert.deepEqual(q.empty, [6, 7]);
});
test("R3 CSV: ambiguous or header-less files are rejected, not guessed", () => {
  assert.match(E.parseSkuList("ABC;1\nDEF;2", "csv").error, /колонки «sku»/);        // no header
  assert.match(E.parseSkuList("sku\nA;1\nB,2", "csv").error, /неоднозначний/);      // one-column header, mixed delimiters in rows
  assert.match(E.parseSkuList("sku\nA;1\n", "csv").error, /неоднозначний/);         // one-column header, rows have ";"
  assert.match(E.parseSkuList("sku;sku\nA;B", "csv").error, /колонки «sku»/);       // two sku columns
  assert.deepEqual(E.parseSkuList("sku\nA\nB\n", "csv").skus, ["A", "B"]);          // one column, no delimiters: fine
  assert.match(E.parseSkuList("A", "xlsx").error, /формат/);
  // TXT: one line = one SKU, commas and semicolons are part of the SKU
  assert.deepEqual(E.parseSkuList("AB,12\nC;D\nsku\n", "txt").skus, ["AB,12", "C;D", "sku"]);
});
test("R3 SKU list limits are checked before parsing: 5 MB, 50 000 rows", () => {
  assert.equal(E.LIMITS.maxSkuBytes, 5 * 1048576); assert.equal(E.LIMITS.maxSkuRows, 50000);
  assert.match(E.parseSkuList(Array.from({ length: 50001 }, (_, i) => "S" + i).join("\n"), "txt").error, /50000 рядків/);
  assert.equal(E.parseSkuList(Array.from({ length: 50000 }, (_, i) => "S" + i).join("\n"), "txt").skus.length, 50000);
  assert.match(E.parseSkuList("x".repeat(5 * 1048576 + 1), "txt").error, /МБ/);
  const m = JSON.parse(readFileSync(new URL("../manifest.json", import.meta.url)));
  const sku = m.inputs.find(i => /csv/.test(i.kind));
  assert.deepEqual([sku.max_bytes, sku.max_rows], [5242880, 50000]);
});
test("R3 matching: exact never ambiguous because of a shorter prefix; case variants never merged", () => {
  // independent counterexamples from the R3 audit
  const e = E.matchSku("ABC-1.jpg", ["ABC", "ABC-1"]);
  assert.deepEqual([e.sku, e.match], ["ABC-1", "exact"]);
  const c = E.classify([{ id: 1, name: "ABC-1.jpg", hash: "x" }], ["ABC", "ABC-1"]);
  assert.deepEqual([c.decisions.get(1).status, c.review.length], ["queued", 0]);
  // list has ABC and abc: each exact spelling goes to its own SKU; a third spelling needs REVIEW
  const L = E.parseSkuList("ABC\nabc", "txt").skus;
  assert.deepEqual(L, ["ABC", "abc"]);
  assert.equal(E.matchSku("abc_1.jpg", L).sku, "abc");
  assert.equal(E.matchSku("ABC_1.jpg", L).sku, "ABC");
  const r = E.matchSku("Abc_1.jpg", L);
  assert.deepEqual([r.sku, r.match, r.candidates.sort()], [null, "review", ["ABC", "abc"]]);
  // duplicates are per exact SKU: the same bytes as ABC_1 and abc_1 are both kept
  const d = E.classify([{ id: 1, name: "ABC_1.jpg", hash: "h" }, { id: 2, name: "abc_1.jpg", hash: "h" }], L);
  assert.deepEqual([d.decisions.get(1).status, d.decisions.get(2).status, d.crossSku.length], ["queued", "queued", 1]);
  // a unique case-insensitive match is accepted but labelled
  assert.equal(E.matchSku("sku-9_2.png", ["SKU-9"]).match, "normalized");
});
test("R3 without a list SKUs are inferred and reported as assumptions; missing SKUs are exact", () => {
  const m = E.matchSku("IMG_0042.jpg", null);
  assert.deepEqual([m.sku, m.match], ["IMG_0042", "inferred"]);
  const files = [
    { name: "IMG_0042.jpg", status: "ok", sku: "IMG_0042", match: "inferred", outputs: ["1000x1000/IMG_0042_1.jpg"] },
    { name: "x.jpg", status: "review", match: "review", candidates: ["=A", "A-1"], reason: "", outputs: [] },
    { name: "abc_1.jpg", status: "ok", sku: "abc", match: "exact", outputs: ["1000x1000/abc_1.jpg"] },
  ];
  const rep = E.buildReport({ files, skuList: ["ABC", "abc"], results: [1, 2], settings: {} });
  assert.deepEqual(rep.missingSkus, ["ABC"]);
  assert.deepEqual([rep.counts.inferredSku, rep.counts.review, rep.counts.exported], [1, 1, 2]);
  assert.deepEqual(rep.files.map(f => f.match), ["inferred", "review", "exact"]);
  const csv = E.reportCsv(rep);
  assert.match(csv, /;sku_match;/);
  assert.match(csv, /IMG_0042\.jpg;ok;;IMG_0042;inferred;/);
});

// ---------- R3-FIX-001: one line-break rule (LF, CRLF, CR) for the row limit, TXT and CSV; provided-but-empty list is an error
test("FIX-001 row limit: 50 000 accepted / 50 001 refused for LF, CRLF and CR, with and without a final line break", () => {
  for (const nl of ["\n", "\r\n", "\r"]) for (const tail of ["", nl]) {
    const make = n => Array.from({ length: n }, (_, i) => "S" + i).join(nl) + tail;
    const ok = E.parseSkuList(make(50000), "txt"), over = E.parseSkuList(make(50001), "txt");
    const tag = JSON.stringify(nl + "|" + tail);
    assert.deepEqual([ok.error, ok.skus.length, E.countLines(make(50000))], ["", 50000, 50000], tag);
    assert.match(over.error, /50000 рядків/, tag); assert.equal(over.skus.length, 0, tag);
    // CSV: header + 49 999 rows = 50 000 lines accepted; header + 50 000 rows refused
    const csvOk = E.parseSkuList("sku" + nl + make(49999), "csv"), csvOver = E.parseSkuList("sku" + nl + make(50000), "csv");
    assert.deepEqual([csvOk.error, csvOk.skus.length], ["", 49999], tag);
    assert.match(csvOver.error, /50000 рядків/, tag);
  }
  assert.deepEqual([E.countLines(""), E.countLines("a"), E.countLines("a\r\nb"), E.countLines("a\rb\r"), E.countLines("a\n\nb")], [0, 1, 2, 2, 3]);
});
test("FIX-001 TXT and CSV split lines identically; CSV line numbers are right for CR and CRLF", () => {
  for (const nl of ["\n", "\r\n", "\r"]) {
    assert.deepEqual(E.parseSkuList(["A", "B", "", "C"].join(nl), "txt").skus, ["A", "B", "C"]);
    assert.deepEqual(E.parseSkuList(["A", "B", "", "C"].join(nl), "txt").empty, [3]);
    const c = E.parseSkuList(["sku;name", '"X' + nl + 'Y";q', "C;y", ";z", 'B"AD;w'].join(nl), "csv");
    assert.deepEqual([c.skus, c.empty, c.bad.map(b => b.line)], [["X" + nl + "Y", "C"], [5], [6]], JSON.stringify(nl));
  }
});
test("FIX-001 a provided list without any valid SKU is an error, not 'no list'", () => {
  const r = E.parseSkuList("sku;name\n;Item", "csv");
  assert.deepEqual([r.provided, r.skus, r.empty], [true, [], [2]]);
  assert.match(r.error, /немає жодного коректного SKU/);
  assert.match(E.parseSkuList("sku;name\n", "csv").error, /немає жодного коректного SKU/);
  assert.match(E.parseSkuList('sku;name\n"bad;x', "csv").error, /немає жодного коректного SKU/);
  const blank = E.parseSkuList(" \r\n\t\n", "txt");                          // deliberately empty: no list, no error
  assert.deepEqual([blank.provided, blank.error, blank.skus], [false, "", []]);
  assert.deepEqual([E.parseSkuList("", "csv").provided, E.parseSkuList("", "csv").error], [false, ""]);
});
