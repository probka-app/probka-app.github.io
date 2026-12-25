// Optional "not a robot" check for the sign-in forms (Cloudflare Turnstile). Off while KEY is empty: nothing is loaded, nothing changes.
export const KEY = "";
const API = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let api = null, box = null, wid = null;
const load = () => window.turnstile ? Promise.resolve() : (api ||= new Promise((ok, no) => {
  const s = document.createElement("script"), t = setTimeout(() => no(new Error("timeout")), 8000);
  s.src = API; s.async = true; s.onload = () => { clearTimeout(t); ok(); }; s.onerror = () => { clearTimeout(t); no(new Error("blocked")); }; document.head.append(s);
}).catch(e => { api = null; throw e; }));
// One token per request; undefined when the check is off or could not run, then the server decides
export async function captchaToken(key = KEY, lang = "en") {
  if (!key) return undefined;
  try { await load(); } catch { return undefined; }
  if (!box) { box = document.createElement("div"); box.style.cssText = "position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999"; document.body.append(box); }
  return new Promise(ok => {
    const done = v => { clearTimeout(t); ok(v || undefined); }, t = setTimeout(done, 60000);
    try {
      if (wid !== null) window.turnstile.remove(wid);
      wid = window.turnstile.render(box, { sitekey: key, execution: "execute", appearance: "interaction-only", language: lang, callback: done, "error-callback": () => { done(); return true; }, "timeout-callback": () => done(), "unsupported-callback": () => done() });
      window.turnstile.execute(wid);
    } catch { done(); }
  });
}
