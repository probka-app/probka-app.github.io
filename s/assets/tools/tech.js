// UVT technologies on the site (yuvi.site-tech/v0). The site does NOT carry its own copies of technology packages and does
// not run them itself: it reads /t/active.json, which YuVi Workspace writes at build time (site tree at one commit + /t/),
// lists what is switched on, and links each technology to Workspace's adapter at its permanent address /t/#<id>. The adapter
// opens the current approved version in <iframe sandbox="allow-scripts"> and shows the candidate banner and view code in
// Preview candidate builds. A new version or a rollback is a new Workspace build, not a change of this file (contract Q8).
import { h, L } from "../core.js";

const ACTIVE = "/t/active.json", SCHEMA = "yuvi.site-tech/v0";
const NAMES = { "uvt.mech.gear-crank-viewer": ["Mechanism editor", "Редактор механізму"] };   // display names only; anything else shows its id
const ok = it => it && /^[a-z][a-z0-9.-]{2,80}$/.test(it.id) && /^\d+\.\d+\.\d+$/.test(it.version) && /^[0-9a-f]{64}$/.test(it.manifest_sha256)
  && it.path === "/t/p/" + it.manifest_sha256 + "/" && (it.entry === null || it.entry === "index.html") && ["draft", "experimental"].includes(it.status)
  && it.approved && ["yes", "pending"].includes(it.approved.decision);

function viewerCard(it) {
  const n = NAMES[it.id];
  return h("div", { class: "c-card", "data-tech": it.id },
    h("h3", {}, n ? L(n[0], n[1]) : it.id),
    h("p", { class: "note" }, `${it.id} · ${L("version", "версія")} ${it.version}`),
    h("p", {}, it.summary || ""),
    (it.trust_limits || []).length ? h("ul", {}, it.trust_limits.slice(0, 3).map(t => h("li", { class: "note" }, t))) : null,
    h("span", { class: "badge warn" }, it.status === "draft" ? L("Draft", "Чернетка") : L("Experimental", "Експериментальна")),
    it.approved.decision === "pending" ? h("span", { class: "badge bad", "data-tech-candidate": "" }, L("Candidate, not approved yet", "Кандидат, ще не погоджено")) : null,
    it.entry ? h("p", {}, h("a", { class: "btn primary", "data-tech-open": it.id, href: "/t/#" + encodeURIComponent(it.id) }, L("Open", "Відкрити"))) : null);
}

export async function mount(root) {
  let a = null, why = "";
  try { const r = await fetch(ACTIVE, { cache: "no-store" }); if (r.ok) a = await r.json(); else why = "HTTP " + r.status; } catch (e) { why = e.message; }
  if (!a || a.schema !== SCHEMA || !Array.isArray(a.items)) {
    root.append(h("p", { class: "note", "data-tech-state": "absent" }, L("Technologies are not connected in this build. They appear here after YuVi Workspace adds the owner-approved versions (" + why + ").",
      "У цьому збиранні технології ще не підключені. Вони з'являються тут, коли YuVi Workspace додає погоджені власником версії (" + (why || "невідомий формат") + ").")));
    return;
  }
  const items = a.items.filter(ok);
  root.append(
    h("p", { class: "note", "data-tech-state": "active", "data-tech-count": String(items.length) },
      L(`Set no. ${a.generation} from YuVi Workspace · ${items.length} switched on`, `Набір №${a.generation} від YuVi Workspace · увімкнено: ${items.length}`)),
    items.length ? h("div", { class: "c-grid" }, items.filter(it => it.kind !== "document").map(viewerCard))
      : h("p", { class: "note" }, L("No technologies are switched on.", "Немає увімкнених технологій.")),
    h("p", { class: "note" }, L("Each tool runs isolated from the site: no account data, no network.", "Кожен інструмент працює ізольовано від сайту: без даних акаунта й без мережі.")));
}
