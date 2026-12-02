// Photo → 5–8 s clip with camera motion. Encoded on the device (WebCodecs H.264 → MP4; fallback MediaRecorder).
// Honest scope: the camera moves over one still photo; people and objects in the photo do NOT move.
import { h, L, fmtBytes, download } from "../core.js";
import { pickFile, loadImage, seg } from "./common.js";

const ease = x => x * x * (3 - 2 * x);

export function cameraAt(kind, p) {                 // returns {s: scale, x, y} offsets in [-1, 1] of free travel, r: rotation (rad)
  const e = ease(p);
  switch (kind) {
    case "push": return { s: 1 + 0.22 * e, x: 0, y: 0, r: 0 };
    case "pull": return { s: 1.22 - 0.22 * e, x: 0, y: 0, r: 0 };
    case "left": return { s: 1.18, x: 1 - 2 * e, y: 0, r: 0 };
    case "right": return { s: 1.18, x: -1 + 2 * e, y: 0, r: 0 };
    case "up": return { s: 1.18, x: 0, y: 1 - 2 * e, r: 0 };
    case "drift": return { s: 1.12 + 0.1 * e, x: -0.6 + 1.2 * e, y: 0.3 - 0.6 * e, r: (-1 + 2 * e) * 0.012 };
  }
  return { s: 1, x: 0, y: 0, r: 0 };
}

export function drawFrame(x, img, W, H, cam, caption, p, vignette) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const cover = Math.max(W / iw, H / ih) * cam.s, dw = iw * cover, dh = ih * cover;
  const fx = (dw - W) / 2, fy = (dh - H) / 2;
  x.save(); x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
  x.translate(W / 2, H / 2); x.rotate(cam.r); x.translate(-W / 2, -H / 2);
  x.drawImage(img, -fx + cam.x * fx, -fy + cam.y * fy, dw, dh); x.restore();
  if (vignette) { const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.55)"); x.fillStyle = g; x.fillRect(0, 0, W, H); }
  if (caption) {
    const a = Math.min(1, Math.max(0, (p - 0.15) / 0.2)); if (a > 0) {
      const fs = Math.round(Math.min(W, H) * 0.075); x.font = `700 ${fs}px system-ui, -apple-system, sans-serif`; x.textAlign = "center"; x.textBaseline = "bottom";
      x.globalAlpha = a; x.lineWidth = fs / 6; x.strokeStyle = "rgba(0,0,0,.6)"; x.fillStyle = "#fff";
      const y = H - Math.round(H * 0.08); x.strokeText(caption, W / 2, y, W * 0.9); x.fillText(caption, W / 2, y, W * 0.9); x.globalAlpha = 1;
    }
  }
}

export async function encodeMp4(img, o, onProgress) {
  const Mp4Muxer = await import("../vendor/mp4-muxer-5.1.3.mjs");      // self-hosted (MIT), loaded only when a clip is made
  const { W, H, fps, secs } = o, n = Math.round(fps * secs);
  const cfg = { codec: "avc1.42001f", width: W, height: H, bitrate: 5_000_000, framerate: fps };
  if (!(await VideoEncoder.isConfigSupported(cfg)).supported) throw new Error("h264");
  const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: "avc", width: W, height: H }, fastStart: "in-memory" });
  let fail = null;
  const enc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { fail = e; } });
  enc.configure(cfg);
  const cv = new OffscreenCanvas(W, H), x = cv.getContext("2d");
  for (let i = 0; i < n; i++) {
    const p = n > 1 ? i / (n - 1) : 0;
    drawFrame(x, img, W, H, cameraAt(o.kind, p), o.caption, p, o.vignette);
    const fr = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
    enc.encode(fr, { keyFrame: i % (fps * 2) === 0 }); fr.close();
    if (enc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 0));
    if (fail) throw fail;
    if (i % 6 === 0) onProgress?.(i / n);
  }
  await enc.flush(); muxer.finalize();
  return new Blob([muxer.target.buffer], { type: "video/mp4" });
}

async function encodeRecorder(img, o, onProgress) {          // fallback: real-time capture (takes as long as the clip)
  const { W, H, fps, secs } = o, cv = h("canvas", { width: W, height: H }), x = cv.getContext("2d");
  const type = ["video/mp4", "video/webm;codecs=vp9", "video/webm"].find(t => window.MediaRecorder?.isTypeSupported?.(t));
  if (!type) throw new Error("recorder");
  const rec = new MediaRecorder(cv.captureStream(fps), { mimeType: type, videoBitsPerSecond: 5_000_000 }); const parts = [];
  rec.ondataavailable = e => e.data.size && parts.push(e.data);
  const done = new Promise(r => { rec.onstop = r; });
  rec.start(); const t0 = performance.now();
  await new Promise(res => { const tick = () => { const p = Math.min(1, (performance.now() - t0) / (secs * 1000)); drawFrame(x, img, W, H, cameraAt(o.kind, p), o.caption, p, o.vignette); onProgress?.(p); if (p < 1) requestAnimationFrame(tick); else res(); }; tick(); });
  rec.stop(); await done; return new Blob(parts, { type: type.split(";")[0] });
}

export async function mount(root) {
  const SIZES = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [720, 720] }, KINDS = ["push", "pull", "left", "right", "up", "drift"];
  const q = new URLSearchParams(location.search);                    // "create similar" links from the gallery preset the controls
  const st = { img: null, name: "clip", kind: KINDS.includes(q.get("kind")) ? q.get("kind") : "push", secs: [5, 6, 8].includes(+q.get("secs")) ? +q.get("secs") : 6,
    ar: SIZES[q.get("ar")] ? q.get("ar") : "16:9", caption: "", vignette: true };
  const prev = h("canvas", { class: "stage", width: 640, height: 360, style: "width:100%;height:auto" });
  const status = h("div", { class: "meta", role: "status" }), err = h("p", { class: "err", role: "alert" });
  const video = h("video", { controls: true, playsinline: true, muted: true, loop: true, style: "width:100%;border-radius:14px;margin-top:10px", hidden: true });
  const make = h("button", { class: "btn primary" }, L("Create clip", "Створити кліп"));
  const dl = h("button", { class: "btn", hidden: true }, L("Download", "Завантажити"));
  let blob = null, anim = 0;
  const preview = () => {
    cancelAnimationFrame(anim); if (!st.img) return;
    const [W, H] = SIZES[st.ar]; const sc = 640 / Math.max(W, H); prev.width = Math.round(W * sc); prev.height = Math.round(H * sc);
    const x = prev.getContext("2d"), t0 = performance.now();
    const tick = () => { const p = ((performance.now() - t0) / (st.secs * 1000)) % 1; drawFrame(x, st.img, prev.width, prev.height, cameraAt(st.kind, p), st.caption, p, st.vignette); anim = requestAnimationFrame(tick); };
    tick();
  };
  make.onclick = async () => {
    if (!st.img) return; make.disabled = true; err.textContent = ""; dl.hidden = true; video.hidden = true;
    const [W, H] = SIZES[st.ar]; const o = { W, H, fps: 30, secs: st.secs, kind: st.kind, caption: st.caption.trim(), vignette: st.vignette };
    const t0 = performance.now(); let how = "WebCodecs H.264";
    try {
      try { if (!window.VideoEncoder) throw new Error("no webcodecs"); blob = await encodeMp4(st.img, o, p => { status.textContent = L("Encoding… ", "Кодування… ") + Math.round(p * 100) + "%"; }); }
      catch { how = "MediaRecorder"; status.textContent = L("Recording in real time…", "Запис у реальному часі…"); blob = await encodeRecorder(st.img, o, p => { status.textContent = L("Recording… ", "Запис… ") + Math.round(p * 100) + "%"; }); }
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      status.textContent = `${W}×${H} · ${st.secs} s · 30 fps · ${fmtBytes(blob.size)} · ${blob.type} · ${L("made on this device in", "створено на цьому пристрої за")} ${sec} s (${how})`;
      video.src = URL.createObjectURL(blob); video.hidden = false; video.play().catch(() => {}); dl.hidden = false;
    } catch (e) { err.textContent = L("This browser cannot encode video. Try Safari 16.4+ or Chrome.", "Цей браузер не вміє кодувати відео. Спробуйте Safari 16.4+ або Chrome."); }
    make.disabled = false;
  };
  dl.onclick = () => download(blob, `${st.name}-yuvi.${blob.type.includes("mp4") ? "mp4" : "webm"}`);
  const controls = h("div", { hidden: true },
    h("label", {}, L("Camera move", "Рух камери")),
    seg([["push", L("Push in", "Наїзд")], ["pull", L("Pull out", "Від'їзд")], ["left", L("Pan ←", "Панорама ←")], ["right", L("Pan →", "Панорама →")], ["up", L("Tilt ↑", "Вгору ↑")], ["drift", L("Drift", "Дрейф")]], st.kind, v => { st.kind = v; preview(); }),
    h("label", {}, L("Format", "Формат")), seg([["16:9", "16:9 YouTube"], ["9:16", "9:16 Shorts/Reels"], ["1:1", "1:1"]], st.ar, v => { st.ar = v; preview(); }),
    h("label", {}, L("Length", "Тривалість")), seg([["5", "5 s"], ["6", "6 s"], ["8", "8 s"]], String(st.secs), v => { st.secs = +v; preview(); }),
    h("label", {}, L("Caption (optional)", "Підпис (необов'язково)")), h("input", { type: "text", maxlength: 60, oninput: e => { st.caption = e.target.value; } }),
    h("label", {}, h("input", { type: "checkbox", checked: true, onchange: e => { st.vignette = e.target.checked; } }), " ", L("Soft vignette", "М'яка віньєтка")),
    h("div", { class: "c-row", style: "margin-top:14px" }, make, dl));
  const pick = pickFile("image/*", L("Choose a photo", "Оберіть фото"), async f => {
    err.textContent = "";
    try { st.img = await loadImage(f); st.name = f.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40) || "clip"; controls.hidden = false; preview(); }
    catch { err.textContent = L("This file could not be opened as an image.", "Не вдалося відкрити файл як зображення."); }
  });
  root.append(h("div", { class: "tool" }, h("div", { class: "cols" }, h("div", {}, pick, h("div", { class: "out" }, prev, status, err, video)), controls),
    h("p", { class: "note" }, L("Only the camera moves over your still photo; people and objects in it stay still. Made on your device: free, private, no queue.",
      "Рухається лише камера над вашим нерухомим фото; люди й об'єкти на ньому не рухаються. Створюється на вашому пристрої: безкоштовно, приватно, без черги."))));
}
