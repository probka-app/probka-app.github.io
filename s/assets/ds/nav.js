// YuVi Design System — shared folder navigation (YUVI-DESIGN-NAVIGATION-001). CANDIDATE, part of the existing DS, not a new system.
// Owner rules (Notion YUVI-DESIGN-NAVIGATION-001, 2026-12-07): one screen = one level; a block opens the next level like a folder;
// every nested screen has «Назад» and «Головна» (one tap to the start screen); block-and-line schemes only for real links;
// minimum of extras; going back keeps the previous state, choice and drafts; the last level opens the real tool, which may scroll.
// Plain ES module, no framework, no dependency on the site's core.js, so the owner cabinet, Workspace and micro products can share it.
// Needs ds/tokens.css + ds/components.css (the "navigation" section). Nothing is sent anywhere: state lives in this tab only
// (DOM cache) and in sessionStorage (drafts, page of a level), which the browser clears when the tab is closed.
import { iconSvg } from "./icons.js?v=6fc83677bf";

const mk = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "html") e.innerHTML = v;                      // only used with our own icon SVG strings
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(9)) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
  return e;
};
const icon = name => mk("span", { class: "yv-nav__ico", "aria-hidden": "true", html: iconSvg(name) });
const ss = {
  get(k, d) { try { return JSON.parse(sessionStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode / quota: the DOM cache still keeps state */ } },
};
const keyOf = path => path.map(encodeURIComponent).join("/");
const FIELD = "input,textarea,select";
const draftable = f => !f.closest("[data-nav-nodraft]") && !(f.matches("input") && /^(password|file|hidden|submit|button|reset|image)$/i.test(f.type));

/**
 * createNav(root, opts) — mounts the navigation into `root` and returns a small controller.
 * opts.tree        root node. Node: { id, label, icon?, hint?, children?: Node[] | (ctx) => Node[] | Promise<Node[]>,
 *                  render?: (box, ctx) => void|Promise (last level), layout?: "flow", rows?: string[][], links?: [from, to][] }
 * opts.storageKey  sessionStorage prefix (one per app), default "yv.nav"
 * opts.labels      { back, home, prev, next, page(i, n), loading, error, empty, retry, scheme }
 * opts.bottomInset () => px covered at the bottom of the viewport (fixed tab bar …), default 0; call controller.layout() when it changes
 * opts.hash        keep the level in location.hash (default true); the hash is "#/<id>/<id>"
 */
export function createNav(root, opts) {
  const tree = opts.tree, SK = opts.storageKey || "yv.nav", useHash = opts.hash !== false;
  const T = { back: "Назад", home: "Головна", prev: "Попередні", next: "Наступні", page: (i, n) => `${i} з ${n}`, loading: "Завантаження…",
    error: "Не вдалося відкрити: ", empty: "Тут поки нічого немає.", retry: "Спробувати ще", scheme: "Схема зв’язків", ...(opts.labels || {}) };
  const kids = new Map();                                        // key -> Promise<Node[]> (dynamic children are read once per session)
  const screens = new Map();                                     // key -> { el, scroll, focusId, page }
  const pages = ss.get(SK + ".pages", {});
  let cur = null, seq = 0;

  const backBtn = mk("button", { type: "button", class: "yv-nav__btn", "aria-label": T.back, title: T.back, onclick: () => back() }, icon("back"));
  const homeBtn = mk("button", { type: "button", class: "yv-nav__btn", "aria-label": T.home, title: T.home, onclick: () => home() }, icon("home"));
  const titleEl = mk("h1", { class: "yv-nav__title", tabindex: "-1" });
  const live = mk("p", { class: "yv-sr", "aria-live": "polite" });
  const body = mk("div", { class: "yv-nav__body" });
  const nav = mk("section", { class: "yv-nav", "aria-label": opts.title || tree.label },
    mk("div", { class: "yv-nav__bar" }, backBtn, titleEl, homeBtn), live, body);
  root.append(nav);

  function childrenOf(node, key, chain) {
    if (Array.isArray(node.children)) return Promise.resolve(node.children);
    if (typeof node.children !== "function") return Promise.resolve([]);
    if (!kids.has(key)) kids.set(key, Promise.resolve().then(() => node.children(ctxFor(chain))).then(a => Array.isArray(a) ? a : [])
      .catch(e => { kids.delete(key); throw e; }));
    return kids.get(key);
  }
  async function resolve(path) {                               // walks the tree; an unknown id stops at the deepest valid level
    const chain = [tree];
    for (let i = 0; i < path.length; i++) {
      const node = chain[chain.length - 1];
      let list; try { list = await childrenOf(node, keyOf(path.slice(0, i)), chain.slice()); } catch { break; }
      const next = list.find(c => c.id === path[i]); if (!next) break;
      chain.push(next);
    }
    return chain;
  }
  const pathFromHash = () => !useHash ? [] : location.hash.startsWith("#/") ? location.hash.slice(2).split("/").filter(Boolean).map(s => { try { return decodeURIComponent(s); } catch { return s; } }) : [];

  function ctxFor(chain) {
    const path = chain.slice(1).map(n => n.id), key = keyOf(path);
    return {
      path, key, node: chain[chain.length - 1], labels: T,
      open: (p) => go(Array.isArray(p) ? p : [...path, p], { dir: 1 }),
      back, home,
      refresh: (k = key) => { kids.delete(k); screens.delete(k); if (cur && cur.key === k) go(cur.path, { mode: "replace", dir: 0 }); },
      clearDraft: () => { const d = ss.get(SK + ".drafts", {}); delete d[key]; ss.set(SK + ".drafts", d); },
    };
  }

  // ---- screens ----
  function blockFor(node, onOpen) {
    return mk("button", { type: "button", class: "yv-nav__block" + (node.icon ? " yv-nav__block--ico" : ""), "data-nav-id": node.id, onclick: onOpen },
      node.icon ? icon(node.icon) : null, mk("span", { class: "yv-nav__label" }, node.label),
      node.hint != null && node.hint !== "" ? mk("span", { class: "yv-nav__hint" }, node.hint) : null);
  }
  function layoutFolder(scr) {                                  // fit one screen: rows that fit the visible area; the rest go to pages
    const { list, grid, pager, key } = scr; if (!grid.isConnected) return;
    const w = nav.clientWidth, cols = w < 300 ? 1 : w >= 600 && innerHeight < 500 ? 4 : 2;   // landscape phone: one row of 4
    grid.style.setProperty("--yv-nav-cols", cols);
    const gap = parseFloat(getComputedStyle(grid).rowGap) || 12, minH = parseFloat(getComputedStyle(nav).getPropertyValue("--yv-nav-block")) || 64, maxH = 112;
    const bottom = (opts.bottomInset ? opts.bottomInset() : 0) + 16, pagerH = 44 + 12;
    const top = grid.getBoundingClientRect().top + scrollY;                   // document position: the same answer when the page is scrolled
    const avail = Math.max(minH, innerHeight - top - bottom);
    let rows = Math.max(1, Math.floor((avail + gap) / (minH + gap))), per = rows * cols, room = avail;
    if (list.length > per) { rows = Math.max(1, Math.floor((avail - pagerH + gap) / (minH + gap))); per = rows * cols; room = avail - pagerH; }   // keep room for the pager
    const used = Math.min(rows, Math.ceil(Math.min(list.length, per) / cols));
    const rowH = Math.max(minH, Math.min(maxH, Math.floor((room - (used - 1) * gap) / used)));       // blocks grow to fill, never below 64 px
    grid.style.gridAutoRows = rowH + "px";
    const n = Math.max(1, Math.ceil(list.length / per));
    const p = Math.min(pages[key] || 0, n - 1); pages[key] = p; ss.set(SK + ".pages", pages);
    grid.replaceChildren(...list.slice(p * per, p * per + per).map(c => blockFor(c, () => go([...scr.path, c.id], { dir: 1 }))));
    if (n > 1) {
      const move = d => { pages[key] = Math.min(n - 1, Math.max(0, p + d)); ss.set(SK + ".pages", pages); layoutFolder(scr);
        live.textContent = T.page(pages[key] + 1, n); };
      pager.hidden = false;
      pager.replaceChildren(
        mk("button", { type: "button", class: "yv-btn", disabled: p === 0, onclick: () => move(-1) }, T.prev),
        mk("span", { "aria-hidden": "true" }, T.page(p + 1, n)),
        mk("button", { type: "button", class: "yv-btn", disabled: p === n - 1, onclick: () => move(1) }, T.next));
    } else { pager.hidden = true; pager.replaceChildren(); }
  }
  async function buildScreen(chain, path, key) {
    const node = chain[chain.length - 1], ctx = ctxFor(chain);
    const el = mk("div", { class: "yv-nav__screen", "data-nav-key": key });
    if (node.render) {                                          // last level: the real tool; it may scroll
      const box = mk("div", { class: "yv-nav__leaf" }); el.append(box);
      box.append(mk("p", { class: "yv-msg" }, T.loading));
      try { box.replaceChildren(); await node.render(box, ctx); }
      catch (e) { box.replaceChildren(mk("p", { class: "yv-err", role: "alert" }, T.error + (e?.message || e))); }
      restoreDrafts(box, key); watchDrafts(box, key);
      return { el };
    }
    let list;
    try { list = await childrenOf(node, key, chain); }
    catch (e) {
      el.append(mk("p", { class: "yv-err", role: "alert" }, T.error + (e?.message || e)),
        mk("button", { type: "button", class: "yv-btn", onclick: () => ctx.refresh() }, T.retry));
      return { el, transient: true };
    }
    if (!list.length) { el.append(mk("p", { class: "yv-msg" }, T.empty)); return { el }; }
    if (node.layout === "flow" && node.rows) {
      const by = new Map(list.map(c => [c.id, c]));
      const rows = node.rows.map(r => r.map(id => by.get(id)).filter(Boolean).map(c => ({ id: c.id, label: c.label, onOpen: () => go([...path, c.id], { dir: 1 }) })));
      el.append(flowDiagram(rows, node.links || [], { label: T.scheme }));
      return { el };
    }
    const grid = mk("div", { class: "yv-nav__grid" }), pager = mk("div", { class: "yv-nav__pager", hidden: true });
    el.append(grid, pager);
    return { el, list, grid, pager, key, path, folder: true };
  }

  // ---- drafts: every field of a last-level tool is mirrored to sessionStorage, restored after a reload ----
  function fieldKey(f, box) { return f.name || f.id || f.tagName + "#" + [...box.querySelectorAll(FIELD)].indexOf(f); }
  function watchDrafts(box, key) {
    const save = e => { const f = e.target; if (!f.matches?.(FIELD) || !draftable(f)) return;
      const d = ss.get(SK + ".drafts", {}); (d[key] ||= {})[fieldKey(f, box)] = f.matches("[type=checkbox],[type=radio]") ? !!f.checked : f.value;
      ss.set(SK + ".drafts", d); };
    box.addEventListener("input", save); box.addEventListener("change", save);
  }
  function restoreDrafts(box, key) {
    const d = ss.get(SK + ".drafts", {})[key]; if (!d) return;
    for (const f of box.querySelectorAll(FIELD)) {
      if (!draftable(f)) continue; const k = fieldKey(f, box); if (!(k in d)) continue;
      if (f.matches("[type=checkbox],[type=radio]")) f.checked = !!d[k];
      else if (!f.value) f.value = d[k]; else continue;
      f.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  // ---- navigation ----
  async function go(path, { mode = "push", dir = 1, focus = true } = {}) {
    const my = ++seq;
    const chain = await resolve(path); if (my !== seq) return;
    path = chain.slice(1).map(n => n.id); const key = keyOf(path), node = chain[chain.length - 1];
    if (cur) {                                                  // keep the screen we leave: scroll, focused block, fields
      const old = screens.get(cur.key);
      if (old) { old.scroll = scrollY; const a = document.activeElement?.closest?.("[data-nav-id]"); if (a && old.el.contains(a)) old.focusId = a.dataset.navId; }
    }
    let scr = screens.get(key);
    if (!scr) {
      body.replaceChildren(mk("p", { class: "yv-msg" }, T.loading));
      scr = await buildScreen(chain, path, key); if (my !== seq) return;
      if (!scr.transient) screens.set(key, scr);
    }
    const prevKey = cur?.key; cur = { path, key, node };
    if (useHash) {
      const url = "#/" + key, st = { yvNav: SK, key, prev: prevKey ?? null };
      if (mode === "push" && location.hash !== url) history.pushState(st, "", url);
      else if (mode !== "pop") history.replaceState(st, "", url);
    }
    titleEl.textContent = node.label;
    const atRoot = path.length === 0;
    for (const b of [backBtn, homeBtn]) { b.setAttribute("aria-disabled", String(atRoot)); b.tabIndex = atRoot ? -1 : 0; }
    nav.classList.toggle("yv-nav--root", atRoot);
    scr.el.classList.remove("yv-nav--in-fwd", "yv-nav--in-back"); void scr.el.offsetWidth;
    if (dir) scr.el.classList.add(dir > 0 ? "yv-nav--in-fwd" : "yv-nav--in-back");
    body.replaceChildren(scr.el);
    if (scr.folder) layoutFolder(scr);
    scrollTo(0, dir < 0 ? (scr.scroll || 0) : 0);
    if (focus) {
      const back = dir < 0 && scr.focusId && [...scr.el.querySelectorAll("[data-nav-id]")].find(b => b.dataset.navId === scr.focusId);
      (back || titleEl).focus({ preventScroll: true });
    }
    opts.onChange?.(ctxFor(chain));
  }
  function back() {
    if (!cur || !cur.path.length) return;
    const parent = cur.path.slice(0, -1);
    if (useHash && history.state?.yvNav === SK && history.state.prev === keyOf(parent)) history.back();   // the real previous screen
    else go(parent, { mode: "replace", dir: -1 });
  }
  function home() { if (cur && cur.path.length) go([], { mode: "push", dir: -1 }); }

  const onPop = () => { const p = pathFromHash(); go(p, { mode: "pop", dir: p.length < (cur?.path.length || 0) ? -1 : 1 }); };
  let rt; const onResize = () => { clearTimeout(rt); rt = setTimeout(() => { const s = cur && screens.get(cur.key); if (s?.folder) layoutFolder(s); }, 80); };
  if (useHash) addEventListener("popstate", onPop);
  addEventListener("resize", onResize);
  const ready = go(pathFromHash(), { mode: "replace", dir: 0, focus: false });
  return { go: (p, o) => go(p, o), back, home, ready, layout: onResize, get path() { return cur?.path || []; },
    destroy() { removeEventListener("popstate", onPop); removeEventListener("resize", onResize); nav.remove(); } };
}

/**
 * flowDiagram(rows, links, { label }) — a simple scheme of blocks and lines for REAL links only (dependencies, process order).
 * rows:  [[{ id, label, onOpen?, current? }]] top to bottom; a node with onOpen is a button and opens its level.
 * links: [[fromId, toId]] — a line is drawn only for a listed link; nothing is drawn between unlinked blocks.
 * The lines are decoration for sighted users; the same links are listed as text for screen readers.
 */
export function flowDiagram(rows, links, { label = "Схема зв’язків" } = {}) {
  const names = new Map(rows.flat().map(n => [n.id, n.label]));
  const real = links.filter(([a, b]) => names.has(a) && names.has(b) && a !== b);
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "yv-flow__lines");
  const box = mk("div", { class: "yv-flow", role: "group", "aria-label": label }, svg,
    rows.map(r => mk("div", { class: "yv-flow__row" }, r.map(n => n.onOpen
      ? mk("button", { type: "button", class: "yv-flow__node", "data-nav-id": n.id, "data-flow-id": n.id, onclick: n.onOpen }, n.label)
      : mk("div", { class: "yv-flow__node" + (n.current ? " yv-flow__node--current" : ""), "data-flow-id": n.id, "aria-current": n.current ? "true" : null }, n.label)))),
    real.length ? mk("ul", { class: "yv-sr" }, real.map(([a, b]) => mk("li", {}, `${names.get(a)} → ${names.get(b)}`))) : null);
  const draw = () => {
    if (!box.isConnected) return;
    const o = box.getBoundingClientRect(); svg.setAttribute("viewBox", `0 0 ${o.width} ${o.height}`);
    const at = id => box.querySelector(`[data-flow-id="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    svg.replaceChildren(...real.map(([a, b]) => {
      const A = at(a), B = at(b); if (!A || !B) return null;
      const down = B.top >= A.bottom;
      const x1 = A.left + A.width / 2 - o.left, y1 = (down ? A.bottom : A.top) - o.top, x2 = B.left + B.width / 2 - o.left, y2 = (down ? B.top : B.bottom) - o.top;
      const m = (y1 + y2) / 2, p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", `M${x1} ${y1}V${m}H${x2}V${y2}`); p.dataset.link = `${a}>${b}`; return p;
    }).filter(Boolean));
  };
  if (typeof ResizeObserver !== "undefined") new ResizeObserver(draw).observe(box);
  requestAnimationFrame(draw);
  return box;
}
