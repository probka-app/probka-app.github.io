// YuVi Video Enhance — engine (no DOM). yuvi.mp/v0.1
// MP4/MOV demux + MP4 mux, per-clip colour parameters, voice loudness normalisation.
// Everything here is deterministic and runs in browsers and Node 22 (tests).

export const ENGINE_VERSION = '0.1.0';

// ---------------------------------------------------------------- limits
export const LIMITS = Object.freeze({
  maxBytes: 1024 * 1024 * 1024, // 1 GiB (file is read in slices, never whole)
  maxSeconds: 61,               // product scope: 15–60 s clips
  minSeconds: 1,
  maxOutShortSide: 1080,        // output short side cap (proportions preserved)
});

// ---------------------------------------------------------------- byte helpers
const td = new TextDecoder('latin1');
const u32 = (b, o) => ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u16 = (b, o) => (b[o] << 8) | b[o + 1];
const i32 = (b, o) => (b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3];
const u64 = (b, o) => u32(b, o) * 4294967296 + u32(b, o + 4);
const fourcc = (b, o) => td.decode(b.subarray(o, o + 4));

function* boxes(b, start = 0, end = b.length) {
  let o = start;
  while (o + 8 <= end) {
    let size = u32(b, o);
    const type = fourcc(b, o + 4);
    let hdr = 8;
    if (size === 1) { size = u64(b, o + 8); hdr = 16; } else if (size === 0) size = end - o;
    if (size < hdr || o + size > end) throw new Error(`MP4: пошкоджений блок ${type}`);
    yield { type, start: o, data: o + hdr, end: o + size };
    o += size;
  }
}
const child = (b, box, type) => { for (const c of boxes(b, box.data, box.end)) if (c.type === type) return c; return null; };
const children = (b, box, type) => [...boxes(b, box.data, box.end)].filter((c) => c.type === type);

// ---------------------------------------------------------------- demux
/**
 * Parse an MP4/MOV container. `read(offset, length)` returns Promise<Uint8Array>.
 * Only the moov box is read into memory; samples are read later by offset.
 */
export async function parseContainer(read, fileSize) {
  let o = 0, moov = null;
  while (o + 8 <= fileSize) {
    const h = await read(o, Math.min(16, fileSize - o));
    let size = u32(h, 0);
    const type = fourcc(h, 4);
    if (size === 1) size = u64(h, 8); else if (size === 0) size = fileSize - o;
    if (size < 8) throw new Error('MP4: пошкоджений файл');
    if (type === 'moov') { moov = await read(o, size); break; }
    o += size;
  }
  if (!moov) throw new Error('Файл не містить moov (не MP4/MOV або не завершений запис)');
  const root = { data: 8, end: moov.length };
  const mvhd = child(moov, root, 'mvhd');
  const mvTs = mvhd ? (moov[mvhd.data] === 1 ? u32(moov, mvhd.data + 20) : u32(moov, mvhd.data + 12)) : 1000;
  const tracks = [];
  for (const trak of children(moov, root, 'trak')) {
    const t = parseTrak(moov, trak, mvTs);
    if (t) tracks.push(t);
  }
  const video = tracks.find((t) => t.kind === 'video') || null;
  const audio = tracks.find((t) => t.kind === 'audio') || null;
  return { video, audio, movieTimescale: mvTs };
}

function parseTrak(b, trak, mvTs) {
  const tkhd = child(b, trak, 'tkhd');
  const mdia = child(b, trak, 'mdia');
  if (!tkhd || !mdia) return null;
  const hdlr = child(b, mdia, 'hdlr');
  const handler = fourcc(b, hdlr.data + 8);
  const kind = handler === 'vide' ? 'video' : handler === 'soun' ? 'audio' : null;
  if (!kind) return null;
  const v = b[tkhd.data];
  const mOff = tkhd.data + (v === 1 ? 52 : 40);
  const matrix = [i32(b, mOff), i32(b, mOff + 4), i32(b, mOff + 12), i32(b, mOff + 16)];
  const mdhd = child(b, mdia, 'mdhd');
  const timescale = b[mdhd.data] === 1 ? u32(b, mdhd.data + 20) : u32(b, mdhd.data + 12);
  // edit list → first presented media time
  let mediaTime = 0, emptyStart = 0, segDur = null;
  const edts = child(b, trak, 'edts');
  if (edts) {
    const elst = child(b, edts, 'elst');
    if (elst) {
      const ev = b[elst.data];
      const n = u32(b, elst.data + 4);
      let p = elst.data + 8;
      for (let i = 0; i < n; i++) {
        const dur = ev === 1 ? u64(b, p) : u32(b, p);
        const mt = ev === 1 ? (u32(b, p + 8) === 0xffffffff ? -1 : u64(b, p + 8)) : i32(b, p + 4);
        p += ev === 1 ? 20 : 12;
        if (mt === -1) { emptyStart += dur / mvTs; continue; }
        mediaTime = mt; segDur = dur / mvTs; break;
      }
    }
  }
  const minf = child(b, mdia, 'minf');
  const stbl = minf && child(b, minf, 'stbl');
  if (!stbl) return null;
  const stsd = child(b, stbl, 'stsd');
  const entry = [...boxes(b, stsd.data + 8, stsd.end)][0];
  const t = { kind, timescale, matrix, rotation: rotationFromMatrix(matrix), mediaTime, emptyStart, segmentDuration: segDur, sampleEntry: entry.type };
  if (kind === 'video') Object.assign(t, parseVideoEntry(b, entry));
  else Object.assign(t, parseAudioEntry(b, entry));
  t.samples = buildSampleTable(b, stbl);
  const last = t.samples[t.samples.length - 1];
  t.mediaDuration = last ? (last.dts + last.duration) / timescale : 0;
  return t;
}

export function rotationFromMatrix([a, b, c, d]) {
  // 16.16 fixed point; QuickTime convention (x' = a x + c y)
  const s = 65536;
  const A = Math.round(a / s), B = Math.round(b / s), C = Math.round(c / s), D = Math.round(d / s);
  if (A === 0 && B === 1 && C === -1 && D === 0) return 90;
  if (A === -1 && B === 0 && C === 0 && D === -1) return 180;
  if (A === 0 && B === -1 && C === 1 && D === 0) return 270;
  return 0;
}

function parseVideoEntry(b, e) {
  const width = u16(b, e.data + 24), height = u16(b, e.data + 26);
  let codec = null, description = null;
  for (const c of boxes(b, e.data + 78, e.end)) {
    if (c.type === 'avcC') {
      description = b.slice(c.data, c.end);
      const h = (x) => x.toString(16).padStart(2, '0');
      codec = `${e.type}.${h(b[c.data + 1])}${h(b[c.data + 2])}${h(b[c.data + 3])}`.toLowerCase();
      codec = codec.replace(/^avc3/, 'avc3').replace(/^avc1/, 'avc1');
    } else if (c.type === 'hvcC') {
      description = b.slice(c.data, c.end);
      codec = hevcCodecString(e.type, description);
    }
  }
  return { width, height, codec, description };
}

export function hevcCodecString(prefix, d) {
  const space = d[1] >> 6, tier = (d[1] >> 5) & 1, profile = d[1] & 31;
  let compat = u32(d, 2), rev = 0;
  for (let i = 0; i < 32; i++) { rev = (rev << 1) | (compat & 1); compat >>>= 1; }
  const cons = [...d.subarray(6, 12)];
  while (cons.length && cons[cons.length - 1] === 0) cons.pop();
  const level = d[12];
  let s = `${prefix}.${['', 'A', 'B', 'C'][space]}${profile}.${(rev >>> 0).toString(16).toUpperCase()}.${tier ? 'H' : 'L'}${level}`;
  for (const c of cons) s += '.' + c.toString(16).toUpperCase().padStart(2, '0');
  return s;
}

function parseAudioEntry(b, e) {
  const ver = u16(b, e.data + 8);
  let channels = u16(b, e.data + 16);
  let sampleRate = u32(b, e.data + 24) >>> 16;
  let childStart = e.data + 28;
  if (ver === 1) childStart += 16;
  if (ver === 2) {
    childStart += 36;
    const dv = new DataView(b.buffer, b.byteOffset + e.data + 32, 8);
    sampleRate = Math.round(dv.getFloat64(0));
    channels = u32(b, e.data + 40);
  }
  let asc = null;
  const findEsds = (start, end) => {
    for (const c of boxes(b, start, end)) {
      if (c.type === 'esds') return c;
      if (c.type === 'wave') { const r = findEsds(c.data, c.end); if (r) return r; }
    }
    return null;
  };
  let esds = null;
  try { esds = findEsds(childStart, e.end); } catch { esds = null; }
  if (esds) asc = parseEsdsAsc(b.subarray(esds.data + 4, esds.end));
  let codec = e.type === 'mp4a' ? 'mp4a.40.2' : e.type;
  if (asc && e.type === 'mp4a') {
    const aot = asc[0] >> 3;
    codec = `mp4a.40.${aot === 31 ? 32 + (((asc[0] & 7) << 3) | (asc[1] >> 5)) : aot}`;
  }
  return { channels, sampleRate, codec, description: asc };
}

function parseEsdsAsc(d) {
  // walk descriptors: ES_Descr(3) → DecoderConfig(4) → DecSpecificInfo(5)
  let p = 0;
  const readLen = () => { let n = 0, c; do { c = d[p++]; n = (n << 7) | (c & 0x7f); } while (c & 0x80 && p < d.length); return n; };
  while (p < d.length) {
    const tag = d[p++]; const len = readLen();
    if (tag === 3) { const flags = d[p + 2]; p += 3; if (flags & 0x80) p += 2; if (flags & 0x40) p += 1 + d[p]; if (flags & 0x20) p += 2; continue; }
    if (tag === 4) { p += 13; continue; }
    if (tag === 5) return d.slice(p, p + len);
    p += len;
  }
  return null;
}

function buildSampleTable(b, stbl) {
  const stsz = child(b, stbl, 'stsz');
  const fixed = u32(b, stsz.data + 4);
  const count = u32(b, stsz.data + 8);
  const sizes = new Array(count);
  for (let i = 0; i < count; i++) sizes[i] = fixed || u32(b, stsz.data + 12 + i * 4);
  // chunk offsets
  const stco = child(b, stbl, 'stco'), co64 = child(b, stbl, 'co64');
  const offs = [];
  if (stco) { const n = u32(b, stco.data + 4); for (let i = 0; i < n; i++) offs.push(u32(b, stco.data + 8 + i * 4)); }
  else if (co64) { const n = u32(b, co64.data + 4); for (let i = 0; i < n; i++) offs.push(u64(b, co64.data + 8 + i * 8)); }
  const stsc = child(b, stbl, 'stsc');
  const sc = []; { const n = u32(b, stsc.data + 4); for (let i = 0; i < n; i++) sc.push([u32(b, stsc.data + 8 + i * 12), u32(b, stsc.data + 12 + i * 12)]); }
  const stts = child(b, stbl, 'stts');
  const ctts = child(b, stbl, 'ctts');
  const stss = child(b, stbl, 'stss');
  const sync = stss ? new Set(Array.from({ length: u32(b, stss.data + 4) }, (_, i) => u32(b, stss.data + 8 + i * 4) - 1)) : null;
  const samples = new Array(count);
  // offsets
  let si = 0;
  for (let ci = 0; ci < offs.length && si < count; ci++) {
    let per = 0;
    for (let k = sc.length - 1; k >= 0; k--) if (sc[k][0] <= ci + 1) { per = sc[k][1]; break; }
    let o = offs[ci];
    for (let j = 0; j < per && si < count; j++, si++) { samples[si] = { offset: o, size: sizes[si] }; o += sizes[si]; }
  }
  if (si !== count) throw new Error('MP4: неповна таблиця семплів');
  // timing
  let dts = 0; si = 0;
  { const n = u32(b, stts.data + 4); for (let i = 0; i < n; i++) { const c = u32(b, stts.data + 8 + i * 8), d = u32(b, stts.data + 12 + i * 8); for (let j = 0; j < c && si < count; j++, si++) { samples[si].dts = dts; samples[si].duration = d; dts += d; } } }
  for (; si < count; si++) { samples[si].dts = dts; samples[si].duration = 0; }
  si = 0;
  if (ctts) {
    const n = u32(b, ctts.data + 4);
    for (let i = 0; i < n; i++) { const c = u32(b, ctts.data + 8 + i * 8), off = i32(b, ctts.data + 12 + i * 8); for (let j = 0; j < c && si < count; j++, si++) samples[si].cts = samples[si].dts + off; }
  }
  for (let i = 0; i < count; i++) { if (samples[i].cts === undefined) samples[i].cts = samples[i].dts; samples[i].key = sync ? sync.has(i) : true; }
  return samples;
}

/** Presentation timestamps (µs) of a track's samples, honouring the edit list. */
export function presentationUs(track, s) {
  return Math.round(((s.cts - track.mediaTime) / track.timescale + track.emptyStart) * 1e6);
}

// ---------------------------------------------------------------- mux (MP4, faststart)
const enc = new TextEncoder();
function box(type, ...parts) {
  let len = 8; for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, len); out.set(enc.encode(type), 4);
  let o = 8; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
function bytes(...vals) { // [bits, value] pairs → big-endian bytes
  const arr = []; for (const [bits, v] of vals) { for (let i = bits / 8 - 1; i >= 0; i--) arr.push(Math.floor(v / 2 ** (8 * i)) & 255); }
  return new Uint8Array(arr);
}
const full = (type, ver, flags, ...parts) => box(type, bytes([8, ver], [24, flags]), ...parts);
function matrixFor(rot) {
  const m = { 0: [1, 0, 0, 1], 90: [0, 1, -1, 0], 180: [-1, 0, 0, -1], 270: [0, -1, 1, 0] }[rot] || [1, 0, 0, 1];
  const fx = (x) => (x * 65536) >>> 0;
  return bytes([32, fx(m[0])], [32, fx(m[1])], [32, 0], [32, fx(m[2])], [32, fx(m[3])], [32, 0], [32, 0], [32, 0], [32, 0x40000000]);
}
function esdsFor(asc, bitrate) {
  const desc = (tag, body) => { const l = body.length; return new Uint8Array([tag, 0x80, 0x80, 0x80, l, ...body]); };
  const dsi = desc(5, [...asc]);
  const dcd = desc(4, [0x40, 0x15, 0, 0, 0, ...bytes([32, bitrate]), ...bytes([32, bitrate]), ...dsi]);
  const sl = desc(6, [2]);
  const es = desc(3, [0, 1, 0, ...dcd, ...sl]);
  return full('esds', 0, 0, es);
}

/**
 * Build a progressive MP4 (moov first). Tracks: {kind, timescale, samples:[{data,dts,cts,duration,key}],
 * startOffset (s, empty edit), mediaTime (ticks), width/height/description/rotation (video),
 * sampleRate/channels/description/bitrate (audio)}.
 */
export function muxMp4(tracks) {
  const MVTS = 1000;
  // interleave by decode time (seconds)
  const order = [];
  tracks.forEach((t, ti) => t.samples.forEach((s, si) => order.push([s.dts / t.timescale + (t.startOffset || 0), ti, si])));
  order.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const build = (mdatStart) => {
    const offsets = tracks.map((t) => new Array(t.samples.length));
    let o = mdatStart + 8;
    for (const [, ti, si] of order) { offsets[ti][si] = o; o += tracks[ti].samples[si].data.length; }
    let movieDur = 0;
    const traks = tracks.map((t, ti) => {
      const n = t.samples.length;
      const mediaEnd = n ? Math.max(...t.samples.map((s) => s.cts + s.duration)) : 0;
      const presDur = (mediaEnd - (t.mediaTime || 0)) / t.timescale;
      const totalDur = presDur + (t.startOffset || 0);
      movieDur = Math.max(movieDur, totalDur);
      const mdhdDur = n ? t.samples[n - 1].dts + t.samples[n - 1].duration : 0;
      const isV = t.kind === 'video';
      // stts (run-length)
      const stts = []; for (const s of t.samples) { const l = stts[stts.length - 1]; if (l && l[1] === s.duration) l[0]++; else stts.push([1, s.duration]); }
      const needCtts = t.samples.some((s) => s.cts !== s.dts);
      const ctts = []; if (needCtts) for (const s of t.samples) { const off = s.cts - s.dts; const l = ctts[ctts.length - 1]; if (l && l[1] === off) l[0]++; else ctts.push([1, off]); }
      const keys = t.samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean);
      const stblParts = [
        full('stsd', 0, 0, bytes([32, 1]), isV ? videoEntry(t) : audioEntry(t)),
        full('stts', 0, 0, bytes([32, stts.length]), ...stts.map(([c, d]) => bytes([32, c], [32, d]))),
      ];
      if (needCtts) stblParts.push(full('ctts', 0, 0, bytes([32, ctts.length]), ...ctts.map(([c, d]) => bytes([32, c], [32, d >>> 0]))));
      if (isV && keys.length !== n) stblParts.push(full('stss', 0, 0, bytes([32, keys.length]), ...keys.map((k) => bytes([32, k]))));
      stblParts.push(full('stsc', 0, 0, bytes([32, 1], [32, 1], [32, 1], [32, 1])));
      stblParts.push(full('stsz', 0, 0, bytes([32, 0], [32, n]), ...t.samples.map((s) => bytes([32, s.data.length]))));
      stblParts.push(full('co64', 0, 0, bytes([32, n]), ...offsets[ti].map((x) => bytes([64, x]))));
      const elst = [];
      if (t.startOffset > 0) elst.push(bytes([32, Math.round(t.startOffset * MVTS)], [32, 0xffffffff], [16, 1], [16, 0]));
      elst.push(bytes([32, Math.round(presDur * MVTS)], [32, t.mediaTime || 0], [16, 1], [16, 0]));
      const W = isV ? t.width : 0, H = isV ? t.height : 0;
      return box('trak',
        full('tkhd', 0, 3, bytes([32, 0], [32, 0], [32, ti + 1], [32, 0], [32, Math.round(totalDur * MVTS)], [64, 0], [16, 0], [16, 0], [16, isV ? 0 : 0x0100], [16, 0]), matrixFor(isV ? t.rotation || 0 : 0), bytes([32, W * 65536], [32, H * 65536])),
        box('edts', full('elst', 0, 0, bytes([32, elst.length]), ...elst)),
        box('mdia',
          full('mdhd', 0, 0, bytes([32, 0], [32, 0], [32, t.timescale], [32, mdhdDur], [16, 0x55c4], [16, 0])),
          full('hdlr', 0, 0, bytes([32, 0]), enc.encode(isV ? 'vide' : 'soun'), new Uint8Array(12), enc.encode(isV ? 'YuVi Video\0' : 'YuVi Audio\0')),
          box('minf',
            isV ? full('vmhd', 0, 1, new Uint8Array(8)) : full('smhd', 0, 0, new Uint8Array(4)),
            box('dinf', full('dref', 0, 0, bytes([32, 1]), full('url ', 0, 1))),
            box('stbl', ...stblParts))));
    });
    const mvhd = full('mvhd', 0, 0, bytes([32, 0], [32, 0], [32, MVTS], [32, Math.round(movieDur * MVTS)], [32, 0x00010000], [16, 0x0100], [16, 0], [64, 0]), matrixFor(0), new Uint8Array(24), bytes([32, tracks.length + 1]));
    return box('moov', mvhd, ...traks);
  };
  const ftyp = box('ftyp', enc.encode('isom'), bytes([32, 0x200]), enc.encode('isomiso2avc1mp41'));
  let moov = build(0);
  moov = build(ftyp.length + moov.length); // sizes do not depend on offsets (co64)
  let mdatLen = 8; for (const t of tracks) for (const s of t.samples) mdatLen += s.data.length;
  const out = new Uint8Array(ftyp.length + moov.length + mdatLen);
  out.set(ftyp, 0); out.set(moov, ftyp.length);
  let o = ftyp.length + moov.length;
  new DataView(out.buffer).setUint32(o, mdatLen); out.set(enc.encode('mdat'), o + 4); o += 8;
  for (const [, ti, si] of order) { const d = tracks[ti].samples[si].data; out.set(d, o); o += d.length; }
  return out;
}
function videoEntry(t) {
  return box('avc1', new Uint8Array(6), bytes([16, 1]), new Uint8Array(16), bytes([16, t.width], [16, t.height], [32, 0x00480000], [32, 0x00480000], [32, 0], [16, 1]), new Uint8Array(32), bytes([16, 0x18], [16, 0xffff]),
    box('avcC', t.description), box('colr', enc.encode('nclx'), bytes([16, 1], [16, 1], [16, 1], [8, 0])));
}
function audioEntry(t) {
  return box('mp4a', new Uint8Array(6), bytes([16, 1]), new Uint8Array(8), bytes([16, t.channels], [16, 16], [16, 0], [16, 0], [32, (t.sampleRate * 65536) >>> 0]), esdsFor(t.description, t.bitrate || 128000));
}

// ---------------------------------------------------------------- colour analysis → parameters
/**
 * Accumulate statistics from RGBA thumbnails (Uint8ClampedArray) of several frames.
 */
export function analyseFrames(frames, noiseCrops = null) {
  const hist = new Float64Array(256);
  let n = 0, nn = 0, sr = 0, sg = 0, sb = 0, satSum = 0, skin = 0, noiseVals = [];
  for (const { data, width, height } of frames) {
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      hist[Math.min(255, Math.round(L * 255))]++; n++;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / mx : 0;
      satSum += sat;
      if (isSkin(r, g, b)) skin++;
      if (L > 0.08 && L < 0.95 && sat < 0.6 && !isSkin(r, g, b)) { sr += r; sg += g; sb += b; nn++; }
      if (!noiseCrops && x > 0 && y > 0 && x < width - 1 && y < height - 1) {
        const lap = (4 * data[i + 1] - data[i - 4 + 1] - data[i + 4 + 1] - data[i - width * 4 + 1] - data[i + width * 4 + 1]);
        noiseVals.push(Math.abs(lap));
      }
    }
  }
  if (noiseCrops) noiseVals = laplacianValues(noiseCrops);
  const pct = (p) => { let acc = 0; const lim = p * n; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= lim) return k / 255; } return 1; };
  noiseVals.sort((a, b) => a - b);
  // robust noise estimate (Immerkær-like on smooth areas): lower quartile of |laplacian|
  const q = noiseVals.length ? noiseVals[Math.floor(noiseVals.length * 0.25)] : 0;
  return {
    pixels: n,
    p005: pct(0.005), p05: pct(0.05), p50: pct(0.5), p95: pct(0.95), p995: pct(0.995),
    neutralShare: n ? nn / n : 0,
    neutralMean: nn ? [sr / nn, sg / nn, sb / nn] : null,
    satMean: n ? satSum / n : 0,
    skinShare: n ? skin / n : 0,
    noise: q,
  };
}
function laplacianValues(crops) {
  const vals = [];
  for (const { data, width, height } of crops) for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = (y * width + x) * 4 + 1;
    vals.push(Math.abs(4 * data[i] - data[i - 4] - data[i + 4] - data[i - width * 4] - data[i + width * 4]));
  }
  return vals;
}
export function isSkin(r, g, b) {
  // conservative RGB skin rule (normalised), used only to *protect* skin from colour shifts
  const R = r * 255, G = g * 255, B = b * 255;
  return R > 95 && G > 40 && B > 20 && R > G && R > B && R - Math.min(G, B) > 15 && Math.abs(R - G) > 15;
}

export const STYLES = Object.freeze({
  natural: { id: 'natural', name_uk: 'Природний', contrast: 0.10, vibrance: 0.12, vignette: 0.0, medianTarget: 0.45, warmth: 0.0 },
  studio: { id: 'studio', name_uk: 'Студійний', contrast: 0.22, vibrance: 0.18, vignette: 0.18, medianTarget: 0.47, warmth: 0.02 },
});

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Per-clip constant parameters (constant ⇒ no temporal flicker from the grade itself). */
export function deriveParams(stats, styleId = 'natural') {
  const st = STYLES[styleId] || STYLES.natural;
  // white balance: gray world over non-skin mid-tone pixels, in linear light, limited and partial (50%)
  let wb = [1, 1, 1];
  if (stats.neutralMean && stats.neutralShare > 0.03) {
    const lin = stats.neutralMean.map(srgbToLinear);
    const avg = (lin[0] + lin[1] + lin[2]) / 3;
    // 50%: keeps part of the ambient warmth (pro look) and avoids pale/cold skin under warm room light
    wb = lin.map((x) => 1 + 0.5 * (clamp(avg / x, 0.8, 1.4) - 1));
    const y0 = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    const y1 = 0.2126 * wb[0] * lin[0] + 0.7152 * wb[1] * lin[1] + 0.0722 * wb[2] * lin[2];
    wb = wb.map((x) => x * (y0 / y1));
  }
  if (st.warmth) { wb[0] *= 1 + st.warmth; wb[2] *= 1 - st.warmth; }
  // exposure: linear gain moving the median toward the style target (max +1.5 EV / −0.5 EV)
  const medLin = Math.max(1e-4, srgbToLinear(stats.p50));
  const exposure = clamp(srgbToLinear(st.medianTarget) / medLin, 0.7, 2.83);
  // black point (linear, after gain) – only remove a veil, never crush
  const black = clamp(srgbToLinear(stats.p005) * exposure * 0.9, 0, 0.03);
  // highlight shoulder start: lower when the gain is large, so bright areas roll off instead of clipping
  const shoulder = clamp(0.9 - 0.12 * Math.log2(Math.max(1, exposure)), 0.7, 0.9);
  // contrast: reduce if the clip is already contrasty
  const spread = stats.p95 - stats.p05;
  const contrast = st.contrast * clamp((0.85 - spread) / 0.35 + 0.4, 0.3, 1);
  const vibrance = st.vibrance * clamp((0.65 - stats.satMean) / 0.35, 0.3, 1);
  // denoise strength from full-resolution noise estimate (|laplacian| lower quartile, 8-bit green)
  const denoise = clamp((stats.noise - 3) / 10, 0, styleId === 'studio' ? 0.9 : 0.75);
  return { version: ENGINE_VERSION, style: st.id, wb, exposure, black, shoulder, contrast, vibrance, vignette: st.vignette, denoise };
}

export const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
export const shoulderFn = (x, s) => (x < s ? x : s + (1 - s) * (1 - Math.exp(-(x - s) / (1 - s))));

/** CPU reference of the GPU grade (without spatial denoise / vignette). Same formulas as the shader. */
export function gradePixel(p, r, g, b) {
  let c = [r, g, b].map(srgbToLinear).map((x, i) => x * p.wb[i] * p.exposure);
  c = c.map((x) => Math.max(x - p.black, 0) / (1 - p.black));
  c = c.map((x) => linearToSrgb(Math.min(1, shoulderFn(x, p.shoulder))));
  c = c.map((x) => x + p.contrast * (x * x * (3 - 2 * x) - x));
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const mx = Math.max(...c), mn = Math.min(...c);
  const sat = mx > 0 ? (mx - mn) / mx : 0;
  const skin = isSkin(c[0], c[1], c[2]) ? 0.35 : 1;
  const k = 1 + p.vibrance * (1 - sat) * skin;
  return c.map((x) => clamp(L + (x - L) * k, 0, 1));
}

// ---------------------------------------------------------------- output geometry
export function outputSize(w, h, cap = LIMITS.maxOutShortSide) {
  const s = Math.min(w, h);
  const k = s > cap ? cap / s : 1;
  const even = (x) => Math.max(2, Math.round(x / 2) * 2);
  return { width: even(w * k), height: even(h * k) };
}
export function avcLevelCandidates(width, height, fps) {
  const mbs = Math.ceil(width / 16) * Math.ceil(height / 16) * Math.max(1, fps);
  // High profile; level chosen by macroblocks/s (4.0: 245760, 4.2: 522240, 5.1: 983040)
  const lv = mbs <= 245760 ? ['28', '2a', '33'] : mbs <= 522240 ? ['2a', '33'] : ['33', '34'];
  return [...lv.map((l) => 'avc1.6400' + l), ...lv.map((l) => 'avc1.4d00' + l)];
}
export function targetBitrate(width, height, fps) {
  return Math.round(clamp(width * height * Math.max(fps, 24) * 0.16, 2.5e6, 16e6));
}

// ---------------------------------------------------------------- audio: loudness (ITU-R BS.1770-4) and voice normalisation
function kWeightingCoeffs(fs) {
  // high-shelf (pre-filter) and RLB high-pass, bilinear design (libebur128 formulation)
  const f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
  let K = Math.tan(Math.PI * f0 / fs);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const pre = { b: [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0], a: [2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0] };
  const f1 = 38.13547087602444, Q1 = 0.5003270373238773;
  K = Math.tan(Math.PI * f1 / fs);
  a0 = 1 + K / Q1 + K * K;
  const rlb = { b: [1, -2, 1], a: [2 * (K * K - 1) / a0, (1 - K / Q1 + K * K) / a0] };
  return [pre, rlb];
}
function biquad(x, { b, a }) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
/** Integrated loudness in LUFS (gated). channels: Float32Array[] */
export function integratedLoudness(channels, fs) {
  const [pre, rlb] = kWeightingCoeffs(fs);
  const w = channels.slice(0, 2).map((c) => biquad(biquad(c, pre), rlb)); // L/R weight 1.0
  const block = Math.round(0.4 * fs), hop = Math.round(0.1 * fs);
  const len = w[0].length;
  const z = [];
  for (let s = 0; s + block <= len; s += hop) {
    let sum = 0;
    for (const c of w) { let acc = 0; for (let i = s; i < s + block; i++) acc += c[i] * c[i]; sum += acc / block; }
    z.push(sum);
  }
  const lk = (v) => -0.691 + 10 * Math.log10(v);
  const abs = z.filter((v) => lk(v) > -70);
  if (!abs.length) return -Infinity;
  const rel = lk(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((v) => lk(v) > rel);
  return lk(gated.reduce((a, b) => a + b, 0) / gated.length);
}
function highpass(fs, f = 70) {
  const K = Math.tan(Math.PI * f / fs), Q = Math.SQRT1_2, n = 1 / (1 + K / Q + K * K);
  return { b: [n, -2 * n, n], a: [2 * (K * K - 1) * n, (1 - K / Q + K * K) * n] };
}
/**
 * Voice normalisation: 70 Hz high-pass (rumble), static gain to target LUFS (limited range),
 * look-ahead peak limiter. Sample count is preserved exactly (no trimming, no time-stretch).
 */
export function normaliseVoice(channels, fs, { target = -16, ceilingDb = -1.5, maxGainDb = 15, minGainDb = -12 } = {}) {
  const hp = highpass(fs);
  const filtered = channels.map((c) => biquad(c, hp));
  const loudIn = integratedLoudness(channels, fs);
  const loudHp = integratedLoudness(filtered, fs);
  const gainDb = Number.isFinite(loudHp) && loudHp > -60 ? clamp(target - loudHp, minGainDb, maxGainDb) : 0;
  const g = 10 ** (gainDb / 20);
  const ceil = 10 ** (ceilingDb / 20);
  const len = filtered[0].length;
  const la = Math.max(1, Math.round(0.005 * fs)); // 5 ms look-ahead
  const rel = Math.exp(-1 / (0.08 * fs));
  // required gain reduction per sample (linked across channels)
  const need = new Float32Array(len);
  for (let i = 0; i < len; i++) { let pk = 0; for (const c of filtered) pk = Math.max(pk, Math.abs(c[i] * g)); need[i] = pk > ceil ? ceil / pk : 1; }
  // sliding minimum over look-ahead window
  const minAhead = new Float32Array(len);
  { const dq = []; for (let i = len - 1; i >= 0; i--) { while (dq.length && need[dq[dq.length - 1]] >= need[i]) dq.pop(); dq.push(i); while (dq[0] > i + la) dq.shift(); minAhead[i] = need[dq[0]]; } }
  let env = 1, limited = 0;
  const out = filtered.map(() => new Float32Array(len));
  for (let i = 0; i < len; i++) {
    const t = minAhead[i];
    env = t < env ? t : t + (env - t) * rel;
    if (env < 0.999) limited++;
    for (let k = 0; k < filtered.length; k++) out[k][i] = clamp(filtered[k][i] * g * env, -ceil, ceil);
  }
  const loudOut = integratedLoudness(out, fs);
  let peak = 0; for (const c of out) for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(c[i]));
  return { channels: out, loudIn, loudOut, gainDb, peakDb: 20 * Math.log10(peak || 1e-9), limitedShare: len ? limited / len : 0 };
}
