// Thumbnail Preview — see 1–3 YouTube thumbnails at the real sizes people see them (phone feed, desktop grid, suggested list).
import { h, L } from "../core.js";
import { pickFile, loadImage } from "./common.js";

// small-size legibility: share of strong edges in the thumbnail scaled to 168 px wide (suggested-list size)
export function edgeScore(img) {
  const w = 168, hh = 94, c = document.createElement("canvas"); c.width = w; c.height = hh;
  const x = c.getContext("2d"); x.drawImage(img, 0, 0, w, hh); const d = x.getImageData(0, 0, w, hh).data;
  const lum = i => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
  let strong = 0, sum = 0, sum2 = 0, n = 0;
  for (let y = 1; y < hh - 1; y++) for (let x2 = 1; x2 < w - 1; x2++) {
    const i = (y * w + x2) * 4, gx = lum(i + 4) - lum(i - 4), gy = lum(i + w * 4) - lum(i - w * 4), g = Math.hypot(gx, gy);
    if (g > 60) strong++; const l = lum(i); sum += l; sum2 += l * l; n++;
  }
  const mean = sum / n, contrast = Math.sqrt(Math.max(0, sum2 / n - mean * mean));
  return { edges: strong / n, contrast };
}

export async function mount(root) {
  const items = []; let title = L("My video title — how it really works", "Назва мого відео — як це працює насправді");
  const views = h("div", { class: "yt" }); const err = h("p", { class: "err", role: "alert" });
  const card = (it, width, small) => h("div", { style: `width:${width}px;max-width:100%` },
    h("div", { class: "thumb" }, h("img", { src: it.url, alt: "" }), h("span", { class: "dur" }, "8:24")),
    h("div", { class: "ttl", style: small ? "font-size:13px" : "" }, title), h("div", { class: "sub" }, L("Your channel · 12K views", "Ваш канал · 12 тис. переглядів")));
  const draw = () => {
    views.replaceChildren();
    if (!items.length) return;
    views.append(
      h("div", {}, h("h3", {}, L("Phone feed (≈357 px)", "Стрічка на телефоні (≈357 px)")), h("div", { class: "row3" }, items.map(it => card(it, 357)))),
      h("div", {}, h("h3", {}, L("Desktop grid (≈246 px)", "Сітка на комп'ютері (≈246 px)")), h("div", { class: "row3" }, items.map(it => card(it, 246)))),
      h("div", {}, h("h3", {}, L("Suggested list (168 px)", "Список «Далі» (168 px)")), h("div", { class: "row3" }, items.map(it => card(it, 168, true)))),
      h("div", {}, h("h3", {}, L("Small-size check", "Перевірка на малому розмірі")),
        h("table", { class: "table" },
          h("tr", {}, h("th", {}, "#"), h("th", {}, L("Contrast", "Контраст")), h("th", {}, L("Strong edges", "Чіткі межі")), h("th", {}, L("Hint", "Підказка"))),
          items.map((it, i) => h("tr", {}, h("td", {}, String(i + 1)), h("td", {}, it.score.contrast.toFixed(0)), h("td", {}, (it.score.edges * 100).toFixed(1) + "%"),
            h("td", {}, it.score.contrast < 40 ? L("Low contrast: may look flat when small", "Низький контраст: на малому розмірі може зливатися")
              : it.score.edges > 0.22 ? L("Very busy: details may turn into noise", "Дуже насичене: деталі можуть стати шумом") : L("OK at small size", "Нормально на малому розмірі"))))),
        h("p", { class: "note" }, L("A simple measurement, not a prediction of clicks.", "Проста вимірювана ознака, не прогноз кліків."))));
  };
  const titleIn = h("input", { type: "text", value: title, maxlength: 100, oninput: e => { title = e.target.value; draw(); } });
  const pick = pickFile("image/*", L("Add a thumbnail (up to 3 to compare)", "Додайте прев'ю (до 3 для порівняння)"), async f => {
    err.textContent = "";
    try { const im = await loadImage(f); if (items.length >= 3) items.shift(); items.push({ url: im.src, score: edgeScore(im) }); draw(); }
    catch { err.textContent = L("This file could not be opened as an image.", "Не вдалося відкрити файл як зображення."); }
  });
  root.append(h("div", { class: "tool" }, pick, h("label", {}, L("Video title", "Назва відео")), titleIn, err,
    h("button", { class: "btn", style: "margin-top:10px", onclick: () => { items.length = 0; draw(); } }, L("Clear", "Очистити")),
    h("div", { class: "out" }, views),
    h("p", { class: "note" }, L("Mock-up of the layout only; not affiliated with YouTube. Images stay on your device.", "Лише імітація розкладки, не пов'язана з YouTube. Зображення залишаються на вашому пристрої."))));
}
