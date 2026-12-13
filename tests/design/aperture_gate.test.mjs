// APERTURE-004 negative proof: the release gate (tools/check_legacy.py) must FAIL when a retired style is put back on purpose.
// Each case copies the tracked tree to a temp dir, applies one regression, re-stamps DS_VERSION and the release (so only the
// targeted rule can catch it, not a stale hash) and expects exit 1. The untouched copy must PASS (control).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
const ROOT = new URL("../..", import.meta.url).pathname;
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
function copy() {
  const d = mkdtempSync(join(tmpdir(), "apgate-"));
  for (const f of files) { mkdirSync(dirname(join(d, f)), { recursive: true }); copyFileSync(join(ROOT, f), join(d, f)); }
  return d;
}
const edit = (d, f, a, b) => { const p = join(d, f), s = readFileSync(p, "utf8"); assert.ok(s.includes(a), `${f}: ${a}`); writeFileSync(p, s.replace(a, b)); };
const restamp = d => { for (const t of ["ds_version.py", "release.py"]) spawnSync("python3", [join(d, "tools", t), "--write"]); spawnSync("python3", [join(d, "tools", "ds_version.py"), "--write"]); };
const gate = d => spawnSync("python3", [join(d, "tools", "check_legacy.py")], { encoding: "utf8" });

test("control: the untouched tree passes the gate", () => { const r = gate(copy()); assert.equal(r.status, 0, r.stdout); });
const CASES = {
  "white main action in the DS (D 0.2 pill)": d => edit(d, "s/assets/ds/components.css", "--yv-primary-bg: #000000;", "--yv-primary-bg: #ffffff;"),
  "blue main action (DS v0.1)": d => edit(d, "s/assets/ds/components.css", "--yv-primary-bg: #000000;", "--yv-primary-bg: var(--yv-action);"),
  "site button painted by the old accent": d => edit(d, "s/assets/app.css", ".btn.primary { background: linear-gradient", ".btn.primary { background: var(--accent); x: linear-gradient"),
  "white main button on the 404 page": d => edit(d, "404.html", "background:linear-gradient(#000,#000) padding-box", "background:#fff;x:linear-gradient(#000,#000) padding-box"),
  "variant switch ?yv= back": d => edit(d, "s/index.html", "</body>", '<a href="?yv=a">A</a></body>'),
  "light theme back": d => edit(d, "s/assets/app.css", "color-scheme: dark;", "color-scheme: light;"),
  "retired DS version": d => edit(d, "tools/ds_version.py", '"version": "0.3.0-aperture.2"', '"version": "0.2.0-d.2"'),
  "icon that is not the APERTURE render": d => copyFileSync(join(d, "favicon-32.png"), join(d, "icon-192.png")),
  "icon link without a version stamp": d => edit(d, "s/account/index.html", 'href="/apple-touch-icon.png?v=ap030"', 'href="/apple-touch-icon.png"'),
  "redrawn reference (one coordinate of the owner's FRESH-006 moved)": d => edit(d, "s/assets/ds/symbols.js", 'translate(92 275)', 'translate(93 275)'),
  "redrawn reference (palette stop changed)": d => edit(d, "s/assets/ds/symbols.js", 'stop-color=\\"#1b8fa7\\"', 'stop-color=\\"#1b8fa8\\"'),
  "section colour used outside the symbol catalogue": d => edit(d, "s/assets/app.css", "color-scheme: dark;", "color-scheme: dark; --x: #6d52d9;"),
  "symbol catalogue removed while DS names a reference": d => writeFileSync(join(d, "s/assets/ds/symbols.js"), "export const REFERENCE = \"\";\n"),
  "retired colour of the old design": d => edit(d, "s/assets/app.css", "color-scheme: dark;", "color-scheme: dark; --old: #f2c94c;"),
};
for (const [name, mutate] of Object.entries(CASES)) test(`negative: ${name} → gate FAILS`, () => {
  const d = copy(); mutate(d); restamp(d); const r = gate(d);
  assert.equal(r.status, 1, `gate did not block: ${name}\n${r.stdout}`);
});
// ACCEPTANCE-001: the gate also runs on a BUILT output (--root), as tests/design/build_preview.sh does before it writes a ZIP.
const built = d => spawnSync("python3", [join(ROOT, "tools", "check_legacy.py"), "--root", d], { encoding: "utf8" });
test("built output: control copy passes the built-mode gate", () => { const r = built(copy()); assert.equal(r.status, 0, r.stdout); });
test("negative: built output with a white main button on a preview page → gate FAILS", () => {
  const d = copy(); mkdirSync(join(d, "preview"), { recursive: true });
  writeFileSync(join(d, "preview", "x.html"), '<!doctype html><style>html{background:#000}.yv-btn--primary{background:#ffffff}</style><a class="yv-btn yv-btn--primary">Go</a>');
  const r = built(d); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /preview\/x\.html.*solid white main action/);
});
test("negative: built output with a page lacking the black first paint → gate FAILS", () => {
  const d = copy(); mkdirSync(join(d, "preview"), { recursive: true });
  writeFileSync(join(d, "preview", "y.html"), "<!doctype html><title>old</title>");
  const r = built(d); assert.equal(r.status, 1, r.stdout);
});
// IMPLEMENT-001: a CANDIDATE DS can never reach production without an owner decision bound to its exact file digest.
const prod = d => spawnSync("python3", [join(d, "tools", "check_legacy.py"), "--production"], { encoding: "utf8" });
test("negative: candidate DS without owner approval → production gate FAILS", () => {
  const r = prod(copy()); assert.equal(r.status, 1, r.stdout); assert.match(r.stdout, /no owner approval/);
});
test("negative: approval of another file digest (DS changed after approval) → production gate FAILS", () => {
  const d = copy(); const v = JSON.parse(readFileSync(join(d, "s/assets/ds/DS_VERSION.json"), "utf8"));
  writeFileSync(join(d, "tools/aperture_approved.json"), JSON.stringify({ approved: [{ version: v.version, files_digest: "0".repeat(64), owner_decision: "test" }] }));
  const r = prod(d); assert.equal(r.status, 1, r.stdout);
});
test("control: approval bound to the exact digest → production gate PASSES (proves the rule is not a blanket refusal)", () => {
  const d = copy(); const v = JSON.parse(readFileSync(join(d, "s/assets/ds/DS_VERSION.json"), "utf8"));
  const dig = execFileSync("python3", ["-c", "import json,hashlib,sys;print(hashlib.sha256(json.dumps(json.load(open(sys.argv[1]))['files'],sort_keys=True).encode()).hexdigest())", join(d, "s/assets/ds/DS_VERSION.json")], { encoding: "utf8" }).trim();
  writeFileSync(join(d, "tools/aperture_approved.json"), JSON.stringify({ approved: [{ version: v.version, files_digest: dig, owner_decision: "synthetic test only" }] }));
  const r = prod(d); assert.equal(r.status, 0, r.stdout);
});
