// UVT technologies on the site (yuvi.site-tech/v0). The site does NOT carry its own copies of technology packages:
// it reads /t/active.json, which YuVi Workspace writes at build time (site tree at one commit + /t/ prefix), and opens the
// approved package from /t/p/<manifest_sha256>/ in an <iframe sandbox="allow-scripts"> (opaque origin: no cookies, no site
// storage, no network; the hosting applies the package CSP from _headers). A new version or a rollback is a new Workspace
// build, not a change of this file. Nothing here decides which version is shown: only active.json does.
import { h, L } from "../core.js";

const ACTIVE = "/t/active.json", SCHEMA = "yuvi.site-tech/v0";
const NAMES = { "uvt.mech.gear-crank-viewer": ["Mechanism editor", "Редактор механізму"] };   // display names only; anything else shows its id
const ok = it => it && /^[a-z][a-z0-9.-]{2,80}$/.test(it.id) && /^\d+\.\d+\.\d+$/.test(it.version) && /^[0-9a-f]{64}$/.test(it.manifest_sha256)
  && it.path === "/t/p/" + it.manifest_sha256 + "/" && (it.entry === null || it.entry === "index.html") && ["draft", "experimental"].includes(it.status);

function viewerCard(it, open) {
  const n = NAMES[it.id];
  return h("div", { class: "c-card", "data-tech": it.id },
    h("h3", {}, n ? L(n[0], n[1]) : it.id),
    h("p", { class: "note" }, `${it.id} · ${L("version", "версія")} ${it.version}`),
    h("p", {}, it.summary || ""),
    (it.trust_limits || []).length ? h("ul", {}, it.trust_limits.slice(0, 3).map(t => h("li", { class: "note" }, t))) : null,
    h("span", { class: "badge warn" }, it.status === "draft" ? L("Draft", "Чернетка") : L("Experimental", "Експериментальна")),
    it.entry ? h("p", {}, h("button", { type: "button", class: "btn primary", "data-tech-open": it.id, onclick: () => open(it) }, L("Open", "Відкрити"))) : null);
}

export async function mount(root) {
  let a = null, why = "";
  try { const r = await fetch(ACTIVE, { cache: "no-store" }); if (r.ok) a = await r.json(); else why = "HTTP " + r.status; } catch (e) { why = e.message; }
  if (!a || a.schema !== SCHEMA || !Array.isArray(a.items)) {
    root.append(h("p", { class: "note", "data-tech-state": "absent" }, L("Technologies are not connected in this build. They appear here after YuVi Workspace adds the owner-approved versions (" + why + ").",
      "У цьому збиранні технології ще не підключені. Вони з'являються тут, коли YuVi Workspace додає погоджені власником версії (" + (why || "невідомий формат") + ").")));
    return;
  }
  const items = a.items.filter(ok), view = h("section", { class: "c-section", hidden: "" });
  const open = it => {
    const n = NAMES[it.id], src = it.path + it.entry;
    view.hidden = false;
    view.replaceChildren(h("h2", { class: "c-heading" }, (n ? L(n[0], n[1]) : it.id) + " " + it.version),
      h("iframe", { "data-tech-frame": it.id, src, sandbox: "allow-scripts", referrerpolicy: "no-referrer", title: it.id, loading: "lazy",
        style: "width:100%;height:78vh;border:1px solid var(--line);border-radius:12px;background:#000;display:block" }),
      h("p", {}, h("a", { class: "btn", href: src, target: "_blank", rel: "noopener noreferrer" }, L("Full screen", "На весь екран"))),
      h("p", { class: "note" }, L("Runs isolated from the site: no account data, no network. Saving files from inside is not available yet.",
        "Працює ізольовано від сайту: без даних акаунта й без мережі. Зберігати файли зсередини поки не можна.")));
    view.scrollIntoView({ block: "start" });
  };
  root.append(
    h("p", { class: "note", "data-tech-state": "active", "data-tech-count": String(items.length) },
      L(`Set no. ${a.generation} from YuVi Workspace · ${items.length} approved`, `Набір №${a.generation} від YuVi Workspace · погоджених: ${items.length}`)),
    items.length ? h("div", { class: "c-grid" }, items.filter(it => it.kind !== "document").map(it => viewerCard(it, open)))
      : h("p", { class: "note" }, L("No technologies are switched on.", "Немає увімкнених технологій.")),
    view);
}
