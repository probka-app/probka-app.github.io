// Decision-screen DEMO for the design preview (R2). Synthetic content; shows how the shared DS components carry the owner's
// interaction rules. It is NOT a product function: nothing is generated, sent or saved outside this tab.
//   CTX-0013 / D-02: one screen, one decision, 2 or 4 visual choices; "Детальніше"; more choices come as the NEXT batch of 2/4
//   (R3: never 8 at once), with a way back to the previous batch; a choice made in another batch stays chosen.
//   R3: frames are hand-drawn schemes and the "recommended" mark is a demo example; nothing here is generated.
//   D-09: first frame + motion scheme + short description; video only after the choice.
//   D-03 / CTX-0014: compact Simple/Pro switch top-centre; «Доручити системі» inside Simple; go back and change a choice.
//   D-10: approval is Так/Ні with details, going back and edits.
import { iconSvg } from "/s/assets/ds/icons.js";
import { variantBar } from "/s/assets/ds/variant.js";

const app = document.getElementById("app");
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (k === "class") e.className = v; else e.setAttribute(k, v === true ? "" : v); }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c))); return e; };
const icon = n => { const s = document.createElement("span"); s.innerHTML = iconSvg(n); return s.firstChild; };

// first frame + motion scheme, drawn as SVG (static; synthetic). kind decides camera/motion arrows
function frame(kind) {
  const gear = (cx, cy, r, n) => { let d = ""; for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2, rr = i % 2 ? r : r * 1.18; d += (i ? "L" : "M") + (cx + rr * Math.cos(a)).toFixed(1) + " " + (cy + rr * Math.sin(a)).toFixed(1); } return `<path d="${d}Z" fill="#181818" stroke="#a3a3a3" stroke-width="1.5"/><circle cx="${cx}" cy="${cy}" r="${(r * .28).toFixed(1)}" fill="#000" stroke="#a3a3a3"/>`; };
  const arrow = (d) => `<path d="${d}" fill="none" stroke="#60a5fa" stroke-width="2.2" stroke-linecap="round" marker-end="url(#ah)"/>`;
  const marks = {
    close: arrow("M120 18 C140 30 146 48 140 64") + arrow("M40 82 C30 70 30 52 40 40"),
    orbit: arrow("M20 90 C60 110 120 110 150 80"),
    cut: `<rect x="96" y="20" width="54" height="40" rx="4" fill="none" stroke="#60a5fa" stroke-width="2" stroke-dasharray="4 3"/>` + arrow("M90 72 L120 60"),
    slow: arrow("M60 20 A30 30 0 0 1 96 34") + `<text x="100" y="24" fill="#a3a3a3" font-size="10" font-family="system-ui">0.5×</text>`,
    xray: `<rect x="34" y="28" width="92" height="50" rx="6" fill="rgba(96,165,250,.08)" stroke="#60a5fa" stroke-width="1.5"/>` + arrow("M30 96 L52 78"),
    top: arrow("M80 6 L80 26") + arrow("M60 10 L70 26"),
    steps: [30, 70, 110].map((x, i) => `<circle cx="${x + 15}" cy="96" r="5" fill="${i === 0 ? "#60a5fa" : "#333"}"/>`).join(""),
    hand: arrow("M150 96 C130 84 120 70 112 58") + `<circle cx="150" cy="96" r="6" fill="none" stroke="#a3a3a3" stroke-width="1.5"/>`,
    calm: arrow("M30 100 L140 100"), lively: arrow("M30 100 Q60 80 85 100 T140 100"),
  };
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 160 110"); s.setAttribute("class", "frame"); s.setAttribute("role", "img"); s.setAttribute("aria-label", "початковий кадр і схема руху");
  s.innerHTML = `<defs><marker id="ah-${kind}" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#60a5fa"/></marker></defs>
    <rect width="160" height="110" fill="#000"/>${gear(62, 54, 26, 10)}${gear(108, 48, 17, 7)}${(marks[kind] || "").replaceAll("url(#ah)", `url(#ah-${kind})`)}`;
  return s;
}

const STEPS = [
  { id: "show", q: "Як показати роботу шестерень?", options: [
      { k: "close", t: "Крупно, камера наближається", d: "Глядач одразу бачить, як зубці зачіпляються.", plus: ["Найзрозуміліше на телефоні", "Короткий кадр"], minus: ["Не видно всього механізму"], rec: true },
      { k: "orbit", t: "Обліт камери навколо", d: "Плавний оберт показує механізм з усіх боків.", plus: ["Об'єм і простір"], minus: ["Довше триває"] },
      { k: "slow", t: "Сповільнення в момент зачеплення", d: "Звичайний темп, у ключовий момент — 0,5×.", plus: ["Наголос на головному"], minus: ["Потребує точного таймінгу"] },
      { k: "xray", t: "Прозорий корпус", d: "Корпус напівпрозорий, видно внутрішні деталі.", plus: ["Видно приховане"], minus: ["Більше деталей на екрані"] } ],
    more: [
      { k: "top", t: "Вид згори", d: "Схема як на кресленні.", plus: ["Точна геометрія"], minus: ["Менше емоцій"] },
      { k: "cut", t: "Виділення однієї пари", d: "Рамка навколо пари зубців.", plus: ["Фокус уваги"], minus: ["Решта в тіні"] },
      { k: "steps", t: "Покроково", d: "Три стани один за одним.", plus: ["Легко пояснити"], minus: ["Менш плавно"] },
      { k: "hand", t: "Рука запускає механізм", d: "Причина й наслідок у кадрі.", plus: ["Зрозуміла дія"], minus: ["Потрібен персонаж"] } ],
    pro: [["speed", "Швидкість", 0.25, 2, 0.25, 1, "×"], ["dur", "Тривалість", 2, 10, 1, 5, " с"]] },
  { id: "pace", q: "Який темп відео?", options: [
      { k: "calm", t: "Спокійний", d: "Довші паузи, м'які переходи.", plus: ["Легко стежити"], minus: ["Довше"] },
      { k: "lively", t: "Жвавий", d: "Коротші сцени, чіткий ритм.", plus: ["Тримає увагу"], minus: ["Менше часу на деталі"], rec: true } ],
    pro: [["pause", "Пауза між сценами", 0, 2, 0.5, 1, " с"]] },
];
const S = { mode: "simple", step: 0, pick: {}, batch: {}, open: null, pro: {}, approved: null, changed: null };
const batches = st => [st.options, ...(st.more ? [st.more] : [])];
const allOf = st => batches(st).flat();

function top() {
  const seg = el("div", { class: "yv-seg", role: "radiogroup", "aria-label": "Режим" }, ...[["simple", "Simple"], ["pro", "Pro"]].flatMap(([k, l]) => [
    el("input", { type: "radio", name: "mode", id: "m-" + k, value: k, checked: S.mode === k, onchange: () => { S.mode = k; draw(); } }), el("label", { for: "m-" + k }, l)]));
  const back = el("button", { class: "yv-btn yv-btn--icon", "aria-label": "Назад", disabled: S.step === 0 && S.approved == null, onclick: () => { if (S.approved != null) S.approved = null; else S.step--; S.changed = null; draw(); } },
    el("span", { "aria-hidden": "true", style: "font-size:22px;line-height:1" }, "‹"));
  return [el("div", { class: "pv-top" }, back, seg, el("span")), el("p", { class: "pv-step" }, S.step < STEPS.length ? `Крок ${S.step + 1} з ${STEPS.length + 1} · демо` : `Крок ${STEPS.length + 1} з ${STEPS.length + 1} · погодження`)];
}
function card(st, o) {
  const on = S.pick[st.id] === o.k;
  return el("button", { class: "pv-card", "aria-pressed": String(on), "data-k": o.k, onclick: () => { const was = S.pick[st.id]; S.pick[st.id] = o.k; S.open = o.k;
      if (was && was !== o.k && S.step < STEPS.length - 1 && S.pick[STEPS[S.step + 1].id]) S.changed = `Вибір «${st.id === "show" ? "показ" : "темп"}» змінено. Наступні кроки збережено; за потреби їх можна змінити.`; draw(); } },
    frame(o.k), o.rec ? el("span", { class: "pv-rec", title: "Демонстраційна рекомендація, не результат аналізу" }, "рекомендовано · демо") : null, el("b", {}, o.t));
}
function detail(st) {
  const o = (batches(st)[S.batch[st.id] || 0] || []).find(x => x.k === S.open); if (!o) return null;
  return el("details", { class: "yv-more pv-detail" }, el("summary", {}, "Детальніше: " + o.t),
    el("p", { class: "yv-sub" }, o.d), el("ul", {}, ...o.plus.map(p => el("li", {}, "+ " + p)), ...o.minus.map(m => el("li", {}, "− " + m))),
    el("p", { class: "pv-note" }, "Демо: кадр і рекомендація — ручні схеми, тут нічого не генерується. У продукті відеоприклад створюється лише після вибору або за вашим запитом (D-09)."));
}
function proBox(st) {
  if (S.mode !== "pro" || !S.pick[st.id]) return null;
  const v = S.pro[st.id] = S.pro[st.id] || Object.fromEntries(st.pro.map(p => [p[0], p[5]]));
  return el("div", { class: "pv-pro yv-note" }, el("span", { class: "yv-label" }, "Pro · точніше налаштування"),
    ...st.pro.map(([k, l, a, b, s, , u]) => { const out = el("output", {}, v[k] + u);
      return el("label", {}, l, el("input", { type: "range", min: a, max: b, step: s, value: v[k], "aria-label": l, oninput: e => { v[k] = +e.target.value; out.textContent = v[k] + u; } }), out); }));
}
function stepView() {
  const st = STEPS[S.step], bs = batches(st), bi = S.batch[st.id] || 0, list = bs[bi];
  const picked = allOf(st).find(o => o.k === S.pick[st.id]), pickedElsewhere = picked && !list.includes(picked);
  const recommended = st.options.find(o => o.rec);
  return [el("h1", { class: "pv-q" }, st.q),
    S.changed ? el("p", { class: "yv-note", role: "status" }, S.changed) : null,
    bs.length > 1 ? el("p", { class: "pv-step", "data-batch": `${bi + 1}/${bs.length}` }, `Порція ${bi + 1} з ${bs.length}`) : null,
    pickedElsewhere ? el("p", { class: "yv-note", "data-picked-elsewhere": "1" }, `Ваш вибір: «${picked.t}» (в іншій порції)`) : null,
    el("div", { class: "pv-grid" + (st.options.length === 2 ? " two" : ""), "data-count": String(list.length) }, ...list.map(o => card(st, o))),
    detail(st), proBox(st),
    el("div", { class: "pv-more" },
      bi > 0 ? el("button", { class: "yv-btn", onclick: () => { S.batch[st.id] = bi - 1; S.open = null; draw(); } }, "Попередні варіанти") : null,
      bi < bs.length - 1 ? el("button", { class: "yv-btn", onclick: () => { S.batch[st.id] = bi + 1; S.open = null; draw(); } }, "Ще варіанти") : null,
      S.mode === "simple" ? el("button", { class: "yv-btn", onclick: () => { S.pick[st.id] = recommended.k; S.open = recommended.k; S.batch[st.id] = 0; draw(); } }, icon("spark"), "Доручити системі") : null)];
}
function approveView() {
  const names = STEPS.map(st => [st, allOf(st).find(o => o.k === S.pick[st.id])]);
  if (S.approved === true) return [el("h1", { class: "pv-q" }, "План погоджено"), el("p", { class: "yv-status yv-status--ok" }, "Так · збережено лише в цій вкладці"),
    el("p", { class: "pv-note" }, "Демонстрація: нічого не створено й не надіслано."), el("button", { class: "yv-btn", onclick: () => { S.approved = null; draw(); } }, "Повернутися й змінити")];
  if (S.approved === false) return [el("h1", { class: "pv-q" }, "Не погоджено"), el("p", { class: "yv-sub" }, "Оберіть, що змінити:"),
    el("ul", { class: "pv-sum" }, ...names.map(([st, o], i) => el("li", {}, el("span", {}, st.q), el("button", { class: "yv-btn", onclick: () => { S.approved = null; S.step = i; draw(); } }, "Змінити"))))];
  return [el("h1", { class: "pv-q" }, "Погодити план відео?"),
    el("ul", { class: "pv-sum" }, ...names.map(([st, o], i) => el("li", {}, el("span", {}, st.q), el("b", {}, o?.t || "—"), el("button", { class: "yv-btn yv-btn--icon", "aria-label": "Змінити: " + st.q, onclick: () => { S.step = i; draw(); } }, icon("edit"))))),
    el("details", { class: "yv-more" }, el("summary", {}, "Детальніше"), el("p", { class: "yv-sub" }, "Після «Так» система створює відео за погодженим планом. «Ні» повертає до вибору без втрати рішень."))];
}
function bottom() {
  if (S.step < STEPS.length) {
    const st = STEPS[S.step];
    return el("div", { class: "pv-bottom" }, el("div", { class: "yv-row" }, el("button", { class: "yv-btn yv-btn--primary", disabled: !S.pick[st.id], onclick: () => { S.step++; S.open = null; S.changed = null; draw(); } }, "Далі")));
  }
  if (S.approved != null) return null;
  return el("div", { class: "pv-bottom" }, el("div", { class: "yv-row" },
    el("button", { class: "yv-btn", onclick: () => { S.approved = false; draw(); } }, "Ні"),
    el("button", { class: "yv-btn yv-btn--primary", onclick: () => { S.approved = true; draw(); } }, "Так")));
}
function draw() {
  app.replaceChildren(...[...top(), ...(S.step < STEPS.length ? stepView() : approveView())].filter(Boolean));
  document.querySelector(".pv-bottom")?.remove(); const b = bottom(); if (b) document.body.append(b);
  document.querySelector(".yv-vbar")?.remove(); const vb = variantBar(true); if (vb) { vb.style.position = "static"; vb.style.marginTop = "24px"; vb.style.width = "max-content"; app.append(vb); }   // in the flow: never covers a choice
}
draw();
