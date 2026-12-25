// Owner cabinet (private). Everything here reads/writes the existing owner-only store (owner_kv RPCs, server checks is_owner()).
// Nothing private is shipped in this public file: private content lives in the owner's database rows.
import { h, t, L, BASE, auth, ownerKV, download, sb } from "../core.js";
import { itemCard, badge, STATUS } from "./catalog.js";

export const PAGES = ["home", "account", "owner"];
const when = s => s ? new Date(s).toLocaleString() : "—";

async function catalogTab(box) {
  const pub = { items: [] };                                       // D-01c + D-05: no public catalog file; the catalog is private (owner_kv)
  let priv = null; try { priv = await ownerKV.get("uvt.catalog.v1"); } catch {}
  const file = h("input", { type: "file", accept: "application/json", style: "display:none", onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (!Array.isArray(j.items)) throw new Error("items[] missing"); await ownerKV.set("uvt.catalog.v1", j); catalogTab(box); }
    catch (x) { alertBox.textContent = "❌ " + x.message; }
  } });
  const alertBox = h("p", { class: "note", role: "status" });
  const items = priv?.items || pub.items; const counts = {};
  for (const i of items) counts[i.status] = (counts[i.status] || 0) + 1;
  let q = "", st = "all"; const grid = h("div", { class: "c-grid" });
  const draw = () => grid.replaceChildren(...items.filter(i => (st === "all" || i.status === st) && (!q || JSON.stringify(i).toLowerCase().includes(q))).slice(0, 300).map(i => itemCard(i, { owner: true })));
  box.replaceChildren(
    priv ? h("p", { class: "note" }, L(`Private catalog v${priv.version || "?"}: ${items.length} items, updated ${when(priv.updated)}.`, `Приватний каталог v${priv.version || "?"}: ${items.length} позицій, оновлено ${when(priv.updated)}.`))
      : h("p", { class: "note" }, L("The private catalog is not in your store yet. Import the file catalog_private.json from the project files (it stays private in your account):",
          "Приватного каталогу ще немає у вашому сховищі. Імпортуйте файл catalog_private.json з файлів проєкту (він лишається приватним у вашому акаунті):")),
    h("div", { class: "c-row" }, h("label", { class: "btn", style: "display:inline-flex;align-items:center" }, file, L("Import catalog file", "Імпортувати файл каталогу"))), alertBox,
    h("div", { class: "c-row", style: "margin:8px 0" }, Object.entries(counts).map(([k, n]) => h("span", {}, badge(k), " ", n))),
    h("input", { type: "search", placeholder: L("Search…", "Пошук…"), style: "width:100%;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:8px 0",
      oninput: e => { q = e.target.value.toLowerCase(); draw(); } }),
    h("select", { style: "width:100%;margin-bottom:12px;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px", onchange: e => { st = e.target.value; draw(); } },
      h("option", { value: "all" }, L("All statuses", "Усі статуси")), Object.keys(STATUS).map(k => h("option", { value: k }, L(STATUS[k][1], STATUS[k][2])))),
    grid);
  draw();
}

async function requestsTab(box) {
  const list = ((await ownerKV.get("uvt.requests")) || []).slice().reverse();
  const txt = h("textarea", { placeholder: L("Describe a new feature or research task…", "Опишіть нову функцію чи дослідницьке завдання…") });
  const kind = h("select", { style: "background:var(--field);border:1px solid var(--line);border-radius:12px;padding:10px" },
    [["feature", L("New feature", "Нова функція")], ["research", L("Research", "Дослідження")], ["design", L("Design", "Дизайн")]].map(([v, l]) => h("option", { value: v }, l)));
  const save = async (all) => { await ownerKV.set("uvt.requests", all.slice(-500)); requestsTab(box); };
  box.replaceChildren(
    h("p", { class: "note" }, L("Requests from text commands and buttons. The executor today is the manual Claude bridge: Claude reads this list in a project thread and answers with a new version.",
      "Запити з текстових команд і кнопок. Виконавець зараз — ручний міст Claude: Claude читає цей список у треді проєкту й відповідає новою версією.")),
    h("div", { class: "tool" }, kind, txt, h("button", { class: "btn primary", style: "margin-top:8px", onclick: async () => {
      if (!txt.value.trim()) return; const all = (await ownerKV.get("uvt.requests")) || [];
      all.push({ id: "req-" + Date.now().toString(36), at: new Date().toISOString(), kind: kind.value, text: txt.value.trim(), status: "waiting", executor: "manual-claude-bridge" }); save(all);
    } }, L("Save request", "Зберегти запит"))),
    h("table", { class: "table", style: "margin-top:12px" }, h("tr", {}, h("th", {}, L("When", "Коли")), h("th", {}, L("Request", "Запит")), h("th", {}, L("Status", "Статус")), h("th", {})),
      list.length ? list.map(reqRow) : h("tr", {}, h("td", { colspan: 4 }, L("No requests yet.", "Запитів ще немає.")))));
  function reqRow(r) {
    const cancel = async () => { const all = (await ownerKV.get("uvt.requests")) || []; const x = all.find(a => a.id === r.id); if (x) x.status = "cancelled"; save(all); };
    const what = h("td", {}, h("b", {}, r.kind), r.page ? ` · ${r.page}` : "", r.target ? ` · ${r.target}` : "", h("br"), r.text,
      r.understood ? h("div", { class: "note" }, L("Understood: ", "Зрозуміло: ") + r.understood) : null);
    const status = r.status === "waiting" ? L("waiting for executor (manual Claude bridge)", "очікує виконавця (ручний міст Claude)") : r.status;
    return h("tr", {}, h("td", {}, when(r.at)), what, h("td", {}, status),
      h("td", {}, r.status === "waiting" ? h("button", { class: "btn", onclick: cancel }, L("Cancel", "Скасувати")) : null));
  }
}

async function versionsTab(box) {
  const rows = [];
  for (const p of PAGES) {
    let rec = null; try { rec = await ownerKV.get("uvt.page." + p); } catch {}
    const vs = rec?.versions || [];
    const set = async (patch) => { await ownerKV.set("uvt.page." + p, { ...(rec || { versions: [] }), ...patch }); versionsTab(box); };
    rows.push(h("div", { class: "tool", style: "margin-bottom:10px" }, h("h3", { style: "margin:0 0 6px" }, p),
      h("p", { class: "note" }, rec ? L(`Approved: v${rec.approved ?? "—"} · versions: ${vs.length} · draft: ${rec.draft ? "yes" : "no"}`, `Затверджено: v${rec.approved ?? "—"} · версій: ${vs.length} · чернетка: ${rec.draft ? "так" : "ні"}`)
        : L("Public version only (no private versions yet).", "Лише публічна версія (приватних ще немає).")),
      vs.length ? h("table", { class: "table" }, vs.slice().reverse().map(v => h("tr", {}, h("td", {}, "v" + v.v + (v.v === rec.approved ? " ✓" : "")), h("td", {}, when(v.at)), h("td", {}, v.note || ""),
        h("td", {}, v.v !== rec.approved ? h("button", { class: "btn", onclick: async () => { if (v.global) await ownerKV.set("uvt.global", v.global); set({ approved: v.v, draft: null }); } }, L("Roll back to this", "Повернути цю")) : null,
          h("button", { class: "btn", onclick: () => download(new Blob([JSON.stringify(v.spec, null, 1)], { type: "application/json" }), `${p}.json`) }, L("Export", "Експорт")))))) : null,
      h("div", { class: "c-row", style: "margin-top:6px" }, h("a", { class: "btn", style: "display:inline-flex;align-items:center", href: BASE + pagePath(p) }, L("Open page", "Відкрити сторінку")),
        rec?.draft ? h("button", { class: "btn", onclick: () => set({ draft: null }) }, L("Discard draft", "Скасувати чернетку")) : null)));
  }
  box.replaceChildren(h("p", { class: "note" }, L("Approved versions are visible only to you. Publishing to everyone goes through a release check (a separate pull request), never directly from the editor.",
    "Затверджені версії бачите лише ви. Публікація для всіх іде через релізну перевірку (окремий pull request), ніколи напряму з редактора.")), ...rows);
}
export const pagePath = p => p === "home" ? "" : p + "/";

// D-01c: owner-only read view of the 27 video specs (public.dev_specs). RLS on the server allows them only when is_owner();
// this page never writes, deletes or changes their owner.
const SPEC_COLS = "id,title,status,created_at,url,channel,yt_title,mins,learned,err,spec";
async function specsTab(box) {
  const { data, error } = await (await sb()).from("dev_specs").select(SPEC_COLS).order("created_at", { ascending: false }).limit(200);
  if (error) { box.replaceChildren(h("p", { class: "err" }, error.message)); return; }
  const rows = data || [];
  box.replaceChildren(
    h("p", { class: "note" }, L(`Video specs: ${rows.length}. Read only; visible only to the owner (the server checks it).`,
      `Специфікації відео: ${rows.length}. Лише перегляд; бачить тільки власник (перевіряє сервер).`)),
    rows.length ? h("div", { "data-k": "specs" }, rows.map(r => h("details", { class: "tool", style: "margin-bottom:8px" },
      h("summary", {}, h("b", {}, r.title || r.yt_title || r.url || r.id), " · ", r.status || "—", " · ", when(r.created_at)),
      h("table", { class: "table" },
        r.url ? h("tr", {}, h("th", { style: "width:34%" }, L("Source", "Джерело")), h("td", {}, r.url)) : null,
        r.channel ? h("tr", {}, h("th", {}, L("Channel", "Канал")), h("td", {}, r.channel)) : null,
        r.mins != null ? h("tr", {}, h("th", {}, L("Minutes", "Хвилин")), h("td", {}, String(r.mins))) : null,
        r.err ? h("tr", {}, h("th", {}, L("Error", "Помилка")), h("td", {}, r.err)) : null),
      r.spec ? h("pre", { style: "white-space:pre-wrap;max-height:50vh;overflow:auto;font-size:13px" }, r.spec) : null,
      h("div", { class: "c-row" }, h("button", { class: "btn", onclick: () => download(new Blob([JSON.stringify(r, null, 1)], { type: "application/json" }), `spec-${r.id}.json`) }, L("Export", "Експорт"))))))
      : h("p", { class: "note" }, L("No video specs.", "Специфікацій немає.")));
}

export async function mount(root) {
  if (!auth.owner) {
    root.append(h("div", { class: "tool" }, h("p", {}, L("This area is for the owner only.", "Цей розділ лише для власника.")),
      h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: BASE + "account/" }, L("Sign in", "Увійти"))));
    return;
  }
  const TABS = [["catalog", L("Technologies", "Технології"), catalogTab], ["requests", L("Requests", "Запити"), requestsTab], ["versions", L("Versions", "Версії"), versionsTab],
    ["specs", L("Video specs", "Специфікації"), specsTab]];
  const box = h("div", { style: "margin-top:14px" });
  const seg = h("div", { class: "seg", role: "tablist" });
  const open = k => { const tab = TABS.find(x => x[0] === k) || TABS[0]; for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.k === tab[0]));
    history.replaceState(null, "", "#" + tab[0]); box.replaceChildren(h("p", { class: "note" }, L("Loading…", "Завантаження…")));
    Promise.resolve(tab[2](box)).catch(e => box.replaceChildren(h("p", { class: "err" }, e.message))); };
  for (const [k, label] of TABS) { const b = h("button", { type: "button", "data-k": k, onclick: () => open(k) }, label); seg.append(b); }
  // LIVE-001: вхід у приватний YuVi Workspace (Cloudflare Access + перевірка власника на сервері). Тут лише посилання, жодних приватних даних.
  root.append(h("p", { class: "note" }, h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: "https://yuvi-workspace.pages.dev/#w", target: "_blank", rel: "noopener noreferrer" },
    L("Open YuVi Workspace (private): all developments", "Відкрити YuVi Workspace (приватно): усі розробки"))));
  root.append(h("p", { class: "note" }, L("Tip: on any page, tap ✏️ Edit to change the design or give a text command.", "Порада: на будь-якій сторінці натисніть ✏️ Редагувати, щоб змінити дизайн або дати текстову команду.")), seg, box);
  open(location.hash.slice(1));
  addEventListener("hashchange", () => open(location.hash.slice(1)));
}
