import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.js';

const sine = (f, sec, sr, amp) => { const x = new Float32Array(Math.round(sec * sr)); for (let i = 0; i < x.length; i++) x[i] = amp * Math.sin(2 * Math.PI * f * i / sr); return x; };

test('BS.1770: 0 dBFS 997 Hz sine, both channels ≈ -0.0 LUFS (±0.2)', () => {
  // reference: a full-scale 997 Hz sine on one channel reads -3.01 LUFS; on two channels +0
  const L = E.integratedLoudness([sine(997, 3, 48000, 1), sine(997, 3, 48000, 1)], 48000);
  assert.ok(Math.abs(L - 0) < 0.2, String(L));
  const L1 = E.integratedLoudness([sine(997, 3, 48000, 1), new Float32Array(144000)], 48000);
  assert.ok(Math.abs(L1 + 3.01) < 0.2, String(L1));
});

test('voice normalisation: quiet voice-like signal → -16 LUFS, length preserved, peaks under ceiling', () => {
  const sr = 48000, x = sine(220, 6, sr, 0.03); for (let i = 24000; i < x.length; i += 48000) x[i] = 0.4; // one plosive-like spike per second
  const r = E.normaliseVoice([x, x.slice()], sr);
  assert.equal(r.channels[0].length, x.length);
  assert.ok(Math.abs(r.loudOut + 16) < 1.0, `out ${r.loudOut}`);
  assert.ok(r.peakDb <= -1.5 + 1e-6, `peak ${r.peakDb}`);
  assert.ok(r.gainDb > 0 && r.gainDb <= 15);
});

test('voice normalisation: silence gets no gain, loud input is limited to -12 dB', () => {
  const sr = 48000;
  assert.equal(E.normaliseVoice([new Float32Array(sr * 2)], sr).gainDb, 0);
  const loud = E.normaliseVoice([sine(300, 3, sr, 0.99), sine(300, 3, sr, 0.99)], sr);
  assert.ok(loud.gainDb >= -12 && loud.gainDb < 0);
});

test('mux → parse roundtrip keeps timing, keyframes, rotation and edit lists', async () => {
  const v = { kind: 'video', timescale: 600, width: 1280, height: 720, rotation: 90, mediaTime: 20, startOffset: 0, description: new Uint8Array([1, 100, 0, 31, 255, 225, 0, 0, 1, 0, 0]), samples: [] };
  for (let i = 0; i < 90; i++) v.samples.push({ data: new Uint8Array([i, 1, 2, 3]), dts: i * 20, cts: i * 20 + (i % 3 === 1 ? 40 : 20), duration: 20, key: i % 30 === 0 });
  const a = { kind: 'audio', timescale: 48000, sampleRate: 48000, channels: 2, mediaTime: 2112, startOffset: 0, description: new Uint8Array([0x11, 0x90]), samples: [] };
  for (let i = 0; i < 150; i++) a.samples.push({ data: new Uint8Array(10).fill(i & 255), dts: i * 1024, cts: i * 1024, duration: 1024, key: true });
  const mp4 = E.muxMp4([v, a]);
  const p = await E.parseContainer(async (o, l) => mp4.subarray(o, o + l), mp4.length);
  assert.equal(p.video.samples.length, 90); assert.equal(p.audio.samples.length, 150);
  assert.equal(p.video.rotation, 90); assert.equal(p.video.mediaTime, 20); assert.equal(p.audio.mediaTime, 2112);
  assert.deepEqual(p.video.samples.map((s) => s.cts), v.samples.map((s) => s.cts));
  assert.deepEqual(p.video.samples.map((s) => s.key), v.samples.map((s) => s.key));
  assert.equal(p.audio.sampleRate, 48000); assert.equal(p.audio.codec, 'mp4a.40.2');
  assert.deepEqual([...p.audio.description], [0x11, 0x90]);
  for (const t of ['video', 'audio']) for (const [i, s] of p[t].samples.entries()) {
    const src = (t === 'video' ? v : a).samples[i].data;
    assert.deepEqual([...mp4.subarray(s.offset, s.offset + s.size)], [...src]);
  }
  assert.equal(E.presentationUs(p.video, p.video.samples[0]), 0);
});

test('codec strings and geometry', () => {
  const hv = new Uint8Array(23); hv[0] = 1; hv[1] = 0x02; hv[2] = 0x20; hv[6] = 0xb0; hv[12] = 123;
  assert.equal(E.hevcCodecString('hvc1', hv), 'hvc1.2.4.L123.B0');
  assert.deepEqual(E.outputSize(3840, 2160), { width: 1920, height: 1080 });
  assert.deepEqual(E.outputSize(1080, 1920), { width: 1080, height: 1920 });
  assert.deepEqual(E.outputSize(1280, 720), { width: 1280, height: 720 });
  assert.equal(E.rotationFromMatrix([0, 65536, -65536, 0]), 90);
  assert.equal(E.rotationFromMatrix([65536, 0, 0, 65536]), 0);
  assert.ok(E.avcLevelCandidates(1920, 1080, 30)[0].startsWith('avc1.6400'));
});

test('grade parameters: neutral scene stays neutral, warm cast is pulled back, limits hold', () => {
  const mk = (r, g, b) => { const d = new Uint8ClampedArray(64 * 64 * 4); for (let i = 0; i < d.length; i += 4) { const k = 0.6 + 0.4 * ((i / 4) % 64) / 64; d[i] = r * k; d[i + 1] = g * k; d[i + 2] = b * k; d[i + 3] = 255; } return [{ data: d, width: 64, height: 64 }]; };
  const pn = E.deriveParams(E.analyseFrames(mk(120, 120, 120)), 'natural');
  pn.wb.forEach((x) => assert.ok(Math.abs(x - 1) < 0.02, String(pn.wb)));
  const pw = E.deriveParams(E.analyseFrames(mk(140, 120, 80)), 'natural');
  assert.ok(pw.wb[2] > 1.1 && pw.wb[0] < 1, String(pw.wb));
  for (const p of [pn, pw]) { assert.ok(p.exposure >= 0.7 && p.exposure <= 2.83); assert.ok(p.black <= 0.03); assert.ok(p.denoise >= 0 && p.denoise <= 0.9); }
  const out = E.gradePixel(pw, 140 / 255, 120 / 255, 80 / 255);
  assert.ok(Math.abs(out[0] - out[2]) < Math.abs(140 - 80) / 255, 'cast reduced');
  const ps = E.deriveParams(E.analyseFrames(mk(120, 120, 120)), 'studio');
  assert.ok(ps.contrast > pn.contrast && ps.vignette > 0);
});
