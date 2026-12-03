// Owner cabinet (private). Everything here reads/writes the existing owner-only store (owner_kv RPCs, server checks is_owner()).
// Nothing private is shipped in this public file: private content lives in the owner's database rows.
import { h, t, L, BASE, auth, ownerKV, updateKV, download, svg, contrastAudit, mergeGlobal, MIN_CONTRAST, replaceGlobal, loadVersion, designHistory, versionsBefore, settle } from "../core.js";
import { cleanGlobal } from "../patch.js";
import { itemCard, badge, STATUS } from "./catalog.js";
import { run, TESTS } from "./selftest.js";

export const PAGES = ["home", "tools", "photo", "audio", "thumbnail", "motion", "catalog", "gallery", "account", "owner"];
const when = s => s ? new Date(s).toLocaleString() : "—";

async function catalogTab(box) {
  const pub = await (await fetch(BASE + "data/catalog.json", { cache: "no-cache" })).json();
  let priv = null; try { priv = await ownerKV.get("uvt.catalog.v1"); } catch {}
  const file = h("input", { type: "file", accept: "application/json", style: "display:none", onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (!Array.isArray(j.items)) throw new Error("items[] missing"); await ownerKV.set("uvt.catalog.v1", j); catalogTab(box); }
    catch (x) { alertBox.replaceChildren(svg("x"), " " + x.message); alertBox.className = "note res bad"; }
  } });
  const alertBox = h("p", { class: "note", role: "status" });
  const items = priv?.items || pub.items; const counts = {};
  for (const i of items) counts[i.status] = (counts[i.status] || 0) + 1;
  let q = "", st = "all"; const grid = h("div", { class: "c-grid" });
  const draw = () => grid.replaceChildren(...items.filter(i => (st === "all" || i.status === st) && (!q || JSON.stringify(i).toLowerCase().includes(q))).slice(0, 300).map(i => itemCard(i, { owner: true })));
  box.replaceChildren(
    priv ? h("p", { class: "note" }, L(`Private catalog v${priv.version || "?"}: ${items.length} items, updated ${when(priv.updated)}.`, `Приватний каталог v${priv.version || "?"}: ${items.length} позицій, оновлено ${when(priv.updated)}.`))
      : h("p", { class: "note" }, L("The private catalog is not in your store yet. Showing the public part. Import the file catalog_private.json from the project files (it stays private in your account):",
          "Приватного каталогу ще немає у вашому сховищі. Показано публічну частину. Імпортуйте файл catalog_private.json з файлів проєкту (він лишається приватним у вашому акаунті):")),
    h("div", { class: "c-row" }, h("label", { class: "btn", style: "display:inline-flex;align-items:center" }, file, L("Import catalog file", "Імпортувати файл каталогу"))), alertBox,
    h("div", { class: "c-row", style: "margin:8px 0" }, Object.entries(counts).map(([k, n]) => h("span", {}, badge(k), " ", n))),
    h("input", { type: "search", placeholder: L("Search…", "Пошук…"), style: "width:100%;background:var(--field);border:1px solid var(--control-line);border-radius:12px;padding:10px 12px;margin:8px 0",
      oninput: e => { q = e.target.value.toLowerCase(); draw(); } }),
    h("select", { style: "width:100%;margin-bottom:12px;background:var(--field);border:1px solid var(--control-line);border-radius:12px;padding:10px", onchange: e => { st = e.target.value; draw(); } },
      h("option", { value: "all" }, L("All statuses", "Усі статуси")), Object.keys(STATUS).map(k => h("option", { value: k }, L(STATUS[k][1], STATUS[k][2])))),
    grid);
  draw();
}

async function requestsTab(box) {
  const list = ((await ownerKV.get("uvt.requests")) || []).slice().reverse();
  const txt = h("textarea", { placeholder: L("Describe a new feature or research task…", "Опишіть нову функцію чи дослідницьке завдання…") });
  const kind = h("select", { style: "background:var(--field);border:1px solid var(--control-line);border-radius:12px;padding:10px" },
    [["feature", L("New feature", "Нова функція")], ["research", L("Research", "Дослідження")], ["design", L("Design", "Дизайн")]].map(([v, l]) => h("option", { value: v }, l)));
  const save = async (all) => { await ownerKV.set("uvt.requests", all);   /* no truncation */ requestsTab(box); };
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

// R5 (A4-L-4): the newest page of versions; older ones a page at a time on request (only the objects that hold them).
function versionTable(p, rec, list, row) {
  const tb = h("table", { class: "table" }, list.map(row));
  let next = rec.versions_next; if (next == null) return tb;
  const shown = new Set(list.map(x => x.v));
  const more = h("button", { class: "btn", style: "margin-top:6px", onclick: async () => {
    more.disabled = true;
    try { const r = await versionsBefore("uvt.page." + p, next); tb.append(...r.items.filter(x => !shown.has(x.v)).map(row)); next = r.next; if (next == null) more.remove(); else more.disabled = false; }
    catch (e) { more.replaceWith(h("p", { class: "err" }, e.message)); }
  } }, L("Older versions", "Старіші версії"));
  return h("div", {}, tb, more);
}
async function versionsTab(box) {
  const rows = [];
  for (const p of PAGES) {
    let rec = null; try { rec = await ownerKV.get("uvt.page." + p); } catch {}
    const vs = rec?.versions || [];
    // re-read right before writing (audit MEDIUM-5): never write back a record that another tab has changed since
    // S-M2: read-modify-write with compare-and-set where the journal is installed (re-read and re-apply on a conflict)
    const set = async (patch, why) => { await updateKV("uvt.page." + p, now => ({ ...(now || { versions: [] }), ...patch }), why || `cabinet change of page ${p}`); versionsTab(box); };
    // R5 (A4-L-8): a write whose reply was lost is shown as "not confirmed yet" with a button that asks again (same request)
    const failed = (el, prefix, err) => el?.append(h("p", { class: "note res " + (err?.pending ? "warn" : "bad"), role: "status" }, svg(err?.pending ? "info" : "x"), " ", prefix + (err.message || err),
      err?.pending ? h("button", { class: "btn", style: "margin-left:8px", onclick: async ev => { ev.target.disabled = true;
        try { const r = await settle(err); ev.target.closest("p").replaceChildren(r === "committed" ? L("Saved.", "Збережено.") : r === "retry" ? L("Part of it was stored, but not the change itself yet: repeat the action.", "Частину даних збережено, але саму зміну ще ні: повторіть дію.") : L("Changed elsewhere meanwhile; reopen and try again.", "Змінено в іншому місці; відкрийте ще раз і повторіть.")); if (r === "committed") versionsTab(box); }
        catch (x) { ev.target.disabled = false; ev.target.closest("p").lastChild.before(" · " + (x.message || x) + " "); } } }, L("Check again", "Перевірити ще раз")) : null));
    rows.push(h("div", { class: "tool", style: "margin-bottom:10px" }, h("h3", { style: "margin:0 0 6px" }, p),
      h("p", { class: "note" }, rec ? L(`Approved: v${rec.approved ?? "—"} · versions: ${rec.versions_total ?? vs.length} · draft: ${rec.draft ? "yes" : "no"}`, `Затверджено: v${rec.approved ?? "—"} · версій: ${rec.versions_total ?? vs.length} · чернетка: ${rec.draft ? "так" : "ні"}`)
        : L("Public version only (no private versions yet).", "Лише публічна версія (приватних ще немає).")),
      vs.length ? versionTable(p, rec, vs.slice().reverse(), v => h("tr", {}, h("td", {}, "v" + v.v + (v.v === rec.approved ? " ✓" : "")), h("td", {}, when(v.at)), h("td", {}, v.note || ""),
        h("td", {}, v.v !== rec.approved ? h("button", { class: "btn", onclick: async e => {
          try { v = await loadVersion("uvt.page." + p, v); }                 // R3-H1: older versions are fetched on demand
          catch (err) { e.target.closest(".tool").append(h("p", { class: "note res bad", role: "status" }, svg("x"), " ", L("Not rolled back: ", "Не повернуто: ") + (err.message || err))); return; }
          const bad = await rollbackAudit(p, v); if (bad) { e.target.closest(".tool").append(h("p", { class: "note res warn", role: "status" }, svg("info"), " ", bad)); return; }
          if (v.global) {                                                     // keep the replaced global design (audit MEDIUM-4): append-only snapshots
            try { await replaceGlobal(cleanGlobal(v.global), `before rollback of ${p} to v${v.v}`); }
            catch (err) { failed(e.target.closest(".tool"), err?.pending ? L("The design of all pages may have changed; the page version was not set: ", "Дизайн усіх сторінок міг змінитися; версію сторінки не встановлено: ") : L("Not rolled back: ", "Не повернуто: "), err); return; }   // A5-L-3
          }
          try { await set({ approved: v.v, draft: null }); }                 // R4 audit A4-L-7: a failed second write is shown, not swallowed
          catch (err) { failed(e.target.closest(".tool"), L("The design of all pages was restored, but the page version was not: ", "Дизайн усіх сторінок повернуто, але версію сторінки — ні: "), err); } } }, L("Roll back to this", "Повернути цю") + (v.global || v.global_sha ? L(" (incl. design of all pages)", " (разом із дизайном усіх сторінок)") : "")) : null,
          h("button", { class: "btn", onclick: async () => download(new Blob([JSON.stringify((await loadVersion("uvt.page." + p, v)).spec, null, 1)], { type: "application/json" }), `${p}.json`) }, L("Export", "Експорт"))))) : null,
      h("div", { class: "c-row", style: "margin-top:6px" }, h("a", { class: "btn", style: "display:inline-flex;align-items:center", href: BASE + pagePath(p) }, L("Open page", "Відкрити сторінку")),
        rec?.draft ? h("button", { class: "btn", onclick: () => set({ draft: null }) }, L("Discard draft", "Скасувати чернетку")) : null)));
  }
  box.replaceChildren(h("p", { class: "note" }, L("Approved versions are visible only to you. Publishing to everyone goes through a release check (a separate pull request), never directly from the editor.",
    "Затверджені версії бачите лише ви. Публікація для всіх іде через релізну перевірку (окремий pull request), ніколи напряму з редактора.")), await globalSection(() => versionsTab(box)), ...rows);
}

// Global design history (PILOT-001-R2): every replaced global design is kept in uvt.global.history (append-only, never cut).
// Restoring one audits every page in both languages first and keeps the design it replaces, so a restore is reversible.
const gText = g => { const tk = Object.entries(g?.tokens || {}).map(([k, v]) => `${k}=${v}`), ts = Object.entries(g?.typeStyles || {}).map(([k, v]) => `${k}{${Object.entries(v).map(([a, b]) => a + ":" + b).join(", ")}}`); return [...tk, ...ts].join(" · ") || L("default design", "стандартний дизайн"); };
async function globalSection(refresh) {
  let cur = null, hist = [], total = 0, next = null, err = null;
  // R3-H1: the history is read a page at a time (20 designs), never all at once
  try { cur = await ownerKV.get("uvt.global"); ({ items: hist, total, next } = await designHistory({ limit: globalSection.more || 20 })); } catch (e) { err = e.message; }
  const out = h("div", { class: "tool", style: "margin-bottom:10px", "data-global-history": "" }, h("h3", { style: "margin:0 0 6px" }, L("Design of all pages", "Дизайн усіх сторінок")));
  if (err) { out.append(h("p", { class: "note res warn" }, svg("info"), " ", L("Could not read the global design: ", "Не вдалося прочитати глобальний дизайн: ") + err)); return out; }
  out.append(h("p", { class: "note" }, L("Now: ", "Зараз: ") + gText(cur)),
    h("p", { class: "note" }, L(`Earlier designs kept: ${total}.`, `Збережено попередніх дизайнів: ${total}.`) + (hist.length < total ? L(` Showing the latest ${hist.length}.`, ` Показано останні ${hist.length}.`) : "")));
  // stacked rows, not a table: long design descriptions must wrap on a 390 px phone (no horizontal scroll)
  if (hist.length) out.append(h("div", {}, hist.map((x, i) => [x, i]).map(([x, i]) => h("div", { style: "border-top:1px solid var(--line,#292929);padding:8px 0;overflow-wrap:anywhere" },
    h("p", { class: "note", style: "margin:0" }, when(x.at) + " · " + (x.reason || "")), h("p", { style: "margin:4px 0" }, gText(x.global)),
    h("div", {}, h("button", { class: "btn", "data-restore-global": String(total - 1 - i) /* chronological: 0 = oldest */, onclick: async e => {
      const g = cleanGlobal(x.global), bad = await rollbackAudit(null, { global: g });          // A-L3: refused values are not restored
      if (bad) { e.target.closest(".tool").append(h("p", { class: "note res warn", role: "status" }, svg("info"), " ", bad)); return; }
      try { await replaceGlobal(g, `before restoring the design of ${x.at}`); refresh(); }
      catch (err) { e.target.closest(".tool").append(h("p", { class: "note res bad", role: "status" }, svg("x"), " ", L("Not restored: ", "Не відновлено: ") + (err.message || err))); }
    } }, L("Restore", "Відновити")))))));
  if (hist.length < total) out.append(h("button", { class: "btn", "data-more-history": "", onclick: () => { globalSection.more = (globalSection.more || 20) + 20; refresh(); } }, L("Show more", "Показати ще")));
  return out;
}
// Rolling back restores a page AND the global design saved with that version, so every page is audited first:
// the rollback may not create a text/background pair below 4.5:1 that the pages do not already have now.
// fail closed (audit NEW-D): a page whose record cannot be read cannot be vouched for, so the rollback is refused
async function ownerView(p) {
  const rec = await ownerKV.get("uvt.page." + p);
  const pick = rec?.draft || (rec?.versions || []).find(x => x.v === rec.approved)?.spec; if (pick?.components) return pick;
  const r = await fetch(BASE + "specs/" + p + ".json"); if (!r.ok) throw new Error(p + ": " + r.status); return r.json();
}
export async function rollbackAudit(page, v) {
  let gNow; try { gNow = await ownerKV.get("uvt.global"); }                               // fail closed (audit NEW-E)
  catch (e) { return L(`Not rolled back: the global design could not be read for the contrast check (${e.message}).`, `Не повернуто: не вдалося прочитати глобальний дизайн для перевірки контрасту (${e.message}).`); }
  const gNew = v.global || gNow, key = f => [f.lang, f.cid, f.text, f.fg, f.bg].join("|");
  for (const p of (v.global ? PAGES : [page])) {
    let cur; try { cur = await ownerView(p); }
    catch (e) { return L(`Not rolled back: page “${p}” could not be read for the contrast check (${e.message}).`, `Не повернуто: не вдалося прочитати сторінку «${p}» для перевірки контрасту (${e.message}).`); }
    const before = new Set(contrastAudit(mergeGlobal(cur, gNow)).map(key));
    const fresh = contrastAudit(mergeGlobal(p === page ? v.spec : cur, gNew)).filter(f => !before.has(key(f)));
    if (fresh.length) { const f = fresh.sort((a, b) => a.r - b.r)[0];
      const lg = (f.lang || "").toUpperCase();
      return L(`Not rolled back: contrast ${f.r}:1 < ${MIN_CONTRAST}:1 on page “${p}”, ${lg} version (“${f.text}”, ${f.fg} on ${f.bg}).`, `Не повернуто: контраст ${f.r}:1 < ${MIN_CONTRAST}:1 на сторінці «${p}», версія ${lg} («${f.text}», ${f.fg} на ${f.bg}).`); }
  }
  return null;
}
export const pagePath = p => ({ home: "", tools: "tools/", photo: "tools/photo/", audio: "tools/audio/", thumbnail: "tools/thumbnail/", motion: "tools/motion/" })[p] ?? p + "/";

function economicsTab(box) {
  const ops = [["photo", L("Photo export", "Експорт фото")], ["audio", L("Audio trim", "Обрізка аудіо")], ["thumbnail", L("Thumbnail check", "Перевірка обкладинки")], ["motion", L("Photo → clip", "Фото → кліп")]];
  const n = h("input", { type: "number", value: 1000, min: 0, style: "width:120px" }), price = h("input", { type: "number", value: 0, min: 0, step: 0.01, style: "width:120px" });
  const out = h("p", {}); const calc = () => { out.textContent = L("Mock revenue: $", "Макетний дохід: $") + (n.valueAsNumber * price.valueAsNumber || 0).toFixed(2) + L(" · our compute cost: $0 (runs on the user's device)", " · наші витрати на обчислення: $0 (працює на пристрої користувача)"); };
  n.oninput = price.oninput = calc; calc();
  box.replaceChildren(
    h("p", { class: "badge warn", style: "font-size:14px" }, L("MOCK / SANDBOX. Not approved prices. No real payments are created here.", "МАКЕТ / ПІСОЧНИЦЯ. Ціни не затверджені. Реальні платежі тут не створюються.")),
    h("table", { class: "table" }, h("tr", {}, h("th", {}, L("Operation", "Операція")), h("th", {}, L("Where it runs", "Де виконується")), h("th", {}, L("Our cost per run", "Наші витрати за запуск")), h("th", {}, L("Free limit", "Безкоштовний ліміт"))),
      ops.map(([, name]) => h("tr", {}, h("td", {}, name), h("td", {}, L("user's device", "пристрій користувача")), h("td", {}, "$0"), h("td", {}, L("unlimited", "без ліміту"))))),
    h("p", { class: "note" }, L("Finance rules come from your approved requirements and are not changed here.", "Фінансові правила — з ваших затверджених вимог; тут вони не змінюються.")),
    h("h3", {}, L("Sandbox calculator", "Калькулятор-пісочниця")),
    h("div", { class: "c-row" }, h("label", {}, L("Operations / month ", "Операцій / місяць "), n), h("label", {}, L("Mock price, $ ", "Макетна ціна, $ "), price)), out);
}

function testsTab(box) {
  const tb = h("table", { class: "table" });
  const go = async () => {
    tb.replaceChildren(h("tr", {}, h("th", {}, L("Test", "Тест")), h("th", {}, L("Result", "Результат")), h("th", {}, "ms")));
    for (const k of Object.keys(TESTS)) { const tr = h("tr", {}, h("td", {}, k), h("td", {}, "…"), h("td", {})); tb.append(tr); const r = await run(k);
      tr.children[1].replaceChildren(h("span", { class: "res " + (r.ok ? "ok" : r.skipped ? "warn" : "bad") }, svg(r.ok ? "check" : r.skipped ? "info" : "x"), " " + r.detail)); tr.children[2].textContent = r.ms; }
  };
  box.replaceChildren(h("p", { class: "note" }, L("Runs the real tool code on generated input in this browser. On your iPhone this is the real-device check.", "Запускає справжній код інструментів на згенерованих даних у цьому браузері. На вашому iPhone це перевірка на реальному пристрої.")),
    h("button", { class: "btn primary", onclick: go }, L("Run all self-tests", "Запустити всі самоперевірки")), tb);
}

export async function mount(root) {
  if (!auth.owner) {
    root.append(h("div", { class: "tool" }, h("p", {}, L("This area is for the owner only.", "Цей розділ лише для власника.")),
      h("a", { class: "btn primary", style: "display:inline-flex;align-items:center", href: BASE + "account/" }, L("Sign in", "Увійти"))));
    return;
  }
  const TABS = [["catalog", L("Technologies", "Технології"), catalogTab], ["requests", L("Requests", "Запити"), requestsTab], ["versions", L("Versions", "Версії"), versionsTab],
    ["tests", L("Testing", "Тестування"), testsTab], ["economics", L("Economics (mock)", "Економіка (макет)"), economicsTab]];
  const box = h("div", { style: "margin-top:14px" });
  const seg = h("div", { class: "seg", role: "tablist" });
  const open = k => { const tab = TABS.find(x => x[0] === k) || TABS[0]; for (const b of seg.children) b.setAttribute("aria-pressed", String(b.dataset.k === tab[0]));
    history.replaceState(null, "", "#" + tab[0]); box.replaceChildren(h("p", { class: "note" }, L("Loading…", "Завантаження…")));
    Promise.resolve(tab[2](box)).catch(e => box.replaceChildren(h("p", { class: "err" }, e.message))); };
  for (const [k, label] of TABS) { const b = h("button", { type: "button", "data-k": k, onclick: () => open(k) }, label); seg.append(b); }
  root.append(h("p", { class: "note" }, L("Tip: on any page, tap Edit to change the design or give a text command.", "Порада: на будь-якій сторінці натисніть «Редагувати», щоб змінити дизайн або дати текстову команду.")), seg, box);
  open(location.hash.slice(1));
  addEventListener("hashchange", () => open(location.hash.slice(1)));
}
