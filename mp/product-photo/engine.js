// YUVI-MP-002 Product Photo — engine: pure logic, no DOM (contract yuvi.mp/v0.1). Runs in the browser and in `node --test`.
// Self-contained on purpose: imports nothing outside mp/product-photo/.

export const VERSION = "0.3.0";
// Engineering limits (agreed with the coordinator, contract yuvi.mp/v0.1). NOT measured on an iPhone.
export const LIMITS = {
  maxCanvasPixels: 16777216,   // 4096×4096 per output: iOS Safari's canvas cap. Bigger sizes are refused, never silently shrunk
  maxFiles: 50,                // photos per batch
  maxFileBytes: 40 * 1048576,  // per input file
  maxBatchBytes: 500 * 1048576,// input per batch
  maxSourcePixels: 24500000,   // per photo ("24 MP class": 5712×4284 = 24.47 MP passes, 48 MP is refused). Checked from the header for
                               // JPEG/PNG/WEBP/GIF before decoding; for HEIC and unknown formats only after decoding
  maxSizes: 4,                 // output sizes per batch
  maxOutputBytes: 300 * 1048576, // results kept in memory for the ZIP; checked before each result is added
  maxZipBytes: 0xffffffff - 1, // no ZIP64: total must stay below 4 GiB
  maxZipEntries: 65535,
  maxSkuBytes: 5 * 1048576,      // SKU list file / text (yuvi.mp/v0.1 §5)
  maxSkuRows: 50000,
};

// ---------- fit math
// contain (default): whole source visible, letterboxed; cover: fills box, crops edges (explicit opt-in).
// allowUpscale=false keeps small photos at 1:1 and centres them instead of blowing them up.
export function fitRect(sw, sh, bw, bh, { mode = "contain", allowUpscale = false, padPct = 0 } = {}) {
  if (!(sw > 0 && sh > 0 && bw > 0 && bh > 0)) throw new Error("bad size");
  const pad = Math.max(0, Math.min(40, padPct)) / 100;
  const iw = bw * (1 - 2 * pad), ih = bh * (1 - 2 * pad);
  let s = mode === "cover" ? Math.max(iw / sw, ih / sh) : Math.min(iw / sw, ih / sh);
  let upscaled = s > 1;
  if (!allowUpscale && s > 1) { s = 1; upscaled = false; }
  const dw = Math.max(1, Math.round(sw * s)), dh = Math.max(1, Math.round(sh * s));
  const dx = Math.round((bw - dw) / 2), dy = Math.round((bh - dh) / 2);
  const cropped = mode === "cover" && (dw > bw || dh > bh);
  return { dx, dy, dw, dh, scale: s, upscaled, cropped, small: s === 1 && (sw < iw && sh < ih) };
}

// Output sizes are exact: a size that would exceed the canvas cap is refused here, so folder name = report = real pixels.
export function parseSize(str) {
  const m = String(str).trim().match(/^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i);
  if (!m) return null;
  const w = +m[1], h = +m[2];
  if (w < 16 || h < 16 || w > 8000 || h > 8000 || w * h > LIMITS.maxCanvasPixels) return null;
  return { w, h, label: `${w}x${h}` };
}
export const sizeLabel = (w, h) => `${w}x${h}`;

// ---------- names, SKU
// Without a SKU list only "_<n>", "_<letter>" and " (<n>)" count as a view suffix: hyphens and digits are common inside SKUs.
const VIEW_SUFFIX = /(?:_\d{1,3}|_[a-z]|\s*\(\d{1,3}\))$/i;
export function stem(name) { return String(name).split(/[\\/]/).pop().replace(/\.[^.]*$/, ""); }
export function extOf(name) { const m = String(name).match(/\.([^.\\/]+)$/); return m ? m[1].toLowerCase() : ""; }

// Safe for Windows, macOS, Linux, marketplace uploaders: ASCII-ish, no reserved names, ≤ 80 chars.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
export function safeName(s) {
  let r = String(s).normalize("NFC").replace(/[\u0000-\u001f<>:"/\\|?*\u007f]+/g, "_")
    .replace(/\s+/g, "_").replace(/_+/g, "_").replace(/^[._-]+|[._ ]+$/g, "").slice(0, 80);
  if (!r) r = "photo";
  if (RESERVED.test(r)) r = "_" + r;
  return r;
}

// ---------- SKU list. The format is explicit: "txt" (one line = one SKU) or "csv" (RFC 4180, header with a "sku" column).
// Nothing is guessed: a CSV whose header does not identify exactly one "sku" column under exactly one delimiter is rejected.
// Returns { skus, duplicates, caseVariants, empty, bad, error, format, delimiter }. `error` set ⇒ the list must not be used.
export function parseCsv(text, sep) {
  // RFC 4180 records with line numbers; quotes may contain sep, CR/LF and "" escapes. Bad records are returned, not fixed.
  const recs = [], bad = [];
  let i = 0, line = 1;
  const n = text.length;
  while (i < n) {
    const startLine = line, fields = [];
    let field = "", err = "", done = false;
    while (!done) {
      if (i < n && text[i] === '"' && field === "") {
        i++; let closed = false;
        while (i < n) {
          const c = text[i];
          if (c === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } i++; closed = true; break; }
          if (c === "\r" || (c === "\n" && text[i - 1] !== "\r")) line++;
          field += c; i++;
        }
        if (!closed) { err = "незакриті лапки"; i = n; done = true; break; }
        if (i < n && text[i] !== sep && text[i] !== "\r" && text[i] !== "\n") {
          err = "символи після закривальних лапок";
          while (i < n && text[i] !== "\n") i++;
        }
      } else {
        while (i < n && text[i] !== sep && text[i] !== "\r" && text[i] !== "\n") {
          if (text[i] === '"' && !err) err = "лапки всередині значення без обрамлення";
          field += text[i++];
        }
      }
      fields.push(field); field = "";
      if (i >= n) { done = true; break; }
      if (text[i] === sep) { i++; if (i >= n) { fields.push(""); done = true; } continue; }
      if (text[i] === "\r") { i++; if (text[i] === "\n") i++; line++; }
      else if (text[i] === "\n") { i++; line++; }
      done = true;
    }
    if (err) bad.push({ line: startLine, reason: err });
    else recs.push({ line: startLine, fields });
  }
  return { recs, bad };
}

// Lines are terminated by CRLF, CR or LF — the same rule for the row limit, the TXT reader and CSV line numbers.
// A final terminator does not start a new line ("a\nb\n" = 2 lines).
export const LINE_BREAK = /\r\n|\r|\n/;
export function countLines(t) {
  let n = 1;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (c === 13) { if (t.charCodeAt(i + 1) === 10) i++; if (i + 1 < t.length) n++; }
    else if (c === 10 && i + 1 < t.length) n++;
  }
  return t.length ? n : 0;
}
export function parseSkuList(text, format = "txt") {
  // provided=false only for a deliberately empty list (blank text). A provided list without any valid SKU is an error.
  const res = { format, provided: false, delimiter: null, skus: [], duplicates: [], caseVariants: [], empty: [], bad: [], error: "" };
  let t = String(text ?? "").replace(/^\ufeff/, "");
  if (!t.trim()) return res;
  res.provided = true;
  // limits are checked before any parsing
  if (new TextEncoder().encode(t).length > LIMITS.maxSkuBytes) { res.error = `список більший за ${LIMITS.maxSkuBytes / 1048576} МБ`; return res; }
  if (countLines(t) > LIMITS.maxSkuRows) { res.error = `у списку більше ${LIMITS.maxSkuRows} рядків`; return res; }
  const exact = new Set(), folded = new Map();
  const add = (raw, line) => {
    const v = raw.normalize("NFC").trim();
    if (!v) { res.empty.push(line); return; }
    if (exact.has(v)) { res.duplicates.push(v); return; }
    const k = v.toLowerCase();
    if (folded.has(k)) res.caseVariants.push([folded.get(k), v]); else folded.set(k, v);
    exact.add(v); res.skus.push(v);
  };
  if (format === "txt") {
    const lines = t.split(LINE_BREAK);
    while (lines.length && lines[lines.length - 1].trim() === "") lines.pop();
    lines.forEach((l, k) => add(l, k + 1));
    if (!res.skus.length && !res.error) res.error = "у наданому списку немає жодного коректного SKU — виправте список або очистіть його, щоб працювати без списку";
    return res;
  }
  if (format !== "csv") { res.error = "невідомий формат списку"; return res; }
  const headerEnd = t.search(LINE_BREAK);
  const header = headerEnd < 0 ? t : t.slice(0, headerEnd);
  const hits = [";", ",", "\t"].filter(sep => {
    const h = parseCsv(header, sep);
    return h.recs.length === 1 && h.recs[0].fields.filter(f => f.trim().toLowerCase() === "sku").length === 1;
  });
  if (!hits.length) { res.error = "у першому рядку CSV немає колонки «sku» — додайте заголовок або оберіть формат «один SKU на рядок»"; return res; }
  // "sku" alone (one column) matches every delimiter; then all hits agree and any is fine only if no data row contains a delimiter.
  const single = hits.length > 1 && header.trim().toLowerCase().replace(/^"|"$/g, "") === "sku";
  if (hits.length > 1 && !single) { res.error = "неоднозначний CSV: не можна визначити роздільник"; return res; }
  let sep = hits[0];
  if (single) {
    const used = [";", ",", "\t"].filter(d => parseCsv(t, d).recs.slice(1).some(r => r.fields.length > 1));
    if (used.length > 1) { res.error = "неоднозначний CSV: у рядках трапляються різні роздільники"; return res; }
    if (used.length === 1) { res.error = `неоднозначний CSV: заголовок має одну колонку, а рядки містять «${used[0] === "\t" ? "TAB" : used[0]}» — візьміть значення в лапки або додайте назви колонок`; return res; }
  }
  res.delimiter = sep;
  const { recs, bad } = parseCsv(t, sep);
  res.bad = bad;
  if (!recs.length || recs[0].line !== 1) { res.error = "некоректний заголовок CSV"; return res; }
  const cols = recs[0].fields.length, idx = recs[0].fields.findIndex(f => f.trim().toLowerCase() === "sku");
  for (const r of recs.slice(1)) {
    if (r.fields.length === 1 && r.fields[0].trim() === "") continue; // blank line
    if (r.fields.length !== cols) { res.bad.push({ line: r.line, reason: `очікувалось колонок: ${cols}, є: ${r.fields.length}` }); continue; }
    add(r.fields[idx], r.line);
  }
  res.bad.sort((a, b) => a.line - b.line);
  if (!res.skus.length && !res.error) res.error = "у наданому списку немає жодного коректного SKU — виправте список або очистіть його, щоб працювати без списку";
  return res;
}

// ---------- matching a file to a SKU.
// match: "exact"      file stem == SKU (case-sensitive)
//        "prefix"     stem = SKU + separator + view ("_2", "-3", " (1)", ".b"); among several such SKUs the one whose remainder
//                     is a single view token wins; otherwise REVIEW
//        "normalized" same, but only after case folding; accepted only when unique and the list has no case variant of it
//        "review"     several SKUs remain possible → not exported, user must rename the file or fix the list
//        "inferred"   no list: SKU guessed from the file name (an assumption, reported as such)
//        null         no SKU fits
const SEP = /^[ _.\-(]/;
const VIEW_TOKEN = /^(?:[ _.\-]+(?:\d{1,3}|[a-z])|\s*\(\d{1,3}\))$/i;
export function matchSku(fileName, skus) {
  const st = stem(fileName).normalize("NFC").trim();
  if (!(skus && skus.length)) {
    let base = st.replace(VIEW_SUFFIX, "").trim();
    if (!base) base = st;
    return { sku: base, view: viewIndex(st.slice(base.length)), match: "inferred", candidates: [base] };
  }
  const find = fold => {
    const S = fold ? st.toLowerCase() : st, exact = [], pre = [];
    for (const s of skus) {
      const k = fold ? s.normalize("NFC").toLowerCase() : s.normalize("NFC");
      if (S === k) exact.push(s);
      else if (S.startsWith(k) && SEP.test(S.slice(k.length))) pre.push(s);
    }
    return { exact, pre };
  };
  const pick = (cands, kind) => {
    if (cands.length === 1) return { sku: cands[0], view: viewIndex(st.slice(cands[0].length)), match: kind, candidates: cands };
    const clean = cands.filter(s => VIEW_TOKEN.test(st.slice(s.length)));
    if (clean.length === 1) return { sku: clean[0], view: viewIndex(st.slice(clean[0].length)), match: kind, candidates: cands };
    return { sku: null, view: 0, match: "review", candidates: cands.sort((a, b) => b.length - a.length) };
  };
  const a = find(false);
  if (a.exact.length) return { sku: a.exact[0], view: 0, match: "exact", candidates: a.exact };
  if (a.pre.length) return pick(a.pre, "prefix");
  const b = find(true);
  const all = [...b.exact, ...b.pre];
  if (!all.length) return null;
  if (b.exact.length > 1) return { sku: null, view: 0, match: "review", candidates: b.exact };
  if (b.exact.length === 1) return { sku: b.exact[0], view: 0, match: "normalized", candidates: b.exact };
  const r = pick(b.pre, "normalized");
  // a case-only match must not pick between case variants of the same SKU
  if (r.sku && skus.some(s => s !== r.sku && s.toLowerCase() === r.sku.toLowerCase())) return { sku: null, view: 0, match: "review", candidates: skus.filter(s => s.toLowerCase() === r.sku.toLowerCase()) };
  return r;
}
function viewIndex(rest) { const m = String(rest).match(/(\d{1,3})/); return m ? +m[1] : (rest.trim() ? 500 : 0); }

// Decide SKU first, then duplicates WITHIN a SKU (exact, case-sensitive SKU key). Identical bytes under different SKUs are kept.
// recs: [{id, name, hash}] (unreadable ones already removed by the caller).
export function classify(recs, skuList) {
  const useList = !!(skuList && skuList.length);
  const out = new Map(), review = [], normalized = [], inferred = [], crossSku = [];
  const firstBySkuHash = new Map(), skusByHash = new Map();
  for (const r of recs) {
    const m = matchSku(r.name, useList ? skuList : null);
    if (!m) { out.set(r.id, { status: "unmatched", match: "" }); continue; }
    if (m.match === "review") { review.push({ file: r.name, candidates: m.candidates }); out.set(r.id, { status: "review", match: "review", candidates: m.candidates }); continue; }
    if (m.match === "normalized") normalized.push({ file: r.name, sku: m.sku });
    if (m.match === "inferred") inferred.push({ file: r.name, sku: m.sku });
    const dk = m.sku + "\u0000" + r.hash;
    if (firstBySkuHash.has(dk)) { out.set(r.id, { status: "duplicate", sku: m.sku, match: m.match, dupOf: firstBySkuHash.get(dk) }); continue; }
    firstBySkuHash.set(dk, r.name);
    if (!skusByHash.has(r.hash)) skusByHash.set(r.hash, new Map());
    const per = skusByHash.get(r.hash); if (!per.has(m.sku)) per.set(m.sku, { sku: m.sku, file: r.name });
    out.set(r.id, { status: "queued", sku: m.sku, view: m.view, match: m.match });
  }
  for (const [, per] of skusByHash) if (per.size > 1) crossSku.push([...per.values()]);
  return { decisions: out, review, normalized, inferred, crossSku };
}

// Assign stable output names: SKU_1, SKU_2… ordered by view index then original name.
// SKUs are grouped exactly (case-sensitive). Different SKUs whose safe file names collide (e.g. "AB 1" and "AB_1" both → "AB_1",
// "A/B" and "A:B" both → "A_B") get a "__2" suffix and are reported as name conflicts — nothing is silently overwritten.
export function planNames(items) {
  // items: [{id, sku, view, name}] — grouped by the exact SKU; case-only differences collide below and get "__2"
  const bySku = new Map();
  for (const it of items) { const k = it.sku; if (!bySku.has(k)) bySku.set(k, []); bySku.get(k).push(it); }
  const usedBase = new Map(), conflicts = [], plan = new Map();
  for (const list of bySku.values()) {
    const sku = list[0].sku;
    let base = safeName(sku), key = base.toLowerCase(), n = 2;
    if (usedBase.has(key)) {
      const orig = base;
      while (usedBase.has(key)) { base = `${orig}__${n++}`; key = base.toLowerCase(); }
      conflicts.push({ sku, other: usedBase.get(orig.toLowerCase()), resolvedAs: base });
    }
    usedBase.set(key, sku);
    list.sort((a, b) => (a.view - b.view) || a.name.localeCompare(b.name));
    list.forEach((it, i) => plan.set(it.id, `${base}_${i + 1}`));
  }
  return { plan, conflicts };
}

// ---------- report
export function buildReport({ files, skuList, results, settings }) {
  // files: [{id,name,size,hash,status,reason,sku,dupOf,hasAlpha,orientation,width,height}]
  const matched = new Set(files.filter(f => f.sku && f.status === "ok").map(f => f.sku));
  const missing = (skuList || []).filter(s => !matched.has(s));
  return {
    tool: "YuVi Product Photo", version: VERSION, createdAt: new Date().toISOString(),
    settings,
    counts: {
      input: files.length,
      exported: files.filter(f => f.status === "ok").length,
      duplicates: files.filter(f => f.status === "duplicate").length,
      unreadable: files.filter(f => f.status === "unreadable").length,
      unmatched: files.filter(f => f.status === "unmatched").length,
      review: files.filter(f => f.status === "review").length,
      inferredSku: files.filter(f => f.status === "ok" && f.match === "inferred").length,
      normalizedSku: files.filter(f => f.status === "ok" && f.match === "normalized").length,
      skipped: files.filter(f => f.status === "skipped").length,
      possiblyTruncated: files.filter(f => f.status === "ok" && f.truncated).length,
      failed: files.filter(f => f.status === "failed").length,
      missingSkus: missing.length,
      outputFiles: results.length,
    },
    missingSkus: missing,
    files: files.map(f => ({ name: f.name, size: f.size, status: f.status, reason: f.reason || "", sku: f.sku || "", match: f.match || "", candidates: f.candidates || [], duplicateOf: f.dupOf || "",
      width: f.width || 0, height: f.height || 0, exifOrientation: f.orientation || 1, transparent: !!f.hasAlpha, possiblyTruncated: !!f.truncated, sizeCheckedBeforeDecode: !!f.headerSize, outputs: f.outputs || [] })),
  };
}

// CSV per yuvi.mp/v0.1 §4.4: UTF-8 BOM, ";" separator (Ukrainian Excel), RFC 4180 quoting.
// A cell whose first visible character (after spaces, NBSP and control characters) is = + - @ or full-width ＝＋－＠,
// or which starts with TAB/CR, gets a "'" prefix — except plain numbers like -12 or 3,5.
const LEAD = /^[\s\u0000-\u001f\u007f-\u009f\u00a0\u1680\u2000-\u200f\u2028-\u202f\u205f\u2060\u3000\ufeff]*/;
export function csvCell(v, sep = ";") {
  let s = String(v ?? "");
  const rest = s.replace(LEAD, "");
  if ((/^[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(rest) || /^[\t\r]/.test(s)) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
  const needQuote = s.includes(sep) || /["\n\r]/.test(s) || s.startsWith("'") || s !== s.trim();
  return needQuote ? `"${s.replace(/"/g, '""')}"` : s;
}
export function reportCsv(rep, sep = ";") {
  const rows = [["file", "status", "reason", "sku", "sku_match", "duplicate_of", "width", "height", "exif_orientation", "transparent", "outputs"]];
  for (const f of rep.files) rows.push([f.name, f.status, f.reason, f.sku, f.match, f.duplicateOf, f.width, f.height, f.exifOrientation, f.transparent ? "yes" : "no", f.outputs.join(" | ")]);
  for (const s of rep.missingSkus) rows.push(["", "missing_sku", "no photo for this SKU", s, "", "", "", "", "", "", ""]);
  for (const n of rep.issues || []) rows.push([n.file || "", n.type, n.text, n.sku || "", "", "", "", "", "", "", ""]);
  return "\ufeff" + rows.map(r => r.map(c => csvCell(c, sep)).join(sep)).join("\r\n") + "\r\n";
}

// ---------- EXIF orientation (JPEG APP1). Returns 1..8, 1 when absent.
export function jpegOrientation(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1;
  let o = 2;
  while (o + 4 <= v.byteLength) {
    const m = v.getUint16(o); if ((m & 0xff00) !== 0xff00) return 1;
    const len = v.getUint16(o + 2);
    if (m === 0xffe1 && o + 10 <= v.byteLength && v.getUint32(o + 4) === 0x45786966) {
      const t = o + 10; if (t + 8 > v.byteLength) return 1;
      const le = v.getUint16(t) === 0x4949;
      const ifd = t + v.getUint32(t + 4, le); if (ifd + 2 > v.byteLength) return 1;
      const n = v.getUint16(ifd, le);
      for (let i = 0; i < n; i++) {
        const e = ifd + 2 + i * 12; if (e + 12 > v.byteLength) return 1;
        if (v.getUint16(e, le) === 0x0112) { const val = v.getUint16(e + 8, le); return val >= 1 && val <= 8 ? val : 1; }
      }
      return 1;
    }
    if (m === 0xffda || len < 2) return 1;
    o += 2 + len;
  }
  return 1;
}
export const swapsAxes = o => o >= 5 && o <= 8;

// Stored (pre-orientation) JPEG size from the SOF marker; null if not found.
export function jpegSize(buf) {
  const v = new DataView(buf instanceof ArrayBuffer ? buf : buf.buffer, buf.byteOffset || 0, buf.byteLength);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null;
  let o = 2;
  while (o + 9 <= v.byteLength) {
    const m = v.getUint16(o); if ((m & 0xff00) !== 0xff00) return null;
    const len = v.getUint16(o + 2);
    if (m >= 0xffc0 && m <= 0xffcf && m !== 0xffc4 && m !== 0xffc8 && m !== 0xffcc) return { w: v.getUint16(o + 7), h: v.getUint16(o + 5) };
    if (m === 0xffda || len < 2) return null;
    o += 2 + len;
  }
  return null;
}

// Stored pixel size without decoding (JPEG SOF, PNG IHDR, WebP VP8/VP8L/VP8X, GIF). null when unknown (e.g. HEIC).
export function imageSize(u8, mime) {
  const b = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  if (mime === "image/jpeg") return jpegSize(b);
  if (mime === "image/png" && b.length >= 24) return { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
  if (mime === "image/gif" && b.length >= 10) return { w: b[6] | b[7] << 8, h: b[8] | b[9] << 8 };
  if (mime === "image/webp" && b.length >= 30) {
    const fourcc = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (fourcc === "VP8 ") return { w: (b[26] | b[27] << 8) & 0x3fff, h: (b[28] | b[29] << 8) & 0x3fff };
    if (fourcc === "VP8L") { const v = b[21] | b[22] << 8 | b[23] << 16 | b[24] << 24; return { w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
    if (fourcc === "VP8X") return { w: 1 + (b[24] | b[25] << 8 | b[26] << 16), h: 1 + (b[27] | b[28] << 8 | b[29] << 16) };
  }
  return null;
}

// Insert a minimal EXIF APP1 with the given orientation right after SOI (used by demo/ and tests to make iPhone-like files).
export function withExifOrientation(jpeg, orientation) {
  const u = jpeg instanceof Uint8Array ? jpeg : new Uint8Array(jpeg);
  const app1 = new Uint8Array([0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation & 0xff, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00]);
  const out = new Uint8Array(u.length + app1.length);
  out.set(u.subarray(0, 2), 0); out.set(app1, 2); out.set(u.subarray(2), 2 + app1.length);
  return out;
}

// Sniff real type from magic bytes (extension can lie).
export function sniff(u8) {
  const b = u8;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  if (b.length >= 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b.length >= 12) {
    const box = String.fromCharCode(b[4], b[5], b[6], b[7]), brand = String.fromCharCode(b[8], b[9], b[10], b[11]);
    if (box === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(brand)) return "image/heic";
    if (box === "ftyp" && /^(avif|avis)$/.test(brand)) return "image/avif";
  }
  if (b.length >= 2 && b[0] === 0x42 && b[1] === 0x4d) return "image/bmp";
  return "";
}

// Cheap "was this file cut off?" check: JPEG must end with EOI (FFD9), PNG with an IEND chunk. Trailing zero padding is tolerated.
// Browsers often decode a truncated JPEG anyway (grey bottom), so we flag it instead of trusting the decoder.
export function looksTruncated(u8, mime) {
  let n = u8.length; while (n > 0 && u8[n - 1] === 0) n--;
  if (mime === "image/jpeg") return !(n >= 2 && u8[n - 2] === 0xff && u8[n - 1] === 0xd9);
  if (mime === "image/png") return !(n >= 8 && u8[n - 8] === 0x49 && u8[n - 7] === 0x45 && u8[n - 6] === 0x4e && u8[n - 5] === 0x44);
  return false;
}

export function hex(buf) { return [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, "0")).join(""); }

// ---------- CRC32 + ZIP (store only: JPEG/PNG/WEBP are already compressed, deflate would only burn CPU)
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(u8, crc = 0) { crc = ~crc >>> 0; for (let i = 0; i < u8.length; i++) crc = CRC_T[(crc ^ u8[i]) & 0xff] ^ (crc >>> 8); return ~crc >>> 0; }

function dosTime(d) {
  const y = Math.max(1980, d.getFullYear());
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}
// entries: [{name, data: Uint8Array | Blob, crc, size}]; returns array of parts (Uint8Array|Blob) to feed new Blob(parts).
// Keeping big payloads as Blob parts lets the browser avoid copying them into the JS heap (matters on iPhone).
export function zipParts(entries, date = new Date()) {
  if (entries.length > LIMITS.maxZipEntries) throw new Error("too many files for ZIP");
  const enc = new TextEncoder(), { time, date: dd } = dosTime(date);
  const names = new Set();
  const parts = [], central = []; let off = 0;
  for (const e of entries) {
    const key = e.name.toLowerCase();
    if (names.has(key)) throw new Error("duplicate zip entry " + e.name);
    names.add(key);
    const nm = enc.encode(e.name), size = e.size ?? e.data.length ?? e.data.size, crc = e.crc ?? crc32(e.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, dd, true); lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true);
    lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    parts.push(new Uint8Array(lh.buffer), nm, e.data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, time, true); ch.setUint16(14, dd, true); ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true);
    ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(new Uint8Array(ch.buffer), nm);
    off += 30 + nm.length + size;
    if (off > LIMITS.maxZipBytes) throw new Error("ZIP would exceed 4 GB");
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
  return [...parts, ...central, new Uint8Array(end.buffer)];
}
export function zipBytes(entries, date) { // Node/test helper: concatenates parts (Uint8Array only)
  const parts = zipParts(entries, date); const n = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
