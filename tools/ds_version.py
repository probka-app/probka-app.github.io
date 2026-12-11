#!/usr/bin/env python3
"""Writes or checks s/assets/ds/DS_VERSION.json: the DS version and sha256 of the files a product pins (yuvi.mp v0.2 proposal:
each product keeps a pinned copy with DS_VERSION; updates only by its own PR). Run without args to check, --write to regenerate."""
import hashlib, json, sys
from pathlib import Path
DS = Path(__file__).resolve().parent.parent / "s" / "assets" / "ds"
FILES = ["tokens.css", "components.css", "variants.css", "icons.js", "aperture-mark.svg"]
META = {"name": "YuVi Design System", "version": "0.3.0-aperture.1",
        "status": "Design System D evolved by APERTURE (YUVI-DESIGN-APERTURE-003 approved by the owner 2026-12-11; APERTURE-004: the only design of every YuVi/YAB UI, no way back). Start parameters of the APERTURE-003 demonstration, pending owner acceptance on a real iPhone; not merged, not in production",
        "base": "uvt-core design/yuvi-ds/v0.1 @ a34730d",
        "contract": {"main_action": {"fill": "#000000", "edge": ["#e2ecfa", "#8598b4", "#b5c7df"], "edge_width_px": 1.5, "halo": "#9aafd1 @ .09", "text": "#ffffff", "height_px": 48, "font_px": 16, "shape": "pill"},
                     "mark": {"file": "aperture-mark.svg", "tile": "#25282d", "corner": "23/96", "void": "#000000", "void_radius": "33/96", "edge_width": "1.7/96"},
                     "kept_from_D": ["one screen one level, Back/Home (NAVIGATION-001)", "black background", "green/red only for status with a word or symbol", "personal settings only inside this palette"]},
        "decisions": ["APERTURE main action: black void, APERTURE edge, faint halo, white text; the white pill of D 0.2 is retired", "D is the only design family; A-C removed", "main action: full width, 48 px, 16 px text, pill",
                      "secondary buttons compact (44 px, 14 px)", "page margin 20-24 px", "warnings neutral, no new colour"]}
cur = {**META, "files": {f: hashlib.sha256((DS / f).read_bytes()).hexdigest() for f in FILES}}
p = DS / "DS_VERSION.json"
if "--write" in sys.argv:
    p.write_text(json.dumps(cur, ensure_ascii=False, indent=2) + "\n"); print("written", p); sys.exit(0)
old = json.loads(p.read_text()) if p.exists() else None
if old != cur:
    print("DS_VERSION.json is out of date: run python3 tools/ds_version.py --write"); sys.exit(1)
print("DS_VERSION ok", cur["version"])
