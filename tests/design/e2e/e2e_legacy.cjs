// YUVI-STUDIO-UI-LEGACY-REMOVE-001 e2e on the synthetic preview (no Supabase, no external hosts).
// Every state the owner listed is recorded as a series of frames from the first byte on, with every stylesheet and module
// delayed (slow loading). Each frame is checked in the DOM (no static pre-render text, black background, no variant switch,
// APERTURE main buttons: black void + APERTURE edge + white text, never a solid white fill — APERTURE-004) and afterwards pixel by pixel (legacy_pixels.py: no colour of the retired design in any frame).
// Chromium with the iPhone viewport; real Safari is a manual step (list in the PR).
const { chromium, devices } = require("playwright"); const fs = require("fs");
const BASE = "http://localhost:8787", OUT = process.env.OUT || "/tmp/legacy", KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";
const DELAY = +(process.env.DELAY || 900);
fs.mkdirSync(OUT + "/frames", { recursive: true });
const log = []; const P = (k, ok, d) => { log.push({ k, ok, ...d }); console.log((ok ? "PASS " : "FAIL ") + k + " " + JSON.stringify(d || {}).slice(0, 300)); };
const STATIC_TEXT = /Account — YuVi Studio|Owner — YuVi Studio|Sign in to YuVi Studio\.|YuVi Studio account\.|Owner area\./;
const probe = () => {
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
  const text = [...document.querySelectorAll("body *")].filter(e => vis(e) && !e.closest(".vh") && e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())).map(e => e.textContent.trim()).join(" | ");
  const bodyBg = getComputedStyle(document.body || document.documentElement).backgroundColor, htmlBg = getComputedStyle(document.documentElement).backgroundColor;
  const prim = [...document.querySelectorAll(".btn.primary, .c-button.primary, .yv-btn--primary")].filter(vis).map(e => { const c = getComputedStyle(e); return { bg: c.backgroundColor, img: c.backgroundImage, fg: c.color }; });
  return { url: location.pathname + location.search, text: text.slice(0, 400), bodyBg, htmlBg, prim, variant: document.documentElement.dataset.yvVariant ?? null, vbar: !!document.querySelector(".yv-vbar") };
};
const BLACK = ["rgb(0, 0, 0)", "rgba(0, 0, 0, 0)"];
// APERTURE-004: the main action is the black void with the APERTURE edge (#e2ecfa = rgb(226, 236, 250)) and white text
const APERTURE = x => x && x.bg !== "rgb(255, 255, 255)" && /rgb\(0, 0, 0\)/.test(x.img) && /rgb\(226, 236, 250\)/.test(x.img) && x.fg === "rgb(255, 255, 255)";
(async () => {
  const b = await chromium.launch(); const ext = [];
  const ctxFor = async (mode, token) => {
    const c = await b.newContext({ ...devices["iPhone 13"], locale: "uk-UA" });
    await c.addInitScript(`if (!sessionStorage.getItem("pv.init")) { sessionStorage.setItem("pv.init", "1"); sessionStorage.setItem("pv.mode", ${JSON.stringify(JSON.stringify(mode))});${token ? ` localStorage.setItem("${KEY}", "{}");` : ` localStorage.removeItem("${KEY}");`} }`);
    await c.route("**/*", async rt => { const u = new URL(rt.request().url());
      if (u.host !== "localhost:8787") { ext.push(u.href); return rt.abort(); }
      if (/\.(css|js)$/.test(u.pathname)) await new Promise(r => setTimeout(r, DELAY));     // slow network for every stylesheet and module
      return rt.continue(); });
    return c;
  };
  // record frames of one navigation (or action) until the page settles
  const frames = async (p, name, act) => {
    const shots = []; let i = 0, stop = false;
    const loop = (async () => { while (!stop && i < 40) { try { const T = (x, ms) => Promise.race([x, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);   // a navigation can hang one call
      const d = await T(p.evaluate(probe), 800); const f = `${OUT}/frames/${name}-${String(i).padStart(2, "0")}.png`;
      await T(p.screenshot({ path: f }), 2000); shots.push({ f, ...d }); } catch { /* navigating */ } i++; await p.waitForTimeout(120); } })();
    await act(); await p.waitForLoadState("load").catch(() => {}); await p.waitForTimeout(DELAY * 3 + 800); stop = true; await loop;
    const bad = shots.filter(s => STATIC_TEXT.test(s.text) || !BLACK.includes(s.bodyBg) && !BLACK.includes(s.htmlBg) || s.prim.some(x => !APERTURE(x)) || s.variant || s.vbar);
    P(`${name}: ${shots.length} frames, none shows a non-D state`, shots.length >= 3 && bad.length === 0, { bad: bad.slice(0, 3), last: shots.at(-1) && { url: shots.at(-1).url, text: shots.at(-1).text.slice(0, 160) } });
    return shots;
  };
  const go = (p, path) => () => p.goto(BASE + path, { waitUntil: "commit" });

  // 1. first load, logged out (home), slow loading
  let c = await ctxFor("user", false), p = await c.newPage();
  await frames(p, "01-first-load-home", go(p, "/s/"));
  // 2. account page logged out: the sign-in form only in D
  await frames(p, "02-logged-out-account", go(p, "/s/account/"));
  const form = await p.evaluate(() => { const b = document.querySelector("form .btn.primary"); return b && { bg: getComputedStyle(b).backgroundColor, img: getComputedStyle(b).backgroundImage, fg: getComputedStyle(b).color, w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height), fs: getComputedStyle(b).fontSize }; });
  P("02-logged-out-account: sign-in button is APERTURE (black void, edge, white text, full width, 48 px, 16 px)", form && APERTURE(form) && form.h >= 48 && form.fs === "16px" && form.w > 250, form);
  // 3. refresh
  await frames(p, "03-refresh-account", () => p.reload({ waitUntil: "commit" }));
  // 4. language switch
  await frames(p, "04-language-switch", () => p.click("header .chip"));
  // 5. retired addresses and the root forwarder (after redirect)
  for (const [n, path] of [["05a-root", "/"], ["05b-paid-return", "/?paid=1"], ["05c-link-recovery", "/#access_token=x&type=recovery"], ["05d-cabinet", "/cabinet"], ["05e-login", "/login"], ["05f-account", "/account"], ["05g-paid-page", "/paid.html"]])
  { const q = await c.newPage(); await frames(q, n, go(q, path)); await q.close(); }   // a fresh tab per address, as from a link
  await c.close();
  // 6. signed-in user, sign out, lost session, unauthorized owner page
  c = await ctxFor("user", true); p = await c.newPage();
  await frames(p, "06a-signed-in-account", go(p, "/s/account/"));
  await frames(p, "06b-logout", () => p.click("text=Вийти"));
  await frames(p, "06c-lost-session-reload", async () => { await p.evaluate(k => localStorage.removeItem(k), KEY); await p.reload({ waitUntil: "commit" }); });
  await p.evaluate(k => localStorage.setItem(k, "{}"), KEY);
  await frames(p, "06d-unauthorized-owner-page", go(p, "/s/owner/"));
  await c.close();
  // 7. owner, with an OLD stored approved design (yellow accent, light background): stored data untouched, never painted
  c = await ctxFor("owner", true);
  const home = JSON.parse(fs.readFileSync(__dirname + "/../../../s/specs/home.json", "utf8"));
  const old = { ...home, tokens: { accent: "#f2c94c", bg: "#fafaf7", fg: "#151514" }, typeStyles: { button: { background: "#f2c94c", color: "#141413" } } };
  await c.addInitScript(`if (!sessionStorage.getItem("pv.seeded")) { sessionStorage.setItem("pv.seeded", "1"); sessionStorage.setItem("pv.kv", ${JSON.stringify(JSON.stringify({ "uvt.page.home": { versions: [{ v: 1, spec: old }], approved: 1, draft: null } }))}); }`);
  p = await c.newPage();
  await frames(p, "07-owner-old-stored-design", go(p, "/s/"));
  const kept = await p.evaluate(() => JSON.parse(sessionStorage.getItem("pv.kv"))["uvt.page.home"].versions[0].spec.tokens.accent);
  P("07: the stored old record is kept unchanged (data untouched)", kept === "#f2c94c", { kept });
  await c.close();
  P("no external requests", ext.length === 0, { ext: ext.slice(0, 5) });
  fs.writeFileSync(`${OUT}/e2e_legacy.jsonl`, log.map(x => JSON.stringify(x)).join("\n") + "\n");
  console.log(`\n${log.filter(x => x.ok).length}/${log.length} passed`); await b.close();
})();
