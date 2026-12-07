// YUVI-MP-002 Product Photo — interface (contract yuvi.mp/v0.1). Everything runs in this browser tab:
// no network, no AI, no storage. Photos are processed one by one and canvases are released right away (iPhone memory).
import * as E from "./engine.js";

const $ = (s, r = document) => r.querySelector(s);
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

// ---------- delivery (contract yuvi.mp/v0.1 §5): a[download] only. No cross-window APIs at all.
export function save(name, mime, bytes) {
  const blob = bytes instanceof Blob ? bytes : new Blob([bytes], { type: mime });
  try {
    const u = URL.createObjectURL(blob); const a = h("a", { href: u, download: name }); document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  } catch {}
}

// ---------- settings
const PRESETS = [
  { w: 1000, h: 1000, note: "квадрат, типовий для маркетплейсів" },
  { w: 1200, h: 1200, note: "квадрат" },
  { w: 2000, h: 2000, note: "квадрат для зуму" },
  { w: 800, h: 800, note: "легкий квадрат" },
  { w: 1080, h: 1350, note: "4:5, Instagram" },
  { w: 1200, h: 1600, note: "3:4" },
];
const FORMATS = [["image/jpeg", "JPG", "jpg"], ["image/webp", "WEBP", "webp"], ["image/png", "PNG", "png"]];
const st = {
  files: [], sizes: [{ w: 1000, h: 1000, label: "1000x1000" }], type: "image/jpeg", q: 0.86, mode: "contain",
  bg: "#ffffff", transparent: false, padPct: 0, allowUpscale: false, skuText: "",
  canEncode: { "image/jpeg": true, "image/webp": null, "image/png": true },
  run: null, outputs: [], report: null, urls: [],
  decodeDownscale: false,  // experiment: decode huge photos straight to ~1.5× the needed size. Off: no memory gain measured in Chromium (see README)
};

async function probeEncoders() {
  for (const t of ["image/webp"]) {
    const c = document.createElement("canvas"); c.width = c.height = 2;
    const b = await new Promise(r => c.toBlob(r, t, 0.8));
    st.canEncode[t] = !!b && b.type === t;
  }
}

// ---------- decode with EXIF orientation, optionally downscaled at decode time (saves memory on huge iPhone photos)
async function decode(file, info, needScale) {
  let bmp = null;
  if (window.createImageBitmap) {
    const want = st.decodeDownscale && info.oriented && needScale < 0.5 ? { w: Math.max(1, Math.round(info.oriented.w * needScale * 1.5)), h: Math.max(1, Math.round(info.oriented.h * needScale * 1.5)) } : null;
    if (want) {
      try {
        bmp = await createImageBitmap(file, { imageOrientation: "from-image", resizeWidth: want.w, resizeHeight: want.h, resizeQuality: "high" });
        if (bmp.width !== want.w || bmp.height !== want.h) { bmp.close(); bmp = null; } // browser ignored or misapplied resize
        else info.decodedScaled = true;
      } catch { bmp = null; }
    }
    if (!bmp) { try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { bmp = null; } }
  }
  if (!bmp) {                      // fallback: <img> (also applies EXIF orientation in current browsers)
    const u = URL.createObjectURL(file);
    try {
      const im = new Image(); im.decoding = "async"; im.src = u; await im.decode();
      bmp = { width: im.naturalWidth, height: im.naturalHeight, src: im, close() { im.src = ""; } };
    } finally { URL.revokeObjectURL(u); }
  }
  // If EXIF says "rotate" but the browser returned the stored (unrotated) size, rotate ourselves.
  if (info.stored && E.swapsAxes(info.orientation) && info.stored.w !== info.stored.h && !info.decodedScaled
      && bmp.width === info.stored.w && bmp.height === info.stored.h) info.manualOrient = true;
  return bmp;
}

function drawOriented(x, src, o, dx, dy, dw, dh) {
  // draws src so that the result fills (dx,dy,dw,dh) in display orientation o
  x.save(); x.translate(dx, dy);
  const sw = E.swapsAxes(o);
  const w = sw ? dh : dw, hh = sw ? dw : dh;
  switch (o) {
    case 2: x.transform(-1, 0, 0, 1, dw, 0); break;
    case 3: x.transform(-1, 0, 0, -1, dw, dh); break;
    case 4: x.transform(1, 0, 0, -1, 0, dh); break;
    case 5: x.transform(0, 1, 1, 0, 0, 0); break;
    case 6: x.transform(0, 1, -1, 0, dw, 0); break;
    case 7: x.transform(0, -1, -1, 0, dw, dh); break;
    case 8: x.transform(0, -1, 1, 0, 0, dh); break;
  }
  x.drawImage(src, 0, 0, w, hh); x.restore();
}

function hasAlpha(src, w, h) {
  const k = Math.min(1, 256 / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(src, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height).data; let r = false;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { r = true; break; }
  c.width = c.height = 0; return r;
}

async function sha256(buf) {
  if (crypto?.subtle) return E.hex(await crypto.subtle.digest("SHA-256", buf));
  return "crc" + E.crc32(new Uint8Array(buf)).toString(16) + "-" + buf.byteLength;
}

// ---------- main pipeline
async function process(ui) {
  const skuList = E.parseSkuList(st.skuText);
  const useList = skuList.skus.length > 0;
  const fmt = FORMATS.find(f => f[0] === st.type);
  const settings = { sizes: st.sizes.map(s => s.label), format: fmt[1], quality: st.type === "image/png" ? null : st.q, fit: st.mode,
    background: st.transparent && st.type !== "image/jpeg" ? "transparent" : st.bg, paddingPct: st.padPct, upscale: st.allowUpscale,
    skuList: useList ? skuList.skus.length : 0 };
  const run = { cancel: false }; st.run = run;
  for (const u of st.urls) URL.revokeObjectURL(u); st.urls = [];
  st.outputs = [];
  const recs = st.files.map((f, i) => ({ id: i, file: f, name: f.name, size: f.size, status: "pending", outputs: [] }));
  const notes = [];

  // pass 1: read headers, hash, sniff, SKU (cheap; full bytes are released after each file)
  const byHash = new Map();
  for (const r of recs) {
    if (run.cancel) break;
    ui.progress(`Перевіряю файли: ${r.id + 1} з ${recs.length}`, (r.id + 1) / recs.length * 0.15);
    let buf;
    try { buf = await r.file.arrayBuffer(); } catch { r.status = "unreadable"; r.reason = "файл не читається"; continue; }
    const head = new Uint8Array(buf, 0, Math.min(buf.byteLength, 64));
    r.mime = E.sniff(head);
    if (!r.mime) { r.status = "unreadable"; r.reason = buf.byteLength ? "не схоже на зображення" : "порожній файл"; continue; }
    r.hash = await sha256(buf);
    r.truncated = E.looksTruncated(new Uint8Array(buf), r.mime);
    r.stored = E.imageSize(new Uint8Array(buf, 0, Math.min(buf.byteLength, 1 << 20)), r.mime) || (r.mime === "image/jpeg" ? E.jpegSize(buf) : null);
    if (r.mime === "image/jpeg") r.orientation = E.jpegOrientation(buf);
    if (r.stored) r.oriented = E.swapsAxes(r.orientation || 1) ? { w: r.stored.h, h: r.stored.w } : r.stored;
    if (r.stored && r.stored.w * r.stored.h > E.LIMITS.maxSourcePixels) {
      r.status = "skipped"; r.reason = `завелике фото: ${r.stored.w}×${r.stored.h} (${(r.stored.w * r.stored.h / 1e6).toFixed(0)} МП) — ліміт ${E.LIMITS.maxSourcePixels / 1e6} МП, щоб не вичерпати пам'ять iPhone (зніміть у 12 або 24 МП)`;
      buf = null; continue;
    }
    buf = null;
    if (byHash.has(r.hash)) { r.status = "duplicate"; r.dupOf = byHash.get(r.hash).name; r.reason = "той самий вміст, що й " + r.dupOf; continue; }
    byHash.set(r.hash, r);
    const m = E.matchSku(r.name, useList ? skuList.skus : null);
    if (!m) { r.status = "unmatched"; r.reason = "назва не відповідає жодному SKU зі списку"; continue; }
    r.sku = m.sku; r.view = m.view; r.status = "queued";
  }
  const queued = recs.filter(r => r.status === "queued");
  const { plan, conflicts } = E.planNames(queued.map(r => ({ id: r.id, sku: r.sku, view: r.view, name: r.name })));
  for (const c of conflicts) notes.push(`Конфлікт імен: SKU «${c.sku}» і «${c.other}» дають однакову назву файлу; для «${c.sku}» використано «${c.resolvedAs}».`);

  // pass 2: decode → render each size → encode, strictly one photo at a time
  const maxBox = st.sizes.reduce((a, s) => Math.max(a, s.w * s.h), 0);
  const usedNames = new Set();
  let done = 0, outBytes = 0;
  for (const r of queued) {
    if (run.cancel) { r.status = "skipped"; r.reason = "скасовано"; continue; }
    if (outBytes > E.LIMITS.maxOutputBytes) { r.status = "skipped"; r.reason = `ліміт партії ${E.LIMITS.maxOutputBytes / 1048576} МБ результатів — обробіть решту окремою партією`; continue; }
    ui.progress(`Обробляю ${done + 1} з ${queued.length}: ${r.name}`, 0.15 + 0.85 * done / queued.length);
    let bmp = null;
    try {
      // the biggest scale any requested size needs (contain → min ratio, cover → max ratio)
      let need = 1;
      if (r.oriented) {
        need = 0;
        for (const s of st.sizes) {
          const b = E.clampBox(s.w, s.h), f = E.fitRect(r.oriented.w, r.oriented.h, b.w, b.h, { mode: st.mode, allowUpscale: st.allowUpscale, padPct: st.padPct });
          need = Math.max(need, f.scale);
        }
      }
      bmp = await decode(r.file, r, need);
      if (bmp.width * bmp.height > E.LIMITS.maxSourcePixels && !r.decodedScaled) {
        r.status = "skipped"; r.reason = `завелике фото: ${bmp.width}×${bmp.height} — ліміт ${E.LIMITS.maxSourcePixels / 1e6} МП`; continue;
      }
      const o = r.manualOrient ? r.orientation : 1;
      const W = E.swapsAxes(o) ? bmp.height : bmp.width, H = E.swapsAxes(o) ? bmp.width : bmp.height;
      r.width = r.oriented?.w || W; r.height = r.oriented?.h || H;
      const src = bmp.src || bmp;
      r.hasAlpha = r.mime !== "image/jpeg" && !E.swapsAxes(o) && hasAlpha(src, W, H);
      const base = plan.get(r.id);
      for (const s of st.sizes) {
        const box = E.clampBox(s.w, s.h);
        const f = E.fitRect(W, H, box.w, box.h, { mode: st.mode, allowUpscale: st.allowUpscale, padPct: st.padPct });
        const c = document.createElement("canvas"); c.width = box.w; c.height = box.h;
        const x = c.getContext("2d", { alpha: !(st.type === "image/jpeg" || !st.transparent) });
        x.imageSmoothingEnabled = true; x.imageSmoothingQuality = "high";
        if (st.type === "image/jpeg" || !st.transparent) { x.fillStyle = st.bg; x.fillRect(0, 0, box.w, box.h); }
        drawOriented(x, src, o, f.dx, f.dy, f.dw, f.dh);
        const blob = await new Promise(res => c.toBlob(res, st.type, st.q));
        c.width = c.height = 0;                                  // release the bitmap memory now, not at GC time
        if (!blob || blob.type !== st.type) throw new Error(`браузер не зберігає формат ${fmt[1]}`);
        const u8 = new Uint8Array(await blob.arrayBuffer());
        let path = `${s.label}/${base}.${fmt[2]}`;
        for (let k = 2; usedNames.has(path.toLowerCase()); k++) path = `${s.label}/${base}__${k}.${fmt[2]}`;
        usedNames.add(path.toLowerCase());
        outBytes += blob.size;
        st.outputs.push({ path, blob, size: blob.size, crc: E.crc32(u8), rec: r, w: box.w, h: box.h });
        r.outputs.push(path);
        if (box.clamped) notes.push(`${s.label}: зменшено до ${box.w}×${box.h}, бо більший кадр не вміщується в пам'ять iPhone.`);
        if (f.small) r.small = true;
      }
      r.status = "ok";
      if (r.small) r.reason = "фото менше за рамку: не збільшено, розміщено по центру";
      if (r.hasAlpha && (st.type === "image/jpeg" || !st.transparent)) r.reason = (r.reason ? r.reason + "; " : "") + "прозорий фон замінено кольором " + st.bg;
      if (r.truncated) r.reason = (r.reason ? r.reason + "; " : "") + "УВАГА: файл, схоже, обрізаний (немає кінця файлу) — перевірте низ фото";
      if (r.orientation > 1) r.reason = (r.reason ? r.reason + "; " : "") + `EXIF-орієнтацію ${r.orientation} враховано` + (r.manualOrient ? " (вручну)" : "");
    } catch (e) {
      r.status = "unreadable"; r.reason = e && /формат/.test(e.message) ? e.message : "файл пошкоджений або формат не підтримується цим браузером" + (r.mime === "image/heic" ? " (HEIC відкривається лише в Safari)" : "");
    } finally { try { bmp?.close(); } catch {} bmp = null; }
    done++;
    await new Promise(res => setTimeout(res, 0));             // let the page breathe and GC run between photos
  }
  const report = E.buildReport({ files: recs, skuList: useList ? skuList.skus : null, results: st.outputs, settings });
  report.nameConflicts = conflicts; report.notes = [...new Set(notes)];
  if (skuList.duplicates.length) report.notes.push("У списку SKU є повтори: " + skuList.duplicates.join(", "));
  report.counts.zipBytesEstimate = st.outputs.reduce((a, o) => a + o.size + 30 + 46 + 2 * o.path.length, 22);
  st.report = report; st.run = null;
  ui.progress("", 1);
  return report;
}

function buildZip() {
  const enc = new TextEncoder();
  const csv = enc.encode(E.reportCsv(st.report)), json = enc.encode(JSON.stringify(st.report, null, 1));
  const entries = st.outputs.map(o => ({ name: o.path, data: o.blob, size: o.size, crc: o.crc }));
  entries.push({ name: "report.csv", data: csv }, { name: "report.json", data: json });
  return new Blob(E.zipParts(entries), { type: "application/zip" });
}

// ---------- UI
const STATUS_UK = { ok: "готово", duplicate: "дублікат", unreadable: "не відкрито", unmatched: "без SKU", skipped: "пропущено", pending: "очікує", queued: "в черзі" };
function ui() {
  const root = $("#app"); root.textContent = "";
  const err = h("p", { class: "err", role: "alert" });
  const fileList = h("p", { class: "mut" }, "Ще не вибрано жодного фото.");
  const addFiles = list => {
    const arr = [...list].filter(f => f && f.size >= 0);
    st.files.push(...arr);
    if (st.files.length > E.LIMITS.maxFiles) { st.files.length = E.LIMITS.maxFiles; err.textContent = `За один раз — до ${E.LIMITS.maxFiles} фото (обмеження пам'яті телефона). Решту обробіть наступною партією.`; }
    const total = st.files.reduce((a, f) => a + f.size, 0);
    fileList.textContent = st.files.length ? `Вибрано ${st.files.length} фото · ${fmtBytes(total)}` : "Ще не вибрано жодного фото.";
    go.disabled = !st.files.length;
  };
  const inp = h("input", { type: "file", accept: "image/*,.heic,.heif", multiple: true, class: "vh", id: "pick", onchange: e => { addFiles(e.target.files); e.target.value = ""; } });
  const drop = h("label", { class: "drop", for: "pick" }, h("b", {}, "Додати фото"), h("span", { class: "mut" }, "JPG, PNG, WEBP; HEIC — у Safari. Можна багато одразу або перетягнути сюди."));
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); addFiles(e.dataTransfer.files); });
  const clear = h("button", { type: "button", class: "btn ghost", onclick: () => { st.files = []; addFiles([]); results.textContent = ""; } }, "Очистити");
  const demoBtn = h("button", { type: "button", class: "btn ghost", onclick: async () => {
    demoBtn.disabled = true;
    try { const { demoFiles, DEMO_SKUS } = await import("./demo/demo.js"); addFiles(await demoFiles()); skuBox.value = DEMO_SKUS; st.skuText = DEMO_SKUS; }
    catch { err.textContent = "Демо-набір не завантажився."; }
    demoBtn.disabled = false;
  } }, "Демо-набір (синтетичні фото)");

  // sizes
  const sizeChips = h("div", { class: "chips", role: "group", "aria-label": "Розміри" });
  const renderSizes = () => {
    sizeChips.textContent = "";
    const all = [...PRESETS.map(p => ({ w: p.w, h: p.h, label: `${p.w}x${p.h}`, note: p.note })),
      ...st.sizes.filter(s => !PRESETS.some(p => `${p.w}x${p.h}` === s.label))];
    for (const s of all) {
      const on = st.sizes.some(x => x.label === s.label);
      sizeChips.append(h("button", { type: "button", class: "chip", "aria-pressed": String(on), title: s.note || "", onclick: () => {
        if (on && st.sizes.length === 1) return;
        if (!on && st.sizes.length >= E.LIMITS.maxSizes) { err.textContent = `Не більше ${E.LIMITS.maxSizes} розмірів за раз.`; return; }
        err.textContent = "";
        st.sizes = on ? st.sizes.filter(x => x.label !== s.label) : [...st.sizes, { w: s.w, h: s.h, label: s.label }];
        renderSizes();
      } }, s.label.replace("x", "×")));
    }
  };
  const custom = h("input", { type: "text", inputmode: "text", placeholder: "свій, напр. 1500x1500", "aria-label": "Свій розмір", class: "field sm" });
  const addCustom = h("button", { type: "button", class: "btn ghost", onclick: () => {
    const s = E.parseSize(custom.value); if (!s) { err.textContent = "Розмір має бути як 1500x1500 (від 16 до 8000 px)."; return; }
    if (st.sizes.length >= E.LIMITS.maxSizes && !st.sizes.some(x => x.label === s.label)) { err.textContent = `Не більше ${E.LIMITS.maxSizes} розмірів за раз.`; return; }
    err.textContent = ""; if (!st.sizes.some(x => x.label === s.label)) st.sizes.push(s); custom.value = ""; renderSizes();
  } }, "Додати");

  const seg = (items, val, on) => {
    const box = h("div", { class: "seg", role: "group" });
    for (const [v, label, dis] of items) {
      const b = h("button", { type: "button", "aria-pressed": String(v === val), disabled: dis }, label);
      b.onclick = () => { for (const x of box.children) x.setAttribute("aria-pressed", "false"); b.setAttribute("aria-pressed", "true"); on(v); };
      box.append(b);
    }
    return box;
  };
  const qWrap = h("div", {}, h("label", { for: "q" }, "Якість стиснення ", h("output", { id: "qv" }, Math.round(st.q * 100))),
    h("input", { type: "range", id: "q", min: 0.5, max: 1, step: 0.02, value: st.q, oninput: e => { st.q = +e.target.value; $("#qv").textContent = Math.round(st.q * 100); } }));
  const trWrap = h("label", { class: "check" }, h("input", { type: "checkbox", onchange: e => { st.transparent = e.target.checked; } }), "Зберегти прозорий фон (PNG / WEBP)");
  const syncFmt = () => { qWrap.hidden = st.type === "image/png"; trWrap.hidden = st.type === "image/jpeg"; };
  const fmtSeg = seg(FORMATS.map(([v, l]) => [v, l + (st.canEncode[v] === false ? " (не підтримується)" : ""), st.canEncode[v] === false]), st.type, v => { st.type = v; syncFmt(); });
  const fitSeg = seg([["contain", "Вписати без обрізання"], ["cover", "Заповнити (обрізає краї)"]], st.mode, v => { st.mode = v; });
  const bg = h("input", { type: "color", value: st.bg, "aria-label": "Колір фону", oninput: e => { st.bg = e.target.value; } });
  const pad = h("input", { type: "number", min: 0, max: 40, value: 0, class: "field sm", inputmode: "numeric", "aria-label": "Поля у відсотках", onchange: e => { st.padPct = Math.max(0, Math.min(40, +e.target.value || 0)); e.target.value = st.padPct; } });
  const up = h("label", { class: "check" }, h("input", { type: "checkbox", onchange: e => { st.allowUpscale = e.target.checked; } }), "Збільшувати малі фото (може розмити)");
  const skuBox = h("textarea", { rows: 4, class: "field", placeholder: "Необов'язково. Один SKU на рядок або CSV з SKU у першій колонці.\nБез списку SKU береться з назви: ABC-123_1.jpg → ABC-123", oninput: e => { st.skuText = e.target.value; } });
  const skuFile = h("input", { type: "file", accept: ".csv,.txt,text/csv,text/plain", class: "vh", id: "skufile", onchange: async e => {
    const f = e.target.files?.[0]; if (!f) return; if (f.size > 5e6) { err.textContent = "Список SKU завеликий (до 5 МБ)."; return; }
    st.skuText = skuBox.value = await f.text(); e.target.value = "";
  } });

  const progress = h("div", { class: "prog", hidden: true }, h("div", { class: "bar" }, h("i")), h("p", { class: "mut", "aria-live": "polite" }));
  const cancel = h("button", { type: "button", class: "btn ghost", hidden: true, onclick: () => { if (st.run) st.run.cancel = true; } }, "Скасувати");
  const results = h("div", { id: "results" });
  const go = h("button", { type: "button", class: "btn primary", disabled: true, onclick: async () => {
    err.textContent = ""; go.disabled = true; cancel.hidden = false; progress.hidden = false; results.textContent = "";
    const t0 = performance.now();
    try {
      const rep = await process({ progress: (text, p) => { progress.querySelector("p").textContent = text; progress.querySelector("i").style.width = Math.round(p * 100) + "%"; } });
      rep.elapsedMs = Math.round(performance.now() - t0);
      showResults(results, rep);
    } catch (e) { err.textContent = "Помилка обробки: " + (e?.message || e); }
    go.disabled = false; cancel.hidden = true; progress.hidden = true;
  } }, "Обробити фото");

  root.append(
    h("header", { class: "hd" }, h("h1", {}, "Фото товарів для магазину"),
      h("p", { class: "mut" }, "Пакетно приводить фото до потрібних розмірів і формату, називає файли за SKU, показує пропущені й дубльовані фото та збирає все в ZIP. Обробка відбувається на вашому пристрої: фото нікуди не надсилаються. Без AI: ми не ретушуємо, не прибираємо фон і не змінюємо сам товар.")),
    h("section", { class: "card" }, h("h2", {}, "1. Фото"), drop, inp, h("div", { class: "row" }, fileList, clear, demoBtn)),
    h("section", { class: "card" }, h("h2", {}, "2. Розміри та формат"),
      h("label", {}, "Розміри (можна кілька)"), sizeChips, h("div", { class: "row" }, custom, addCustom),
      h("label", {}, "Як розмістити фото в рамці"), fitSeg,
      h("div", { class: "row" }, h("label", {}, "Фон ", bg), h("label", {}, "Поля, % ", pad)), up,
      h("label", {}, "Формат"), fmtSeg, qWrap, trWrap),
    h("section", { class: "card" }, h("h2", {}, "3. SKU (необов'язково)"), skuBox,
      h("div", { class: "row" }, h("label", { class: "btn ghost", for: "skufile" }, "Завантажити CSV / TXT"), skuFile),
      h("p", { class: "mut sm" }, "Із списком: файл «ABC-123_2.jpg» або «abc-123 (2).png» прив'язується до SKU ABC-123. Покажемо SKU без фото та фото без SKU.")),
    h("section", { class: "card" }, h("div", { class: "row" }, go, cancel), progress, err),
    results,
    h("footer", { class: "mut sm" }, `YuVi Product Photo ${E.VERSION} · чернетка · обробка лише в браузері, без мережі й AI`)
  );
  renderSizes(); syncFmt();
}

function showResults(root, rep) {
  const c = rep.counts;
  const lists = [];
  const issue = (title, items) => { if (items.length) lists.push(h("details", { open: items.length <= 8 }, h("summary", {}, `${title}: ${items.length}`), h("ul", {}, items.map(t => h("li", {}, t))))); };
  issue("SKU без фото", rep.missingSkus);
  issue("Дублікати (пропущено)", rep.files.filter(f => f.status === "duplicate").map(f => `${f.name} = ${f.duplicateOf}`));
  issue("Можливо обрізані файли (експортовано, перевірте)", rep.files.filter(f => f.status === "ok" && f.possiblyTruncated).map(f => f.name));
  issue("Пропущено через ліміти", rep.files.filter(f => f.status === "skipped").map(f => `${f.name}: ${f.reason}`));
  issue("Не відкрито", rep.files.filter(f => f.status === "unreadable").map(f => `${f.name}: ${f.reason}`));
  issue("Фото без SKU (не експортовано)", rep.files.filter(f => f.status === "unmatched").map(f => f.name));
  issue("Конфлікти імен (розв'язано)", rep.nameConflicts.map(x => `${x.sku} і ${x.other} → ${x.resolvedAs}`));
  issue("Примітки", [...rep.files.filter(f => f.status === "ok" && f.reason).map(f => `${f.name}: ${f.reason}`), ...rep.notes]);

  const zipBtn = h("button", { type: "button", class: "btn primary", disabled: !st.outputs.length, onclick: () => {
    try {
      const z = buildZip(); const d = new Date(); const p = n => String(n).padStart(2, "0");
      save(`product-photos-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`, "application/zip", z);
      zipInfo.textContent = `ZIP: ${fmtBytes(z.size)}, ${st.outputs.length + 2} файлів. Якщо завантаження не почалося (так буває у вбудованому перегляді), відкрийте сторінку напряму.`;
    } catch (e) { zipInfo.textContent = "ZIP не створено: " + e.message; }
  } }, "Завантажити ZIP");
  const zipInfo = h("p", { class: "mut sm", "aria-live": "polite" });
  const csvText = h("textarea", { class: "field mono", rows: 8, readonly: true, hidden: true });
  const csvBtn = h("button", { type: "button", class: "btn ghost", onclick: () => { csvText.hidden = !csvText.hidden; if (!csvText.hidden) { csvText.value = E.reportCsv(rep).slice(1); csvText.select(); } } }, "Показати звіт як текст");
  const csvSave = h("button", { type: "button", class: "btn ghost", onclick: () => save("report.csv", "text/csv", new TextEncoder().encode(E.reportCsv(rep))) }, "Звіт CSV");

  const grid = h("div", { class: "grid" });
  const firstSize = st.sizes[0].label;
  for (const o of st.outputs.filter(o => o.path.startsWith(firstSize + "/")).slice(0, 120)) {
    const u = URL.createObjectURL(o.blob); st.urls.push(u);
    grid.append(h("figure", {}, h("img", { src: u, alt: o.path, loading: "lazy", width: 160, height: Math.round(160 * o.h / o.w) }),
      h("figcaption", {}, o.path.split("/")[1], h("br"), h("span", { class: "mut" }, `${o.w}×${o.h} · ${fmtBytes(o.size)}`))));
  }
  root.append(h("section", { class: "card" }, h("h2", {}, "Результат"),
    h("p", { class: "stats" },
      h("span", {}, h("b", {}, c.exported), " фото готово"), h("span", {}, h("b", {}, c.outputFiles), " файлів"),
      h("span", {}, h("b", {}, c.missingSkus), " SKU без фото"), h("span", {}, h("b", {}, c.duplicates), " дублікатів"),
      h("span", {}, h("b", {}, c.unreadable), " не відкрито"), h("span", {}, h("b", {}, c.unmatched), " без SKU")),
    h("p", { class: "mut sm" }, `Розміри: ${rep.settings.sizes.join(", ")} · ${rep.settings.format} · ${rep.settings.fit === "contain" ? "вписано без обрізання" : "заповнено з обрізанням"} · ≈${fmtBytes(c.zipBytesEstimate)} · ${(rep.elapsedMs / 1000).toFixed(1)} с`),
    lists, h("div", { class: "row" }, zipBtn, csvSave, csvBtn), zipInfo, csvText,
    h("h3", {}, `Перегляд (${firstSize.replace("x", "×")})`), grid));
}

probeEncoders().finally(ui);
window.__pp = { st, process, buildZip, engine: E };   // for automated tests only; holds no secrets
