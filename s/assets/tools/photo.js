// Photo Tools — crop / resize / compress / convert, computed entirely in the browser (the file never leaves the device).
import { h, L, fmtBytes, download } from "../core.js";
import { pickFile, loadImage, seg } from "./common.js";

const FORMATS = [["image/jpeg", "JPG"], ["image/webp", "WEBP"], ["image/png", "PNG"]];

export async function mount(root) {
  const ASPECTS = [["free", L("Original", "Як є"), 0], ["1:1", "1:1", 1], ["4:5", "4:5", 0.8], ["16:9", "16:9", 16 / 9], ["9:16", "9:16", 9 / 16]];
  const st = { img: null, name: "photo", aspect: 0, fx: 0.5, fy: 0.5, maxW: 1600, type: "image/jpeg", q: 0.82, srcSize: 0 };
  const prev = h("canvas", { class: "stage", style: "width:100%;height:auto" });
  const meta = h("div", { class: "meta" });
  const err = h("p", { class: "err", role: "alert" });
  const dl = h("button", { class: "btn primary", disabled: true }, L("Download", "Завантажити"));
  let outBlob = null;

  const crop = () => {
    const W = st.img.naturalWidth || st.img.width, H = st.img.naturalHeight || st.img.height;
    if (!st.aspect) return { sx: 0, sy: 0, sw: W, sh: H };
    let sw = W, sh = W / st.aspect; if (sh > H) { sh = H; sw = H * st.aspect; }
    return { sx: (W - sw) * st.fx, sy: (H - sh) * st.fy, sw, sh };
  };
  let timer = 0;
  const run = () => { clearTimeout(timer); timer = setTimeout(render, 120); };
  async function render() {
    if (!st.img) return;
    const { sx, sy, sw, sh } = crop();
    const scale = Math.min(1, st.maxW / sw);
    const ow = Math.max(1, Math.round(sw * scale)), oh = Math.max(1, Math.round(sh * scale));
    const c = document.createElement("canvas"); c.width = ow; c.height = oh;
    const x = c.getContext("2d"); x.imageSmoothingQuality = "high";
    if (st.type === "image/jpeg") { x.fillStyle = "#fff"; x.fillRect(0, 0, ow, oh); }
    x.drawImage(st.img, sx, sy, sw, sh, 0, 0, ow, oh);
    outBlob = await new Promise(r => c.toBlob(r, st.type, st.q));
    if (!outBlob) { err.textContent = L("This browser cannot export this format. Try JPG.", "Браузер не вміє зберегти цей формат. Спробуйте JPG."); dl.disabled = true; return; }
    if (outBlob.type !== st.type) err.textContent = L("Browser saved as ", "Браузер зберіг як ") + outBlob.type; else err.textContent = "";
    prev.width = ow; prev.height = oh; prev.getContext("2d").drawImage(c, 0, 0);
    const pct = st.srcSize ? Math.round(100 * outBlob.size / st.srcSize) : 0;
    meta.textContent = `${ow}×${oh} · ${fmtBytes(outBlob.size)}` + (st.srcSize ? ` (${pct}% ${L("of original", "від оригіналу")} ${fmtBytes(st.srcSize)})` : "");
    dl.disabled = false;
  }
  dl.onclick = () => { const ext = { "image/jpeg": "jpg", "image/webp": "webp", "image/png": "png" }[outBlob.type] || "img"; download(outBlob, `${st.name}-yuvi.${ext}`); };

  const pos = h("div", {},
    h("label", {}, L("Crop position (horizontal)", "Положення кадрування (по горизонталі)")),
    h("input", { type: "range", min: 0, max: 1, step: 0.01, value: 0.5, oninput: e => { st.fx = +e.target.value; run(); } }),
    h("label", {}, L("Crop position (vertical)", "Положення кадрування (по вертикалі)")),
    h("input", { type: "range", min: 0, max: 1, step: 0.01, value: 0.5, oninput: e => { st.fy = +e.target.value; run(); } }));
  const qWrap = h("div", {}, h("label", {}, L("Quality", "Якість")),
    h("input", { type: "range", min: 0.4, max: 1, step: 0.02, value: st.q, oninput: e => { st.q = +e.target.value; run(); } }));
  const controls = h("div", { hidden: true },
    h("label", {}, L("Aspect ratio", "Пропорції")), seg(ASPECTS.map(a => [a[0], a[1]]), "free", v => { st.aspect = ASPECTS.find(a => a[0] === v)[2]; run(); }),
    pos,
    h("label", {}, L("Max width, px", "Максимальна ширина, px")),
    h("input", { type: "number", min: 64, max: 8000, value: st.maxW, inputmode: "numeric", onchange: e => { st.maxW = Math.max(64, Math.min(8000, +e.target.value || 1600)); run(); } }),
    h("label", {}, L("Format", "Формат")), seg(FORMATS, "image/jpeg", v => { st.type = v; qWrap.hidden = v === "image/png"; run(); }),
    qWrap,
    h("div", { class: "c-row", style: "margin-top:14px" }, dl));

  const pick = pickFile("image/*", L("Choose a photo (JPG, PNG, WEBP, HEIC on iPhone)", "Оберіть фото (JPG, PNG, WEBP, HEIC на iPhone)"), async f => {
    err.textContent = "";
    try { st.img = await loadImage(f); st.name = f.name.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40) || "photo"; st.srcSize = f.size; controls.hidden = false; render(); }
    catch { err.textContent = L("This file could not be opened as an image.", "Не вдалося відкрити файл як зображення."); }
  });
  root.append(h("div", { class: "tool" }, h("div", { class: "cols" }, h("div", {}, pick, h("div", { class: "out" }, prev, meta, err)), controls),
    h("p", { class: "note" }, L("Processed on your device. Nothing is uploaded. Free, no limits.", "Обробка на вашому пристрої. Нічого не завантажується на сервер. Безкоштовно, без лімітів."))));
}
