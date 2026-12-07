// PRIVATE PREVIEW ONLY (YUVI-DESIGN-IMPLEMENT-001-R2). Synthetic stand-in for supabase-js: the preview build serves this
// file instead of the CDN library, so the site never contacts Supabase or any other host. Nothing leaves the browser tab:
// "sign-in" accepts any input without sending or keeping the password; the synthetic session marker stays in this
// preview origin's localStorage (as supabase-js does) and owner_kv writes go to sessionStorage only.
(function () {
  const ss = window.sessionStorage, KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";
  const get = (k, d) => { try { return JSON.parse(ss.getItem(k)) ?? d; } catch { return d; } };
  const put = (k, v) => ss.setItem(k, JSON.stringify(v));
  window.__calls = get("pv.calls", []);
  const log = x => { window.__calls.push(x); put("pv.calls", window.__calls.slice(-200)); };
  const mode = () => get("pv.mode", "user");
  const user = () => ({ id: "00000000-0000-4000-8000-000000000001", email: mode() === "owner" ? "owner@synthetic.test" : "user@synthetic.test" });
  const CATALOG = { version: 1, updated: "2026-12-07T10:00:00Z", items: [
    { id: "t1", name: { en: "Scene planner", uk: "Планувальник сцен" }, purpose: { en: "Turns an idea into scenes", uk: "Перетворює задум на сцени" }, status: "local", icon: "🧩", does: { uk: "Синтетичний приклад для перевірки дизайну." } },
    { id: "t2", name: { en: "Voice mix", uk: "Зведення голосу" }, purpose: { en: "Balances voice and music", uk: "Балансує голос і музику" }, status: "research", icon: "🎚️" },
    { id: "t3", name: { en: "Old video lab", uk: "Стара відеолабораторія" }, purpose: { en: "Retired", uk: "Виведена" }, status: "rejected", icon: "🧪" }] };
  const kv = () => get("pv.kv", { "uvt.catalog.v1": CATALOG });
  const DATA = {
    subscriptions: { current_period_end: "2027-01-07T00:00:00Z", auto_renew: true, card_mask: "0000 **** **** 0000" },
    payments: [{ created_at: "2026-12-01T10:00:00Z", amount_kop: 0, status: "success", product: "synthetic", kind: "sub", provider: "mock", reversed_at: null }],
    dev_specs: [{ id: 1, title: "Синтетична специфікація", status: "draft", created_at: "2026-11-20T10:00:00Z", url: "https://example.test/1", channel: "synthetic", mins: 1, spec: "{ \"scenes\": 3 }" }],
  };
  const q = t => { log("read:" + t); const r = DATA[t] ?? null; const a = { select() { return a; }, eq() { return a; }, order() { return a; },
    limit() { return Promise.resolve({ data: r, error: null }); }, maybeSingle() { return Promise.resolve({ data: r, error: null }); } }; return a; };
  window.supabase = { createClient() { return {
    auth: {
      async getSession() { return { data: { session: localStorage.getItem(KEY) ? { user: user() } : null } }; },
      async signInWithPassword() { log("signIn(synthetic)"); localStorage.setItem(KEY, "{}"); return { error: null }; },
      async signOut() { log("signOut"); localStorage.removeItem(KEY); return {}; },
      async signUp() { log("signUp(synthetic, nothing sent)"); return { data: {}, error: null }; },
      async resetPasswordForEmail() { log("reset(synthetic, no email sent)"); return { error: null }; },
      async updateUser() { log("updateUser(synthetic)"); return { error: null }; },
    },
    async rpc(name, a) {
      log("rpc:" + name);
      if (name === "is_owner") return { data: mode() === "owner", error: null };
      if (name === "owner_kv_get") return { data: kv()[a.p_key] ?? null, error: null };
      if (name === "owner_kv_set") {
        if (get("pv.failKeys", []).includes(a.p_key)) { log("fail:" + a.p_key); return { error: { message: "synthetic write failure (test)" } }; }   // R3 partial-failure tests
        const s = kv(); s[a.p_key] = a.p_value; put("pv.kv", s); return { error: null }; }
      return { data: null, error: null };
    },
    from: q,
    storage: { from() { return { async list(p) { return { data: p.includes("/") ? [{ id: "f1", name: "synthetic-clip.mp4", created_at: "2026-11-30T10:00:00Z", metadata: { size: 1200000 } }] : [{ name: "cine" }], error: null }; },
      async createSignedUrl() { return { data: { signedUrl: "#" }, error: null }; } }; } },
  }; } };
})();
