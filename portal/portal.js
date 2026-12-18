// yuvi.life: поле на головній фільтрує напрями за словами. Нічого не надсилає і нічого не зберігає.
(() => {
  const q = document.getElementById("q");
  const cards = [...document.querySelectorAll("#list .card")];
  const empty = document.getElementById("empty");
  const norm = s => s.toLowerCase().replace(/[’'`]/g, "").trim();
  q.addEventListener("input", () => {
    const words = norm(q.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const c of cards) {
      const hay = norm(c.dataset.keys + " " + c.textContent);
      const hit = words.every(w => hay.includes(w));
      c.hidden = !hit;
      if (hit) shown++;
    }
    empty.hidden = shown > 0;
  });
})();
// Enter у полі не перезавантажує сторінку.
document.querySelector("form.ask").addEventListener("submit", e => e.preventDefault());
