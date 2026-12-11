#!/usr/bin/env python3
"""Release stamp for the site assets (YUVI-STUDIO-UI-LEGACY-REMOVE-001).

Why: GitHub Pages serves every file with `Cache-Control: max-age=600` under a fixed URL. After a release a browser could combine
a new page with a cached stylesheet or module of the earlier design for up to 10 minutes (or longer from Safari's back/forward
cache). Every asset URL therefore carries `?v=<RELEASE>`, where RELEASE is derived from the content of all of s/assets. A changed
file changes RELEASE, so every URL changes and no cached file of an earlier release can be reused. The same stamp on every
import also keeps one instance per module (core.js imported as core.js?v=X everywhere).

  python3 tools/release.py           # check: exit 1 if a reference is missing or has a stale stamp
  python3 tools/release.py --write   # stamp every reference with the current RELEASE

Dynamic imports in core.js reuse the stamp of core.js itself (REL = import.meta.url search), so they need no literal stamp.
"""
import hashlib, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
ASSETS = ROOT / "s" / "assets"
STAMP = re.compile(r"\?v=[0-9a-f]{10}")
# every place that names an asset file: HTML href/src to /s/assets/…, CSS @import url("…"), JS static import … from "…"
PATTERNS = [
    re.compile(r'''((?:href|src)="/s/assets/[^"?#]+\.(?:css|js))(\?v=[0-9a-f]{10})?(")'''),
    re.compile(r'''(@import url\("[^"?#]+\.css)(\?v=[0-9a-f]{10})?("\))'''),
    re.compile(r'''((?:^|\n)\s*import\b[^;\n]*?\bfrom\s+"[^"?#]+\.js)(\?v=[0-9a-f]{10})?(")'''),
]

def release():
    h = hashlib.sha256()
    for f in sorted(p for p in ASSETS.rglob("*") if p.is_file() and p.suffix in (".js", ".css")):
        h.update(f.relative_to(ROOT).as_posix().encode() + b"\0")
        h.update(STAMP.sub("", f.read_text(encoding="utf-8")).encode() + b"\0")
    return h.hexdigest()[:10]

def files():
    yield from sorted((ROOT / "s").rglob("*.html"))
    yield from sorted(p for p in ASSETS.rglob("*") if p.suffix in (".js", ".css"))
    for extra in ("404.html", "tests/design/preview"):
        p = ROOT / extra
        if p.is_file(): yield p
        elif p.is_dir(): yield from sorted(q for q in p.rglob("*") if q.suffix in (".html", ".js"))

def main(write):
    rel, bad, n = release(), [], 0
    for f in files():
        s = f.read_text(encoding="utf-8"); out = s
        for pat in PATTERNS:
            def fix(m):
                nonlocal n; n += 1
                if m.group(2) != "?v=" + rel: bad.append(f"{f.relative_to(ROOT)}: {m.group(1).strip()[-60:]}{m.group(2) or ''}")
                return m.group(1) + "?v=" + rel + m.group(3)
            out = pat.sub(fix, out)
        if write and out != s: f.write_text(out, encoding="utf-8")
    if write: print(f"RELEASE {rel}: {n} references stamped"); return 0
    if bad: print(f"RELEASE {rel}: {len(bad)} of {n} references missing or stale:\n  " + "\n  ".join(bad)); return 1
    print(f"RELEASE {rel}: {n} references OK"); return 0

if __name__ == "__main__":
    sys.exit(main("--write" in sys.argv))
