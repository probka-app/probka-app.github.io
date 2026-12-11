// Technology catalog cards for the owner cabinet (private catalog in owner_kv "uvt.catalog.v1").
// D-01c: the public catalog page and the R1 tool self-tests are retired from the active site (D-01, D-05).
import { h, t, L, BASE, ownerKV, glyph } from "../core.js?v=6fc83677bf";

export const STATUS = {
  site: ["ok", "Works on this site", "Працює на сайті"], local: ["ok", "Verified locally", "Перевірено локально"],
  experimental: ["warn", "Experimental", "Експериментальне"], research: ["warn", "In research", "У дослідженні"],
  planned: ["", "Planned", "Заплановано"], idea: ["", "Idea", "Ідея"], rejected: ["bad", "Rejected", "Відхилено"],
};
export const badge = s => { const v = STATUS[s] || ["", s, s]; return h("span", { class: "badge " + v[0] }, L(v[1], v[2])); };

export async function requestImprovement(item, text) {
  const list = (await ownerKV.get("uvt.requests")) || [];
  list.push({ id: "req-" + Date.now().toString(36), at: new Date().toISOString(), kind: "improve", target: item.id, text,
    status: "waiting", executor: "manual-claude-bridge" });
  await ownerKV.set("uvt.requests", list.slice(-500));
}

export function itemCard(it, { owner = false } = {}) {
  const res = h("div", { class: "note", role: "status" });
  const row = (k, en, uk) => it[k] ? h("tr", {}, h("th", { style: "width:34%" }, L(en, uk)), h("td", {}, t(it[k]))) : null;
  const ask = owner ? h("button", { class: "btn", onclick: async e => {
    const text = prompt(L("What should be improved?", "Що покращити?")); if (!text) return;
    try { await requestImprovement(it, text); res.textContent = L("Saved. Status: waiting for the executor (manual Claude bridge).", "Збережено. Статус: очікує виконавця (ручний міст Claude)."); }
    catch (er) { res.textContent = L("Error: ", "Помилка: ") + er.message; }
  } }, L("Order improvement", "Замовити покращення")) : null;
  return h("article", { class: "c-card", id: it.id },
    h("div", { class: "ico", "aria-hidden": "true" }, it.icon ? glyph(it.icon) : "•"), h("h3", {}, t(it.name)), h("p", {}, t(it.purpose)), badge(it.status),
    h("details", { style: "margin-top:10px" }, h("summary", {}, L("Details", "Деталі")),
      h("table", { class: "table" }, row("does", "What it does", "Що робить"), row("time", "Time", "Час"), row("cost", "Cost", "Вартість"),
        row("limits", "Limits", "Обмеження"), row("defects", "Known defects", "Відомі дефекти"),
        it.source ? h("tr", {}, h("th", {}, L("Source / version", "Джерело / версія")), h("td", {}, it.source)) : null)),
    h("div", { class: "c-row", style: "margin-top:10px" }, ask),
    res);
}
