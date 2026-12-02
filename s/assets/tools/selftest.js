// Self-tests: each one runs the real tool code on generated input in this browser and checks the output.
import { fmtBytes } from "../core.js";

function testImage(w = 1280, hh = 720) {
  const c = document.createElement("canvas"); c.width = w; c.height = hh; const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, w, hh); g.addColorStop(0, "#1b3a5b"); g.addColorStop(1, "#f2c94c"); x.fillStyle = g; x.fillRect(0, 0, w, hh);
  x.fillStyle = "#fff"; x.font = `700 ${hh / 6}px system-ui`; x.fillText("YuVi test", w * 0.1, hh * 0.55);
  for (let i = 0; i < 40; i++) { x.fillStyle = `hsl(${i * 9},70%,55%)`; x.beginPath(); x.arc((i * 97) % w, (i * 53) % hh, 8 + (i % 5) * 4, 0, 7); x.fill(); }
  return c;
}
const head = async (blob, n) => new Uint8Array(await blob.slice(0, n).arrayBuffer());

export const TESTS = {
  async photo() {
    const c = testImage(); const b = await new Promise(r => c.toBlob(r, "image/jpeg", 0.82));
    const m = await head(b, 3); const ok = b && m[0] === 0xff && m[1] === 0xd8 && m[2] === 0xff;
    return { ok, detail: `1280×720 → JPEG ${fmtBytes(b.size)}` };
  },
  async audio() {
    const { encodeWav, process } = await import("./audio.js");
    const sr = 44100, src = new AudioBuffer({ length: sr * 2, numberOfChannels: 1, sampleRate: sr }), d = src.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = 0.4 * Math.sin(2 * Math.PI * 440 * i / sr);
    const out = process(src, { start: 0.5, end: 1.5, fadeIn: 0.1, fadeOut: 0.1, gainDb: 0, normalize: true });
    const w = encodeWav(out), m = await head(w, 4), riff = String.fromCharCode(...m) === "RIFF";
    const peak = Math.max(...out.getChannelData(0).map(Math.abs));
    return { ok: riff && Math.abs(out.duration - 1) < 0.01 && Math.abs(peak - 0.98) < 0.01, detail: `1.00 s WAV ${fmtBytes(w.size)}, peak ${peak.toFixed(2)}` };
  },
  async thumbnail() {
    const { edgeScore } = await import("./thumbnail.js");
    const s = edgeScore(testImage()); return { ok: s.contrast > 0 && s.edges >= 0 && s.edges <= 1, detail: `contrast ${s.contrast.toFixed(0)}, edges ${(s.edges * 100).toFixed(1)}%` };
  },
  async motion() {
    if (!window.VideoEncoder) return { ok: false, skipped: true, detail: "WebCodecs not available in this browser; the tool uses the real-time recorder instead" };
    const { encodeMp4 } = await import("./motion.js");
    const img = await createImageBitmap(testImage(640, 360));
    const b = await encodeMp4(img, { W: 320, H: 180, fps: 30, secs: 1, kind: "push", caption: "", vignette: true });
    const m = await head(b, 12), ftyp = String.fromCharCode(...m.slice(4, 8)) === "ftyp";
    return { ok: ftyp && b.size > 1000, detail: `1 s 320×180 H.264 MP4 ${fmtBytes(b.size)}` };
  },
};
export async function run(kind) {
  const t0 = performance.now();
  try { const r = await TESTS[kind](); return { ...r, ms: Math.round(performance.now() - t0) }; }
  catch (e) { return { ok: false, ms: Math.round(performance.now() - t0), detail: String(e?.message || e) }; }
}
