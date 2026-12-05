// YuVi Studio (clean) — core: config, i18n, auth, PageSpec renderer, shell.
// One renderer is used by the public site and by the owner's design editor.
import { iconSvg } from "./ds/icons.js";
export const BASE = new URL("../", import.meta.url).pathname;           // "/s/"
export const CFG = {
  url: "https://zgkrtlpgozqjrmxbksld.supabase.co",
  key: "sb_publishable_LN1adXgbzo154fccPDcMpA_f5L9-rlm",                 // public (publishable) key, same as the current site
  sbLib: "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js",
};
const SESSION_KEY = "sb-zgkrtlpgozqjrmxbksld-auth-token";               // shared with the current site (same origin)

// ---------- small utils
export const $ = (s, r = document) => r.querySelector(s);
export function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "class") e.className = v;
    else if (k === "style") e.style.cssText = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return e;
}
export const store = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
export function fmtBytes(n) { return n < 1024 ? n + " B" : n < 1048576 ? (n / 1024).toFixed(1) + " KB" : (n / 1048576).toFixed(2) + " MB"; }
export function download(blob, name) {
  const u = URL.createObjectURL(blob); const a = h("a", { href: u, download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 60000);
}

// ---------- i18n (EN / UK)
export let LANG = store.get("ys.lang") || ((navigator.language || "en").toLowerCase().startsWith("uk") ? "uk" : "en");
export const t = v => (v && typeof v === "object" && !Array.isArray(v)) ? (v[LANG] ?? v.en ?? v.uk ?? "") : (v ?? "");
// DS icon (SVG, neutral colour); legacy emoji names map to the nearest DS icon
export function svg(name) { const w = document.createElement("span"); w.className = "ic"; w.style.lineHeight = "0"; w.innerHTML = iconSvg(name); return w; }
export function icon(name) { const d = svg(name); d.className = "ico"; d.setAttribute("aria-hidden", "true"); return d; }
export const L = (en, uk) => (LANG === "uk" ? uk : en);
export function setLang(l) { LANG = l; store.set("ys.lang", l); document.documentElement.lang = l; boot(true); }

// ---------- auth (supabase-js loaded only when a session exists or sign-in is requested)
let sbP = null;
export function hasSession() { try { return !!localStorage.getItem(SESSION_KEY); } catch { return false; } }
export function sb() {
  if (!sbP) sbP = new Promise((ok, no) => {
    if (window.supabase) return ok();
    const s = h("script", { src: CFG.sbLib, crossorigin: "anonymous" }); s.onload = ok; s.onerror = () => no(new Error("auth library failed to load")); document.head.append(s);
  }).then(() => window.supabase.createClient(CFG.url, CFG.key, { auth: { persistSession: true, detectSessionInUrl: true, flowType: "implicit" } }));
  return sbP;
}
export const auth = {
  user: null, owner: false,
  async refresh() {
    if (!hasSession()) { this.user = null; this.owner = false; return this; }
    const c = await sb(); const { data } = await c.auth.getSession(); this.user = data.session?.user || null;
    this.owner = false;
    if (this.user) { const r = await c.rpc("is_owner"); this.owner = r.data === true; }   // server decides; never trusted from the page
    return this;
  },
  async signIn(email, password) {
    const c = await sb(); const { error } = await c.auth.signInWithPassword({ email, password });
    if (error) throw new Error(L("Wrong email or password", "Невірна пошта або пароль"));
    return this.refresh();
  },
  async signOut() { const c = await sb(); await c.auth.signOut({ scope: "local" }); this.user = null; this.owner = false; },
  // D-01a: account functions that so far lived only in the old root page (registration, forgotten password, new password)
  back() { return location.origin + BASE + "account/"; },
  async signUp(email, password) {
    const c = await sb(); const { data, error } = await c.auth.signUp({ email, password, options: { data: { phone: null }, emailRedirectTo: this.back() } });
    if (error) throw new Error(/already/i.test(error.message) ? L("This email is already registered: sign in or reset the password", "Ця пошта вже зареєстрована: увійдіть або відновіть пароль") : error.message);
    await this.refresh(); return { confirm: !data.session };
  },
  async resetPassword(email) {
    const c = await sb(); const { error } = await c.auth.resetPasswordForEmail(email, { redirectTo: this.back() });
    if (error) throw new Error(error.message);
  },
  async setPassword(password) {
    const c = await sb(); const { error } = await c.auth.updateUser({ password });
    if (error) throw new Error(error.message);
    try { sessionStorage.removeItem("ys.recovery"); } catch {}
  },
  // a sign-in link (confirmation, recovery) lands anywhere under /s/ (also through the root forwarder): let supabase-js read
  // the hash, then send a recovery to the account page, where a new password is asked for
  // D-01b: the bank returns to /?paid=<id> or /paid.html -> /?paid=1 (pay-create redirectUrl); the root forwarder passes the
  // query to /s/. Nothing is paid or changed here: the account page only READS the status the server webhook wrote.
  fromPaid() {
    const u = new URL(location.href); if (!u.searchParams.has("paid")) return false;
    try { sessionStorage.setItem("ys.paid", "1"); } catch {}
    u.searchParams.delete("paid"); history.replaceState(null, "", u.pathname + u.search + u.hash);
    if (PAGE !== "account") { location.replace(BASE + "account/" + location.hash); return true; }
    return false;
  },
  // D-01b: read-only views of what the server already holds for this account (RLS: own rows / own folder only).
  // Explicit columns: the card token is never requested.
  async billing() {
    const c = await sb();
    const uid = this.user.id;                                            // audit A5-L-4: filtered here too, not by RLS alone
    const s = await c.from("subscriptions").select("current_period_end,auto_renew,card_mask").eq("user_id", uid).maybeSingle();
    const p = await c.from("payments").select("created_at,amount_kop,status,product,kind,provider,reversed_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(20);
    if (s.error || p.error) throw new Error((s.error || p.error).message);
    return { sub: s.data, payments: p.data || [] };
  },
  async files() {
    const c = await sb(), dir = this.user.id, st = c.storage.from("media");
    const ls = async p => { const { data, error } = await st.list(p, { limit: 100, sortBy: { column: "created_at", order: "desc" } }); if (error) throw new Error(error.message); return data || []; };
    const out = [];                                                   // files sit in <uid>/<kind>/<file> (e.g. cine/): two levels
    for (const e of await ls(dir)) {
      if (e.id) out.push({ path: dir + "/" + e.name, e });
      else for (const f of await ls(dir + "/" + e.name)) if (f.id) out.push({ path: dir + "/" + e.name + "/" + f.name, e: f });
    }
    return out.map(({ path, e }) => ({ name: path.slice(dir.length + 1), size: e.metadata?.size || 0, at: e.created_at,
      link: async () => { const r = await st.createSignedUrl(path, 600); if (r.error) throw new Error(r.error.message); return r.data.signedUrl; } }));
  },
  async fromLink() {
    const q = new URLSearchParams(location.hash.slice(1));
    if (!q.has("access_token") && !q.has("error_description")) return false;
    const recovery = q.get("type") === "recovery";
    const c = await sb(); await c.auth.getSession();                 // waits until the link's session is stored
    if (q.has("error_description")) { try { sessionStorage.setItem("ys.linkError", q.get("error_description")); } catch {} }
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
    if (recovery) { try { sessionStorage.setItem("ys.recovery", "1"); } catch {} }
    if ((recovery || q.has("error_description")) && PAGE !== "account") { location.replace(BASE + "account/"); return true; }
    return false;
  },
};
// owner-only private store (existing owner_kv RPCs; the server checks is_owner)
const kvRaw = {
  async get(key) { const c = await sb(); const { data, error } = await c.rpc("owner_kv_get", { p_key: key }); if (error) throw error; return data; },
  async set(key, value) { const c = await sb(); const { error } = await c.rpc("owner_kv_set", { p_key: key, p_value: value }); if (error) throw error; },
};

// ---------- design journal (PILOT-001-R4, R3-H1: atomic events + immutable objects; R3-L5/L6/L7)
// Where the yuvi-history journal is installed (history_* RPCs; uvt-core packages/yuvi-history, unchanged SQL), the design
// of all pages (uvt.global -> stream design:global) and every page record (uvt.page.<p> -> design:page.<p>) live ONLY in
// the journal, as small ATOMIC events. Large values are IMMUTABLE objects addressed by their sha256.
//   object      stream obj:<sha256>, version 1, kind "object": the canonical JSON bytes as the event's original
//               (written once; a second writer sees it exists; reading re-checks the address)
//   patch       {format: "record@2", ops, reason}: one compare-and-set event per user action. ops:
//                 {op:"set", k, val}   a top-level field (approved, draft, draftAt, ...; design:global uses k "value")
//                 {op:"del", k}
//                 {op:"ver", entry}    a NEW version entry; existing versions are immutable and never removed
//               val / entry fields are inline JSON when small, else {"yh$ref": sha256} of an object
//   checkpoint  {format: "record@2", through, head, state}: the folded state through version `through` (hash `head`)
//               as an object, written every CKPT events (best effort; any writer). Verifiable: verifyStream() refolds
//               the whole stream and checks every checkpoint.
//   set/import  the R3 format (whole value in one event); folded only BEFORE the first record@2 event of a stream.
//               After it, a set/import (a stale client that ignores patches) is IGNORED and counted (R5, A4-L-6):
//               it could otherwise replace every version and approval written since.
// R5 (A4-L-4): version entries are NOT kept in the checkpoint state. They are a paged index of immutable objects:
//   chunk  {lo, hi, entries[64]}            index  {lo, hi, chunks[64 x [kind, sha, lo, hi, n]]}
//   the state holds vidx (index rows, then chunk rows; at most 63 chunk rows) + vtail (< 64 newest entries), so a
//   checkpoint adds O(64) data whatever the number of versions. Version numbers strictly increase (checked when folded).
// R5 (A4-L-5): a cold read checks each checkpoint's structure and chain position; a bad, missing or unreadable one is
//   SKIPPED (an older one, or a full fold, is used) and a fresh checkpoint is written after such a read (self-repair).
//   A tab far behind the head (> 4 x CKPT events) reads cold instead of folding an unbounded list.
// R5 (A4-L-8): Pending.confirm() reports committed / Conflict / Pending and updates this tab's state; updateKV confirms
//   a pending write by itself (twice) before passing it on.
// Reading is BOUNDED: history_head (1 call); if this tab's state is behind, only the newer events; a cold read pages
// back from the head to the nearest checkpoint (<= CKPT+1 events) and loads its state object; then only the objects
// actually shown (the draft and the approved version) are fetched, each once per tab (immutable, cached by sha).
// Writing sends only the change, and the new state is folded locally from the base the caller read (no re-read).
// R3-L5: the CAS base is the version THIS operation read (passed explicitly), never a tab-global value.
// R3-L6: a write is reported only as committed (ok), conflict, or pending (the reply was lost; confirm() re-sends the
//        same request with the same idempotency key and learns the real outcome). Work after a commit cannot fail it.
// R3-L7: only PostgREST "function not found" (PGRST202) selects the owner_kv mode; every other error is thrown.
// Existing owner_kv values are imported once (as ops, so a big legacy value is an object) before the first write.
export class Conflict extends Error { constructor(stream, actual) { super(L("Changed elsewhere meanwhile", "Змінено в іншому місці тим часом") + ` (${stream} v${actual})`); this.conflict = true; this.actual = actual; } }
export class Pending extends Error {
  constructor(stream, req) { super(L("Not confirmed yet: the connection was lost after sending. Nothing is lost; check again.", "Ще не підтверджено: зв'язок обірвався після надсилання. Нічого не втрачено; перевірте ще раз.") + ` (${stream})`); this.pending = true; this.req = req; this.done = null; }
  // same request, same key: {status: "committed"} (this tab's state updated), throws Conflict, or throws Pending again
  async confirm() {
    let r; try { r = await send(this.req); } catch (e) { if (e.pending) e.done = this.done; throw e; }
    return this.done ? this.done(r) : r;
  }
}
const JSTREAM = key => key === "uvt.global" ? "design:global" : key.startsWith("uvt.page.") ? "design:page." + key.slice(9) : null;
const CKPT = 64, CHUNK = 64, FAN = 64, VPAGE = 20, CKPT_MAX = 1 << 20, INLINE_MAX = 1024, REF = "yh$ref", ZERO = "0".repeat(64);
export const journalStats = { rpc: 0, up: 0, down: 0, objects_put: 0, objects_get: 0, events_read: 0, checkpoints: 0, ckpt_bytes: 0, ckpt_skipped: 0, ckpt_errors: 0, last_ckpt_error: null, legacy_ignored: 0 };
const inflight = new Set();                                             // best-effort checkpoints still running
const track = p => { inflight.add(p); p.catch(e => { journalStats.ckpt_errors++; journalStats.last_ckpt_error = String(e?.message || e).slice(0, 300); }).finally(() => inflight.delete(p)); };
export async function journalIdle() { while (inflight.size) await Promise.allSettled([...inflight]); }   // tests and measurements
let modeP = null;
const rpc = async (fn, args) => {
  const c = await sb(); journalStats.rpc++; journalStats.up += JSON.stringify(args).length;
  const { data, error } = await c.rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message || fn), { code: error.code, transport: !error.code || /^(PGRST5|08|57P)/.test(String(error.code)) });
  journalStats.down += data == null ? 0 : JSON.stringify(data).length; return data;
};
export function journalMode() {
  if (!modeP) modeP = rpc("history_head", { p_stream: "design:global" }).then(() => "journal",
    e => { modeP = null; if (e.code === "PGRST202") return "kv"; throw e; });          // R3-L7: nothing else means "not installed"
  return modeP;
}
const enc8 = s => new TextEncoder().encode(s);
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
const sha256hex = async s => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", typeof s === "string" ? enc8(s) : s)));
const canon = x => JSON.stringify(x, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);
const clone = x => x == null ? x : JSON.parse(JSON.stringify(x));
const isRef = v => v && typeof v === "object" && !Array.isArray(v) && typeof v[REF] === "string" && Object.keys(v).length === 1;

// ---- immutable objects
const objCache = new Map();                                             // sha -> value; safe to cache: content-addressed
async function putObj(value) {
  const text = canon(value), sha = await sha256hex(text);
  if (objCache.has(sha)) return sha;
  const s = "obj:" + sha, head = await rpc("history_head", { p_stream: s });
  if (head.version === 0) {
    const r = await send({ stream: s, expected: 0, kind: "object", body: { sha256: sha, bytes: enc8(text).length }, key: "obj-" + sha,
      original: "\\x" + hex(enc8(text)), mime: "application/json" });
    if (r.status !== "ok" && !(r.status === "conflict" && r.actual_version === 1)) throw new Error("object " + sha + " not stored");
    journalStats.objects_put++;
  }
  objCache.set(sha, JSON.parse(text)); return sha;
}
async function getObj(sha) {
  if (objCache.has(sha)) return objCache.get(sha);
  const o = await rpc("history_original", { p_sha256: sha }); journalStats.objects_get++;
  const bytes = Uint8Array.from(atob(o.content_b64), c => c.charCodeAt(0));
  if (await sha256hex(bytes) !== sha) throw new Error("object " + sha + ": content does not match its address");
  const v = JSON.parse(new TextDecoder().decode(bytes)); objCache.set(sha, v); return v;
}
const encVal = async v => v === undefined ? null : (v === null || canon(v).length <= INLINE_MAX ? v : { [REF]: await putObj(v) });
const decVal = async v => isRef(v) ? clone(await getObj(v[REF])) : clone(v);
const encKey = async v => v === undefined ? "u" : v === null || canon(v).length <= INLINE_MAX ? "i" + canon(v) : "r" + await sha256hex(canon(v));
const keyOf = v => v === undefined ? "u" : isRef(v) ? "r" + v[REF] : "i" + canon(v);

// ---- send: one append, retried with the SAME idempotency key on transport errors (a lost reply is replayed, not doubled)
async function send(req) {
  let last;
  for (let i = 0; i < 3; i++) {
    try {
      const a = { p_stream: req.stream, p_expected_version: req.expected, p_kind: req.kind, p_body: req.body, p_idem_key: req.key };
      if (req.original) Object.assign(a, { p_original: req.original, p_mime: req.mime });
      return await rpc("history_append", a);
    } catch (e) { last = e; if (!e.transport) throw e; await new Promise(ok => setTimeout(ok, 300 * (i + 1))); }
  }
  throw new Pending(req.stream, req);
}

// ---- fold (state: {fields: {k: val}, vidx, vtail, vcount, vmax, sets, legacy_n, r2, ignored, through, head, ckpt})
const empty = () => ({ fields: {}, vidx: [], vtail: [], vcount: 0, vmax: 0, sets: 0, legacy_n: 0, r2: false, ignored: 0, through: 0, head: ZERO, ckpt: 0 });
function apply(st, e, stream) {
  if (e.version !== st.through + 1 || e.prev_hash !== st.head) throw new Error(stream + ": journal gap at v" + e.version);
  const b = e.body || {};
  if (e.kind === "patch") {
    st.r2 = true;
    for (const o of b.ops || []) {
      if (o.op === "set") { st.fields[o.k] = o.val; if (o.k === "value") st.sets++; }
      else if (o.op === "del") delete st.fields[o.k];
      else if (o.op === "ver") {
        const v = o.entry?.v;
        // A5-M-1: a number that does not increase (only a buggy writer) is ignored and counted, never fatal, so a refold,
        // verifyStream and repairStream keep working; diff() refuses to write one
        if (!Number.isInteger(v) || v <= st.vmax) { st.ignored++; continue; }
        st.vtail.push(o.entry); st.vcount++; st.vmax = v;
      }
      else throw new Error(stream + ": unknown op " + o.op);
    }
    if (b.legacy_n) st.legacy_n = b.legacy_n;
  } else if (e.kind === "set" || e.kind === "import") {                // R3 format: the whole value inline
    if (st.r2) { st.ignored++; journalStats.legacy_ignored++; }        // A4-L-6: a stale client must not replace record@2 state
    else {
      const v = b.value ?? null;
      if (stream === "design:global") { st.fields.value = v; st.sets++; if (Array.isArray(b.legacy_history)) { st.fields.legacy_history = b.legacy_history; st.legacy_n = b.legacy_history.length; } }
      else {
        const { versions, ...rest } = v || {}, vs = (versions || []).slice().sort((x, y) => x.v - y.v);
        if (vs.some((x, i) => !Number.isInteger(x.v) || (i && x.v === vs[i - 1].v))) throw new Error(stream + ": bad version numbers in event " + e.version);
        st.fields = rest; st.vidx = []; st.vtail = vs; st.vcount = vs.length; st.vmax = vs.length ? vs[vs.length - 1].v : 0;
      }
    }
  } else if (e.kind === "checkpoint") st.ckpt = e.version;
  st.through = e.version; st.head = e.hash; return st;
}
// The paged version index. normalize() moves full chunks of the tail into chunk objects and full runs of FAN chunk rows
// into index objects; the result depends only on the version entries, so a writer's checkpoint and a refold agree.
async function normalize(st, put) {
  while (st.vtail.length >= CHUNK) {
    const entries = st.vtail.slice(0, CHUNK), lo = entries[0].v, hi = entries[CHUNK - 1].v;
    st.vidx.push(["c", await put({ lo, hi, entries }), lo, hi, CHUNK]); st.vtail = st.vtail.slice(CHUNK);
  }
  for (;;) {
    const first = st.vidx.findIndex(x => x[0] === "c");
    if (first < 0 || st.vidx.length - first < FAN) return st;
    const chunks = st.vidx.slice(first, first + FAN), lo = chunks[0][2], hi = chunks[FAN - 1][3];
    st.vidx.splice(first, FAN, ["i", await put({ lo, hi, chunks }), lo, hi, chunks.reduce((n, x) => n + x[4], 0)]);
  }
}
const hashOnly = async o => sha256hex(canon(o));
const snapshot = st => ({ fields: st.fields, vidx: st.vidx, vtail: st.vtail, vcount: st.vcount, vmax: st.vmax, sets: st.sets, legacy_n: st.legacy_n, r2: st.r2, ignored: st.ignored, through: st.through, head: st.head });
// A checkpoint's state is checked before use: its chain position and the index structure (counts, ranges, order).
function fromSnap(s, e, stream) {
  const bad = why => { throw new Error(stream + ": checkpoint v" + e.version + " " + why); };
  if (!s || typeof s !== "object") bad("is not an object");
  if (s.through !== e.version - 1 || s.head !== e.prev_hash || e.body.through !== s.through || e.body.head !== s.head) bad("does not match its chain position");
  if (Array.isArray(s.versions)) {                                      // R4 format: every entry inline (still readable)
    const vs = s.versions; if (vs.some((x, i) => !Number.isInteger(x?.v) || (i && x.v <= vs[i - 1].v))) bad("has bad version numbers");
    return { ...empty(), fields: clone(s.fields || {}), vtail: clone(vs), vcount: vs.length, vmax: vs.length ? vs[vs.length - 1].v : 0, sets: s.sets || 0, legacy_n: s.legacy_n || 0, r2: true, through: s.through, head: s.head };
  }
  if (!Array.isArray(s.vidx) || !Array.isArray(s.vtail) || !s.fields || typeof s.fields !== "object") bad("has no version index");
  let n = 0, last = 0, chunkRows = 0;
  for (const x of s.vidx) {
    if (!Array.isArray(x) || !["c", "i"].includes(x[0]) || !/^[0-9a-f]{64}$/.test(x[1]) || !(x[2] > last) || !(x[3] >= x[2]) || !(x[4] > 0)) bad("has a bad index row");
    if (x[0] === "i" && chunkRows) bad("has an index row after chunk rows");
    if (x[0] === "c") chunkRows++;
    n += x[4]; last = x[3];
  }
  if (chunkRows >= FAN || s.vtail.length >= CHUNK) bad("is not normalized");
  for (const x of s.vtail) { if (!Number.isInteger(x?.v) || x.v <= last) bad("has a bad tail"); last = x.v; n++; }
  if (n !== s.vcount || last !== s.vmax) bad("has wrong counts");
  return { ...empty(), ...clone(snapshot(s)), r2: !!s.r2, ignored: s.ignored || 0, ckpt: 0 };
}
// One version entry by number: the tail, else one chunk (and at most one index object), each fetched once per tab.
async function findVersion(st, v) {
  const t = st.vtail.find(x => x.v === v); if (t) return t;
  let row = st.vidx.find(x => x[2] <= v && v <= x[3]); if (!row) return null;
  if (row[0] === "i") { row = (await getObj(row[1])).chunks.find(x => x[2] <= v && v <= x[3]); if (!row) return null; }
  return (await getObj(row[1])).entries.find(x => x.v === v) || null;
}
// Newest first, versions with v < before, at most `limit`: reads only the objects that hold them.
async function versionsPage(st, before = Infinity, limit = VPAGE) {
  const out = [];
  const take = list => { for (let i = list.length - 1; i >= 0; i--) { if (list[i].v >= before) continue; if (out.length === limit) return true; out.push(list[i]); } return false; };
  let more = take(st.vtail);
  for (let i = st.vidx.length - 1; i >= 0 && !more; i--) {
    const row = st.vidx[i]; if (row[2] >= before) continue;
    if (out.length === limit) { more = true; break; }
    if (row[0] === "c") { more = take((await getObj(row[1])).entries); continue; }
    const chunks = (await getObj(row[1])).chunks;
    for (let j = chunks.length - 1; j >= 0 && !more; j--) { if (chunks[j][2] >= before) continue; if (out.length === limit) { more = true; break; } more = take((await getObj(chunks[j][1])).entries); }
  }
  return { items: out, next: more ? out[out.length - 1].v : null };
}

// ---- read: bounded, incremental
const cache = {};                                                       // stream -> folded state (this tab)
async function eventsAfter(stream, after) {
  const out = [];
  for (;;) { const rows = (await rpc("history_stream_after", { p_stream: stream, p_after_version: after, p_limit: 1000 })) || [];
    journalStats.events_read += rows.length; out.push(...rows); if (rows.length < 1000) return out; after = rows[rows.length - 1].version; }
}
// R5 audit A5-M-1: a checkpoint is used only after it is VERIFIED against the one before it (or v1): the earlier state
// plus the events between them, folded and normalized, must hash to the checkpoint's state. A wrong but well-formed
// checkpoint (a buggy writer) is skipped like a broken one. Cost stays bounded: about two checkpoint intervals of
// events and two state objects. A network error is an error, never a reason to skip (A5-L-1).
async function coldLoad(stream, head) {
  const back = [], skipped = [];                                        // newest first
  let cand = null;                                                      // {i, e, s}: newest checkpoint not yet verified
  const skip = (e, err) => { skipped.push({ version: e.version, error: String(err?.message || err).slice(0, 200) }); journalStats.ckpt_skipped++; };
  const load1 = async (e, i) => { try { const s = await getObj(e.body.state); fromSnap(s, e, stream); return { i, e, s }; } catch (err) { if (err?.transport) throw err; skip(e, err); return null; } };
  const foldFrom = (base, from, to) => { let st = base; for (let k = from; k >= to; k--) st = apply(st, back[k], stream); return st; };   // back[from..to], oldest first
  const check = async (prev) => {                                       // is cand right, given prev (or v1 when null)?
    try {
      let st = prev ? foldFrom(fromSnap(prev.s, prev.e, stream), prev.i, cand.i + 1) : foldFrom(empty(), back.length - 1, cand.i + 1);
      st = await normalize(st, hashOnly);
      if (await sha256hex(canon(snapshot(st))) === cand.e.body.state) return true;
      skip(cand.e, "state does not match a refold from " + (prev ? "checkpoint v" + prev.e.version : "v1"));
    } catch (err) { if (err?.transport) throw err; skip(cand.e, err); }
    return false;
  };
  const use = c => { let st = fromSnap(c.s, c.e, stream); st = foldFrom(st, c.i, 0); st.recovered = skipped; return st; };
  let before = head.version + 1, lim = 2 * CKPT + 4;
  while (before > 1) {
    const rows = (await rpc("history_page", { p_stream: stream, p_before_version: before, p_limit: lim })) || []; lim = 200;
    journalStats.events_read += rows.length; if (!rows.length) break;
    for (const e of rows) {
      back.push(e);
      if (e.kind !== "checkpoint" || !e.body?.state) continue;
      const c = await load1(e, back.length - 1); if (!c) continue;
      if (!cand) { cand = c; continue; }
      if (await check(c)) return use(cand);
      cand = c;                                                         // the older one becomes the candidate
    }
    before = rows[rows.length - 1].version;
  }
  if (cand && await check(null)) return use(cand);                      // the first checkpoint: checked against v1
  const st = foldFrom(empty(), back.length - 1, 0); st.recovered = skipped; return st;
}
async function load(stream, full = false) {
  for (let i = 0; i < 3; i++) {
    const head = await rpc("history_head", { p_stream: stream });
    let st = !full && cache[stream] && cache[stream].through <= head.version ? clone(cache[stream]) : null;
    if (st && st.through === head.version && st.head !== head.hash) st = null;          // not the history this tab saw
    if (st && head.version - st.through > 4 * CKPT) st = null;                          // A4-L-5: far behind -> bounded cold read
    if (st && st.through < head.version) {
      try { for (const e of await eventsAfter(stream, st.through)) apply(st, e, stream); } catch { st = null; }
    }
    let cold = false;
    if (!st) {
      st = full ? empty() : await coldLoad(stream, head); cold = !full;
      if (st.through < head.version) for (const e of await eventsAfter(stream, st.through)) apply(st, e, stream);
    }
    if (st.through === head.version && st.head === head.hash) {
      if (!full) {
        cache[stream] = st;                                             // self-repair: a skipped checkpoint, or none near the head
        if (cold && head.version > 0 && (st.recovered?.length || st.through - st.ckpt > 2 * CKPT)) track(checkpoint(stream, st));
      }
      return clone(st);
    }
    delete cache[stream];                                               // head moved on meanwhile: read again
  }
  throw new Error(stream + ": journal changed while reading, try again");
}
// What callers see. design:global: the value. A page record: every field; versions with spec/global only for the
// approved one (others carry spec_sha/global_sha and lazy: true; loadVersion() fetches one on demand).
// R5 (A4-L-4): `versions` is the newest page (VPAGE entries) plus the approved one; older ones: versionsBefore().
// versions_total, versions_next and vmax are not enumerable, so a caller's {...rec} never writes them back.
async function present(stream, st) {
  if (stream === "design:global") return decVal(st.fields.value);
  if (st.through === 0) return null;
  const out = {};
  for (const [k, v] of Object.entries(st.fields)) out[k] = await decVal(v);
  const page = await versionsPage(st), list = page.items.slice().reverse();
  if (out.approved != null && !list.some(x => x.v === out.approved)) { const a = await findVersion(st, out.approved); if (a) list.unshift(a); }
  out.versions = [];
  for (const x of list) out.versions.push(x.v === out.approved ? await decEntry(x) : lazyEntry(x));
  Object.defineProperties(out, { versions_total: { value: st.vcount }, versions_next: { value: page.next }, vmax: { value: st.vmax }, ignored_legacy: { value: st.ignored } });
  return out;
}
async function decEntry(x) { const o = {}; for (const [k, v] of Object.entries(x)) o[k] = await decVal(v); return o; }
function lazyEntry(x) { const o = { lazy: true }; for (const [k, v] of Object.entries(x)) if (isRef(v)) o[k + "_sha"] = v[REF]; else o[k] = clone(v); return o; }

// ---- write: diff the caller's next value against the state it read, send only that
async function diff(stream, st, next) {
  const ops = [];
  if (stream === "design:global") { if (await encKey(next) !== keyOf(st.fields.value)) ops.push({ op: "set", k: "value", val: await encVal(next) }); return ops; }
  const { versions = [], ...rest } = next || {};
  for (const k of new Set([...Object.keys(st.fields), ...Object.keys(rest)])) {
    if (!(k in rest)) { ops.push({ op: "del", k }); continue; }
    if (await encKey(rest[k]) !== keyOf(st.fields[k])) ops.push({ op: "set", k, val: await encVal(rest[k]) });
  }
  // Versions: a number above vmax is NEW; any other must be an existing one, unchanged (immutable). A version left out of
  // `next` is not removed: there is no op that removes one (the caller usually holds only the newest page).
  const fresh = [];
  for (const x of versions) {
    if (!Number.isInteger(x?.v)) throw new Error("a version needs a whole number v");
    if (x.v > st.vmax) { fresh.push(x); continue; }
    if (x.lazy) continue;                                               // as it was read: unchanged
    const old = await findVersion(st, x.v);
    if (!old) throw new Error(`version v${x.v} does not exist and is not after v${st.vmax}`);
    for (const k of new Set([...Object.keys(old), ...Object.keys(x)])) if (await encKey(x[k]) !== keyOf(old[k])) throw new Error(`version v${x.v} is immutable (field ${k})`);
  }
  fresh.sort((a, b) => a.v - b.v);
  for (let i = 1; i < fresh.length; i++) if (fresh[i].v === fresh[i - 1].v) throw new Error(`version v${fresh[i].v} given twice`);
  for (const x of fresh) { const entry = {}; for (const [k, v] of Object.entries(x)) if (k !== "lazy") entry[k] = await encVal(v); ops.push({ op: "ver", entry }); }
  return ops;
}
async function commit(stream, base, ops, reason, extra) {
  const body = { format: "record@2", ops, reason: String(reason || "edit").slice(0, 300), ...extra };
  const finish = r => {                                                 // also the outcome of Pending.confirm() (A4-L-8)
    if (r.status === "conflict") { delete cache[stream]; throw new Conflict(stream, r.actual_version); }
    const st = apply(clone(base), { version: r.version, prev_hash: base.head, hash: r.hash, kind: "patch", body }, stream);
    cache[stream] = st;
    if (st.through - Math.max(st.ckpt, 0) >= CKPT) track(checkpoint(stream, st));   // best effort, never fails the write
    return { status: "committed", version: r.version, replay: !!r.replay, state: st };
  };
  let r; try { r = await send({ stream, expected: base.through, kind: "patch", body, key: "ys-" + crypto.randomUUID() }); }
  catch (e) { if (e.pending) e.done = finish; throw e; }
  return finish(r);
}
// A4-L-4: bounded. The state holds at most 63 chunk rows, the index rows and < 64 tail entries; a state over CKPT_MAX
// (only possible with very many large inline fields) is refused with a counted error instead of being swallowed.
async function checkpoint(stream, st0) {
  const st = await normalize(clone(st0), putObj), text = canon(snapshot(st));
  if (text.length > CKPT_MAX) throw new Error(stream + ": checkpoint state is " + text.length + " bytes, over " + CKPT_MAX);
  const state = await putObj(snapshot(st)); journalStats.ckpt_bytes = text.length;
  const r = await send({ stream, expected: st.through, kind: "checkpoint", body: { format: "record@2", through: st.through, head: st.head, state }, key: "ck-" + stream + "-" + st.through + "-" + state.slice(0, 16) });
  if (r.status === "ok") {
    journalStats.checkpoints++;
    const c = cache[stream];                                            // this tab keeps the normalized (smaller) state
    if (c?.through === st.through && c.head === st.head) { delete st.recovered; cache[stream] = apply(st, { version: r.version, prev_hash: st.head, hash: r.hash, kind: "checkpoint", body: {} }, stream); }
  }
  return r;
}
async function importLegacy(stream, key, st) {                           // first journal write: what owner_kv holds
  const legacy = await kvRaw.get(key), lh = key === "uvt.global" ? await kvRaw.get("uvt.global.history") : undefined;
  if (legacy == null && lh == null) return st;
  const ops = stream === "design:global" ? [{ op: "set", k: "value", val: await encVal(legacy ?? null) }] : await diff(stream, empty(), legacy || {});
  if (Array.isArray(lh)) ops.push({ op: "set", k: "legacy_history", val: await encVal(lh) });
  return (await commit(stream, st, ops, "import from owner_kv " + key, Array.isArray(lh) ? { legacy_n: lh.length } : {})).state;
}

// ---- public API
// read(key) -> {value, version, state}: the base for a compare-and-set write (R3-L5)
export async function readKV(key) {
  const stream = JSTREAM(key);
  if (!stream || await journalMode() === "kv") return { value: await kvRaw.get(key), version: null, state: null };
  const st = await load(stream);
  return { value: st.through === 0 ? await kvRaw.get(key) : await present(stream, st), version: st.through, state: st };
}
// write(key, next, reason, base): compare-and-set against base.version (the version the caller read)
export async function writeKV(key, next, reason, base) {
  const stream = JSTREAM(key);
  if (!stream || await journalMode() === "kv") return kvRaw.set(key, next);
  let st = base?.state || await load(stream);
  if (st.through === 0) {
    try { st = await importLegacy(stream, key, st); }
    catch (e) { if (e.pending && e.done) { const f = e.done; e.done = r => { f(r); return { status: "imported" }; }; } throw e; }   // A5-M-2
  }
  const ops = await diff(stream, st, next);
  if (!ops.length) return { status: "unchanged", version: st.through };
  return commit(stream, st, ops, reason);
}
export const ownerKV = {
  async get(key) {
    if (key === "uvt.global.history" && await journalMode() === "journal") return (await designHistory({ limit: 50 })).items.reverse();   // oldest first, as in owner_kv; the latest 50 (designHistory pages further)
    return (await readKV(key)).value;
  },
  async set(key, value, reason) {
    if (key === "uvt.global.history" && await journalMode() === "journal") return;   // the journal is the history
    return writeKV(key, value, reason);                                 // CAS against a fresh read
  },
};
// Read-modify-write with retry on conflict. `fn(current)` returns the new value (or undefined: nothing to write).
// Each attempt uses the version IT read as the CAS base (R3-L5). A Pending error is passed to the caller as is.
// A pending write: confirm (same request, same key) up to twice. "committed" (the caller's own change landed) |
// "conflict" | "retry" (A5-M-2: the lost reply was an object upload or the first-write import, so the change itself was
// not sent yet: read again and write again; objects already stored are not sent twice). Still unknown: throws Pending.
export async function settle(e, tries = 2) {
  for (let i = 0; ; i++) {
    try { const r = await e.confirm(); return r?.status === "committed" ? "committed" : "retry"; } catch (x) {
      if (x.conflict) return "conflict"; if (!x.pending || i + 1 >= tries) throw x;
      e = x; await new Promise(ok => setTimeout(ok, 800 * (i + 1)));
    }
  }
}
export async function updateKV(key, fn, reason, tries = 8) {
  for (let i = 0; i < tries; i++) {
    const b = await readKV(key), next = await fn(b.value);
    if (next === undefined) return b.value;
    try { await writeKV(key, next, reason, b); return next; } catch (e) {
      if (e.pending) { const r = await settle(e); if (r === "committed") return next; }   // A4-L-8; "conflict"/"retry": read again
      else if (!e.conflict) throw e;
    }
    await new Promise(ok => setTimeout(ok, Math.random() * 150 * (i + 1)));   // jittered back-off: writers stop colliding in step
  }
  throw new Error(L("Kept changing while saving; nothing was overwritten, try again", "Постійно змінювалося під час збереження; нічого не перезаписано, спробуйте ще раз"));
}
// Older versions of a page, newest first, a page at a time (R5, A4-L-4): {items: [lazy entries], next: v or null}
export async function versionsBefore(key, before, limit = VPAGE) {
  const stream = JSTREAM(key);
  if (!stream || await journalMode() === "kv") { const vs = ((await kvRaw.get(key))?.versions || []).filter(x => x.v < before).sort((a, b) => b.v - a.v); return { items: vs.slice(0, limit), next: vs.length > limit ? vs[limit - 1].v : null }; }
  const st = await load(stream), p = await versionsPage(st, before, limit);
  return { items: p.items.map(lazyEntry), next: p.next };
}
// One version of a page with its spec/global (lazy entries are fetched here, one object each).
export async function loadVersion(key, x) {
  if (!x?.lazy) return x;
  const o = {}; for (const [k, v] of Object.entries(x)) if (k === "lazy") continue; else if (k.endsWith("_sha")) o[k.slice(0, -4)] = clone(await getObj(v)); else o[k] = v;
  return o;
}
// Earlier designs of all pages, newest first, a page at a time (bounded): {items: [{at, id, reason, global, v}], total, next}
export async function designHistory({ limit = 20, before = null } = {}) {
  if (await journalMode() !== "journal") { const all = (await kvRaw.get("uvt.global.history")) || []; return { items: all.slice().reverse(), total: all.length, next: null }; }
  const st = await load("design:global"), total = Math.max(0, st.sets - 1) + st.legacy_n, items = [];
  let b = before ?? st.through + 1, skipCurrent = before == null;
  while (items.length < limit && b > 1) {
    const rows = (await rpc("history_page", { p_stream: "design:global", p_before_version: b, p_limit: 200 })) || [];
    journalStats.events_read += rows.length; if (!rows.length) break;
    for (const e of rows) {
      b = e.version;
      const val = e.kind === "patch" ? (e.body.ops || []).filter(o => o.op === "set" && o.k === "value").slice(-1)[0]?.val : (e.kind === "set" || e.kind === "import") ? e.body.value : undefined;
      if (val === undefined) continue;
      if (skipCurrent) { skipCurrent = false; continue; }
      items.push({ at: e.at, id: "v" + e.version, v: e.version, reason: e.body.reason || e.kind, global: await decVal(val) });
      if (items.length >= limit) break;
    }
  }
  if (items.length < limit && b <= 1 && st.legacy_n) {                 // then the owner_kv-era history, imported as one object
    const lh = await decVal(st.fields.legacy_history) || [];
    items.push(...lh.slice().reverse().slice(0, limit - items.length));
  }
  return { items, total, next: items.length >= limit && b > 1 ? b : null };
}
// Verification and recovery: refold the WHOLE stream from v1 (ignores checkpoints), check every checkpoint's state.
export async function verifyStream(key) {
  const stream = JSTREAM(key) || key, st = empty(), bad = []; let n = 0, latest = null;
  for (const e of await eventsAfter(stream, 0)) {
    if (e.kind === "checkpoint") { await normalize(st, hashOnly); const want = await sha256hex(canon(snapshot(st))); latest = { version: e.version, ok: e.body.state === want }; if (!latest.ok) bad.push({ version: e.version, state: e.body.state, refolded: want }); }
    apply(st, e, stream); n++;
  }
  const head = await rpc("history_head", { p_stream: stream }), chain = st.through === head.version && st.head === head.hash;
  // ok: chain intact and every checkpoint right. latest_ok: what a cold read uses now is right (bad ones superseded)
  return { ok: !bad.length && chain, chain, latest_checkpoint: latest, latest_ok: chain && (!latest || latest.ok), events: n, checkpoints_bad: bad, through: st.through, head: st.head };
}
// Recovery: refold from v1 and append a fresh, correct checkpoint at the head, so cold reads stop using a bad one.
export async function repairStream(key) {
  const stream = JSTREAM(key) || key, st = await load(stream, true);
  const r = await checkpoint(stream, st); delete cache[stream];
  if (r.status !== "ok") throw new Error(stream + ": changed while repairing, try again");
  return { stream, through: st.through, verified: await verifyStream(key) };
}
// Forget this tab's folded state (the next read rebuilds it from the journal: checkpoint + newer events).
export function forgetJournalCache() { for (const k of Object.keys(cache)) delete cache[k]; objCache.clear(); }
// Replace the design of all pages. Journal mode: one CAS write; the replaced design stays an earlier event (S-M2 closed).
// owner_kv mode (journal not installed): the replaced one is kept in uvt.global.history (append-only, never cut); every
// writer (editor autosave, approval, cabinet rollback and restore) goes through here (audit R2B-FINISH A-M2..A-M4).
// `ownLast`: what this caller itself wrote last; that value is not kept again (no copy per autosave).
// LIMIT of the owner_kv mode only: no compare-and-set, so two writers in the same instant can still lose one history
// entry or design; the entry is read back and re-appended if a parallel writer dropped it (narrows, does not close).
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
export async function replaceGlobal(next, reason, ownLast) {
  if (await journalMode() === "journal") { await updateKV("uvt.global", cur => same(cur, next) ? undefined : next, reason); return; }
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await ownerKV.get("uvt.global");
    if (cur && !same(cur, next) && !(ownLast && same(cur, ownLast))) {
      const entry = { at: new Date().toISOString(), id: Math.random().toString(36).slice(2, 10), reason, global: cur };
      for (let i = 0; i < 3; i++) {
        const hist = (await ownerKV.get("uvt.global.history")) || [];
        if (hist.some(x => x.id === entry.id)) break;
        hist.push(entry); await ownerKV.set("uvt.global.history", hist);
      }
      if (!((await ownerKV.get("uvt.global.history")) || []).some(x => x.id === entry.id)) throw new Error("design history could not be written; the design was not changed");
    }
    if (!same(await ownerKV.get("uvt.global"), cur)) continue;     // someone wrote the design meanwhile: keep that one too
    await ownerKV.set("uvt.global", next); return;
  }
  throw new Error("the design kept changing while saving; nothing was overwritten, try again");
}

// ---------- PageSpec
export const TYPES = ["hero", "section", "heading", "text", "button", "grid", "card", "image", "tool", "footer"];
export const STYLE_KEYS = {
  color: "color", background: "color", fontSize: [10, 72], fontWeight: [400, 800], textAlign: ["left", "center", "right"],
  padding: [0, 64], radius: [0, 40], shadow: ["none", "s", "m", "l"], width: [20, 100], minHeight: [0, 640], gap: [0, 48],
  border: ["none", "line", "accent"], animation: ["none", "fade", "rise"], fontFamily: ["system", "serif", "mono", "rounded"], hidden: "bool",
};
export const TOOL_ACTIONS = ["account", "owner", "video", "tech"];              // D-01c: the R1 product tools are retired; video = UCF product (v4)
const FONTS = { system: "var(--font)", serif: "Georgia, 'Times New Roman', serif", mono: "ui-monospace, Menlo, monospace", rounded: "ui-rounded, 'SF Pro Rounded', system-ui, sans-serif" };

// The only colours a PageSpec may use: the YuVi DS v0.1 palette (UVT-CTX-0009: black, white, gray, blue, green, red).
// Shades are owner-acceptance CANDIDATES (ds/tokens.css). Anything else is rejected by the validator, so neither the editor,
// a text command, an old draft nor an imported spec can bring back an off-palette colour such as the previous gold.
export const PALETTE = [
  ["#000000", "bg", "Black", "Чорний"], ["#101010", "surface-1", "Surface 1", "Поверхня 1"], ["#181818", "surface-2", "Surface 2", "Поверхня 2"],
  ["#292929", "border", "Line", "Лінія"], ["#ffffff", "text", "White", "Білий"], ["#a3a3a3", "text-2", "Gray", "Сірий"], ["#767676", "text-3", "Gray 2", "Сірий 2"],
  ["#60a5fa", "action", "Blue", "Синій"], ["#4ade80", "success", "Green", "Зелений"], ["#f87171", "danger", "Red", "Червоний"],
];
const PAL = new Set(PALETTE.map(p => p[0]));
export const inPalette = v => typeof v === "string" && PAL.has(v.toLowerCase());
const lum = hx => { const c = [1, 3, 5].map(i => parseInt(hx.slice(i, i + 2), 16) / 255).map(x => x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export function contrast(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; }   // WCAG 2.x ratio
export const rgbToHex = s => { const m = String(s).match(/\d+(\.\d+)?/g); return m && m.length >= 3 ? "#" + m.slice(0, 3).map(n => (+n).toString(16).padStart(2, "0")).join("") : null; };

// Semantic colours (success green, danger red) mean status. They are rendered only by status components (badge tone,
// result lines), never as a free style or a theme token, so a global change cannot make every button "danger" red.
export const SEMANTIC_ONLY = ["#4ade80", "#f87171"];
export const STYLE_COLORS = PALETTE.map(p => p[0]).filter(hx => !SEMANTIC_ONLY.includes(hx));
export const styleColor = v => typeof v === "string" && STYLE_COLORS.includes(v.toLowerCase());
// Colour ROLES per component type (independent audit HIGH-1/2): blue means action, so blue text, a blue/white background
// and the accent border exist only on buttons; other components use neutral text and dark surfaces; tools render their
// own DS-coloured UI, so they take no colour styles at all (their content is outside any static contrast audit).
export const TEXT_ROLE = { any: ["#ffffff", "#a3a3a3", "#767676"], button: ["#ffffff", "#a3a3a3", "#767676", "#60a5fa", "#000000"] };
export const BG_ROLE = { any: ["#000000", "#101010", "#181818", "#292929"], button: ["#000000", "#101010", "#181818", "#292929", "#60a5fa", "#ffffff"] };
export function roleOk(type, k, v) {
  if (type === "tool" && (k === "color" || k === "background" || (k === "border" && v !== "none"))) return false;
  const lv = typeof v === "string" ? v.toLowerCase() : v;
  if (k === "color") return (TEXT_ROLE[type] || TEXT_ROLE.any).includes(lv);
  if (k === "background") return (BG_ROLE[type] || BG_ROLE.any).includes(lv);
  if (k === "border" && v === "accent") return type === "button";
  return true;
}
export function validStyle(k, v, type = null) {
  const r = STYLE_KEYS[k]; if (!r) return false;
  if (type && !roleOk(type, k, v)) return false;
  if (r === "color") return styleColor(v);
  if (r === "bool") return typeof v === "boolean";
  if (Array.isArray(r) && typeof r[0] === "number") return typeof v === "number" && v >= r[0] && v <= r[1];
  return r.includes(v);
}
export function safeHref(u) { return typeof u === "string" && !/^\/[\/\\]/.test(u) && (/^(\/|\.\/|\.\.\/|#)/.test(u) || /^https:\/\//.test(u)) ? u : "#"; }   // no protocol-relative //host
function applyStyle(el, st = {}, typeSt = {}, type = null) {
  const s = { ...typeSt, ...st };
  for (const [k, v] of Object.entries(s)) {
    if (!validStyle(k, v, type)) continue;
    if (k === "color") el.style.color = v;
    else if (k === "background") el.style.background = v;
    else if (k === "fontSize") el.style.fontSize = v + "px";
    else if (k === "fontWeight") el.style.fontWeight = v;
    else if (k === "textAlign") el.style.textAlign = v;
    else if (k === "padding") el.style.padding = v + "px";
    else if (k === "radius") el.style.borderRadius = v + "px";
    else if (k === "shadow") { if (v !== "none") el.classList.add("sh-" + v); }
    else if (k === "width") { el.style.width = v + "%"; el.style.maxWidth = "100%"; }
    else if (k === "minHeight") el.style.minHeight = v + "px";
    else if (k === "gap") el.style.gap = v + "px";
    else if (k === "border") el.style.border = v === "none" ? "0" : "1px solid var(--" + (v === "accent" ? "accent" : "line") + ")";
    else if (k === "animation") { if (v !== "none") el.classList.add("an-" + v); }
    else if (k === "fontFamily") el.style.fontFamily = FONTS[v];
    else if (k === "hidden" && v) el.dataset.hidden = "1";
  }
}
// Theme colour tokens are LOCKED to their semantic role: background black, text white, action blue. One value each, so no
// global token can recolour the whole site, swap action for danger, or bring back an old accent (gold) from an old version.
// Changing a role colour is a DS change (ds/tokens.css + owner acceptance), not an editor action.
export const TOKEN_COLORS = { bg: ["#000000"], fg: ["#ffffff"], accent: ["#60a5fa"] };
export function applyTokens(tokens = {}) {
  const r = document.documentElement.style;
  for (const k of ["--accent", "--bg", "--fg", "--radius", "--font"]) r.removeProperty(k);
  if (TOKEN_COLORS.accent.includes(String(tokens.accent).toLowerCase())) r.setProperty("--accent", tokens.accent);
  if (TOKEN_COLORS.bg.includes(String(tokens.bg).toLowerCase())) r.setProperty("--bg", tokens.bg);
  if (TOKEN_COLORS.fg.includes(String(tokens.fg).toLowerCase())) r.setProperty("--fg", tokens.fg);
  if (typeof tokens.radius === "number" && tokens.radius >= 0 && tokens.radius <= 40) r.setProperty("--radius", tokens.radius + "px");
  if (FONTS[tokens.font]) r.setProperty("--font", FONTS[tokens.font]);
}

// Contrast audit of a whole spec as it would render (same CSS, off-screen, tools not mounted). Returns every text element
// below 4.5:1 against the background it actually sits on. Used before applying a global change, before approving and
// before rolling back, on every dependent page, so a change that is fine here cannot break another page.
export const MIN_CONTRAST = 4.5;
// Both languages are audited (PILOT-001-R2): a text may exist, or be longer, in one language only.
export const AUDIT_LANGS = ["uk", "en"];
export function contrastAudit(spec) {
  const keep = LANG, bad = [];
  try { for (const lg of AUDIT_LANGS) { LANG = lg; bad.push(...contrastAudit1(spec).map(f => ({ ...f, lang: lg }))); } }
  finally { LANG = keep; }
  return bad;
}
function contrastAudit1(spec) {
  const host = h("div", { class: "wrap", "aria-hidden": "true", style: "position:absolute;left:-10000px;top:0;width:390px;visibility:hidden" });
  document.body.append(host);
  try {
    const ctx = { spec, tools: [], editing: false };
    host.replaceChildren(...(spec.components || []).map(c => renderComponent(c, ctx)).filter(Boolean));
    const pageBg = rgbToHex(getComputedStyle(document.body).backgroundColor) || "#000000";
    const opaque = n => { const b = getComputedStyle(n).backgroundColor; const a = b.match(/rgba\([^)]*,\s*([\d.]+)\)/); return b && b !== "transparent" && !(a && +a[1] === 0); };
    const bad = [];
    for (const el of host.querySelectorAll("*")) {
      if (![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) || el.closest("[data-hidden]")) continue;   // hidden: not shown to visitors
      let bg = null; for (let m = el; m && m !== host; m = m.parentElement) if (opaque(m)) { bg = rgbToHex(getComputedStyle(m).backgroundColor); break; }
      const fg = rgbToHex(getComputedStyle(el).color), r = contrast(fg, bg || pageBg);
      if (r < MIN_CONTRAST) bad.push({ cid: el.closest("[data-cid]")?.dataset.cid || null, type: el.closest("[data-type]")?.dataset.type || null, fg, bg: bg || pageBg, r, text: el.textContent.trim().slice(0, 40) });
    }
    return bad;
  } finally { host.remove(); }
}

export function renderComponent(c, ctx) {
  if (!c || !TYPES.includes(c.type)) return null;
  const p = c.props || {}; let el;
  switch (c.type) {
    case "hero": el = h("section", { class: "c-hero" }, h("h1", {}, t(p.title)), p.text ? h("p", {}, t(p.text)) : null,
      h("div", { class: "c-row" }, (c.children || []).map(k => renderComponent(k, ctx)))); break;
    case "section": el = h("section", { class: "c-section" }, (c.children || []).map(k => renderComponent(k, ctx))); break;
    case "heading": el = h("h2", { class: "c-heading" }, t(p.text)); break;
    case "text": el = h("p", { class: "c-text" }, t(p.text)); break;
    case "button": el = h("a", { class: "c-button" + (p.variant === "primary" ? " primary" : ""), href: safeHref(p.href) }, t(p.text)); break;
    case "grid": el = h("div", { class: "c-grid compact" }, (c.children || []).map(k => renderComponent(k, ctx))); break;
    case "card": el = h(p.href ? "a" : "div", { class: "c-card", href: p.href ? safeHref(p.href) : null },
      p.icon ? icon(p.icon) : null, h("h3", {}, t(p.title)), h("p", {}, t(p.text)),
      p.badge ? h("span", { class: "badge " + (["ok", "warn", "bad"].includes(p.tone) ? p.tone : "") }, t(p.badge)) : null); break;
    case "image": el = h("figure", { class: "c-image", style: "margin:0" }, h("img", { src: safeHref(p.src), alt: t(p.alt), loading: "lazy" })); break;
    case "tool": el = h("div", { class: "c-tool" }); if (TOOL_ACTIONS.includes(p.action)) ctx.tools.push([el, p.action, p]); break;
    case "footer": el = h("footer", { class: "c-footer" }, t(p.text)); break;
  }
  el.dataset.cid = c.id; el.dataset.type = c.type;
  applyStyle(el, c.style, (ctx.spec.typeStyles || {})[c.type], c.type);
  if (el.dataset.hidden && !ctx.editing) el.style.display = "none";
  return el;
}
export async function renderPage(spec, root, opts = {}) {
  const ctx = { spec, tools: [], editing: !!opts.editing };
  applyTokens(spec.tokens);
  root.replaceChildren(...spec.components.map(c => renderComponent(c, ctx)).filter(Boolean));
  for (const [el, action, p] of ctx.tools) {
    try { const m = await import(BASE + "assets/tools/" + action + ".js"); await m.mount(el, { props: p, editing: ctx.editing }); }
    catch (e) { el.append(h("p", { class: "err" }, L("This tool failed to load: ", "Інструмент не завантажився: ") + e.message)); }
  }
}
export function findComp(spec, id, list = spec.components, parent = null) {
  for (let i = 0; i < list.length; i++) {
    const c = list[i]; if (c.id === id) return { c, list, i, parent };
    if (c.children) { const r = findComp(spec, id, c.children, c); if (r) return r; }
  }
  return null;
}
// global design (all pages) is the default; the page's own tokens/typeStyles are more specific and win
export function mergeGlobal(spec, g) {
  if (!g) return spec;
  const ts = { ...(g.typeStyles || {}) };
  for (const [k, v] of Object.entries(spec.typeStyles || {})) ts[k] = { ...(ts[k] || {}), ...v };
  return { ...spec, tokens: { ...(g.tokens || {}), ...(spec.tokens || {}) }, typeStyles: ts };
}
export async function specHash(spec) {
  const b = new TextEncoder().encode(JSON.stringify(spec));
  const d = await crypto.subtle.digest("SHA-256", b);
  return [...new Uint8Array(d)].slice(0, 8).map(x => x.toString(16).padStart(2, "0")).join("");
}

// ---------- shell
const NAV = [["", "home", "Home", "Головна"], ["video/", "film", "Video", "Відео"], ["tech/", "cube", "Tech", "Технології"], ["account/", "user", "Account", "Акаунт"]];   // D-01c: no retired product pages
function shell(page) {
  const here = location.pathname;
  const cur = p => BASE + p === here ? "page" : null;
  const top = h("header", { class: "top" }, h("div", { class: "wrap" },
    h("a", { class: "logo", href: BASE }, "YuVi ", h("b", {}, "Studio")),
    h("nav", { "aria-label": "main" }, NAV.map(([p, , en, uk]) => h("a", { href: BASE + p, "aria-current": cur(p) }, L(en, uk)))),
    h("button", { class: "chip", onclick: () => setLang(LANG === "uk" ? "en" : "uk"), "aria-label": "language" }, LANG === "uk" ? "EN" : "UA"),
    auth.owner ? h("a", { class: "chip", href: BASE + "owner/" }, L("Owner", "Власник")) : null));
  const tab = h("nav", { class: "tabbar", "aria-label": "tabs" }, NAV.map(([p, i, en, uk]) => h("a", { href: BASE + p, "aria-current": cur(p) }, svg(i), L(en, uk))));
  return { top, tab };
}

let booted = false, PAGE = null;
export async function boot(rerender = false) {
  PAGE = PAGE || $("#app")?.dataset.page || "home"; const page = PAGE;
  // preview frames (device preview / before-after) render a spec handed over by the owner's editor in the parent window
  const pv = location.hash.startsWith("#ys-preview=") ? location.hash.slice(12) : null;
  if (pv) {
    let spec = null; try { spec = window.parent !== window && window.parent.YS_PREVIEW?.[pv]; } catch {}
    if (spec) { document.documentElement.lang = LANG; const main = h("main", {}, h("div", { class: "wrap", id: "page" })); document.body.replaceChildren(main); await renderPage(spec, $("#page"), {}); return; }
  }
  document.documentElement.lang = LANG;
  if (!booted) { try { if (await auth.fromLink()) return; } catch { /* a broken link: public mode */ } if (auth.fromPaid()) return; }
  if (!booted || rerender) { try { await auth.refresh(); } catch { /* offline auth: public mode */ } }
  booted = true;
  const res = await fetch(BASE + "specs/" + page + ".json", { cache: "no-cache" });
  let spec = await res.json();
  let source = "public", global = null;
  if (auth.owner) {                                         // owner sees the approved private version (or the working draft)
    try {
      const rec = await ownerKV.get("uvt.page." + page);
      const pick = rec?.draft || (rec?.versions || []).find(v => v.v === rec.approved)?.spec;
      if (pick?.components) { spec = pick; source = rec?.draft ? "draft" : "approved"; }
    } catch { /* keep public spec */ }
    try { global = await ownerKV.get("uvt.global"); } catch {}
  }
  const { top, tab } = shell(page);
  const main = h("main", {}, h("div", { class: "wrap", id: "page" }));
  document.body.replaceChildren(top, main, tab);
  await renderPage(mergeGlobal(spec, global), $("#page"), {});
  window.YS = { spec, page, source };
  if (auth.owner) {
    const ed = await import(BASE + "assets/editor.js");
    ed.attach({ page, spec, global, source, root: $("#page") });
  }
}
if (!window.YS_NO_BOOT) boot().catch(e => { document.body.append(h("p", { class: "err", style: "padding:16px" }, "Error: " + e.message)); });
