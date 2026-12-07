# Price Guard (MP-001) — prototype

Status: **draft**, contract `yuvi.mp/v0`. Not deployed. Synthetic demo data only.

## What it does
Compares an old and a new CSV price list by SKU, entirely in the browser:
- auto-detects `;` `,` TAB delimiters, BOM, quoted fields, UTF-8 or Windows-1251;
- guesses SKU / price / name columns from Ukrainian or English headers; the user can change them;
- statuses: unchanged, up, down (UAH and %), new, missing, duplicate SKU, ambiguous SKU, price error;
- price errors: empty, zero, negative, text, malformed and ambiguous numbers (`1,250`);
- flags sharp changes at or above a user threshold (default 30 %);
- report CSV: UTF-8 BOM, `;`, decimal comma, CSV-injection-safe (`'` before `= + - @ TAB CR`),
  plus on-screen view and "Показати як текст".

## What it does NOT do
No upload, no server, no AI, no storage, no price changes in the source files, no XLSX yet,
no automatic SKU guessing (look-alikes are only flagged), no currency conversion, no payment.

## Files
`index.html` entry · `engine.js` pure logic (ES module) · `app.js` UI · `style.css` ·
`demo/` synthetic CSV + generated `demo-data.js` · `tests/` · `tools/` build helpers · `manifest.json`.

## Checks
```
node --test "mp/price-guard/tests/*.test.mjs"          # unit, no npm deps
python3 -m http.server 8765 --bind 127.0.0.1 &          # from repo root
node mp/price-guard/tests/e2e.browser.mjs http://127.0.0.1:8765/mp/price-guard/ /tmp/pg   # needs preinstalled Playwright
node mp/price-guard/tools/build-demo.mjs                # after editing demo/*.csv
node mp/price-guard/tools/build-single.mjs out.html     # one-file private preview
```
Note: `node --test mp/price-guard/tests` (directory form from the contract) does not work on Node 22; use the glob.
