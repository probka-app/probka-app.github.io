// Gallery of real results: every item was produced by the tool code published on this site, from our own test images (no user materials).
import { h, t, L, BASE } from "../core.js";

export async function mount(root) {
  const data = await (await fetch(BASE + "data/gallery.json", { cache: "no-cache" })).json();
  const grid = h("div", { class: "c-grid" });
  for (const it of data.items) {
    const src = BASE + it.file;
    const media = it.type === "video" ? h("video", { src, controls: true, playsinline: true, muted: true, loop: true, preload: "metadata", style: "width:100%;border-radius:12px;background:#000" })
      : h("img", { src, alt: t(it.title), loading: "lazy", style: "width:100%;border-radius:12px" });
    grid.append(h("article", { class: "c-card" }, media, h("h3", { style: "margin-top:10px" }, t(it.title)),
      h("table", { class: "table" },
        [[L("Technology", "Технологія"), t(it.tech)], [L("Duration", "Тривалість"), it.duration || "—"], [L("Resolution", "Роздільність"), it.resolution],
         [L("File", "Файл"), it.size], [L("Made in", "Час створення"), t(it.time)], [L("Price", "Ціна"), t(it.price)], [L("Can be improved", "Що можна покращити"), t(it.improve)]]
          .map(([k, v]) => h("tr", {}, h("th", { style: "width:40%" }, k), h("td", {}, v)))),
      h("a", { class: "btn primary", style: "display:inline-flex;align-items:center;margin-top:10px", href: BASE + it.similar }, L("Create similar", "Створити схоже"))));
  }
  root.append(h("p", { class: "note" }, t(data.note)), grid);
}
