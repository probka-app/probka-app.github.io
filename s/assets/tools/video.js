// Video by script (UCF, Universal Content Factory). The first video product of the clean site.
// What is real here: every video below was made by UCF itself (python -m ucf produce: scene planner, Kokoro TTS, skia scenes,
// procedural music, FFmpeg) and comes with its YouTube package. Rendering does NOT run in the browser or on this site:
// a new video is made by Claude in the project chat from the order this page composes (the UCF-002 workflow, docs/IPHONE_UA.md).
// D-07: the actual render time is shown, no price. D-09: a still first, the video loads only when it is opened.
import { h, L, BASE, fmtBytes } from "../core.js";

const DATA = BASE + "data/ucf/index.json", MEDIA = id => BASE + "media/ucf/" + encodeURIComponent(id) + "/";
const FIELD = "width:100%;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 12px;color:inherit;font:inherit";
const STYLES = { auto: ["Automatic by topic", "Автоматично за темою"], ocean: ["Ocean", "Океан"], space: ["Space", "Космос"],
  money: ["Money", "Гроші"], tech: ["Technology", "Технології"], warm: ["Warm", "Теплий"] };            // ucf themes (UCF gallery TOOL_UA.ucf)
const VOICES = [["am_michael", "Male, American (Michael)", "Чоловічий, американський (Michael)"], ["bm_george", "Male, British (George)", "Чоловічий, британський (George)"],
  ["af_heart", "Female, American (Heart)", "Жіночий, американський (Heart)"], ["bf_emma", "Female, British (Emma)", "Жіночий, британський (Emma)"],
  ["own", "My own voice (I attach an audio file in the chat)", "Мій голос (додам аудіофайл у чат)"]];
const FORMATS = [["1080p", "Horizontal 16:9, 1080p", "Горизонтальне 16:9, 1080p"], ["vertical", "Vertical 9:16 (Shorts)", "Вертикальне 9:16 (Shorts)"]];
const mmss = s => { s = Math.round(Number(s) || 0); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const sel = (opts, v) => h("select", { style: FIELD }, opts.map(([k, en, uk]) => h("option", { value: k, selected: k === v ? "" : null }, L(en, uk))));

function videoCard(v, open) {
  const m = MEDIA(v.id);
  return h("button", { type: "button", class: "c-card", "data-ucf": v.id, style: "text-align:left;cursor:pointer;width:100%", onclick: () => open(v) },
    h("img", { src: m + v.thumbs[0], alt: v.title, loading: "lazy", style: "width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:12px;display:block" }),
    h("h3", {}, v.title),
    h("p", {}, `${mmss(v.duration_s)} · ${v.resolution} · ${L("made in", "зроблено за")} ${Math.round(v.render_s)} ${L("s", "с")} · $${Number(v.cost_usd || 0).toFixed(2)}`),
    h("span", { class: "badge ok" }, L("Made by UCF", "Зроблено UCF")));
}

function detail(box, v, back) {
  const m = MEDIA(v.id);
  const player = h("video", { "data-ucf-video": v.id, controls: "", playsinline: "", preload: "metadata", poster: m + v.thumbs[0], src: m + v.video,
    style: "width:100%;border-radius:12px;background:#000;display:block" });
  const row = (k, val) => val ? h("tr", {}, h("th", { style: "width:36%" }, k), h("td", {}, val)) : null;
  box.replaceChildren(
    h("p", {}, h("button", { type: "button", class: "btn", onclick: back }, L("← All videos", "← Усі відео"))),
    h("h3", {}, v.title), player,
    h("table", { class: "table", style: "margin-top:12px" },
      row(L("Tool", "Інструмент"), v.tool_name), row(L("Length", "Тривалість"), mmss(v.duration_s)), row(L("Picture", "Кадр"), v.resolution + ", " + fmtBytes(v.size) + (v.phone_copy ? L(" (phone copy; original ", " (копія для телефона; оригінал ") + v.original_resolution + ")" : "")),
      row(L("Actual render time", "Фактичний час рендера"), Math.round(v.render_s) + L(" s on 4 vCPU", " с на 4 vCPU")), row(L("Extra cost", "Додаткові витрати"), "$" + Number(v.cost_usd || 0).toFixed(2)),
      row(L("Made", "Створено"), new Date(v.created).toLocaleString(L("en-GB", "uk-UA"))),
      row(L("Known limits", "Відомі обмеження"), (v.flaws || []).join("; "))),
    h("h3", {}, L("YouTube package", "YouTube-пакет")),
    h("p", { class: "note" }, L("Nothing is uploaded anywhere: you upload to YouTube yourself.", "Нічого нікуди не завантажується: на YouTube викладаєте ви самі.")),
    h("div", { class: "c-grid" }, v.thumbs.map((t, i) => h("figure", { style: "margin:0" }, h("img", { src: m + t, alt: L("Cover ", "Обкладинка ") + (i + 1), loading: "lazy", style: "width:100%;border-radius:12px" })))),
    h("h4", {}, L("Titles", "Назви")), h("ol", {}, v.titles.map(t => h("li", {}, t))),
    h("h4", {}, L("Description", "Опис")), h("pre", { style: "white-space:pre-wrap;font:inherit" }, v.description || ""),
    v.tags?.length ? h("p", { class: "note" }, "#" + v.tags.slice(0, 12).join(" #")) : null,
    h("div", { class: "c-row" },
      h("a", { class: "btn", href: m + v.video, download: "" }, L("Download MP4", "Завантажити MP4")),
      v.subtitles ? h("a", { class: "btn", href: m + v.subtitles, download: "" }, L("Subtitles (SRT)", "Субтитри (SRT)")) : null,
      v.script ? h("a", { class: "btn", href: m + v.script, target: "_blank", rel: "noopener" }, L("Script", "Сценарій")) : null));
  box.scrollIntoView({ block: "start" });
}

function orderForm() {
  const style = sel(Object.entries(STYLES).map(([k, [en, uk]]) => [k, en, uk]), "auto"), voice = sel(VOICES, "am_michael"), format = sel(FORMATS, "1080p");
  const minutes = h("input", { type: "number", min: "0.5", max: "15", step: "0.5", value: "4", style: FIELD });
  const topic = h("input", { type: "text", style: FIELD, placeholder: L("e.g. How octopuses change colour", "напр. Як восьминоги змінюють колір") });
  const script = h("textarea", { rows: "5", style: FIELD, placeholder: L("Or paste a finished script (optional)", "Або вставте готовий сценарій (необов'язково)") });
  const out = h("pre", { "data-ucf-order": "", style: "white-space:pre-wrap;font:13px/1.45 ui-monospace,Menlo,monospace;background:var(--field);border-radius:12px;padding:12px;overflow-wrap:anywhere" });
  const msg = h("span", { class: "note", role: "status" });
  const text = () => {
    const o = s => s.options[s.selectedIndex].text, sc = script.value.trim(), tp = topic.value.trim();
    out.textContent = ["UCF: нове відео", "Режим: один рушій", "Інструмент: Інфографіка (основний) (ucf)", `Стиль: ${STYLES[style.value][1]} (${style.value})`,
      `Тривалість: ~${minutes.value} хв`, `Голос: ${o(voice)}`, `Формат: ${o(format)}`,
      sc ? "Сценарій:\n" + sc : `Тема: ${tp || "(вкажіть тему)"}`,
      "Після рендеру: перевір факти, зроби YouTube-пакет і додай на сторінку «Відео» сайту. Нічого не публікувати."].join("\n");
  };
  for (const x of [style, voice, format, minutes, topic, script]) x.addEventListener("input", text);
  text();
  const copy = h("button", { type: "button", class: "btn primary", "data-ucf-copy": "", onclick: async () => {
    try { await navigator.clipboard.writeText(out.textContent); msg.textContent = L(" Copied. Paste it into the project chat.", " Скопійовано. Вставте в чат проєкту."); }
    catch { const r = document.createRange(); r.selectNodeContents(out); const s = getSelection(); s.removeAllRanges(); s.addRange(r); msg.textContent = L(" Text selected: tap Copy.", " Текст виділено: натисніть «Копіювати»."); }
  } }, L("Copy the order", "Скопіювати замовлення"));
  const lab = (t, el) => h("label", { style: "display:grid;gap:6px;margin:8px 0" }, t, el);
  return h("section", { class: "c-section", "data-ucf-form": "" },
    h("h2", { class: "c-heading" }, L("Order a new video", "Замовити нове відео")),
    h("p", { class: "note" }, L("This page does not render. It composes the order; Claude renders it in the cloud from the project chat (no extra cost) and the video with its package is added here.",
      "Ця сторінка не рендерить. Вона складає замовлення; рендер робить Claude у хмарі за повідомленням у чаті проєкту (без додаткових витрат), і відео з пакетом з'являється тут.")),
    lab(L("Visual style", "Візуальний стиль"), style), lab(L("Length, min", "Тривалість, хв"), minutes), lab(L("Voice", "Голос"), voice), lab(L("Format", "Формат"), format),
    lab(L("Topic", "Тема"), topic), lab(L("Script", "Сценарій"), script), out, h("p", {}, copy, msg),
    h("ol", {}, h("li", {}, L("Open the Claude app → this project → project chat.", "Відкрийте застосунок Claude → цей проєкт → чат проєкту.")),
      h("li", {}, L("Paste the order and send it. For your own voice, attach the audio file.", "Вставте замовлення й надішліть. Для свого голосу прикріпіть аудіофайл.")),
      h("li", {}, L("Infographics: about 5–9 min per 4-min video (measured on 4 vCPU).", "Інфографіка: приблизно 5–9 хв на 4-хвилинне відео (виміряно на 4 vCPU)."))));
}

export async function mount(root) {
  let data = { videos: [] };
  try { const r = await fetch(DATA, { cache: "no-cache" }); if (r.ok) data = await r.json(); } catch { /* no library in this build */ }
  const box = h("div", { "data-ucf-list": String(data.videos.length) });
  const list = () => box.replaceChildren(data.videos.length
    ? h("div", { class: "c-grid" }, data.videos.map(v => videoCard(v, x => detail(box, x, list))))
    : h("p", { class: "note" }, L("No videos yet.", "Відео ще немає.")));
  list();
  root.append(box, orderForm());
}
