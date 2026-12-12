// Preview start page: Design System D only (LEGACY-REMOVE-001: comparison variants and their URL switch removed) and the synthetic role; nothing is sent anywhere.
for (const a of document.querySelectorAll("[data-go]")) a.href = a.dataset.go;
for (const b of document.querySelectorAll("[data-as]")) b.addEventListener("click", () => {
  sessionStorage.setItem("pv.mode", JSON.stringify(b.dataset.as)); localStorage.setItem("sb-zgkrtlpgozqjrmxbksld-auth-token", "{}");
  location.href = b.dataset.as === "owner" ? "/s/owner/" : "/s/account/"; });
fetch("/build.json").then(r => r.ok ? r.json() : null).then(j => { if (j) document.getElementById("build").textContent = `HEAD ${j.commit} · ${j.task}`; }).catch(() => {});
