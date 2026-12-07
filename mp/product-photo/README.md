# MP-002 Product Photo (draft)

Фото товарів для магазину: пакетно приводить фото до потрібних розмірів і формату, називає файли за SKU,
показує пропущені й дубльовані фото та збирає результат у ZIP. Усе відбувається в браузері, без мережі й без AI.

Contract: `yuvi.mp/v0.1` (proposal, coordinator threads YUVI-MP-COORD-001/002). Status: **draft** — not linked from the site, not deployed.

## What it does
- Batch input (file picker with multiple selection or drag-and-drop), JPG / PNG / WEBP; HEIC where the browser decodes it (Safari).
- Output sizes: presets 1000×1000, 1200×1200, 2000×2000, 800×800, 1080×1350, 1200×1600, or custom `WxH` (16–8000 px), up to 4 per batch.
- Fit: **contain (default)** — the whole photo stays visible and is letterboxed on a background colour; *cover* crops edges only when chosen.
  Small photos are not upscaled unless the user ticks it. Optional padding in %.
- Format: JPG (quality slider), WEBP (if the browser can encode it), PNG. Transparent background is kept for PNG/WEBP on request;
  for JPG it is flattened onto the chosen colour (white by default).
- EXIF orientation: the browser applies it on decode; if a browser returns the stored (sideways) pixels, the tool rotates them itself.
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

## Memory limits (iPhone)
Up to 50 photos per batch, photos over 24.5 MP are refused before decoding (size read from the file header; this lets the 24 MP iPhone
default 5712×4284 through and refuses 48 MP shots), up to 4 sizes,
up to 300 MB of results held for the ZIP. One photo is decoded at a time; every canvas is shrunk to 0×0 and the bitmap is closed right after use.
The output canvas never exceeds 16.7 MP (iOS Safari limit). These limits are engineering choices, **not measured on a real iPhone**.

Experiment (off by default): decoding big photos straight to ~1.5× the needed size (`createImageBitmap` resize options).
In headless Chromium it gave no memory gain (23 photos of 24/12 MP: largest renderer peak 299 MB with it vs 279 MB without, 5.2 s vs 4.2 s),
so it stays off until it is measured on iPhone Safari.

## Delivery
`a[download]` only. Results are always shown on screen (summary, issue lists, previews, report as text).
Inside sandboxed iframes (Claude artifacts, the `/t/` adapter) downloads are blocked; the page tells the user to open it directly.
No cross-window APIs are used (checked by a test).

## Tests
```
node --test "mp/product-photo/tests/*.test.mjs"           # engine, no dependencies
node mp/product-photo/tests/e2e.browser.mjs /tmp/pp-e2e    # headless Chromium via Playwright (iPhone 13 emulation), python3 + Pillow for independent checks
```
All test photos are synthetic and drawn in the browser (`demo/demo.js`, the e2e script). The e2e script re-opens the produced ZIP with
Python `zipfile` and Pillow and checks pixels: corner markers survive "contain", EXIF-6 output is upright, PNG alpha survives,
JPG transparency is flattened to white, small photos are not upscaled, no EXIF left in outputs.

## Files
`index.html` (CSP: `connect-src 'none'`, noindex), `manifest.json`, `engine.js` (pure logic), `app.js` (UI), `style.css`, `demo/demo.js`, `tests/`.
