// preview-only: renders the APERTURE symbol catalogue with its own functions; no drawing here (IMPLEMENT-001)
import { homeSvg, sectionSvg, navSvg, serviceSvg, SECTION, NAV, SERVICE } from "/s/assets/ds/symbols.js?v=367803cb65";
const $ = (id) => document.getElementById(id);
const fig = (svg, cap) => `<figure>${svg}<figcaption>${cap}</figcaption></figure>`;
$("sym-home").innerHTML = homeSvg({ products: "#sym-sec", technologies: "#sym-sec", research: "#sym-sec", developments: "#sym-sec", home: "#sym-home", search: "#sym-nav", files: "#sym-nav", account: "#sym-nav" });
$("sym-sec").innerHTML = SECTION.map((s) => [24, 36, 42].map((px) => fig(sectionSvg(s.id, px, s.label), `${s.label} ${px}`)).join("")).join("");
$("sym-nav").innerHTML = NAV.map((n) => fig(navSvg(n.id, 24, true), n.label + " · поточний") + fig(navSvg(n.id, 24, false), n.label)).join("");
$("sym-svc").innerHTML = Object.keys(SERVICE).map((k) => fig(serviceSvg(k, 24), k)).join("");
fetch("/s/assets/ds/DS_VERSION.json").then((r) => r.json()).then((v) => { $("sym-ver").textContent = `DS ${v.version} · канал ${v.channel} · не затверджено для production`; }).catch(() => {});
