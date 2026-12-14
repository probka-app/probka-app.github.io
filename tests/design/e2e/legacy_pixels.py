#!/usr/bin/env python3
"""Pixel check of every e2e_legacy frame: no colour of the retired design (old accent yellow #f2c94c, old background #0b0b0c,
old cards #151517/#1c1c1f, light theme #fafaf7, old paid page greens #d7f0cb/#2f8a1f). Usage: legacy_pixels.py <frames dir>"""
import sys, pathlib
import numpy as np
from PIL import Image
OLD = {"accent #f2c94c": ((242, 201, 76), 18), "bg #0b0b0c": ((11, 11, 12), 0), "card #151517": ((21, 21, 23), 0), "field #1c1c1f": ((28, 28, 31), 0),
       "light #fafaf7": ((250, 250, 247), 2), "paid #d7f0cb": ((215, 240, 203), 6), "paid #2f8a1f": ((47, 138, 31), 10)}
frames = sorted(pathlib.Path(sys.argv[1]).glob("*.png")); bad = []
for f in frames:
    a = np.asarray(Image.open(f).convert("RGB")).reshape(-1, 3).astype(int); n = len(a); hits = {}
    for k, (c, t) in OLD.items():
        m = int((np.abs(a - np.array(c)) <= t).all(axis=1).sum())
        if m > max(40, n * 0.0005): hits[k] = m          # anti-aliasing noise is ignored, any real area is not
    if hits: bad.append(f"{f.name}: {hits}")
print(f"pixels: {len(frames)} frames, {len(bad)} with retired-design colours"); [print("  " + x) for x in bad[:20]]
sys.exit(1 if bad or not frames else 0)
