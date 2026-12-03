// Audio Tools — trim, fade in/out, volume, normalize; export WAV. Runs in the browser (Web Audio), nothing is uploaded.
import { h, L, fmtBytes, download } from "../core.js";
import { pickFile } from "./common.js";

export function encodeWav(buf) {                                   // 16-bit PCM WAV
  const ch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length, bytes = 44 + n * ch * 2;
  const dv = new DataView(new ArrayBuffer(bytes)); let o = 0;
  const s = str => { for (const c of str) dv.setUint8(o++, c.charCodeAt(0)); };
  s("RIFF"); dv.setUint32(o, bytes - 8, true); o += 4; s("WAVEfmt "); dv.setUint32(o, 16, true); o += 4; dv.setUint16(o, 1, true); o += 2;
  dv.setUint16(o, ch, true); o += 2; dv.setUint32(o, sr, true); o += 4; dv.setUint32(o, sr * ch * 2, true); o += 4; dv.setUint16(o, ch * 2, true); o += 2;
  dv.setUint16(o, 16, true); o += 2; s("data"); dv.setUint32(o, n * ch * 2, true); o += 4;
  const data = []; for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2; }
  return new Blob([dv.buffer], { type: "audio/wav" });
}

export function process(src, { start, end, fadeIn, fadeOut, gainDb, normalize }) {
  const sr = src.sampleRate, a = Math.floor(start * sr), b = Math.min(src.length, Math.floor(end * sr)), n = Math.max(1, b - a);
  const out = new AudioBuffer({ length: n, numberOfChannels: src.numberOfChannels, sampleRate: sr });
  let peak = 0;
  for (let c = 0; c < src.numberOfChannels; c++) { const d = src.getChannelData(c).subarray(a, b); out.copyToChannel(d, c); for (const v of d) peak = Math.max(peak, Math.abs(v)); }
  let g = Math.pow(10, gainDb / 20); if (normalize && peak > 0) g = 0.98 / peak;
  const fi = Math.floor(fadeIn * sr), fo = Math.floor(fadeOut * sr);
  for (let c = 0; c < out.numberOfChannels; c++) {
    const d = out.getChannelData(c);
    for (let i = 0; i < n; i++) { let k = g; if (i < fi) k *= i / fi; if (i > n - fo) k *= (n - i) / fo; d[i] *= k; }
  }
  return out;
}

export async function mount(root) {
  const st = { buf: null, name: "audio", start: 0, end: 0, fadeIn: 0.3, fadeOut: 0.6, gainDb: 0, normalize: false };
  const wave = h("canvas", { class: "stage", width: 900, height: 160, style: "width:100%;height:120px;background:var(--field)" });
  const meta = h("div", { class: "meta" }), err = h("p", { class: "err", role: "alert" });
  const player = h("audio", { controls: true, style: "width:100%;margin-top:10px" });
  let ctx = null, lastUrl = null;
  const draw = () => {
    const x = wave.getContext("2d"), W = wave.width, H = wave.height, d = st.buf.getChannelData(0), step = Math.max(1, Math.floor(d.length / W));
    x.clearRect(0, 0, W, H); const dur = st.buf.duration;
    x.fillStyle = "rgba(96,165,250,.18)"; x.fillRect(st.start / dur * W, 0, (st.end - st.start) / dur * W, H);
    x.fillStyle = "#60a5fa";   // DS --yv-action
    for (let i = 0; i < W; i++) { let m = 0; for (let j = 0; j < step; j += 4) m = Math.max(m, Math.abs(d[i * step + j] || 0)); x.fillRect(i, H / 2 - m * H / 2, 1, Math.max(1, m * H)); }
  };
  const sl = (label, key, min, max, stp, fmt) => {
    const v = h("span", { class: "note" }); const inp = h("input", { type: "range", min, max, step: stp, value: st[key] });
    const upd = () => { v.textContent = " " + fmt(st[key]); };
    inp.oninput = () => { st[key] = +inp.value; if (key === "start" && st.start >= st.end) st.start = Math.max(0, st.end - 0.1); if (key === "end" && st.end <= st.start) st.end = st.start + 0.1; upd(); draw(); };
    upd(); return { el: h("div", {}, h("label", {}, label, v), inp), inp };
  };
  const make = () => process(st.buf, st);
  const preview = h("button", { class: "btn" }, L("Preview", "Прослухати"));
  const dl = h("button", { class: "btn primary" }, L("Download WAV", "Завантажити WAV"));
  preview.onclick = () => { const b = encodeWav(make()); if (lastUrl) URL.revokeObjectURL(lastUrl); lastUrl = URL.createObjectURL(b); player.src = lastUrl; player.play().catch(() => {}); meta.textContent = `${(st.end - st.start).toFixed(2)} s · WAV ${fmtBytes(b.size)}`; };
  dl.onclick = () => { const b = encodeWav(make()); download(b, `${st.name}-yuvi.wav`); meta.textContent = `${(st.end - st.start).toFixed(2)} s · WAV ${fmtBytes(b.size)}`; };
  const controls = h("div", { hidden: true });
  const pick = pickFile("audio/*,video/mp4", L("Choose audio (MP3, M4A, WAV; MP4 sound track)", "Оберіть аудіо (MP3, M4A, WAV; звук з MP4)"), async f => {
    err.textContent = "";
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      st.buf = await ctx.decodeAudioData(await f.arrayBuffer());
      st.name = f.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40) || "audio";
      st.start = 0; st.end = st.buf.duration;
      const dur = st.buf.duration, sec = v => v.toFixed(2) + " s";
      controls.replaceChildren(
        sl(L("Start", "Початок"), "start", 0, dur, 0.01, sec).el, sl(L("End", "Кінець"), "end", 0, dur, 0.01, sec).el,
        sl(L("Fade in", "Плавний вхід"), "fadeIn", 0, 5, 0.1, sec).el, sl(L("Fade out", "Плавний вихід"), "fadeOut", 0, 5, 0.1, sec).el,
        sl(L("Volume", "Гучність"), "gainDb", -20, 12, 0.5, v => (v > 0 ? "+" : "") + v + " dB").el,
        h("label", {}, h("input", { type: "checkbox", onchange: e => { st.normalize = e.target.checked; } }), " ", L("Normalize to peak (overrides volume)", "Нормалізувати до піку (замість гучності)")),
        h("div", { class: "c-row", style: "margin-top:12px" }, preview, dl), player);
      controls.hidden = false; meta.textContent = `${dur.toFixed(2)} s · ${st.buf.sampleRate} Hz · ${st.buf.numberOfChannels} ch`; draw();
    } catch { err.textContent = L("This file could not be decoded by your browser.", "Браузер не зміг декодувати цей файл."); }
  });
  root.append(h("div", { class: "tool" }, h("div", { class: "cols" }, h("div", {}, pick, h("div", { class: "out" }, wave, meta, err)), controls),
    h("p", { class: "note" }, L("Processed on your device. Nothing is uploaded. Free, no limits.", "Обробка на вашому пристрої. Нічого не завантажується. Безкоштовно, без лімітів."))));
}
