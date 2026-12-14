#!/usr/bin/env python3
"""Legacy gate (YUVI-STUDIO-UI-LEGACY-REMOVE-001). Exit 1 if anything served by the site can show or select a design other than
the owner-approved YuVi Design System D (SENT-DESIGN-INTEGRATION-001, 2026-12-08):
  * the comparison variants A-C or their switch (?yv=, data-yv-variant, variant.js, .yv-vbar);
  * colours of the retired design (old app.css tokens, light theme, the old manifest colour);
  * a served page without the D first paint (black background before any stylesheet);
  * an asset reference without the current release stamp (tools/release.py), which would allow a cached file of an earlier design.
APERTURE-004 (DS 0.3.0, owner 2026-12-11: «вживемо наскрізьно у все без можливості повернення чи прояву старого дизайну»):
  * a solid white (or blue/accent) main action: D's white pill is retired, the main action is the APERTURE button;
  * DS_VERSION other than 0.3.0-aperture.*; served DS files that differ from DS_VERSION (stale copy);
  * an app icon that is not the APERTURE render (tools/aperture_icons.lock.json), or any retired icon; an icon URL without ?v=.
Negative proof: tests/design/aperture_gate.test.mjs puts each retired style back into a temp copy and expects this gate to FAIL.
Run: python3 tools/check_legacy.py   (also run by tests/design/conformance.test.mjs)
     python3 tools/check_legacy.py --root DIR   ACCEPTANCE-001: the same rules on a BUILT output (e.g. the preview site dir made by
     tests/design/build_preview.sh, including its /preview/ pages). Built mode skips only the release-stamp check, because the
     preview build changes one line of core.js on purpose; build_preview.sh runs the full check on the commit first."""
import pathlib, re, subprocess, sys
TOOLS = pathlib.Path(__file__).resolve().parent
BUILT = "--root" in sys.argv
ROOT = pathlib.Path(sys.argv[sys.argv.index("--root") + 1]).resolve() if BUILT else TOOLS.parent
SERVED = [p for p in ROOT.rglob("*") if p.is_file() and p.suffix in (".html", ".js", ".css", ".json", ".webmanifest")
          and not any(x in p.relative_to(ROOT).parts for x in (".git", "tests", "tools", "supabase", "node_modules"))]
FORBIDDEN = {
    "variant switch": re.compile(r"\?yv=|data-yv-variant|yvVariant|variant\.js|yv-vbar|variantBar"),
    "retired design colour": re.compile(r"#(0b0b0c|f2c94c|f4f3ef|a7a59e|151517|1c1c1f|fafaf7|050507|171715|d7f0cb|2f8a1f)\b", re.I),
    "light theme": re.compile(r'data-theme="light"|prefers-color-scheme:\s*light|color-scheme:\s*light'),
    "solid white main action (retired D pill)": re.compile(r"--yv-primary-bg:\s*(#fff\b|#ffffff|white|#60a5fa|var\(--yv-action\))|"
        r"(\.primary|--primary|a\.btn)[^{}]*\{[^}]*background:\s*(#fff\b|#ffffff|white|var\(--accent\))", re.I),
}
# allowed on purpose: the owner editor's text command words (patch.js COLORS) may put any colour into a DRAFT (D-06 free editing);
# approval refuses it (ds/conformance.js) and outside the editor core.js never paints a colour outside the D palette.
ALLOW = {("s/assets/patch.js", "retired design colour")}
bad = []
for p in SERVED:
    s = p.read_text(encoding="utf-8", errors="replace")
    for what, rx in FORBIDDEN.items():
        if (p.relative_to(ROOT).as_posix(), what) in ALLOW: continue
        for m in rx.finditer(s):
            bad.append(f"{p.relative_to(ROOT)}:{s.count(chr(10), 0, m.start()) + 1}: {what}: {m.group(0)}")
    if p.suffix == ".html" and not re.search(r"background:\s*#000\b|background:#000\b", s):
        bad.append(f"{p.relative_to(ROOT)}: page has no Design System D first paint (inline black background)")
import hashlib, json
sha = lambda f: hashlib.sha256(f.read_bytes()).hexdigest()
ver = json.loads((ROOT / "s/assets/ds/DS_VERSION.json").read_text())
if not str(ver.get("version", "")).startswith("0.3.0-aperture"): bad.append(f"DS_VERSION {ver.get('version')}: not APERTURE (0.3.0-aperture.*)")
for f, h in ver.get("files", {}).items():
    if sha(ROOT / "s/assets/ds" / f) != h: bad.append(f"s/assets/ds/{f}: differs from DS_VERSION (stale or edited copy)")
lock = json.loads((TOOLS / "aperture_icons.lock.json").read_text())
if sha(ROOT / "s/assets/ds/aperture-mark.svg") != lock["mark_svg"]: bad.append("aperture-mark.svg differs from the icon lock")
retired = set(lock["retired"].values())
for png in ROOT.glob("*.png"):
    h = sha(png)
    if h in retired: bad.append(f"{png.name}: retired icon (pre-APERTURE)")
    elif lock["icons"].get(png.name) != h: bad.append(f"{png.name}: not the APERTURE render (tools/aperture_icons.mjs)")
for p in SERVED:
    s = p.read_text(encoding="utf-8", errors="replace")
    for m in re.finditer(r'(?:href|src)"?\s*[:=]\s*"(/(?:icon-[a-z0-9]+|apple-touch-icon|favicon-32)\.png)(\?v=[a-z0-9]+)?"', s):
        if not m.group(2): bad.append(f"{p.relative_to(ROOT)}: icon {m.group(1)} without ?v= (an old cached icon could stay)")
# IMPLEMENT-001: the symbol catalogue (symbols.js) holds the owner's reference byte for byte; section colours live only there
SECTION_HEX = re.compile(r"#(d9f8ff|1b8fa7|7ce7ff|d9e7ff|4e74c9|8fb3ff|e7dfff|6d52d9|b59cff|fff0d9|a96d1e|ffc56a)\b", re.I)
symp = ROOT / "s/assets/ds/symbols.js"
for p in SERVED:
    rel = p.relative_to(ROOT).as_posix()
    if rel in ("s/assets/ds/symbols.js", "s/assets/ds/DS_VERSION.json"): continue
    for m in SECTION_HEX.finditer(p.read_text(encoding="utf-8", errors="replace")):
        bad.append(f"{rel}: section colour {m.group(0)} outside the symbol catalogue (a section colour may only colour its section symbol)")
if ver.get("reference"):
    if not symp.exists(): bad.append("symbols.js missing (DS_VERSION names a reference)")
    else:
        mm = re.search(r'^export const REFERENCE = (".*");$', symp.read_text(encoding="utf-8"), re.M)
        refsvg = json.loads(mm.group(1)) if mm else ""
        if hashlib.sha256(refsvg.encode()).hexdigest() != ver["reference"]["svg_sha256"]:
            bad.append("symbols.js REFERENCE is not the owner's FRESH-006-reference.svg byte for byte (redrawn or edited)")
if "--production" in sys.argv:
    appr = json.loads((TOOLS / "aperture_approved.json").read_text())["approved"]
    dig = hashlib.sha256(json.dumps(ver.get("files", {}), sort_keys=True).encode()).hexdigest()
    if not any(a.get("version") == ver.get("version") and a.get("files_digest") == dig and a.get("owner_decision") for a in appr):
        bad.append(f"production: DS {ver.get('version')} (channel {ver.get('channel', '?')}, files digest {dig[:12]}) has no owner approval in tools/aperture_approved.json")
r = subprocess.CompletedProcess([], 0, "release stamp: not checked on a built output (checked on the commit)") if BUILT else \
    subprocess.run([sys.executable, str(TOOLS / "release.py")], capture_output=True, text=True)
if r.returncode: bad.append("release stamp: " + r.stdout.strip())
if bad:
    print("legacy check: FAIL\n  " + "\n  ".join(bad)); sys.exit(1)
print(f"legacy check: PASS ({'built ' + str(ROOT) + '; ' if BUILT else ''}{len(SERVED)} served files; DS {ver['version']}; APERTURE icons {len(lock['icons'])}; {r.stdout.strip()})")
