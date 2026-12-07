// YuVi Design System — preview switch for the CANDIDATE variants in variants.css (YUVI-DESIGN-IMPLEMENT-001).
// Off by default: nothing changes and nothing is shown unless the address has ?yv=a|b|c|d (the private preview links do).
// The choice lives in sessionStorage of this tab only; it is presentation only and never reaches the server.
const KEY = "yv.variant", ALL = ["a", "b", "c", "d"];
const NAMES = {
  a: ["A · blue button · compact", "A · синя кнопка · компактно"],
  b: ["B · white button · compact", "B · біла кнопка · компактно"],
  c: ["C · blue button · soft", "C · синя кнопка · м'якше"],
  d: ["D · white button · soft", "D · біла кнопка · м'якше"],
};
function read() {
  let v = null;
  try {
    const q = new URLSearchParams(location.search).get("yv");
    if (q && ALL.includes(q.toLowerCase())) { v = q.toLowerCase(); sessionStorage.setItem(KEY, v); }
    else v = sessionStorage.getItem(KEY);
  } catch { /* storage blocked: no variant */ }
  return ALL.includes(v) ? v : null;
}
export const variant = read();
if (variant) document.documentElement.dataset.yvVariant = variant;

// small bar at the top of the page: 4 buttons, current one marked; links keep the variant through sessionStorage
export function variantBar(uk) {
  if (!variant) return null;
  const bar = document.createElement("div");
  bar.className = "yv-vbar"; bar.setAttribute("role", "group"); bar.setAttribute("aria-label", uk ? "Варіант дизайну" : "Design variant");
  for (const k of ALL) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = k.toUpperCase(); b.title = NAMES[k][uk ? 1 : 0];
    b.setAttribute("aria-pressed", String(k === variant));
    b.addEventListener("click", () => { const u = new URL(location.href); u.searchParams.set("yv", k); location.replace(u); });
    bar.append(b);
  }
  const s = document.createElement("span"); s.textContent = NAMES[variant][uk ? 1 : 0]; bar.append(s);
  return bar;
}
