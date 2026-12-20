// YUVI-MP-002 Product Photo — interface (contract yuvi.mp/v0.1). Everything runs in this browser tab:
// no network, no AI, no storage, no cross-window APIs. Photos are processed one at a time.
//
// R2 rules (owner acceptance review 2026-12-07):
// - a run works on an immutable snapshot of files + settings; controls are locked while it runs; no second run;
// - any change after a run invalidates the old result (previews, Blob URLs and ZIP data are released);
// - one photo is exported atomically in all sizes or not at all (errors, cancel, result limit);
// - output folder name = report = real pixels (sizes that cannot be made exactly are refused up front).
import * as E from "./engine.js";

function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "hidden") e.hidden = !!v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
const fmtBytes = n => n < 1024 ? n + " Б" : n < 1048576 ? (n / 1024).toFixed(1) + " КБ" : (n / 1048576).toFixed(2) + " МБ";
const MB = n => Math.round(n / 1048576);

// ---------- delivery (yuvi.mp/v0.1 §5): a[download] only
function save(name, mime, bytes) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  try {
    const u = URL.createObjectURL(blob); const a = h("a", { href: u, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch {}
}

// ---------- state
const PRESETS = [
  { w: 1000, h: 1000, note: "квадрат, типовий для маркетплейсів" }, { w: 1200, h: 1200, note: "квадрат" },
  { w: 2000, h: 2000, note: "квадрат для зуму" }, { w: 800, h: 800, note: "легкий квадрат" },
  { w: 1080, h: 1350, note: "4:5, Instagram" }, { w: 1200, h: 1600, note: "3:4" },
];
const FORMATS = [["image/jpeg", "JPG", "jpg"], ["image/webp", "WEBP", "webp"], ["image/png", "PNG", "png"]];
const st = {
  files: [], sizes: [{ w: 1000, h: 1000, label: "1000x1000" }], type: "image/jpeg", q: 0.86, mode: "contain",
  bg: "#ffffff", transparent: false, padPct: 0, allowUpscale: false, skuText: "", skuFormat: "txt",
  skuError: "",          // set when a chosen SKU file was refused: blocks the run until valid input or explicit clearing
  canEncode: { "image/jpeg": true, "image/webp": null, "image/png": true },
  autoOrient: true,      // does this browser apply EXIF orientation on decode? (probed at start)
  busy: null,            // null | "run" | "demo" | "sku"
  run: null,             // { cancel: false } while running
  result: null,          // { outputs, report, urls[] } of the last finished run; dropped on any change
};

async function probe() {
  const c = document.createElement("canvas"); c.width = 2; c.height = 1;
  c.getContext("2d").fillRect(0, 0, 2, 1);
  const w = await new Promise(r => c.toBlob(r, "image/webp", 0.8));
  st.canEncode["image/webp"] = !!w && w.type === "image/webp";
  try {   // 2×1 JPEG tagged "rotate 90°": a browser that honours EXIF returns 1×2
    const j = new Uint8Array(await (await new Promise(r => c.toBlob(r, "image/jpeg", 0.9))).arrayBuffer());
    const b = await decodeBlob(new Blob([E.withExifOrientation(j, 6)], { type: "image/jpeg" }));
    st.autoOrient = b.width === 1 && b.height === 2; b.close();
  } catch { st.autoOrient = true; }
}

async function decodeBlob(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: "from-image" }); } catch {}
  }
  const u = URL.createObjectURL(file);
  try {
    const im = new Image(); im.decoding = "async"; im.src = u; await im.decode();
    return { width: im.naturalWidth, height: im.naturalHeight, src: im, close() { im.src = ""; } };
  } finally { URL.revokeObjectURL(u); }
}

// Draw src so that it fills (dx,dy,dw,dh) as EXIF orientation o would display it (used when the browser does not rotate).
export function drawOriented(x, src, o, dx, dy, dw, dh) {
  x.save(); x.translate(dx, dy);
  const sw = E.swapsAxes(o);
  switch (o) {
    case 2: x.transform(-1, 0, 0, 1, dw, 0); break;
    case 3: x.transform(-1, 0, 0, -1, dw, dh); break;
    case 4: x.transform(1, 0, 0, -1, 0, dh); break;
    case 5: x.transform(0, 1, 1, 0, 0, 0); break;
    case 6: x.transform(0, 1, -1, 0, dw, 0); break;
    case 7: x.transform(0, -1, -1, 0, dw, dh); break;
    case 8: x.transform(0, -1, 1, 0, 0, dh); break;
  }
  x.drawImage(src, 0, 0, sw ? dh : dw, sw ? dw : dh); x.restore();
}

function hasAlpha(src, w, hh) {
  const k = Math.min(1, 256 / Math.max(w, hh));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(hh * k));
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(src, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data; let r = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { r = true; break; }
  c.width = c.height = 0; return r;
}
async function sha256(buf) {
  if (crypto?.subtle) return E.hex(await crypto.subtle.digest("SHA-256", buf));
  return "crc" + E.crc32(new Uint8Array(buf)).toString(16) + "-" + buf.byteLength;
}
const add = (r, t) => { r.reason = r.reason ? r.reason + "; " + t : t; };

// ---------- the batch: works only on the snapshot S
export async function runBatch(S, run, progress) {
  const fmt = FORMATS.find(f => f[0] === S.type);
  if (S.skuError) throw new Error("Список SKU не прийнято: " + S.skuError);
  const skuList = E.parseSkuList(S.skuText, S.skuFormat);
  if (skuList.error) throw new Error("Список SKU не прийнято: " + skuList.error);
  const useList = skuList.provided;   // a provided list is never silently replaced by inferred SKUs
  const settings = { sizes: S.sizes.map(s => s.label), format: fmt[1], quality: S.type === "image/png" ? null : S.q, fit: S.mode,
    background: S.transparent && S.type !== "image/jpeg" ? "transparent" : S.bg, paddingPct: S.padPct, upscale: S.allowUpscale,
    skuList: useList ? skuList.skus.length : 0, skuListFormat: useList ? S.skuFormat : null, browserAppliesExif: S.autoOrient };
  const recs = S.files.map((f, i) => ({ id: i, file: f, name: f.name, size: f.size, status: "pending", outputs: [] }));
  const issues = [];
  let stopReason = "";

  // pass 1: header checks, hash (one file in memory at a time)
  let total = 0;
  for (const r of recs) {
    if (run.cancel) { stopReason = "cancel"; break; }
    progress(`Перевіряю файли: ${r.id + 1} з ${recs.length}`, (r.id + 1) / recs.length * 0.15);
    total += r.size;
    if (r.size > E.LIMITS.maxFileBytes) { r.status = "skipped"; r.reason = `файл більший за ${MB(E.LIMITS.maxFileBytes)} МБ`; continue; }
    if (total > E.LIMITS.maxBatchBytes) { r.status = "skipped"; r.reason = `партія більша за ${MB(E.LIMITS.maxBatchBytes)} МБ — обробіть решту окремо`; continue; }
    let buf;
    try { buf = await r.file.arrayBuffer(); } catch { r.status = "unreadable"; r.reason = "файл не читається"; continue; }
    const u8 = new Uint8Array(buf);
    r.mime = E.sniff(u8.subarray(0, 64));
    if (!r.mime) { r.status = "unreadable"; r.reason = buf.byteLength ? "не схоже на зображення" : "порожній файл"; continue; }
    r.hash = await sha256(buf);
    r.truncated = E.looksTruncated(u8, r.mime);
    r.orientation = r.mime === "image/jpeg" ? E.jpegOrientation(buf) : 1;
    r.headerSize = E.imageSize(u8.subarray(0, Math.min(u8.length, 1 << 20)), r.mime) || (r.mime === "image/jpeg" ? E.jpegSize(buf) : null);
    buf = null;
    if (r.headerSize && r.headerSize.w * r.headerSize.h > E.LIMITS.maxSourcePixels) {
      r.status = "skipped"; r.reason = `завелике фото: ${r.headerSize.w}×${r.headerSize.h} (${(r.headerSize.w * r.headerSize.h / 1e6).toFixed(1)} МП), ліміт 24 МП (24,5 млн пікселів)`;
      continue;
    }
  }
  if (stopReason) for (const r of recs) if (r.status === "pending" && !r.hash) { r.status = "skipped"; r.reason = "скасовано"; }

  // SKU first, then duplicates within the same SKU
  const ready = recs.filter(r => r.status === "pending" && r.hash);
  const cls = E.classify(ready.map(r => ({ id: r.id, name: r.name, hash: r.hash })), useList ? skuList.skus : null);
  for (const r of ready) {
    const d = cls.decisions.get(r.id);
    r.status = d.status; r.sku = d.sku; r.view = d.view; r.match = d.match; r.candidates = d.candidates;
    if (d.status === "unmatched") r.reason = "назва не відповідає жодному SKU зі списку";
    if (d.status === "review") r.reason = `може належати кільком SKU: ${d.candidates.join(", ")} — перейменуйте файл або уточніть список`;
    if (d.match === "normalized") add(r, `SKU «${d.sku}» знайдено без урахування регістру`);
    if (d.match === "inferred") add(r, `SKU «${d.sku}» припущено з назви файлу, не перевірено списком`);
    if (d.status === "duplicate") { r.dupOf = d.dupOf; r.reason = `той самий вміст, що й ${d.dupOf}, у тому самому SKU`; }
  }
  for (const a of cls.review) issues.push({ type: "sku_review", file: a.file, sku: a.candidates.join(", "), text: `не експортовано: може належати кільком SKU (${a.candidates.join(", ")})` });
  for (const a of cls.normalized) issues.push({ type: "sku_normalized", file: a.file, sku: a.sku, text: `збіг лише без урахування регістру: ${a.file} → ${a.sku}` });
  if (useList) {
    for (const c of skuList.caseVariants) issues.push({ type: "sku_list_case_variants", sku: c.join(", "), text: `у списку є SKU, що різняться лише регістром (вважаються різними): ${c.join(" / ")}` });
    for (const b of skuList.bad) issues.push({ type: "sku_list_bad_row", text: `рядок ${b.line} списку SKU пропущено: ${b.reason}` });
    if (skuList.empty.length) issues.push({ type: "sku_list_empty", text: `порожні SKU у рядках: ${skuList.empty.join(", ")}` });
  }
  for (const g of cls.crossSku) issues.push({ type: "same_photo_different_sku", sku: g.map(x => x.sku).join(", "), text: `однакове фото в різних SKU (усі збережено): ${g.map(x => `${x.file} → ${x.sku}`).join("; ")}` });
  if (useList && skuList.duplicates.length) issues.push({ type: "sku_list_duplicates", text: "повтори у списку SKU: " + skuList.duplicates.join(", ") });

  const queued = recs.filter(r => r.status === "queued");
  const { plan, conflicts } = E.planNames(queued.map(r => ({ id: r.id, sku: r.sku, view: r.view, name: r.name })));
  for (const c of conflicts) issues.push({ type: "name_conflict", sku: c.sku, text: `SKU «${c.sku}» і «${c.other}» дають однакову назву файлу; для «${c.sku}» використано «${c.resolvedAs}»` });

  // pass 2: one photo at a time, all sizes, committed atomically
  const outputs = [], usedNames = new Set();
  let outBytes = 0, done = 0;
  for (const r of queued) {
    if (!stopReason && run.cancel) stopReason = "cancel";
    if (stopReason) { r.status = "skipped"; r.reason = stopReason === "cancel" ? "скасовано" : `ліміт результатів ${MB(E.LIMITS.maxOutputBytes)} МБ — обробіть решту окремою партією`; continue; }
    progress(`Обробляю ${done + 1} з ${queued.length}: ${r.name}`, 0.15 + 0.85 * done / queued.length);
    let bmp = null; const pending = []; let pendingBytes = 0;
    try {
      bmp = await decodeBlob(r.file);
      const manual = !S.autoOrient && r.orientation > 1 ? r.orientation : 1;
      const W = E.swapsAxes(manual) ? bmp.height : bmp.width, H = E.swapsAxes(manual) ? bmp.width : bmp.height;
      r.width = W; r.height = H;
      if (W * H > E.LIMITS.maxSourcePixels) {
        r.status = "skipped"; r.reason = `завелике фото: ${W}×${H} — розмір відомий лише після декодування, ліміт 24 МП (24,5 млн пікселів)`; continue;
      }
      const src = bmp.src || bmp;
      r.hasAlpha = r.mime !== "image/jpeg" && hasAlpha(src, bmp.width, bmp.height);
      const base = plan.get(r.id);
      for (const s of S.sizes) {
        if (run.cancel) throw new Error("cancel");
        const f = E.fitRect(W, H, s.w, s.h, { mode: S.mode, allowUpscale: S.allowUpscale, padPct: S.padPct });
        const c = document.createElement("canvas"); c.width = s.w; c.height = s.h;
        const opaque = S.type === "image/jpeg" || !S.transparent;
        const x = c.getContext("2d", { alpha: !opaque });
        x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
        if (opaque) { x.fillStyle = S.bg; x.fillRect(0, 0, s.w, s.h); }
        drawOriented(x, src, manual, f.dx, f.dy, f.dw, f.dh);
        const realW = c.width, realH = c.height;
        const blob = await new Promise(res => c.toBlob(res, S.type, S.q));
        c.width = c.height = 0;                                      // release canvas memory now
        if (!blob) throw new Error(`браузер не створив файл ${fmt[1]}`);
        const u8 = new Uint8Array(await blob.arrayBuffer());
        const realMime = E.sniff(u8.subarray(0, 64));
        if (blob.type !== S.type || realMime !== S.type) throw new Error(`браузер зберіг ${realMime || blob.type || "невідомий формат"} замість ${fmt[1]}`);
        if (realW !== s.w || realH !== s.h) throw new Error(`розмір ${realW}×${realH} не збігається із запитаним ${s.label}`);
        if (outBytes + pendingBytes + blob.size > E.LIMITS.maxOutputBytes) throw new Error("limit");
        let path = `${E.sizeLabel(realW, realH)}/${base}.${fmt[2]}`;
        for (let k = 2; usedNames.has(path.toLowerCase()) || pending.some(p => p.path.toLowerCase() === path.toLowerCase()); k++) path = `${E.sizeLabel(realW, realH)}/${base}__${k}.${fmt[2]}`;
        pending.push({ path, blob, size: blob.size, crc: E.crc32(u8), w: realW, h: realH, mime: realMime, rec: r });
        pendingBytes += blob.size;
        if (f.small) r.small = true;
      }
      // commit the whole photo
      for (const p of pending) { outputs.push(p); usedNames.add(p.path.toLowerCase()); r.outputs.push(p.path); }
      outBytes += pendingBytes;
      r.status = "ok";
      if (r.small) add(r, "фото менше за рамку: не збільшено, розміщено по центру");
      if (r.hasAlpha && (S.type === "image/jpeg" || !S.transparent)) add(r, "прозорий фон замінено кольором " + S.bg);
      if (r.orientation > 1) add(r, `EXIF-орієнтацію ${r.orientation} враховано` + (manual > 1 ? " (поворот виконано інструментом)" : ""));
      if (r.truncated) add(r, "УВАГА: файл, схоже, обрізаний (немає кінця файлу) — перевірте низ фото");
      if (!r.headerSize) add(r, "розмір перевірено лише після декодування");
    } catch (e) {
      const m = e?.message || "";
      if (m === "cancel") { stopReason = "cancel"; r.status = "skipped"; r.reason = "скасовано під час обробки; частину розмірів не збережено"; }
      else if (m === "limit") { stopReason = "limit"; r.status = "skipped"; r.reason = `ліміт результатів ${MB(E.LIMITS.maxOutputBytes)} МБ — фото не додано, обробіть решту окремою партією`; }
      else if (r.width) { r.status = "failed"; r.reason = m || "помилка створення файлу"; }
      else { r.status = "unreadable"; r.reason = "файл пошкоджений або формат не підтримується цим браузером" + (r.mime === "image/heic" ? " (HEIC відкривається лише в Safari)" : ""); }
      // pending results of this photo are dropped: nothing partial reaches the ZIP
    } finally { try { bmp?.close(); } catch {} bmp = null; }
    done++;
    await new Promise(res => setTimeout(res, 0));
  }
  const report = E.buildReport({ files: recs, skuList: useList ? skuList.skus : null, results: outputs, settings });
  report.issues = issues;
  report.nameConflicts = conflicts;
  report.cancelled = stopReason === "cancel";
  report.stoppedByLimit = stopReason === "limit";
  report.outputs = outputs.map(o => ({ path: o.path, width: o.w, height: o.h, bytes: o.size, mime: o.mime }));
  report.limits = { ...E.LIMITS, note: "engineering limits, not measured on iPhone" };
  report.counts.zipBytesEstimate = outputs.reduce((a, o) => a + o.size + 30 + 46 + 2 * o.path.length, 22);
  progress("", 1);
  return { outputs, report };
}

function buildZip(result = st.result) {
  if (!result) throw new Error("немає результату");
  const enc = new TextEncoder();
  const csv = enc.encode(E.reportCsv(result.report)), json = enc.encode(JSON.stringify(result.report, null, 1));
  const entries = result.outputs.map(o => ({ name: o.path, data: o.blob, size: o.size, crc: o.crc }));
  entries.push({ name: "report.csv", data: csv }, { name: "report.json", data: json });
  return new Blob(E.zipParts(entries), { type: "application/zip" });
}

// ---------- UI
let ui = null;
function invalidate() {
  if (st.result) { for (const u of st.result.urls) URL.revokeObjectURL(u); st.result = null; }
  if (ui) ui.results.textContent = "";
}
// every user change goes through here: refused while a run is active, otherwise it drops the old result
function change(fn) {
  if (st.busy === "run") { if (ui) ui.err.textContent = "Дочекайтеся кінця обробки або скасуйте її."; return false; }
  fn(); invalidate(); if (ui) ui.refresh(); return true;
}
function lock(on) {
  for (const el of document.querySelectorAll("[data-lock]")) el.disabled = on;
  document.querySelector(".drop")?.classList.toggle("off", on);
}

async function start() {
  if (st.busy) throw new Error("busy: " + st.busy);
  if (!st.files.length) throw new Error("немає фото");
  const S = Object.freeze({ files: Object.freeze([...st.files]), sizes: Object.freeze(st.sizes.map(s => Object.freeze({ ...s }))),
    type: st.type, q: st.q, mode: st.mode, bg: st.bg, transparent: st.transparent, padPct: st.padPct, allowUpscale: st.allowUpscale,
    skuText: st.skuText, skuFormat: st.skuFormat, skuError: st.skuError, autoOrient: st.autoOrient });
  const L = S.skuError ? { error: S.skuError } : E.parseSkuList(S.skuText, S.skuFormat);
  if (L.error) { invalidate(); ui.err.textContent = "Список SKU не прийнято: " + L.error; throw new Error(ui.err.textContent); }
  invalidate();
  st.busy = "run"; st.run = { cancel: false }; lock(true);
  ui.cancel.hidden = false; ui.progress.hidden = false; ui.err.textContent = "";
  const t0 = performance.now();
  try {
    const res = await runBatch(S, st.run, (text, p) => { ui.progress.querySelector("p").textContent = text; ui.progress.querySelector("i").style.width = Math.round(p * 100) + "%"; });
    res.report.elapsedMs = Math.round(performance.now() - t0);
    st.result = { ...res, urls: [] };
    showResults(ui.results, st.result);
    return res.report;
  } finally {
    st.busy = null; st.run = null; lock(false); ui.refresh();
    ui.cancel.hidden = true; ui.progress.hidden = true;
  }
}

function build() {
  const root = document.getElementById("app"); root.textContent = "";
  const err = h("p", { class: "err", role: "alert" });
  const fileList = h("p", { class: "mut" });
  const addFiles = list => change(() => {
    const arr = [...list];
    const room = E.LIMITS.maxFiles - st.files.length;
    const tooBig = arr.filter(f => f.size > E.LIMITS.maxFileBytes);
    const ok = arr.filter(f => f.size <= E.LIMITS.maxFileBytes);
    st.files.push(...ok.slice(0, Math.max(0, room)));
    const msgs = [];
    if (ok.length > room) msgs.push(`За один раз — до ${E.LIMITS.maxFiles} фото (обмеження пам'яті телефона). Решту обробіть наступною партією.`);
    if (tooBig.length) msgs.push(`Пропущено файли, більші за ${MB(E.LIMITS.maxFileBytes)} МБ: ${tooBig.map(f => f.name).join(", ")}.`);
    err.textContent = msgs.join(" ");
  });
  const inp = h("input", { type: "file", accept: "image/*,.heic,.heif", multiple: true, class: "vh", id: "pick", "data-lock": true, onchange: e => { addFiles(e.target.files); e.target.value = ""; } });
  const drop = h("label", { class: "drop", for: "pick" }, h("b", {}, "Додати фото"), h("span", { class: "mut" }, "JPG, PNG, WEBP; HEIC — у Safari. Можна багато одразу або перетягнути сюди."));
  drop.addEventListener("dragover", e => { e.preventDefault(); if (!st.busy) drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); if (st.busy) { err.textContent = "Дочекайтеся кінця обробки або скасуйте її."; return; } addFiles(e.dataTransfer.files); });
  const clear = h("button", { type: "button", class: "btn ghost", "data-lock": true, onclick: () => change(() => { st.files = []; err.textContent = ""; }) }, "Очистити");
  const demoBtn = h("button", { type: "button", class: "btn ghost", "data-lock": true, onclick: async () => {
    if (st.busy) return;
    st.busy = "demo"; lock(true);
    try {
      const { demoFiles, DEMO_SKUS } = await import("./demo/demo.js");
      const files = await demoFiles();
      st.busy = null;
      change(() => { st.files = files.slice(0, E.LIMITS.maxFiles); st.skuText = DEMO_SKUS; skuBox.value = DEMO_SKUS; st.skuFormat = skuFmt.value = "txt"; st.skuError = ""; err.textContent = ""; });
    } catch { err.textContent = "Демо-набір не завантажився."; }
    finally { if (st.busy === "demo") st.busy = null; lock(false); refresh(); }
  } }, "Демо-набір (синтетичні фото)");

  const sizeChips = h("div", { class: "chips", role: "group", "aria-label": "Розміри" });
  const renderSizes = () => {
    sizeChips.textContent = "";
    const all = [...PRESETS.map(p => ({ w: p.w, h: p.h, label: E.sizeLabel(p.w, p.h), note: p.note })),
      ...st.sizes.filter(s => !PRESETS.some(p => E.sizeLabel(p.w, p.h) === s.label))];
    for (const s of all) {
      const on = st.sizes.some(x => x.label === s.label);
      sizeChips.append(h("button", { type: "button", class: "chip", "data-lock": true, "aria-pressed": String(on), title: s.note || "", onclick: () => {
        if (on && st.sizes.length === 1) return;
        if (!on && st.sizes.length >= E.LIMITS.maxSizes) { err.textContent = `Не більше ${E.LIMITS.maxSizes} розмірів за раз.`; return; }
        change(() => { err.textContent = ""; st.sizes = on ? st.sizes.filter(x => x.label !== s.label) : [...st.sizes, { w: s.w, h: s.h, label: s.label }]; });
      } }, s.label.replace("x", "×")));
    }
  };
  const custom = h("input", { type: "text", placeholder: "свій, напр. 1500x1500", "aria-label": "Свій розмір", class: "field sm", "data-lock": true });
  const addCustom = h("button", { type: "button", class: "btn ghost", "data-lock": true, onclick: () => {
    const s = E.parseSize(custom.value);
    if (!s) { err.textContent = "Розмір має бути як 1500x1500: від 16 до 8000 px по стороні й не більше 16,7 млн пікселів (4096×4096)."; return; }
    if (st.sizes.some(x => x.label === s.label)) { custom.value = ""; return; }
    if (st.sizes.length >= E.LIMITS.maxSizes) { err.textContent = `Не більше ${E.LIMITS.maxSizes} розмірів за раз.`; return; }
    change(() => { err.textContent = ""; st.sizes.push(s); custom.value = ""; });
  } }, "Додати");

  const seg = (items, val, on) => {
    const box = h("div", { class: "seg", role: "group" });
    for (const [v, label, dis] of items) {
      const b = h("button", { type: "button", "aria-pressed": String(v === val), disabled: dis, "data-lock": dis ? null : true }, label);
      b.onclick = () => change(() => { for (const x of box.children) x.setAttribute("aria-pressed", "false"); b.setAttribute("aria-pressed", "true"); on(v); });
      box.append(b);
    }
    return box;
  };
  const qv = h("output", {}, Math.round(st.q * 100));
  const qWrap = h("div", {}, h("label", { for: "q" }, "Якість стиснення ", qv),
    h("input", { type: "range", id: "q", min: 0.5, max: 1, step: 0.02, value: st.q, "data-lock": true, oninput: e => change(() => { st.q = +e.target.value; qv.textContent = Math.round(st.q * 100); }) }));
  const trWrap = h("label", { class: "check" }, h("input", { type: "checkbox", "data-lock": true, onchange: e => change(() => { st.transparent = e.target.checked; }) }), "Зберегти прозорий фон (PNG / WEBP)");
  const syncFmt = () => { qWrap.hidden = st.type === "image/png"; trWrap.hidden = st.type === "image/jpeg"; };
  const fmtSeg = seg(FORMATS.map(([v, l]) => [v, l + (st.canEncode[v] === false ? " (не підтримується)" : ""), st.canEncode[v] === false]), st.type, v => { st.type = v; syncFmt(); });
  const fitSeg = seg([["contain", "Вписати без обрізання"], ["cover", "Заповнити (обрізає краї)"]], st.mode, v => { st.mode = v; });
  const bg = h("input", { type: "color", value: st.bg, "aria-label": "Колір фону", "data-lock": true, oninput: e => change(() => { st.bg = e.target.value; }) });
  const pad = h("input", { type: "number", min: 0, max: 40, value: 0, class: "field sm", inputmode: "numeric", "aria-label": "Поля у відсотках", "data-lock": true,
    onchange: e => change(() => { st.padPct = Math.max(0, Math.min(40, +e.target.value || 0)); e.target.value = st.padPct; }) });
  const up = h("label", { class: "check" }, h("input", { type: "checkbox", "data-lock": true, onchange: e => change(() => { st.allowUpscale = e.target.checked; }) }), "Збільшувати малі фото (може розмити)");
  const skuFmt = h("select", { class: "field", "data-lock": true, "aria-label": "Формат списку SKU", onchange: e => change(() => { st.skuFormat = e.target.value; }) },
    h("option", { value: "txt" }, "Один SKU на рядок"), h("option", { value: "csv" }, "CSV із колонкою «sku»"));
  const skuBox = h("textarea", { rows: 4, class: "field", "data-lock": true, maxlength: 5242880, placeholder: "Необов'язково. Один SKU на рядок (або CSV із заголовком «sku» — оберіть формат нижче).\nБез списку SKU припускається з назви: ABC-123_1.jpg → ABC-123",
    oninput: e => change(() => { st.skuText = e.target.value; st.skuError = ""; }) });
  const skuClear = h("button", { type: "button", class: "btn ghost", "data-lock": true, onclick: () => change(() => { st.skuText = skuBox.value = ""; st.skuError = ""; err.textContent = ""; }) }, "Очистити список");
  const skuState = h("p", { class: "warn", role: "status", hidden: true });
  const skuFile = h("input", { type: "file", accept: ".csv,.txt,text/csv,text/plain", class: "vh", id: "skufile", "data-lock": true, onchange: async e => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f || st.busy) return;
    // a new choice drops the old list and result at once; until it is accepted, run and export are blocked
    const refuse = msg => change(() => { st.skuText = skuBox.value = ""; st.skuError = msg; err.textContent = "Список SKU не прийнято: " + msg; });
    change(() => { st.skuText = skuBox.value = ""; st.skuError = "файл ще читається"; });
    const kind = E.extOf(f.name) === "csv" ? "csv" : E.extOf(f.name) === "txt" ? "txt" : null;
    if (!kind) return refuse("потрібен файл .csv або .txt");
    if (f.size > E.LIMITS.maxSkuBytes) return refuse(`файл більший за ${MB(E.LIMITS.maxSkuBytes)} МБ`);
    st.busy = "sku"; lock(true);
    let text = null;
    try { text = await f.text(); } catch { text = null; }
    finally { st.busy = null; lock(false); }
    if (text == null) return refuse("файл не вдалося прочитати");
    const L = E.parseSkuList(text, kind);
    if (L.error) return refuse(L.error);
    change(() => { st.skuText = skuBox.value = text; st.skuFormat = skuFmt.value = kind; st.skuError = ""; err.textContent = ""; });
  } });

  const progress = h("div", { class: "prog", hidden: true }, h("div", { class: "bar" }, h("i")), h("p", { class: "mut", "aria-live": "polite" }));
  const cancel = h("button", { type: "button", class: "btn ghost", hidden: true, onclick: () => { if (st.run) st.run.cancel = true; cancel.textContent = "Скасовую…"; } }, "Скасувати");
  const results = h("div", { id: "results" });
  const go = h("button", { type: "button", class: "btn primary", "data-lock": true, onclick: () => start().catch(e => { if (!/^busy/.test(e.message)) err.textContent = "Помилка обробки: " + e.message; }) }, "Обробити фото");

  function refresh() {
    const total = st.files.reduce((a, f) => a + f.size, 0);
    fileList.textContent = st.files.length ? `Вибрано ${st.files.length} фото · ${fmtBytes(total)}` : "Ще не вибрано жодного фото.";
    if (!st.busy) go.disabled = !st.files.length;
    cancel.textContent = "Скасувати";
    skuState.hidden = !st.skuError;
    skuState.textContent = st.skuError ? `Новий список SKU не прийнято (${st.skuError}). Обробка заблокована: виправте файл, введіть список або натисніть «Очистити список».` : "";
    if (!st.busy) go.disabled = !st.files.length || !!st.skuError;
    renderSizes(); syncFmt(); if (st.busy) lock(true);
  }

  root.append(
    h("header", { class: "hd" }, h("h1", {}, "Фото товарів для магазину"),
      h("p", { class: "mut" }, "Пакетно приводить фото до потрібних розмірів і формату, називає файли за SKU, показує пропущені й дубльовані фото та збирає все в ZIP. Обробка відбувається на вашому пристрої: фото нікуди не надсилаються. Без AI: ми не ретушуємо, не прибираємо фон і не змінюємо сам товар.")),
    h("section", { class: "card" }, h("h2", {}, "1. Фото"), drop, inp, h("div", { class: "row" }, fileList, clear, demoBtn),
      h("p", { class: "mut sm" }, `До ${E.LIMITS.maxFiles} фото й ${MB(E.LIMITS.maxBatchBytes)} МБ за раз, файл до ${MB(E.LIMITS.maxFileBytes)} МБ, фото до 24 МП. Розмір JPG, PNG, WEBP перевіряється до обробки; HEIC та інших форматів — лише після декодування.`)),
    h("section", { class: "card" }, h("h2", {}, "2. Розміри та формат"),
      h("label", {}, "Розміри (до 4)"), sizeChips, h("div", { class: "row" }, custom, addCustom),
      h("label", {}, "Як розмістити фото в рамці"), fitSeg,
      h("div", { class: "row" }, h("label", {}, "Фон ", bg), h("label", {}, "Поля, % ", pad)), up,
      h("label", {}, "Формат"), fmtSeg, qWrap, trWrap),
    h("section", { class: "card" }, h("h2", {}, "3. SKU (необов'язково)"), skuBox,
      h("div", { class: "row" }, skuFmt, h("label", { class: "btn ghost", for: "skufile" }, "Завантажити CSV / TXT"), skuFile, skuClear), skuState,
      h("p", { class: "mut sm" }, "Із списком: файл «ABC-123_2.jpg» або «abc-123 (2).png» прив'язується до SKU ABC-123. Покажемо SKU без фото, фото без SKU, збіги лише без урахування регістру й фото з кількома можливими SKU (REVIEW, не експортуються). Великі й малі літери в SKU розрізняються.")),
    h("section", { class: "card" }, h("div", { class: "row" }, go, cancel), progress, err),
    results,
    h("footer", { class: "mut sm" }, `YuVi Product Photo ${E.VERSION} · чернетка · обробка лише в браузері, без мережі й AI`)
  );
  ui = { results, err, cancel, progress, refresh, skuBox };
  refresh();
}

function showResults(root, result) {
  const rep = result.report, c = rep.counts;
  root.textContent = "";
  const lists = [];
  const issue = (title, items) => { if (items.length) lists.push(h("details", { open: items.length <= 8 }, h("summary", {}, `${title}: ${items.length}`), h("ul", {}, items.map(t => h("li", {}, t))))); };
  const files = s => rep.files.filter(f => f.status === s);
  issue("SKU без фото", rep.missingSkus);
  issue("Дублікати в межах SKU (пропущено)", files("duplicate").map(f => `${f.name} = ${f.duplicateOf} (SKU ${f.sku})`));
  issue("Однакові фото в різних SKU (збережено)", rep.issues.filter(i => i.type === "same_photo_different_sku").map(i => i.text));
  issue("REVIEW: кілька можливих SKU (не експортовано)", files("review").map(f => `${f.name}: ${f.candidates.join(" / ")}`));
  issue("SKU припущено з назв файлів (не перевірено)", rep.files.filter(f => f.status === "ok" && f.match === "inferred").map(f => `${f.name} → ${f.sku}`));
  issue("Збіг SKU без урахування регістру", rep.files.filter(f => f.status === "ok" && f.match === "normalized").map(f => `${f.name} → ${f.sku}`));
  issue("Список SKU: різний регістр, порожні й пропущені рядки", rep.issues.filter(i => /^sku_list_(case_variants|bad_row|empty)$/.test(i.type)).map(i => i.text));
  issue("Конфлікти імен (розв'язано)", rep.issues.filter(i => i.type === "name_conflict").map(i => i.text));
  issue("Можливо обрізані файли (експортовано, перевірте)", rep.files.filter(f => f.status === "ok" && f.possiblyTruncated).map(f => f.name));
  issue("Пропущено (ліміти або скасування)", files("skipped").map(f => `${f.name}: ${f.reason}`));
  issue("Помилки збереження", files("failed").map(f => `${f.name}: ${f.reason}`));
  issue("Не відкрито", files("unreadable").map(f => `${f.name}: ${f.reason}`));
  issue("Фото без SKU (не експортовано)", files("unmatched").map(f => f.name));
  issue("Примітки", [...rep.files.filter(f => f.status === "ok" && f.reason).map(f => `${f.name}: ${f.reason}`),
    ...rep.issues.filter(i => i.type === "sku_list_duplicates").map(i => i.text)]);

  const zipInfo = h("p", { class: "mut sm", "aria-live": "polite" });
  const zipBtn = h("button", { type: "button", class: "btn primary", disabled: !result.outputs.length, onclick: () => {
    if (st.result !== result) { zipInfo.textContent = "Результат застарів — запустіть обробку ще раз."; return; }
    try {
      const z = buildZip(result); const d = new Date(); const p = n => String(n).padStart(2, "0");
      save(`product-photos-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${rep.cancelled || rep.stoppedByLimit ? "-partial" : ""}.zip`, "application/zip", z);
      zipInfo.textContent = `ZIP: ${fmtBytes(z.size)}, ${result.outputs.length + 2} файлів. Якщо завантаження не почалося (так буває у вбудованому перегляді), відкрийте сторінку напряму.`;
    } catch (e) { zipInfo.textContent = "ZIP не створено: " + e.message; }
  } }, "Завантажити ZIP");
  const csvText = h("textarea", { class: "field mono", rows: 8, readonly: true, hidden: true });
  const csvBtn = h("button", { type: "button", class: "btn ghost", onclick: () => { csvText.hidden = !csvText.hidden; if (!csvText.hidden) { csvText.value = E.reportCsv(rep).slice(1); csvText.select(); } } }, "Показати звіт як текст");
  const csvSave = h("button", { type: "button", class: "btn ghost", onclick: () => save("report.csv", "text/csv", new TextEncoder().encode(E.reportCsv(rep))) }, "Звіт CSV");

  const grid = h("div", { class: "grid" });
  const first = result.outputs[0] ? result.outputs[0].path.split("/")[0] : "";
  for (const o of result.outputs.filter(o => o.path.startsWith(first + "/")).slice(0, 120)) {
    const u = URL.createObjectURL(o.blob); result.urls.push(u);
    grid.append(h("figure", {}, h("img", { src: u, alt: o.path, loading: "lazy", width: 160, height: Math.round(160 * o.h / o.w) }),
      h("figcaption", {}, o.path.split("/")[1], h("br"), h("span", { class: "mut" }, `${o.w}×${o.h} · ${fmtBytes(o.size)}`))));
  }
  const partial = rep.cancelled ? "Обробку скасовано: у результаті лише повністю готові фото (усі розміри)."
    : rep.stoppedByLimit ? `Досягнуто ліміту результатів ${MB(E.LIMITS.maxOutputBytes)} МБ: у результаті лише повністю готові фото.` : "";
  root.append(h("section", { class: "card" }, h("h2", {}, "Результат"),
    partial ? h("p", { class: "warn" }, partial) : null,
    h("p", { class: "stats" },
      h("span", {}, h("b", {}, c.exported), " фото готово"), h("span", {}, h("b", {}, c.outputFiles), " файлів"),
      h("span", {}, h("b", {}, c.missingSkus), " SKU без фото"), h("span", {}, h("b", {}, c.duplicates), " дублікатів"),
      h("span", {}, h("b", {}, c.unreadable + c.failed), " не відкрито"), h("span", {}, h("b", {}, c.unmatched), " без SKU"),
      c.review ? h("span", {}, h("b", {}, c.review), " на перевірку (REVIEW)") : null,
      c.inferredSku ? h("span", { class: "warn" }, h("b", {}, c.inferredSku), " з SKU, припущеним з назви") : null),
    h("p", { class: "mut sm" }, `Розміри: ${rep.settings.sizes.map(s => s.replace("x", "×")).join(", ")} · ${rep.settings.format} · ${rep.settings.fit === "contain" ? "вписано без обрізання" : "заповнено з обрізанням"} · ≈${fmtBytes(c.zipBytesEstimate)} · ${(rep.elapsedMs / 1000).toFixed(1)} с`),
    lists, h("div", { class: "row" }, zipBtn, csvSave, csvBtn), zipInfo, csvText,
    first ? h("h3", {}, `Перегляд (${first.replace("x", "×")})`) : null, grid));
}

// test hooks (automated tests only; no secrets, nothing leaves the page)
window.__pp = {
  st, engine: E, drawOriented, start, buildZip: () => buildZip(),
  cancel() { if (st.run) st.run.cancel = true; },
  setFiles(files) { return change(() => { st.files = [...files].slice(0, E.LIMITS.maxFiles); }); },
  set(k, v) { return change(() => { st[k] = v; }); },
};
probe().finally(build);
