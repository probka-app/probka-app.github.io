// Preview start page: picks the variant (default D, the recommended candidate) and the synthetic role; nothing is sent anywhere.
import { variantBar, previewHost } from "/s/assets/ds/variant.js";
const v = new URLSearchParams(location.search).get("yv") || sessionStorage.getItem("yv.variant") || "d";
if (!new URLSearchParams(location.search).get("yv")) { location.replace("?yv=" + v); }
for (const a of document.querySelectorAll("[data-go]")) a.href = a.dataset.go + "?yv=" + v;
for (const b of document.querySelectorAll("[data-as]")) b.addEventListener("click", () => {
  sessionStorage.setItem("pv.mode", JSON.stringify(b.dataset.as)); localStorage.setItem("sb-zgkrtlpgozqjrmxbksld-auth-token", "{}");
  location.href = (b.dataset.as === "owner" ? "/s/owner/" : "/s/account/") + "?yv=" + v; });
fetch("/build.json").then(r => r.ok ? r.json() : null).then(j => { if (j) document.getElementById("build").textContent = `HEAD ${j.commit} · ${j.task}`; }).catch(() => {});
if (!previewHost()) document.querySelector("main").prepend(Object.assign(document.createElement("p"), { className: "yv-err", textContent: "Цей домен не є приватним preview: варіанти вимкнені." }));
const vb = variantBar(true); if (vb) document.body.append(vb);
