// YuVi Video Enhance — UI + on-device pipeline (WebCodecs + WebGL2). No network, no storage.
import * as E from './engine.js';

const $ = (id) => document.getElementById(id);
const state = { file: null, srcUrl: null, outUrl: null, outBlob: null, busy: false };

function setText(id, text) { $(id).textContent = text; }
function el(tag, text, cls) { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readSlice = async (file, off, len) => new Uint8Array(await file.slice(off, off + len).arrayBuffer());

// ------------------------------------------------------------------ capability check
export async function capabilities() {
  const c = { webcodecs: typeof VideoDecoder === 'function' && typeof VideoEncoder === 'function', audioDec: typeof AudioDecoder === 'function', audioEnc: typeof AudioEncoder === 'function', webgl2: false };
  try { c.webgl2 = !!document.createElement('canvas').getContext('webgl2'); } catch { c.webgl2 = false; }
  return c;
}

// ------------------------------------------------------------------ WebGL grade
const VS = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2((p.x+1.)*.5, 1.-(p.y+1.)*.5); gl_Position = vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float;
uniform sampler2D tex; uniform vec2 texel; uniform vec3 wb;
uniform float exposure, black, shoulder, contrast, vibrance, vignette, denoise;
in vec2 uv; out vec4 o;
vec3 s2l(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(vec3(.04045), c)); }
vec3 l2s(vec3 c){ return mix(c*12.92, 1.055*pow(c, vec3(1./2.4))-.055, step(vec3(.0031308), c)); }
bool skin(vec3 c){ vec3 C=c*255.; return C.r>95.&&C.g>40.&&C.b>20.&&C.r>C.g&&C.r>C.b&&C.r-min(C.g,C.b)>15.&&abs(C.r-C.g)>15.; }
void main(){
  vec3 c0 = texture(tex, uv).rgb; vec3 c = c0;
  if (denoise > 0.) {
    float sr = .02 + .05*denoise; vec3 acc = vec3(0.); float ws = 0.;
    for (int j=-2;j<=2;j++) for (int i=-2;i<=2;i++) {
      vec3 s = texture(tex, uv + vec2(float(i),float(j))*texel).rgb; vec3 d = s-c0;
      float w = exp(-float(i*i+j*j)/4.5 - dot(d,d)/(2.*sr*sr)); acc += s*w; ws += w; }
    c = mix(c0, acc/ws, .8*denoise);
  }
  vec3 l = max(s2l(c)*wb*exposure - black, 0.)/(1.-black);
  vec3 sh = shoulder + (1.-shoulder)*(1.-exp(-(l-shoulder)/(1.-shoulder)));
  l = mix(l, sh, step(vec3(shoulder), l));
  c = l2s(min(l, vec3(1.)));
  c = c + contrast*(c*c*(3.-2.*c)-c);
  float L = dot(c, vec3(.2126,.7152,.0722));
  float mx = max(c.r,max(c.g,c.b)), mn = min(c.r,min(c.g,c.b));
  float sat = mx>0. ? (mx-mn)/mx : 0.;
  float k = 1. + vibrance*(1.-sat)*(skin(c) ? .35 : 1.);
  c = clamp(L + (c-L)*k, 0., 1.);
  if (vignette > 0.) { float r = length(uv-.5)*1.25; c *= 1. - vignette*smoothstep(.45, 1., r); }
  o = vec4(c, 1.);
}`;

function makeGrader(width, height) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height) : Object.assign(document.createElement('canvas'), { width, height });
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
  if (!gl) throw new Error('WebGL2 недоступний');
  const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const U = (n) => gl.getUniformLocation(pr, n);
  gl.viewport(0, 0, width, height);
  let fallback = null;
  return {
    canvas,
    setParams(p) {
      gl.uniform3f(U('wb'), ...p.wb); gl.uniform1f(U('exposure'), p.exposure); gl.uniform1f(U('black'), p.black); gl.uniform1f(U('shoulder'), p.shoulder);
      gl.uniform1f(U('contrast'), p.contrast); gl.uniform1f(U('vibrance'), p.vibrance); gl.uniform1f(U('vignette'), p.vignette); gl.uniform1f(U('denoise'), p.denoise);
    },
    draw(frame) {
      const w = frame.displayWidth, h = frame.displayHeight;
      gl.uniform2f(U('texel'), 1 / w, 1 / h);
      try {
        if (fallback) throw 0;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
      } catch {
        // some engines cannot upload VideoFrame directly → draw via 2D canvas
        fallback = fallback || Object.assign(document.createElement('canvas'), { width: w, height: h });
        const c2 = fallback.getContext('2d'); c2.drawImage(frame, 0, 0, w, h);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fallback);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
  };
}

// ------------------------------------------------------------------ helpers
async function readSamples(file, samples, from, to) {
  // one contiguous read when possible (samples of a track are usually interleaved in chunks)
  const lo = Math.min(...samples.slice(from, to).map((s) => s.offset));
  const hi = Math.max(...samples.slice(from, to).map((s) => s.offset + s.size));
  if (hi - lo <= 16 * 1024 * 1024) {
    const buf = await readSlice(file, lo, hi - lo);
    return samples.slice(from, to).map((s) => buf.subarray(s.offset - lo, s.offset - lo + s.size));
  }
  const out = [];
  for (let i = from; i < to; i++) out.push(await readSlice(file, samples[i].offset, samples[i].size));
  return out;
}
function batches(n, size) { const r = []; for (let i = 0; i < n; i += size) r.push([i, Math.min(n, i + size)]); return r; }

async function waitQueue(cond) { while (cond()) await sleep(1); }

// ------------------------------------------------------------------ main pipeline
export async function enhance(file, styleId, onProgress = () => {}) {
  const t0 = performance.now();
  const report = { engine: E.ENGINE_VERSION, style: styleId, input: { name_kind: file.type || 'video', bytes: file.size }, applied: [], notApplied: [], warnings: [], checks: {} };
  if (file.size > E.LIMITS.maxBytes) throw new Error('Файл більший за 1 ГБ');
  const box = await E.parseContainer((o, l) => readSlice(file, o, l), file.size);
  const v = box.video;
  if (!v || !v.samples.length) throw new Error('У файлі немає відеодоріжки');
  if (!v.codec) throw new Error('Невідомий відеокодек (потрібен H.264 або HEVC)');
  const vDur = v.segmentDuration ?? v.mediaDuration;
  if (vDur > E.LIMITS.maxSeconds) throw new Error(`Ролик ${vDur.toFixed(1)} с — зараз підтримуються ролики до 60 с`);
  if (vDur < E.LIMITS.minSeconds) throw new Error('Ролик коротший за 1 с');
  report.input.codec = v.codec; report.input.size = [v.width, v.height]; report.input.rotation = v.rotation; report.input.duration_s = +vDur.toFixed(3);
  report.input.frames = v.samples.length;
  const fps = v.samples.length / v.mediaDuration;
  report.input.fps = +fps.toFixed(3);
  if (/^(hvc1|hev1)\.2\./.test(v.codec)) report.warnings.push('Відео 10-біт (ймовірно HDR iPhone). Результат — стандартний SDR; відтінки можуть відрізнятися від оригіналу в «Фото». Перевір на око.');

  const decCfg = { codec: v.codec, codedWidth: v.width, codedHeight: v.height, description: v.description };
  const sup = await VideoDecoder.isConfigSupported(decCfg).catch(() => ({ supported: false }));
  if (!sup.supported) throw new Error(`Цей браузер не декодує ${v.codec}. На iPhone: Налаштування → Камера → Формати → «Найсумісніший» або спробуй інший ролик.`);

  // ---- 1. analysis on up to 8 key frames (constant grade for the whole clip ⇒ no flicker)
  onProgress(0.01, 'Аналіз кадру');
  const keys = v.samples.map((s, i) => (s.key ? i : -1)).filter((i) => i >= 0);
  const pick = [...new Set(Array.from({ length: Math.min(8, keys.length) }, (_, k) => keys[Math.floor((k + 0.5) * keys.length / Math.min(8, keys.length))]))];
  const thumbs = [], crops = [];
  {
    const aw = 192, frames = [];
    const dec = new VideoDecoder({ output: (f) => frames.push(f), error: (e) => { throw e; } });
    dec.configure(decCfg);
    for (const i of pick) {
      const [data] = await readSamples(file, v.samples, i, i + 1);
      dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: E.presentationUs(v, v.samples[i]), data }));
      await dec.flush();
      while (frames.length) {
        const f = frames.shift();
        const ah = Math.max(2, Math.round(aw * f.displayHeight / f.displayWidth));
        const c = Object.assign(document.createElement('canvas'), { width: aw, height: ah });
        const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(f, 0, 0, aw, ah);
        thumbs.push({ data: cx.getImageData(0, 0, aw, ah).data, width: aw, height: ah });
        const cs = Math.min(256, f.displayWidth, f.displayHeight);
        const nc = Object.assign(document.createElement('canvas'), { width: cs, height: cs });
        const nx = nc.getContext('2d', { willReadFrequently: true });
        nx.drawImage(f, Math.floor((f.displayWidth - cs) / 2), Math.floor((f.displayHeight - cs) / 2), cs, cs, 0, 0, cs, cs);
        crops.push({ data: nx.getImageData(0, 0, cs, cs).data, width: cs, height: cs });
        f.close();
      }
    }
    dec.close();
  }
  const stats = E.analyseFrames(thumbs, crops);
  const params = E.deriveParams(stats, styleId);
  report.stats = stats; report.params = params;

  // ---- 2. video: decode → grade (GPU) → encode H.264
  const srcW = v.width, srcH = v.height;
  const out = E.outputSize(srcW, srcH);
  const fpsR = Math.round(fps);
  let encCodec = null, encCfg = null;
  for (const codec of E.avcLevelCandidates(out.width, out.height, fpsR)) {
    const cfg = { codec, width: out.width, height: out.height, bitrate: E.targetBitrate(out.width, out.height, fpsR), framerate: fpsR, avc: { format: 'avc' }, latencyMode: 'quality' };
    const s = await VideoEncoder.isConfigSupported(cfg).catch(() => ({ supported: false }));
    if (s.supported) { encCodec = codec; encCfg = cfg; break; }
  }
  if (!encCfg) throw new Error('Цей браузер не має кодера H.264 для такого розміру');
  report.output = { codec: encCodec, size: [out.width, out.height], rotation: v.rotation, bitrate: encCfg.bitrate };

  const grader = makeGrader(out.width, out.height);
  grader.setParams(params);
  const srcTicks = new Map(); // pts µs → presentation ticks (source timescale)
  for (const s of v.samples) srcTicks.set(E.presentationUs(v, s), s.cts - v.mediaTime);
  const segEndUs = v.segmentDuration != null ? Math.round((v.segmentDuration + v.emptyStart) * 1e6) : Infinity;
  const vOut = []; let avcC = null; let encErr = null; let decErr = null; let framesIn = 0, framesOut = 0;
  const gop = Math.max(1, fpsR * 2);
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta && meta.decoderConfig && meta.decoderConfig.description) avcC = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(0));
      const d = new Uint8Array(chunk.byteLength); chunk.copyTo(d);
      vOut.push({ data: d, pts: chunk.timestamp, key: chunk.type === 'key' });
    },
    error: (e) => { encErr = e; },
  });
  encoder.configure(encCfg);
  const decoder = new VideoDecoder({
    output: (frame) => {
      try {
        if (frame.timestamp < 0 || frame.timestamp >= segEndUs) { frame.close(); return; }
        grader.draw(frame);
        const vf = new VideoFrame(grader.canvas, { timestamp: frame.timestamp, duration: frame.duration ?? undefined });
        encoder.encode(vf, { keyFrame: framesOut % gop === 0 });
        vf.close(); framesOut++;
      } catch (e) { decErr = e; } finally { frame.close(); }
      onProgress(0.03 + 0.85 * framesOut / v.samples.length, 'Покращення кадрів');
    },
    error: (e) => { decErr = e; },
  });
  decoder.configure(decCfg);
  for (const [a, b] of batches(v.samples.length, 30)) {
    const datas = await readSamples(file, v.samples, a, b);
    for (let i = a; i < b; i++) {
      await waitQueue(() => decoder.decodeQueueSize > 6 || encoder.encodeQueueSize > 6);
      if (decErr || encErr) throw decErr || encErr;
      decoder.decode(new EncodedVideoChunk({ type: v.samples[i].key ? 'key' : 'delta', timestamp: E.presentationUs(v, v.samples[i]), duration: Math.round(v.samples[i].duration / v.timescale * 1e6), data: datas[i - a] }));
      framesIn++;
    }
  }
  await decoder.flush(); await encoder.flush();
  if (decErr || encErr) throw decErr || encErr;
  decoder.close(); encoder.close();
  if (!avcC) throw new Error('Кодер не повернув параметри H.264');

  // map back to exact source ticks; derive dts in decode order
  const ptsTicks = vOut.map((c) => { const t = srcTicks.get(c.pts); return t != null ? t : Math.round(c.pts / 1e6 * v.timescale); });
  const sorted = [...ptsTicks].sort((x, y) => x - y);
  let shift = 0; ptsTicks.forEach((p, i) => { shift = Math.max(shift, sorted[i] - p); });
  const vSamples = vOut.map((c, i) => ({ data: c.data, key: c.key, cts: ptsTicks[i] + shift, dts: sorted[i] }));
  // durations from presentation order
  const durOf = new Map(); sorted.forEach((p, i) => durOf.set(p, i + 1 < sorted.length ? sorted[i + 1] - p : (v.samples[v.samples.length - 1].duration || Math.round(v.timescale / fps))));
  for (let i = 0; i < vSamples.length; i++) vSamples[i].duration = i + 1 < vSamples.length ? vSamples[i + 1].dts - vSamples[i].dts : durOf.get(sorted[i]);
  const tracks = [{ kind: 'video', timescale: v.timescale, samples: vSamples, mediaTime: shift, startOffset: v.emptyStart, width: out.width, height: out.height, rotation: v.rotation, description: avcC }];
  report.checks.frames = { decodedIn: framesIn, encoded: framesOut, muxed: vSamples.length };

  report.applied.push(`Експозиція: ${params.exposure >= 1 ? '+' : ''}${Math.log2(params.exposure).toFixed(2)} EV (медіана ${stats.p50.toFixed(2)} → ціль ${E.STYLES[styleId].medianTarget}), м'яке стискання світлих ділянок від ${params.shoulder.toFixed(2)}, точка чорного ${params.black.toFixed(3)}`);
  report.applied.push(`Баланс білого: коефіцієнти R ${params.wb[0].toFixed(3)} · G ${params.wb[1].toFixed(3)} · B ${params.wb[2].toFixed(3)} (за нейтральними ділянками, ${(stats.neutralShare * 100).toFixed(0)}% кадру; корекція 80%, обмеження 0.7–1.5)`);
  report.applied.push(`Контраст: м'яка S-крива ${params.contrast.toFixed(2)}; колір: vibrance ${params.vibrance.toFixed(2)} із захистом тонів шкіри`);
  report.applied.push(params.denoise > 0 ? `Зменшення шуму: просторовий фільтр, що зберігає краї, сила ${params.denoise.toFixed(2)} (оцінка шуму ${stats.noise})` : `Зменшення шуму: не потрібне (оцінка шуму ${stats.noise})`);
  if (params.vignette) report.applied.push(`Студійний стиль: легке затемнення країв ${params.vignette}`);
  report.applied.push(`Вихід: H.264 ${out.width}×${out.height}, ${fpsR} к/с, ${(encCfg.bitrate / 1e6).toFixed(1)} Мбіт/с; поворот ${v.rotation}° збережено; таймкоди кадрів — точно з оригіналу`);

  // ---- 3. audio
  const a = box.audio;
  if (!a) report.notApplied.push('Звук: у файлі немає аудіодоріжки');
  else {
    onProgress(0.9, 'Звук');
    const res = await processAudio(file, a, report).catch((e) => { report.warnings.push('Обробка звуку не вдалася (' + (e.message || e) + '), використано оригінальну доріжку без змін'); return null; });
    tracks.push(res || passthroughAudio(a, await readAll(file, a)));
    if (!res) report.audioMode = 'original';
  }

  onProgress(0.96, 'Збирання MP4');
  const mp4 = E.muxMp4(tracks);
  report.output.bytes = mp4.length;
  report.seconds = +((performance.now() - t0) / 1000).toFixed(2);
  // ---- 4. self-check of the produced file
  report.checks.verify = await verifyOutput(mp4, report).catch((e) => ({ ok: false, error: String(e.message || e) }));
  report.notApplied.push('Відокремлення людини від фону, розмиття/заміна фону: не ввімкнено в цій версії — модель сегментації ще не пройшла перевірку якості (маска, мерехтіння) на справжньому відео.');
  report.notApplied.push('Локальне світло на обличчі: не ввімкнено — потрібен детектор обличчя/сегментація; глобальний фільтр не видаємо за переосвітлення.');
  report.notApplied.push('Кадрування: не застосовано — без визначення положення людини це був би лише цифровий зум.');
  report.notApplied.push('Шумозаглушення голосу: не ввімкнено (лише зрізання гулу нижче 70 Гц).');
  onProgress(1, 'Готово');
  return { bytes: mp4, report };
}

async function readAll(file, t) { const out = []; for (const [a, b] of batches(t.samples.length, 200)) out.push(...await readSamples(file, t.samples, a, b)); return out; }

function passthroughAudio(a, datas) {
  return { kind: 'audio', timescale: a.timescale, samples: a.samples.map((s, i) => ({ data: datas[i], dts: s.dts, cts: s.cts, duration: s.duration, key: true })), mediaTime: a.mediaTime, startOffset: a.emptyStart, sampleRate: a.sampleRate, channels: a.channels, description: a.description, bitrate: 160000 };
}

async function processAudio(file, a, report) {
  const datas = await readAll(file, a);
  const canProcess = a.codec && a.codec.startsWith('mp4a') && a.description && typeof AudioDecoder === 'function' && typeof AudioEncoder === 'function';
  const encCfg = { codec: 'mp4a.40.2', sampleRate: a.sampleRate, numberOfChannels: Math.min(2, a.channels), bitrate: 160000 };
  const encOk = canProcess && (await AudioEncoder.isConfigSupported(encCfg).catch(() => ({ supported: false }))).supported;
  if (!encOk) {
    report.audioMode = 'original';
    report.notApplied.push('Нормалізація голосу: цей браузер не має кодера AAC (потрібен Safari/iOS 26+ або сучасний Chrome з AAC). Звук залишено оригінальним, байт у байт.');
    return passthroughAudio(a, datas);
  }
  // decode
  const pcm = await decodeAac(a.codec, a.sampleRate, a.channels, a.description, datas.map((d, i) => ({ data: d, ts: Math.round(a.samples[i].dts / a.timescale * 1e6) })));
  const sr = a.sampleRate;
  const start = Math.round(a.mediaTime * sr / a.timescale);
  const len = Math.min(pcm[0].length - start, a.segmentDuration != null ? Math.round(a.segmentDuration * sr) : Infinity);
  const chans = pcm.slice(0, 2).map((c) => c.slice(start, start + len));
  const voice = E.normaliseVoice(chans, sr);
  // measure this device's encoder delay (priming) precisely, then compensate with an edit list
  const delay = await measureEncoderDelay(encCfg);
  const enc = await encodeAac(encCfg, voice.channels);
  // self-check: decode what we encoded and align with processed signal
  const back = await decodeAac('mp4a.40.2', sr, encCfg.numberOfChannels, enc.asc, enc.chunks.map((c) => ({ data: c.data, ts: c.ts })));
  const off = bestOffset(voice.channels[0], back[0].subarray(delay), Math.round(0.05 * sr));
  report.audioMode = 'normalised';
  report.audio = { loudInLUFS: +voice.loudIn.toFixed(1), loudOutLUFS: +voice.loudOut.toFixed(1), gainDb: +voice.gainDb.toFixed(1), peakDb: +voice.peakDb.toFixed(1), limitedShare: +voice.limitedShare.toFixed(4), encoderDelaySamples: delay, residualOffsetSamples: off, samplesIn: len, samplesOut: voice.channels[0].length };
  report.applied.push(`Голос: гучність ${voice.loudIn.toFixed(1)} → ${voice.loudOut.toFixed(1)} LUFS (підсилення ${voice.gainDb.toFixed(1)} дБ, пік ≤ ${voice.peakDb.toFixed(1)} дБFS), зріз гулу < 70 Гц; тривалість звуку ${len} семплів — без змін`);
  let dts = 0;
  const samples = enc.chunks.map((c) => { const s = { data: c.data, dts, cts: dts, duration: c.n, key: true }; dts += c.n; return s; });
  return { kind: 'audio', timescale: sr, samples, mediaTime: delay, startOffset: a.emptyStart, sampleRate: sr, channels: encCfg.numberOfChannels, description: enc.asc, bitrate: 160000, presentSamples: len };
}

async function decodeAac(codec, sampleRate, channels, description, packets) {
  const parts = []; let err = null;
  const dec = new AudioDecoder({ output: (ad) => { const ch = []; for (let c = 0; c < ad.numberOfChannels; c++) { const x = new Float32Array(ad.numberOfFrames); ad.copyTo(x, { planeIndex: c, format: 'f32-planar' }); ch.push(x); } parts.push(ch); ad.close(); }, error: (e) => { err = e; } });
  dec.configure({ codec, sampleRate, numberOfChannels: channels, description });
  for (const p of packets) { dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: p.ts, data: p.data })); if (dec.decodeQueueSize > 50) await sleep(0); }
  await dec.flush(); dec.close();
  if (err) throw err;
  const n = parts.reduce((s, p) => s + p[0].length, 0);
  const nc = parts.length ? parts[0].length : channels;
  const out = Array.from({ length: nc }, () => new Float32Array(n));
  let o = 0; for (const p of parts) { for (let c = 0; c < nc; c++) out[c].set(p[c] || p[0], o); o += p[0].length; }
  return out;
}

async function encodeAac(cfg, chans) {
  const chunks = []; let asc = null; let err = null;
  const enc = new AudioEncoder({ output: (c, meta) => { if (meta && meta.decoderConfig && meta.decoderConfig.description) asc = new Uint8Array(meta.decoderConfig.description instanceof ArrayBuffer ? meta.decoderConfig.description : meta.decoderConfig.description.buffer.slice(0)); const d = new Uint8Array(c.byteLength); c.copyTo(d); chunks.push({ data: d, ts: c.timestamp, n: Math.round((c.duration || 1024 / cfg.sampleRate * 1e6) * cfg.sampleRate / 1e6) }); }, error: (e) => { err = e; } });
  enc.configure(cfg);
  const nc = cfg.numberOfChannels, len = chans[0].length, step = 4096;
  for (let s = 0; s < len; s += step) {
    const n = Math.min(step, len - s);
    const buf = new Float32Array(n * nc);
    for (let c = 0; c < nc; c++) buf.set((chans[c] || chans[0]).subarray(s, s + n), c * n);
    const ad = new AudioData({ format: 'f32-planar', sampleRate: cfg.sampleRate, numberOfFrames: n, numberOfChannels: nc, timestamp: Math.round(s / cfg.sampleRate * 1e6), data: buf });
    enc.encode(ad); ad.close();
    if (enc.encodeQueueSize > 20) await sleep(0);
  }
  await enc.flush(); enc.close();
  if (err) throw err;
  if (!asc) throw new Error('AAC: немає AudioSpecificConfig');
  return { chunks, asc };
}

async function measureEncoderDelay(cfg) {
  const n = 16384, at = 4096;
  const x = new Float32Array(n); x[at] = 0.9; x[at + 1] = -0.9;
  const ch = Array.from({ length: cfg.numberOfChannels }, () => x);
  const enc = await encodeAac(cfg, ch);
  const back = await decodeAac('mp4a.40.2', cfg.sampleRate, cfg.numberOfChannels, enc.asc, enc.chunks.map((c) => ({ data: c.data, ts: c.ts })));
  let bi = 0, bv = 0; for (let i = 0; i < back[0].length; i++) { const v = Math.abs(back[0][i]); if (v > bv) { bv = v; bi = i; } }
  return Math.max(0, bi - at);
}

function bestOffset(ref, sig, maxLag) {
  const n = Math.min(ref.length, sig.length, 5 * 48000);
  let best = 0, bv = -Infinity;
  for (let lag = -maxLag; lag <= maxLag; lag += 1) {
    let s = 0; for (let i = Math.max(0, -lag); i < n - Math.max(0, lag); i += 4) s += ref[i] * sig[i + lag];
    if (s > bv) { bv = s; best = lag; }
  }
  return best;
}

async function verifyOutput(mp4, report) {
  const r = await E.parseContainer(async (o, l) => mp4.subarray(o, o + l), mp4.length);
  const v = r.video, a = r.audio;
  const res = { ok: true };
  res.videoFrames = v.samples.length;
  res.videoDuration_s = +(v.segmentDuration ?? v.mediaDuration).toFixed(3);
  res.durationDiff_ms = Math.round(Math.abs(res.videoDuration_s - report.input.duration_s) * 1000);
  if (res.videoFrames !== report.input.frames) { res.ok = false; res.note = 'кількість кадрів відрізняється'; }
  if (a) { res.audioDuration_s = +(a.segmentDuration ?? a.mediaDuration).toFixed(3); }
  if (report.audio) { res.audioResidualOffset_ms = +(report.audio.residualOffsetSamples / (a.sampleRate || 48000) * 1000).toFixed(2); if (Math.abs(res.audioResidualOffset_ms) > 10) res.ok = false; }
  // decode test of first/last key frame of the produced file
  const dec = []; let err = null;
  const d = new VideoDecoder({ output: (f) => { dec.push([f.timestamp, f.displayWidth, f.displayHeight]); f.close(); }, error: (e) => { err = e; } });
  d.configure({ codec: report.output.codec, codedWidth: v.width, codedHeight: v.height, description: v.description });
  for (const i of [0, v.samples.length - 1]) {
    const s = v.samples[i]; if (!s.key && i) continue;
    d.decode(new EncodedVideoChunk({ type: 'key', timestamp: E.presentationUs(v, s), data: mp4.subarray(s.offset, s.offset + s.size) }));
  }
  await d.flush(); d.close();
  res.decodedProbe = dec.length; if (err || !dec.length) { res.ok = false; res.note = 'результат не декодується'; }
  return res;
}

// ------------------------------------------------------------------ UI
function fmtBytes(n) { return n > 1e6 ? (n / 1e6).toFixed(1) + ' МБ' : (n / 1e3).toFixed(0) + ' КБ'; }

function clearAll() {
  if (state.srcUrl) URL.revokeObjectURL(state.srcUrl);
  if (state.outUrl) URL.revokeObjectURL(state.outUrl);
  Object.assign(state, { file: null, srcUrl: null, outUrl: null, outBlob: null });
  $('file').value = '';
  for (const id of ['before', 'after']) { const vEl = $(id); vEl.removeAttribute('src'); vEl.load(); }
  $('result').hidden = true; $('go').disabled = true; setText('fileinfo', ''); setText('status', '');
  $('report').replaceChildren();
}

function renderReport(rep) {
  const root = $('report'); root.replaceChildren();
  const sec = (title, items, cls) => { if (!items.length) return; root.append(el('h3', title)); const ul = el('ul', null, cls); for (const t of items) ul.append(el('li', t)); root.append(ul); };
  sec('Що зроблено', rep.applied, 'ok');
  sec('Попередження', rep.warnings, 'warn');
  sec('Не зроблено в цій версії (чесні обмеження)', rep.notApplied, 'lim');
  const v = rep.checks.verify || {};
  const lines = [
    `Кадрів: ${rep.input.frames} → ${v.videoFrames ?? '?'}; тривалість ${rep.input.duration_s} с → ${v.videoDuration_s ?? '?'} с (різниця ${v.durationDiff_ms ?? '?'} мс)`,
    rep.audio ? `Звук: залишковий зсув після кодування ${v.audioResidualOffset_ms} мс; семплів ${rep.audio.samplesIn} → ${rep.audio.samplesOut}` : (rep.audioMode === 'original' ? 'Звук: оригінальна доріжка без змін (синхронізація — як в оригіналі)' : 'Звук: немає'),
    `Декодування результату: ${v.decodedProbe ? 'так' : 'ні'}; загальний результат перевірки: ${v.ok ? 'пройдено' : 'НЕ пройдено' + (v.note ? ' — ' + v.note : '')}`,
    `Час обробки на цьому пристрої: ${rep.seconds} с; розмір ${fmtBytes(rep.input.bytes)} → ${fmtBytes(rep.output.bytes)}; витрати: 0 (усе на пристрої, без мережі)`,
  ];
  sec('Автоматична перевірка результату', lines, 'chk');
  const pre = el('pre', JSON.stringify(rep, null, 1)); const det = el('details'); det.append(el('summary', 'Технічний звіт (JSON)'), pre); root.append(det);
}

function init() {
  const yr = new Date();
  const stamp = `${yr.getFullYear()}${String(yr.getMonth() + 1).padStart(2, '0')}${String(yr.getDate()).padStart(2, '0')}`;
  capabilities().then((c) => {
    if (!c.webcodecs || !c.webgl2) { setText('status', 'Цей браузер не підтримує обробку відео на пристрої (потрібні WebCodecs і WebGL2: Safari 16.4+ або сучасний Chrome).'); $('file').disabled = true; }
    else if (!c.audioEnc) setText('caps', 'Звук буде залишено оригінальним: у цьому браузері немає кодера звуку (iOS 26+ має).');
  });
  $('file').addEventListener('change', () => {
    const f = $('file').files[0];
    if (state.srcUrl) URL.revokeObjectURL(state.srcUrl);
    if (state.outUrl) { URL.revokeObjectURL(state.outUrl); state.outUrl = null; state.outBlob = null; }
    $('result').hidden = true; $('report').replaceChildren();
    if (!f) return;
    if (f.size > E.LIMITS.maxBytes) { setText('fileinfo', 'Файл більший за 1 ГБ — обери коротший ролик.'); $('go').disabled = true; return; }
    state.file = f; state.srcUrl = URL.createObjectURL(f);
    setText('fileinfo', `${fmtBytes(f.size)} · обробка відбувається лише на цьому пристрої`);
    $('go').disabled = false;
  });
  $('go').addEventListener('click', async () => {
    if (!state.file || state.busy) return;
    state.busy = true; $('go').disabled = true; $('file').disabled = true; $('bar').value = 0; $('progress').hidden = false;
    const style = document.querySelector('input[name=style]:checked').value;
    try {
      const { bytes, report } = await enhance(state.file, style, (p, label) => { $('bar').value = p; setText('status', `${label}… ${Math.round(p * 100)}%`); });
      state.outBlob = new Blob([bytes], { type: 'video/mp4' });
      state.outUrl = URL.createObjectURL(state.outBlob);
      $('before').src = state.srcUrl; $('after').src = state.outUrl;
      $('result').hidden = false; renderReport(report);
      setText('status', report.checks.verify && report.checks.verify.ok ? `Готово за ${report.seconds} с` : 'Готово, але автоматична перевірка знайшла проблему — див. звіт');
      window.__yuviReport = report; // read by e2e test in the same page only
    } catch (e) {
      setText('status', 'Помилка: ' + (e && e.message ? e.message : String(e)));
    } finally { state.busy = false; $('go').disabled = !state.file; $('file').disabled = false; $('progress').hidden = true; }
  });
  $('sync').addEventListener('click', () => {
    const b = $('before'), a = $('after'); b.muted = true; b.currentTime = a.currentTime = 0;
    Promise.all([b.play(), a.play()]).catch(() => {});
  });
  $('save').addEventListener('click', () => {
    if (!state.outBlob) return;
    const a = document.createElement('a'); const url = URL.createObjectURL(state.outBlob);
    a.href = url; a.download = `yuvi-enhanced-${stamp}.mp4`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
  $('clear').addEventListener('click', clearAll);
  window.addEventListener('pagehide', () => { if (state.srcUrl) URL.revokeObjectURL(state.srcUrl); if (state.outUrl) URL.revokeObjectURL(state.outUrl); });
}

if (typeof document !== 'undefined') init();
