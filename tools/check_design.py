#!/usr/bin/env python3
"""YUVI-DESIGN-IMPLEMENT-001 checks for the shared YuVi design system (no dependencies; run: python3 tools/check_design.py).
1. WCAG contrast of every text/accent pair on every surface, for Design System D (ds/tokens.css + ds/variants.css), the only design.
2. Palette guard: the site's CSS may only use colours of the agreed palette (black, white, grays, blue, green, red)."""
import re, sys
from pathlib import Path

DS = Path(__file__).resolve().parent.parent / "s" / "assets"
tok = dict(re.findall(r"--(yv-[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})", (DS / "ds/tokens.css").read_text()))
tok.update({"yv-primary-bg": tok["yv-action"], "yv-primary-fg": tok["yv-on-action"]})
var_css = (DS / "ds/variants.css").read_text()

def block(sel):
    out = {}
    for m in re.finditer(r"([^{}]+)\{([^}]*)\}", var_css):
        head = m.group(1).strip()
        # sel None = the default :root block of variants.css (variant D since the owner's decision of 2026-12-08)
        if (sel is None and head.endswith(":root") and "data-yv-variant" not in head) or (sel and f'"{sel}"' in head):
            out.update(re.findall(r"--(yv-[a-z0-9-]+):\s*(#[0-9a-fA-F]{6})", m.group(2)))
    return out

def lum(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

def ratio(a, b):
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)

SURF = ("yv-bg", "yv-surface-1", "yv-surface-2")
RULES = [*[(t, s, 4.5) for t in ("yv-text", "yv-text-2", "yv-action", "yv-success", "yv-danger") for s in SURF],
         ("yv-text-3", "yv-bg", 4.5),                      # small labels / footer: on black only
         ("yv-primary-fg", "yv-primary-bg", 4.5),          # main button text
         ("yv-primary-bg", "yv-bg", 3.0),                  # main button edge on the page (WCAG 1.4.11)
         ("yv-text-3", "yv-surface-1", 3.0),               # control edges inside cards (WCAG 1.4.11)
         ("yv-action", "yv-bg", 3.0)]                      # focus ring
bad = 0
for v in "d":
    t = {**tok, **block(None)}
    for f, b, m in RULES:
        r = ratio(t[f], t[b]); ok = r >= m; bad += not ok
        print(f"{v.upper()} {'ok ' if ok else 'BAD'} {f:14s} {t[f]} on {b:13s} {t[b]} {r:5.2f}:1 (min {m})")

PALETTE = {"#000000", "#ffffff", "#101010", "#141414", "#181818", "#1f1f1f", "#292929", "#333333", "#a3a3a3", "#767676",
           "#e6e6e6", "#60a5fa", "#4ade80", "#f87171"}
for f in ("app.css", "ds/tokens.css", "ds/components.css", "ds/variants.css"):
    for h in re.findall(r"#[0-9a-fA-F]{6}\b", (DS / f).read_text()):
        if h.lower() not in PALETTE:
            bad += 1; print(f"BAD off-palette colour {h} in {f}")
# R2: #767676 (text-3) is 4.06-4.19:1 on cards, so it may only colour non-text marks (backgrounds of dots, borders)
for f in ("app.css", "ds/components.css"):
    for m in re.finditer(r"([^{}]+)\{([^}]*)\}", (DS / f).read_text()):
        if re.search(r"(^|[;\s])color:\s*var\(--yv-text-3\)", m.group(2)):
            bad += 1; print(f"BAD text-3 used as a text colour in {f}: {m.group(1).strip()[:60]}")
# 2026-12-11 (owner: the old unapproved design must not come back): only Design System D on the active site.
# No variant selector, no ?yv= switch, no light theme and no other stylesheet palette in anything the site serves.
ROOT = DS.parent.parent
SERVED = [q for q in ROOT.rglob("*") if q.is_file() and q.suffix in (".html", ".css", ".js", ".json")
          and not any(part in (".git", "tests", "tools", "supabase") for part in q.relative_to(ROOT).parts)]
if (DS / "ds/variant.js").exists():
    bad += 1; print("BAD s/assets/ds/variant.js is back (the A-D switch was removed)")
for q in SERVED:
    t = q.read_text(errors="ignore"); rel = q.relative_to(ROOT)
    for pat in ("data-yv-variant", "yvVariant", "variant.js", "?yv=", "prefers-color-scheme: light", "prefers-color-scheme:light", 'data-theme="light"'):
        if pat in t:
            bad += 1; print(f"BAD old design hook {pat!r} in {rel}")
    if q.suffix == ".html":
        for h in re.findall(r"#[0-9a-fA-F]{6}\b", t):
            if h.lower() not in PALETTE:
                bad += 1; print(f"BAD off-palette colour {h} in {rel}")
import subprocess
if subprocess.run([sys.executable, str(Path(__file__).resolve().parent / "ds_version.py")]).returncode: bad += 1
print("design check:", "FAIL" if bad else "PASS", f"({bad} problems)")
sys.exit(1 if bad else 0)

