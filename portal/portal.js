// yuvi.life: the YuVi home in the approved APERTURE design (YUVI-DESIGN-APERTURE-003/004) with the home of
// NEXT-005 CONSOLIDATED-02 and YUVI-INTERFACE-20261218-01: title, four open symbols 2×2, one field
// «Що потрібно відкрити або виконати?» a little below the middle (above the keyboard while typing), bottom bar.
// Every symbol and rule comes from ds/ (pinned copy of Studio PR #41). Nothing here is drawn anew.
import { intentHomeHtml, followVisualViewport, levelHtml, navSvg, apertureProfile, NAV } from "./ds/symbols.js?v=0.3.0-aperture.7";

export const STUDIO = "https://studio.yuvi.life/s/";
export const STUDIO_ACCOUNT = "https://studio.yuvi.life/s/account/";
const HREF = { products: "#products", technologies: "#technologies", research: "#research", developments: "#developments",
  home: "#", search: "#search", files: "#files", account: "#account" };

// one screen = one level; only what really works is a link, the rest says honestly that it is being prepared
const LEVELS = {
  products: { title: "Продукти", items: [{ href: STUDIO, label: "YuVi Studio", sym: "production" }] },
  technologies: { title: "Технології", empty: "Тут будуть перевірені технології YuVi з їхніми авторами й умовами. Напрям ще готується." },
  research: { title: "Дослідження", empty: "Тут можна буде почати з питання й довести його до висновку. Напрям ще готується." },
  developments: { title: "Розробки", empty: "Тут з’явиться «Розробник»: місце, де створюють бізнес, продукт чи дослідження. Він ще готується." },
  files: { title: "Файли", empty: "Твої файли будуть тут після входу через YuVi ID. Вхід ще готується." },
  account: { title: "Акаунт", items: [{ href: STUDIO_ACCOUNT, label: "Акаунт YuVi Studio", sym: "about" }] },
};

// the field understands a few plain requests; everything else gets an honest answer instead of a guess
const INTENTS = [
  [/акаунт|увійти|вхід|кабінет|профіль/, "#account"],
  [/розроб|створ|бізнес|сервіс|послуг/, "#developments"],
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
  if (!lv) return { current: id === "search" ? "search" : "home", html: intentHomeHtml(HREF, { title: "YuVi" }) };
  let html = levelHtml({ title: lv.title, back: "#", items: lv.items || [] });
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
