// Technology catalog. Public view: only admitted items from /s/data/catalog.json.
// Owner view adds the private catalog (owner_kv "uvt.catalog.v1", if seeded) and an "order improvement" button.
import { h, t, L, BASE, auth, ownerKV, icon, svg } from "../core.js";
import { run } from "./selftest.js";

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
  const test = it.selftest ? h("button", { class: "btn", onclick: async e => {
    e.target.disabled = true; res.textContent = L("Running…", "Виконується…");
    const r = await run(it.selftest); e.target.disabled = false;
    res.replaceChildren(svg(r.ok ? "check" : r.skipped ? "info" : "x"), ` ${r.detail} · ${r.ms} ms · ${L("on this device", "на цьому пристрої")}`);
    res.className = "note res " + (r.ok ? "ok" : r.skipped ? "warn" : "bad");
  } }, L("Run self-test", "Запустити самоперевірку")) : null;
  const ask = owner ? h("button", { class: "btn", onclick: async e => {
    const text = prompt(L("What should be improved?", "Що покращити?")); if (!text) return;
    try { await requestImprovement(it, text); res.textContent = L("Saved. Status: waiting for the executor (manual Claude bridge).", "Збережено. Статус: очікує виконавця (ручний міст Claude)."); }
    catch (er) { res.replaceChildren(svg("x"), " " + er.message); res.className = "note res bad"; }
  } }, L("Order improvement", "Замовити покращення")) : null;
  return h("article", { class: "c-card", id: it.id },
    icon(it.icon || "dot"), h("h3", {}, t(it.name)), h("p", {}, t(it.purpose)), badge(it.status),
    h("details", { style: "margin-top:10px" }, h("summary", {}, L("Details", "Деталі")),
      h("table", { class: "table" }, row("does", "What it does", "Що робить"), row("time", "Time", "Час"), row("cost", "Cost", "Вартість"),
        row("limits", "Limits", "Обмеження"), row("defects", "Known defects", "Відомі дефекти"),
        it.source ? h("tr", {}, h("th", {}, L("Source / version", "Джерело / версія")), h("td", {}, it.source)) : null)),
    h("div", { class: "c-row", style: "margin-top:10px" }, it.href ? h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: BASE + it.href }, L("Open", "Відкрити")) : null, test, ask),
    res);
}

export async function mount(root) {
  const data = await (await fetch(BASE + "data/catalog.json", { cache: "no-cache" })).json();
  const owner = auth.owner;
  const filters = ["all", "site", "planned", "research"]; let f = "all";
  const grid = h("div", { class: "c-grid" });
  const draw = () => grid.replaceChildren(...data.items.filter(i => f === "all" || i.status === f).map(i => itemCard(i, { owner })));
  const seg = h("div", { class: "seg", role: "group" }, filters.map(k => {
    const b = h("button", { type: "button", "aria-pressed": String(k === f), onclick: () => { f = k; for (const x of seg.children) x.setAttribute("aria-pressed", String(x === b)); draw(); } },
      k === "all" ? L("All", "Усі") : L(STATUS[k][1], STATUS[k][2])); return b; }));
  draw();
  root.append(...[h("p", { class: "note" }, t(data.note)), seg, h("div", { style: "height:12px" }), grid,
    owner ? h("p", { class: "note", style: "margin-top:16px" }, h("a", { href: BASE + "owner/#catalog" }, L("Private full catalog (owner) →", "Повний приватний каталог (власник) →"))) : null].filter(Boolean));   // append(null) used to print "null"
}
