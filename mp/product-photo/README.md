# MP-002 Product Photo (draft)

Фото товарів для магазину: пакетно приводить фото до потрібних розмірів і формату, називає файли за SKU,
показує пропущені й дубльовані фото та збирає результат у ZIP. Усе відбувається в браузері, без мережі й без AI.

Contract: `yuvi.mp/v0.1` (proposal, coordinator threads YUVI-MP-COORD-001/002). Status: **draft** — not linked from the site, not deployed.

## What it does
- Batch input (file picker with multiple selection or drag-and-drop), JPG / PNG / WEBP; HEIC where the browser decodes it (Safari, untested).
- Output sizes: presets 1000×1000, 1200×1200, 2000×2000, 800×800, 1080×1350, 1200×1600, or custom `WxH` (16–8000 px, ≤ 16.7 MP), up to 4 per batch.
- Fit: **contain (default)** — the whole photo stays visible and is letterboxed on a background colour; *cover* crops edges only when chosen.
  Small photos are not upscaled unless the user ticks it. Optional padding in %.
- Format: JPG (quality slider), WEBP (if the browser can encode it), PNG. Transparent background is kept for PNG/WEBP on request;
  for JPG it is flattened onto the chosen colour (white by default).
- EXIF orientation 1–8: at start the page checks with a tiny test image whether the browser applies EXIF on decode;
  if it does not, the tool rotates/mirrors itself. Both paths are tested for all 8 orientations.
- SKU binding: with a SKU list (one per line or CSV, first column) a file matches the longest SKU it starts with, followed by end or a separator
  (`ABC-12_3.jpg`, `abc-12 (3).png` → `ABC-12`; `ABC-123.jpg` does not match `ABC-12`). Without a list only `_<n>`, `_<letter>` and ` (<n>)`
  are treated as a view suffix, so hyphens and digits inside SKUs survive.
- Output names: `<WxH>/<SKU>_<n>.<ext>`, views ordered by their number. File names are made safe for Windows/macOS/Linux; when two SKUs
  produce the same safe name (`SKU 600` and `SKU_600`), the second gets `__2` and the conflict is reported. Nothing is overwritten.
- Report (on screen, `report.csv` with BOM and `;`, `report.json`): exported, exact duplicates (SHA-256 of the file bytes; skipped),
  unreadable files, files without SKU, SKUs without photos, name conflicts, files that look truncated, transparency, EXIF orientation.
- ZIP: store-only (images are already compressed), UTF-8 names, CRC-32, assembled from Blob parts.

## What it does not do
- No AI retouching, background removal, colour correction or product changes. No upload, no account, no payment, no storage.
- No ZIP64 (limit 4 GB / 65535 files). No HEIC in Chrome/Firefox. No RAW/TIFF.
- HEIC decoding and WEBP encoding in Safari are **untested** until the owner's iPhone run.

## Limits (engineering limits, not measured on iPhone)
| Limit | Value |
|---|---|
| Photos per batch | 50 |
| Input per batch | 500 MB |
| Input file | 40 MB |
| Photo size | 24,500,000 pixels ("24 MP class": the 24 MP iPhone default 5712×4284 passes, 48 MP is refused) |
| Output sizes per batch | 4 |
| One output | ≤ 16,777,216 pixels (4096×4096, iOS Safari canvas cap) — bigger sizes are refused, never shrunk |
| Results held for the ZIP | 300 MB, checked before each result is added |

The photo size is read from the file header **before decoding** for JPEG, PNG, WEBP and GIF. For HEIC and other formats
the size is known **only after decoding**, so the check happens then. One photo is decoded at a time; canvases are shrunk to 0×0
and bitmaps closed right after use. Agreed with the coordinator (contract yuvi.mp/v0.1); the real iPhone check is the owner's Safari run.

## Run safety (R2)
- A run works on a frozen snapshot of files and settings. While it runs, controls are locked and a second run is refused.
- Any change after a run (files, sizes, format, SKU list…) discards the old result, its previews and Blob URLs.
- Each photo is committed in **all** chosen sizes or not at all: an error, cancel or the result limit never leaves a partial photo in the ZIP.
  After cancel or the limit the result is marked partial and the ZIP name ends with `-partial`.
- SKU is decided first; duplicates (SHA-256) are only skipped **within one SKU**. Identical photos under different SKUs are kept and reported.
  Ambiguous matches (`ABC-1-2.jpg` fits `ABC` and `ABC-1`) and SKUs differing only by case are reported.
- CSV cells whose first visible character (after spaces, NBSP or control characters) is `= + - @` (or full-width) get a `'` prefix,
  except plain numbers; quoting follows RFC 4180 and is checked with Python's `csv` reader.

## Delivery
`a[download]` only. Results are always shown on screen (summary, issue lists, previews, report as text).
Inside sandboxed iframes (Claude artifacts, the `/t/` adapter) downloads are blocked; the page tells the user to open it directly.
No cross-window APIs are used (checked by a test).

## Tests
```
node --test "mp/product-photo/tests/*.test.mjs"           # engine, no dependencies
node mp/product-photo/tests/e2e.browser.mjs /tmp/pp-e2e    # headless Chromium via Playwright (iPhone 13 emulation), python3 + Pillow for independent checks
```
All test photos are synthetic and drawn in the browser (`demo/demo.js`, the e2e script). The e2e script re-opens the produced ZIPs with
Python `zipfile` and Pillow and checks pixels and real formats: no crop in "contain", EXIF 1–8 upright and not mirrored (browser path and
the tool's own rotation), PNG alpha kept, JPG flattened, no upscale, no EXIF left, output format = chosen format, pixel size = folder name.
It also covers the run lock, snapshot, invalidation, cancel and result-limit atomicity, input limits and the sandboxed iframe.

## Files
`index.html` (CSP: `connect-src 'none'`, noindex), `manifest.json`, `engine.js` (pure logic), `app.js` (UI), `style.css`, `demo/demo.js`, `tests/`.
