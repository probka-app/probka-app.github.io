// Owner cabinet (private). Everything here reads/writes the existing owner-only store (owner_kv RPCs, server checks is_owner()).
// Nothing private is shipped in this public file: private content lives in the owner's database rows.
import { h, t, L, BASE, auth, ownerKV, download, sb } from "../core.js?v=626a446cfe";
import { itemCard, badge, STATUS } from "./catalog.js?v=626a446cfe";
import { checkSpec } from "../ds/conformance.js?v=626a446cfe";
import { createNav, flowDiagram } from "../ds/nav.js?v=626a446cfe";

export const PAGES = ["home", "account", "owner"];
const when = s => s ? new Date(s).toLocaleString() : "—";

async function catalogTab(box) {
  const pub = { items: [] };                                       // D-01c + D-05: no public catalog file; the catalog is private (owner_kv)
  let priv = null; try { priv = await ownerKV.get("uvt.catalog.v1"); } catch {}
  const file = h("input", { type: "file", accept: "application/json", style: "display:none", onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (!Array.isArray(j.items)) throw new Error("items[] missing"); await ownerKV.set("uvt.catalog.v1", j); catalogTab(box); }
    catch (x) { alertBox.textContent = L("Error: ", "Помилка: ") + x.message; }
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
    h("div", { class: "c-row" }, h("label", { class: "btn" }, file, L("Import catalog file", "Імпортувати файл каталогу"))), alertBox,
    h("div", { class: "c-row", style: "margin:12px 0" }, Object.entries(counts).map(([k, n]) => h("span", {}, badge(k), " ", n))),
    h("input", { type: "search", placeholder: L("Search…", "Пошук…"), class: "field", style: "margin:8px 0",
      oninput: e => { q = e.target.value.toLowerCase(); draw(); } }),
    h("select", { class: "field", style: "margin-bottom:12px", onchange: e => { st = e.target.value; draw(); } },
      h("option", { value: "all" }, L("All statuses", "Усі статуси")), Object.keys(STATUS).map(k => h("option", { value: k }, L(STATUS[k][1], STATUS[k][2])))),
    grid);
  draw();
}

async function requestsTab(box, ctx) {
  const list = ((await ownerKV.get("uvt.requests")) || []).slice().reverse();
  const txt = h("textarea", { placeholder: L("Describe a new feature or research task…", "Опишіть нову функцію чи дослідницьке завдання…") });
  const kind = h("select", { class: "field", style: "margin-bottom:8px" },
    [["feature", L("New feature", "Нова функція")], ["research", L("Research", "Дослідження")], ["design", L("Design", "Дизайн")]].map(([v, l]) => h("option", { value: v }, l)));
  const save = async (all) => { await ownerKV.set("uvt.requests", all.slice(-500)); ctx?.clearDraft?.(); requestsTab(box, ctx); };   // saved: the draft copy is no longer needed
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
        h("td", {}, v.v !== rec.approved ? h("button", { class: "btn", onclick: async () => {
          const n = checkSpec(v.spec, v.global || null).length;      // R2: an old version is never changed; the owner is told before it is approved again
          if (n && !confirm(L(`This version has ${n} design conflict(s) with the YuVi palette. It stays private and a public release will refuse it. Roll back anyway?`, `Ця версія має конфліктів дизайну: ${n}. Вона лишається приватною, публічний випуск її не пропустить. Повернути все одно?`))) return;
          if (v.global) await ownerKV.set("uvt.global", v.global); set({ approved: v.v, draft: null }); } }, L("Roll back to this", "Повернути цю")) : null,
          h("button", { class: "btn", onclick: () => download(new Blob([JSON.stringify(v.spec, null, 1)], { type: "application/json" }), `${p}.json`) }, L("Export", "Експорт")))))) : null,
      h("div", { class: "c-row", style: "margin-top:6px" }, h("a", { class: "btn", href: BASE + pagePath(p) }, L("Open page", "Відкрити сторінку")),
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
      r.spec ? h("pre", { style: "white-space:pre-wrap;max-height:50vh;overflow:auto" }, r.spec) : null,
      h("div", { class: "c-row" }, h("button", { class: "btn", onclick: () => download(new Blob([JSON.stringify(r, null, 1)], { type: "application/json" }), `spec-${r.id}.json`) }, L("Export", "Експорт"))))))
      : h("p", { class: "note" }, L("No video specs.", "Специфікацій немає.")));
}

// ---- YUVI-DESIGN-NAVIGATION-001: the cabinet is one folder tree (ds/nav.js). One screen = one level; «Назад» and «Головна» on every
// nested level; the last level opens the real tool (catalog, requests, versions, video specs) or a real inventory record.
// The inventory is private: the owner imports UVT-INVENTORY.json into owner_kv "uvt.inventory.v1" (like the catalog); this public
// file ships only the folder names. Nothing here writes except the existing import / request buttons.
const INV_KEY = "uvt.inventory.v1";
const INV_STATUS = { production_confirmed: ["Confirmed in production", "Підтверджено виробництвом"], integrated: ["Integrated", "Інтегровано"],
  tested: ["Tested", "Протестовано"], implemented: ["Implemented", "Реалізовано"], developed: ["Developed", "Розроблено"], planned: ["Planned", "Заплановано"] };
const INV_PLACE = { deployed_function: ["products"], verified_mechanism: ["tech"], research: ["research", "research"], experiment: ["research", "experiment"],
  rejected_approach: ["research", "rejected"], prototype: ["dev", "prototype"], open_task: ["dev", "tasks"] };
const short = s => String(s || "").split(/\s[(—:]|\s-\s/)[0].trim() || String(s || "");
const stLabel = s => INV_STATUS[s] ? L(...INV_STATUS[s]) : (s || "—");
let invP = null;
const inventory = () => (invP ||= ownerKV.get(INV_KEY).then(j => (j && Array.isArray(j.items)) ? j : null).catch(() => null));
const pathOf = it => [...(INV_PLACE[it.type] || ["dev", "prototype"]), it.id];

function importNode() {
  return { id: "import", label: L("Import inventory", "Імпорт інвентарю"), render: box => {
    const msg = h("p", { class: "yv-err", role: "alert" });
    const file = h("input", { type: "file", accept: "application/json", class: "yv-sr", id: "inv-file", onchange: async e => {
      const f = e.target.files[0]; if (!f) return;
      try { const j = JSON.parse(await f.text());
        if (!String(j.schema || "").startsWith("uvt.inventory/") || !Array.isArray(j.items)) throw new Error(L("not a uvt.inventory file", "це не файл uvt.inventory"));
        await ownerKV.set(INV_KEY, j); location.reload(); }                 // the level stays in the address, so the reload opens the same place
      catch (x) { msg.textContent = L("Error: ", "Помилка: ") + x.message; }
    } });
    box.append(h("p", { class: "yv-msg" }, L("The UVT inventory is not in your private store yet. Import UVT-INVENTORY.json from the project files (uvt/inventory-live003/); it stays private in your account.",
      "Інвентаря UVT ще немає у вашому приватному сховищі. Імпортуйте UVT-INVENTORY.json з файлів проєкту (uvt/inventory-live003/); він лишається приватним у вашому акаунті.")),
      h("label", { class: "yv-btn yv-btn--primary yv-btn--block", for: "inv-file" }, L("Choose file", "Вибрати файл")), file, msg);
  } };
}
function invFolder(type, id, en, uk, extra = []) {
  return { id, label: L(en, uk), children: async () => {
    const inv = await inventory();
    if (!inv) return [...extra, importNode()];
    return [...extra, ...inv.items.filter(i => i.type === type).map(it => itemNode(it, inv))];
  } };
}
function itemNode(it, inv) { return { id: it.id, label: short(it.title_uk || it.id), hint: stLabel(it.status), render: (box, ctx) => itemScreen(box, ctx, it, inv) }; }

function itemScreen(box, ctx, it, inv) {
  const by = new Map(inv.items.map(x => [x.id, x]));
  const node = (ref, label) => { const x = by.get(ref); return x ? { id: x.id, label: short(x.title_uk || x.id), onOpen: () => ctx.open(pathOf(x)) } : { id: "ext:" + ref, label: short(ref) }; };
  const cap = (arr, side) => { const a = (arr || []).map(String).filter(Boolean); const shown = a.slice(0, 4).map(r => node(r));
    if (a.length > 4) shown.push({ id: "more:" + side, label: L(`+${a.length - 4} more`, `ще ${a.length - 4}`) }); return shown; };
  const deps = cap(it.dependencies, "d"), reuse = cap(it.reuse_by, "r"), me = { id: it.id, label: short(it.title_uk || it.id), current: true };
  const rows = [deps, [me], reuse].filter(r => r.length);
  const links = [...deps.filter(d => !d.id.startsWith("more:")).map(d => [d.id, me.id]), ...reuse.filter(r => !r.id.startsWith("more:")).map(r => [me.id, r.id])];
  const kv = (k, v) => v ? h("tr", {}, h("th", { style: "width:34%" }, k), h("td", {}, v)) : null;
  const src = it.source || {}, run = it.run || {}, test = it.test || {};
  const list = a => (a && a.length) ? h("ul", { class: "yv-list" }, a.map(x => h("li", {}, /^https:\/\//.test(x) ? h("a", { href: x, target: "_blank", rel: "noopener noreferrer" }, x) : x))) : null;
  const txt = h("textarea", { class: "yv-input", name: "improve", placeholder: L("What should be improved?", "Що покращити?") });
  const res = h("p", { class: "yv-msg", role: "status" });
  box.append(...[                                               // DOM append would print "null" for an absent part: filter first
    h("p", { class: "yv-sub" }, it.purpose || ""),
    h("p", {}, h("span", { class: "yv-status" + (/tested|integrated|production/.test(it.status) ? " yv-status--ok" : "") }, stLabel(it.status)), " · ", h("span", { class: "yv-code" }, it.id)),
    links.length ? flowDiagram(rows, links, { label: L("Dependencies and reuse", "Залежності й повторне використання") }) : null,
    h("details", { class: "yv-more" }, h("summary", {}, L("Source and version", "Джерело й версія")), h("table", { class: "yv-table" },
      kv(L("Repository", "Репозиторій"), src.repo), kv(L("Branch", "Гілка"), src.branch), kv(L("Commit", "Коміт"), src.commit), kv("PR", (src.pr || []).length ? [].concat(src.pr).join(", ") : null), kv(L("Version", "Версія"), it.version))),
    h("details", { class: "yv-more" }, h("summary", {}, L("Run and test", "Запуск і перевірка")), h("table", { class: "yv-table" },
      kv(L("Can run", "Запуск"), run.can_run), kv(L("How", "Як"), run.how), kv(L("Blocker", "Блокер"), run.blocker),
      kv(L("Test", "Тест"), test.method), kv(L("Result", "Результат"), test.last_result), kv(L("Date", "Дата"), test.date))),
    (it.limitations || []).length ? h("details", { class: "yv-more" }, h("summary", {}, L("Limitations", "Обмеження")), list(it.limitations)) : null,
    (it.evidence || []).length ? h("details", { class: "yv-more" }, h("summary", {}, L("Evidence", "Докази")), list(it.evidence)) : null,
    h("label", { class: "yv-field-label", for: "improve-" + it.id }, L("Order an improvement", "Замовити покращення")),
    Object.assign(txt, { id: "improve-" + it.id }),
    h("button", { class: "yv-btn", style: "margin-top:8px", onclick: async () => {
      if (!txt.value.trim()) return;
      try { const all = (await ownerKV.get("uvt.requests")) || [];
        all.push({ id: "req-" + Date.now().toString(36), at: new Date().toISOString(), kind: "improve", target: it.id, text: txt.value.trim(), status: "waiting", executor: "manual-claude-bridge" });
        await ownerKV.set("uvt.requests", all.slice(-500)); txt.value = ""; ctx.clearDraft();
        res.textContent = L("Saved. Status: waiting for the executor (manual Claude bridge).", "Збережено. Статус: очікує виконавця (ручний міст Claude)."); }
      catch (x) { res.textContent = L("Error: ", "Помилка: ") + x.message; }
    } }, L("Save request", "Зберегти запит")), res].filter(Boolean));
}

// LIVE-001 / PR #37 merged into the tree (LIVE-004): entry to the private YuVi Workspace. Access is checked by Cloudflare Access and the
// Workspace server (owner e-mail list), never by this public file: here is only the link, no private data.
const WORKSPACE_URL = "https://yuvi-workspace.pages.dev/#w";
function workspaceNode() {
  return { id: "workspace", label: L("Private Workspace", "Приватний Workspace"), icon: "key", render: box => box.append(
    h("p", { class: "yv-msg" }, L("All developments, originals, versions and isolated labs. Opens in a new tab; Cloudflare Access asks for the owner e-mail.",
      "Усі розробки, оригінали, версії та ізольовані лабораторії. Відкривається в новій вкладці; Cloudflare Access запитає e-mail власника.")),
    h("a", { class: "yv-btn yv-btn--primary yv-btn--block", href: WORKSPACE_URL, target: "_blank", rel: "noopener noreferrer" },
      L("Open YuVi Workspace", "Відкрити YuVi Workspace"))) };
}

export function ownerTree() {
  return { id: "", label: "YuVi", children: [
    { id: "products", label: L("Products", "Продукти"), icon: "tools", children: async () => {
      const inv = await inventory();
      return [{ id: "pages", label: L("Site pages", "Сторінки сайту"), render: versionsTab }, { id: "specs", label: L("Video specs", "Специфікації відео"), render: specsTab },
        ...(inv ? inv.items.filter(i => i.type === "deployed_function").map(it => itemNode(it, inv)) : [importNode()])];
    } },
    { id: "tech", label: L("Technologies", "Технології"), icon: "cube", children: async () => {
      const inv = await inventory();
      return [{ id: "catalog", label: L("Technology catalog", "Каталог технологій"), render: catalogTab },
        ...(inv ? inv.items.filter(i => i.type === "verified_mechanism").map(it => itemNode(it, inv)) : [importNode()])];
    } },
    { id: "research", label: L("Research", "Дослідження"), icon: "lab", children: [
      invFolder("research", "research", "Research", "Дослідження"), invFolder("experiment", "experiment", "Experiments", "Експерименти"),
      invFolder("rejected_approach", "rejected", "Rejected approaches", "Відхилені підходи")] },
    { id: "dev", label: L("Development", "Розробки"), icon: "code", children: [
      { id: "requests", label: L("Requests", "Запити"), render: requestsTab },
      invFolder("prototype", "prototype", "Prototypes", "Прототипи"), invFolder("open_task", "tasks", "Open tasks", "Відкриті завдання")] },
    workspaceNode(),
  ] };
}
const LEGACY = { catalog: "tech/catalog", requests: "dev/requests", versions: "products/pages", specs: "products/specs" };   // old tab links keep working

export async function mount(root) {
  if (!auth.owner) {
    root.append(h("div", { class: "tool" }, h("p", {}, L("This area is for the owner only.", "Цей розділ лише для власника.")),
      h("a", { class: "btn primary", href: BASE + "account/" }, L("Sign in", "Увійти"))));
    return;
  }
  const old = LEGACY[location.hash.slice(1)]; if (old) history.replaceState(null, "", "#/" + old);
  // the part of the screen covered by fixed bars and buttons at the bottom (phone tab bar, the editor's «Редагувати», preview bar)
  const covered = () => { let top = innerHeight;
    for (const e of document.querySelectorAll(".tabbar, .ed-fab, .yv-vbar")) { const r = e.getBoundingClientRect();
      if (getComputedStyle(e).display !== "none" && r.height && r.top > innerHeight / 2) top = Math.min(top, r.top); }
    return innerHeight - top; };
  const nav = createNav(root, { tree: ownerTree(), title: L("Owner cabinet", "Кабінет власника"), storageKey: "yv.owner.nav", bottomInset: covered,
    labels: L({ back: "Back", home: "Home", prev: "Previous", next: "Next", page: (i, n) => `${i} of ${n}`, loading: "Loading…", error: "Could not open: ",
      empty: "Nothing here yet.", retry: "Try again", scheme: "Scheme of links" }, {}) });
  new MutationObserver(() => nav.layout()).observe(document.body, { childList: true });   // the editor adds «Редагувати» after this tool mounts
  return nav.ready;
}
