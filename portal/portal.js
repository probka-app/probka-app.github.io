// yuvi.life: the YuVi home in the approved APERTURE design (YUVI-DESIGN-APERTURE-003/004) with the home of
// NEXT-005 CONSOLIDATED-02 and YUVI-INTERFACE-20261218-01: title, four open directions 2×2, one field
// «Що потрібно відкрити або виконати?» a little below the middle (above the keyboard while typing), bottom bar.
// Directions (owner decision 2026-12-18): Робота, Бізнес, Продукти, Розробки; Технології and Дослідження live inside Розробки.
// Layout, field, bar and the Продукти/Розробки/Технології/Дослідження symbols come from ds/ (pinned copy of Studio PR #41).
// Робота and Бізнес have no approved symbol yet: they are CANDIDATES drawn here in the same 36×38 geometry, line weight and
// black core, and borrow the free gradients of the former Технології (blue) and Дослідження (violet) slots, so no new colour.
import { intentHomeHtml, followVisualViewport, levelHtml, navSvg, sectionSvg, apertureProfile, NAV, SECTION } from "./ds/symbols.js?v=0.3.0-aperture.7";

export const STUDIO = "https://studio.yuvi.life/s/";
export const STUDIO_ACCOUNT = "https://studio.yuvi.life/s/account/";
const HREF = { work: "#work", business: "#business", products: "#products", developments: "#developments",
  technologies: "#technologies", research: "#research", home: "#", search: "#search", files: "#files", account: "#account" };

// candidate symbols for the two new directions: shape only; group attributes and gradient are the approved ones of a SECTION slot
const CANDIDATE = {
  work: { slot: "technologies", shape: '<circle cx="18" cy="19" r="17"/><path d="m10 19 6 6 11-12" fill="none" stroke-width=".9"/>' },
  business: { slot: "research", shape: '<path d="M3 35V15L18 5l15 10v20Z"/><path d="M13 35v-9h10v9" fill="none" stroke-width=".9"/>' },
};
export function directionSvg(id, px = 36) {
  const c = CANDIDATE[id]; if (!c) return sectionSvg(id, px);
  const s = SECTION.find((x) => x.id === c.slot), open = s.group.match(/^<g [^>]*>/)[0].replace(/translate\(\d+ \d+\)/, "translate(0 0)");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 38" width="${px}" height="${Math.round(px * 38 / 36 * 100) / 100}" class="yv-sym yv-sym--${id}" aria-hidden="true"><defs>${s.gradient}</defs>${open}${c.shape}</g></svg>`;
}
export const DIRECTIONS = [["work", "Робота"], ["business", "Бізнес"], ["products", "Продукти"], ["developments", "Розробки"]];
const directionsHtml = () => `<ul class="ap-wh__secs" aria-label="Напрями">${DIRECTIONS.map(([id, label]) =>
  `<li><a class="ap-wh__sec" href="${HREF[id]}">${directionSvg(id, 36)}<span>${label}</span></a></li>`).join("")}</ul>`;

// one screen = one level; only what really works is a link, the rest says honestly that it is being prepared
const LEVELS = {
  work: { title: "Робота", empty: "Тут можна буде знайти, як заробити своїми вміннями, і працювати за чесною угодою: гроші тримає банк, доки замовник не прийме роботу. Напрям ще готується." },
  business: { title: "Бізнес", empty: "Тут можна буде створити свою компанію в YuVi, зібрати команду й продавати через чесну угоду. Напрям ще готується." },
  products: { title: "Продукти", items: [{ href: STUDIO, label: "YuVi Studio", sym: "production" }] },
  developments: { title: "Розробки", items: [{ href: "#technologies", label: "Технології", sym: "technologies" }, { href: "#research", label: "Дослідження", sym: "research" }] },
  technologies: { title: "Технології", back: "#developments", empty: "Тут будуть перевірені технології YuVi з їхніми авторами й умовами. Напрям ще готується." },
  research: { title: "Дослідження", back: "#developments", empty: "Тут можна буде почати з питання й довести його до висновку. Напрям ще готується." },
  files: { title: "Файли", empty: "Твої файли будуть тут після входу через YuVi ID. Вхід ще готується." },
  account: { title: "Акаунт", items: [{ href: STUDIO_ACCOUNT, label: "Акаунт YuVi Studio", sym: "about" }] },
};

// the field understands a few plain requests; everything else gets an honest answer instead of a guess
const INTENTS = [
  [/акаунт|увійти|вхід|кабінет|профіль/, "#account"],
  [/бізнес|компані|свою справ/, "#business"],
  [/зароб|робот|підробіт|задач|виконавц/, "#work"],
  [/розроб|створ|сервіс|послуг/, "#developments"],
  [/studio|студ|відео|ролик|монтаж|кліп|озвуч/, STUDIO],
  [/продукт/, "#products"],
  [/технолог/, "#technologies"],
  [/дослід/, "#research"],
  [/файл/, "#files"],
];
export function route(text) {
  const t = String(text || "").toLowerCase().trim();
  if (!t) return null;
  for (const [re, to] of INTENTS) if (re.test(t)) return to;
  return null;
}
export const UNKNOWN = "Поки я відкриваю розділи та YuVi Studio. Спробуй, наприклад, «Підготуй моє відео».";

function navHtml(current) {
  return NAV.map((n) => `<a href="${HREF[n.id]}"${n.id === current ? ' aria-current="page"' : ""}>${navSvg(n.id, 24, n.id === current)}<span>${n.label}</span></a>`).join("");
}

export function screen(hash) {
  const id = String(hash || "").replace(/^#\/?/, "");
  const lv = LEVELS[id];
  if (!lv) return { current: id === "search" ? "search" : "home",
    html: intentHomeHtml(HREF, { title: "YuVi" }).replace(/<ul class="ap-wh__secs"[^]*?<\/ul>/, directionsHtml) };
  let html = levelHtml({ title: lv.title, back: lv.back || "#", items: lv.items || [] });
  if (lv.empty) html = html.replace('<ul class="ap-level-items" data-n="0"></ul>', `<p class="pt-empty">${lv.empty}</p>`);
  return { current: ["files", "account"].includes(id) ? id : "home", html };
}

let stop = null;
function render() {
  const app = document.getElementById("app"), nav = document.getElementById("nav");
  stop?.(); stop = null; document.body.dataset.kb = "0";
  const s = screen(location.hash);
  app.innerHTML = s.html; nav.innerHTML = navHtml(s.current);
  const root = app.querySelector(".ap-wh");
  if (!root) { app.querySelector("h1")?.setAttribute("tabindex", "-1"); return; }
  const form = root.querySelector("form"), field = root.querySelector("input");
  const note = document.createElement("p"); note.className = "pt-note"; note.setAttribute("role", "status"); form.append(note);
  stop = followVisualViewport(root, field, { onChange: (kb) => { document.body.dataset.kb = kb ? "1" : "0"; } });
  field.addEventListener("input", () => { note.textContent = ""; });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const to = route(field.value);
    if (!to) { note.textContent = field.value.trim() ? UNKNOWN : ""; return; }
    if (to.startsWith("#")) { field.blur(); location.hash = to; } else location.href = to;
  });
}

if (typeof document !== "undefined") {
  apertureProfile();
  addEventListener("hashchange", render);
  render();
}
