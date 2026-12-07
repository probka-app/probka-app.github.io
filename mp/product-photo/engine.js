// YUVI-MP-002 Product Photo — engine: pure logic, no DOM (contract yuvi.mp/v0.1). Runs in the browser and in `node --test`.
// Self-contained on purpose: imports nothing outside mp/product-photo/.

export const VERSION = "0.1.0";
export const LIMITS = {
  maxCanvasPixels: 16777216,   // 4096×4096: iOS Safari's per-canvas cap; we never create a larger canvas
  maxFiles: 50,                // per batch (yuvi.mp/v0.1 §4.5, iPhone memory); the user can run several batches
  maxSourcePixels: 24500000,   // "24 MP class" per photo: lets the 24 MP iPhone default (5712×4284 = 24.47 MP) through; 48 MP is refused before decoding
  maxSizes: 4,                 // output sizes per batch
  maxOutputBytes: 300 * 1048576, // results kept in memory for the ZIP; processing stops cleanly beyond this
  maxZipBytes: 0xffffffff - 1, // no ZIP64: total must stay below 4 GiB
  maxZipEntries: 65535,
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

// Clamp a requested output box so the canvas never exceeds the iOS area cap.
export function clampBox(w, h, maxPx = LIMITS.maxCanvasPixels) {
  w = Math.round(w); h = Math.round(h);
  if (w * h <= maxPx) return { w, h, clamped: false };
  const k = Math.sqrt(maxPx / (w * h));
  return { w: Math.floor(w * k), h: Math.floor(h * k), clamped: true };
}

export function parseSize(str) {
  const m = String(str).trim().match(/^(\d{2,5})\s*[x×*]\s*(\d{2,5})$/i);
  if (!m) return null;
  const w = +m[1], h = +m[2];
  if (w < 16 || h < 16 || w > 8000 || h > 8000) return null;
  return { w, h, label: `${w}x${h}` };
}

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

export function parseSkuList(text) {
  // One SKU per line, or CSV whose first column is the SKU. Header "sku" is skipped. Returns unique SKUs in order + dupes.
  const out = [], seen = new Map(), dup = [];
  for (const raw of String(text || "").split(/\r?\n/)) {
    const cell = raw.split(/[;,\t]/)[0].trim().replace(/^"|"$/g, "").trim();
    if (!cell || /^sku$/i.test(cell)) continue;
    const k = cell.toLowerCase();
    if (seen.has(k)) { dup.push(cell); continue; }
    seen.set(k, cell); out.push(cell);
  }
  return { skus: out, duplicates: dup };
}

// Match a file to a SKU. With a list: longest SKU that the file stem starts with, followed by end or a separator.
// Without a list: the stem minus a trailing view suffix ("_2", "-3", " (1)", "_b").
export function matchSku(fileName, skus) {
  const st = stem(fileName).normalize("NFC");
  const low = st.toLowerCase();
  if (skus && skus.length) {
    let best = null;
    for (const s of skus) {
      const k = s.normalize("NFC").toLowerCase();
      if (low === k || (low.startsWith(k) && /^[ _.\-(]/.test(low.slice(k.length)))) {
        if (!best || k.length > best.length) best = s;
      }
    }
    return best ? { sku: best, view: viewIndex(st.slice(best.length)) } : null;
  }
  let base = st.replace(VIEW_SUFFIX, "").trim();
  if (!base) base = st;
  return { sku: base, view: viewIndex(st.slice(base.length)) };
}
function viewIndex(rest) { const m = String(rest).match(/(\d{1,3})/); return m ? +m[1] : (rest.trim() ? 500 : 0); }

// Assign stable output names: SKU_1, SKU_2… ordered by view index then original name.
// SKUs are grouped case-insensitively. Different SKUs whose safe file names collide (e.g. "AB 1" and "AB_1" both → "AB_1",
// "A/B" and "A:B" both → "A_B") get a "__2" suffix and are reported as name conflicts — nothing is silently overwritten.
export function planNames(items) {
  // items: [{id, sku, view, name}]
  const bySku = new Map();
  for (const it of items) { const k = it.sku.toLowerCase(); if (!bySku.has(k)) bySku.set(k, []); bySku.get(k).push(it); }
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
  const matched = new Set(files.filter(f => f.sku && f.status === "ok").map(f => f.sku.toLowerCase()));
  const missing = (skuList || []).filter(s => !matched.has(s.toLowerCase()));
  return {
    tool: "YuVi Product Photo", version: VERSION, createdAt: new Date().toISOString(),
    settings,
    counts: {
      input: files.length,
      exported: files.filter(f => f.status === "ok").length,
      duplicates: files.filter(f => f.status === "duplicate").length,
      unreadable: files.filter(f => f.status === "unreadable").length,
      unmatched: files.filter(f => f.status === "unmatched").length,
      skipped: files.filter(f => f.status === "skipped").length,
      possiblyTruncated: files.filter(f => f.status === "ok" && f.truncated).length,
      missingSkus: missing.length,
      outputFiles: results.length,
    },
    missingSkus: missing,
    files: files.map(f => ({ name: f.name, size: f.size, status: f.status, reason: f.reason || "", sku: f.sku || "", duplicateOf: f.dupOf || "",
      width: f.width || 0, height: f.height || 0, exifOrientation: f.orientation || 1, transparent: !!f.hasAlpha, possiblyTruncated: !!f.truncated, decodedDownscaled: !!f.decodedScaled, outputs: f.outputs || [] })),
  };
}

// CSV per yuvi.mp/v0.1 §4.4: UTF-8 BOM, ";" separator (Ukrainian Excel), quotes escaped; a cell starting with = + - @ TAB CR
// (or full-width ＝＋－＠) gets a "'" prefix, except plain numbers like -12 or 3,5.
const csvCell = v => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r\uff1d\uff0b\uff0d\uff20]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) || s.startsWith("'") ? `"${s.replace(/"/g, '""')}"` : s;
};
export function reportCsv(rep, sep = ";") {
  const rows = [["file", "status", "reason", "sku", "duplicate_of", "width", "height", "exif_orientation", "transparent", "outputs"]];
  for (const f of rep.files) rows.push([f.name, f.status, f.reason, f.sku, f.duplicateOf, f.width, f.height, f.exifOrientation, f.transparent ? "yes" : "no", f.outputs.join(" | ")]);
  for (const s of rep.missingSkus) rows.push(["", "missing_sku", "no photo for this SKU", s, "", "", "", "", "", ""]);
  return "\ufeff" + rows.map(r => r.map(csvCell).join(sep)).join("\r\n") + "\r\n";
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
