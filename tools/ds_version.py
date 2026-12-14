#!/usr/bin/env python3
"""Writes or checks s/assets/ds/DS_VERSION.json: the DS version and sha256 of the files a product pins (yuvi.mp v0.2 proposal:
each product keeps a pinned copy with DS_VERSION; updates only by its own PR). Run without args to check, --write to regenerate."""
import hashlib, json, sys
from pathlib import Path
DS = Path(__file__).resolve().parent.parent / "s" / "assets" / "ds"
FILES = ["tokens.css", "components.css", "variants.css", "icons.js", "aperture-mark.svg", "symbols.js", "aperture.css"]
META = {"name": "YuVi Design System", "version": "0.3.0-aperture.7", "channel": "candidate",
        "status": "APERTURE (YUVI-DESIGN-APERTURE-003/004) refined by FRESH-003..006 (YUVI-APERTURE-IMPLEMENT-001): universal symbol catalogue symbols.js built byte-for-byte on the owner's home-screen reference FRESH-006. CANDIDATE for owner acceptance on a real iPhone; not approved tokens, not merged, not in production",
        "previous": {"version": "0.3.0-aperture.6", "status": "candidate NEXT-004 (YAB HOME vectors), shown to the owner 2026-12-14; acceptance pending, not approved; commit 8f46a1e"},
        "yab": "NEXT-005: intentHomeHtml + followVisualViewport + .ap-wh* = Workspace HOME candidate with one universal intent field near 60-65 % height and a keyboard state (proposal, not approved geometry). DISCOVERY-LEARNING Preview: levelHtml(home) = Головна one tap where a product has no bottom bar (the approved YAB home has none). NEXT-004: YAB_HOME / YAB_SYMBOL / yabSymbolSvg / yabMarkSvg / yabHomeHtml + .yab-home* = vector candidates fitted to YAB-HOME-OWNER-REFERENCE-001 (sha256 e69cd004…); the raster stays the reference",
        "yab_reference": {"what": "YAB-HOME-OWNER-REFERENCE-001.webp (IMG_4282), owner upload 2026-12-14 20:33Z, 1320x1516", "sha256": "e69cd004bdb8ec51167fc9add218079ebdf9e1d17f236264615047a3ba4068e5", "in": "symbols.js YAB_HOME / YAB_SYMBOL (vector candidates fitted to the raster; the raster is not embedded)"},
        "navigation": "PERCEPTION-AUDIT-002 + NAVIGATION-001: levelHtml() = one screen one level in the composition of FRESH-006 (title, symbols with short labels in open space, reference bottom bar, Назад, Головна one tap); headings never draw a focus ring", "perception": "PERCEPTION-AUDIT-001: aperture.css = one set of screen rules (context title, proximity groups, reference type scale on the person's text size, state + next action, problem, focus, home accessibility profile)",
        "reference": {"what": "APERTURE-FRESH-006-reference.zip, owner upload 2026-12-13 15:30Z (Notion YUVI-APERTURE-REFERENCE-001)", "zip_sha256": "b324b118980b60e948e7911f6899aa1fcb943f3328fc42bb885d8264af766c5c", "svg_sha256": "0263d0992320102e0c4f0b0a91ea5117e88439219e2c1e04ad7cdc07900825bb", "png_sha256": "ba4154c386d30ef1cc1ca1eba67953d2877d7b1e130e5590d4115c8e2e01e262", "in": "symbols.js REFERENCE (byte copy, checked by tools/check_legacy.py)"},
        "symbol_rules": {"section_palette_only_in": "symbols.js", "inline_mark_tile": "none (tile only for the app icon)", "max_section_box_of_home_ring": "36 units <= 42.31 (FRESH-005: 67.7/96 of a 60 tile)", "nav": "neutral #dce4ee current / #929baa other", "status_colours": "separate from section colours"},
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
