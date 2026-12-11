#!/usr/bin/env python3
"""Legacy gate (YUVI-STUDIO-UI-LEGACY-REMOVE-001). Exit 1 if anything served by the site can show or select a design other than
the owner-approved YuVi Design System D (SENT-DESIGN-INTEGRATION-001, 2026-12-08):
  * the comparison variants A-C or their switch (?yv=, data-yv-variant, variant.js, .yv-vbar);
  * colours of the retired design (old app.css tokens, light theme, the old manifest colour);
  * a served page without the D first paint (black background before any stylesheet);
  * an asset reference without the current release stamp (tools/release.py), which would allow a cached file of an earlier design.
Run: python3 tools/check_legacy.py   (also run by tests/design/conformance.test.mjs)"""
import pathlib, re, subprocess, sys
ROOT = pathlib.Path(__file__).resolve().parent.parent
SERVED = [p for p in ROOT.rglob("*") if p.is_file() and p.suffix in (".html", ".js", ".css", ".json", ".webmanifest")
          and not any(x in p.relative_to(ROOT).parts for x in (".git", "tests", "tools", "supabase", "node_modules"))]
FORBIDDEN = {
    "variant switch": re.compile(r"\?yv=|data-yv-variant|yvVariant|variant\.js|yv-vbar|variantBar"),
    "retired design colour": re.compile(r"#(0b0b0c|f2c94c|f4f3ef|a7a59e|151517|1c1c1f|fafaf7|050507|171715|d7f0cb|2f8a1f)\b", re.I),
    "light theme": re.compile(r'data-theme="light"|prefers-color-scheme:\s*light|color-scheme:\s*light'),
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
r = subprocess.run([sys.executable, str(ROOT / "tools" / "release.py")], capture_output=True, text=True)
if r.returncode: bad.append("release stamp: " + r.stdout.strip())
if bad:
    print("legacy check: FAIL\n  " + "\n  ".join(bad)); sys.exit(1)
print(f"legacy check: PASS ({len(SERVED)} served files; {r.stdout.strip()})")
