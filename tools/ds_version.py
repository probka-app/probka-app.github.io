#!/usr/bin/env python3
"""Writes or checks s/assets/ds/DS_VERSION.json: the DS version and sha256 of the files a product pins (yuvi.mp v0.2 proposal:
each product keeps a pinned copy with DS_VERSION; updates only by its own PR). Run without args to check, --write to regenerate."""
import hashlib, json, sys
from pathlib import Path
DS = Path(__file__).resolve().parent.parent / "s" / "assets" / "ds"
FILES = ["tokens.css", "components.css", "variants.css", "icons.js"]
META = {"name": "YuVi Design System", "version": "0.2.0-d.2",
        "status": "Design System D accepted by the owner as the basis for integration (2026-12-08, YUVI-DESIGN-INTEGRATION-001); the only design: candidates A-C and the preview switch removed (2026-12-11); not merged, not in production",
        "base": "uvt-core design/yuvi-ds/v0.1 @ a34730d",
        "decisions": ["D only (white main action, soft shape); A-C removed", "main action: full width, 48 px, 16 px text, pill",
                      "secondary buttons compact (44 px, 14 px)", "page margin 20-24 px", "warnings neutral, no new colour"]}
cur = {**META, "files": {f: hashlib.sha256((DS / f).read_bytes()).hexdigest() for f in FILES}}
p = DS / "DS_VERSION.json"
if "--write" in sys.argv:
    p.write_text(json.dumps(cur, ensure_ascii=False, indent=2) + "\n"); print("written", p); sys.exit(0)
old = json.loads(p.read_text()) if p.exists() else None
if old != cur:
    print("DS_VERSION.json is out of date: run python3 tools/ds_version.py --write"); sys.exit(1)
print("DS_VERSION ok", cur["version"])
