# Price Guard (MP-001) — prototype

Status: **draft**, v0.3.0, contract `yuvi.mp/v0.1` (proposal). Not deployed. Synthetic demo data only.

## What it does
Compares an old and a new CSV price list by SKU, entirely in the browser:
- auto-detects `;` `,` TAB delimiters, BOM, quoted fields, UTF-8 or Windows-1251;
- guesses SKU / price / name columns from Ukrainian or English headers; the user can change them;
- statuses: unchanged, up, down (UAH and %), new, missing, duplicate SKU, ambiguous SKU, data error;
- strict price grammar (see `engine.js`): thousands groups of exactly 3 digits, one UAH marker at an edge,
  at most 2 significant decimals, ≤ 1 000 000 000 UAH; `1,250`/`1.250`, `12 34`, `1грн2`, other currencies,
  zero, negative and empty prices are refused with a reason;
- flags sharp changes at or above a user threshold (default 30 %).

## Invariants (see the header of `engine.js`)
I1 coverage (every data row in exactly one report row or in the exclusion list, checked at runtime),
I2 SKUs only through Map/Set (`constructor`, `__proto__` … are ordinary SKUs),
I3 "new"/"missing" only when the other file was read completely, otherwise "Не підтверджено",
I4 UAH only, confirmed by the user; currency column and price header checked; no conversion.

## Fail-closed behaviour
- An unclosed quote, a damaged or duplicate header, an ambiguous delimiter, more than half damaged rows,
  an empty/header-only file or a one-column file blocks that file entirely.
- Rows with a wrong number of cells or text after a closing quote are skipped and listed; their SKU gets
  "data error, no verdict" instead of new/missing; other new/missing verdicts get a partial-data warning.
- The report starts with a completeness row and lists every skipped row and warning.
- In the UI every new input (file, paste, clearing, demo) drops the previous table and result first;
  stale async reads are discarded; column or threshold changes invalidate the report;
  compare and export are disabled until the inputs are valid.

## Output
Report CSV: UTF-8 BOM, `;`, decimal comma, `'` before cells starting with `= + - @ TAB CR ＝ ＋ － ＠`
(plain numbers excepted). Download via `a[download]` only; nothing is sent to any other window.
The page never claims a file was saved. "Показати як текст" is the fallback where downloads are blocked.

## What it does NOT do
No upload, server, AI, storage, payment; no XLSX; no automatic SKU guessing; no currency conversion;
no changes to the source files.

## Files
`index.html` · `engine.js` (pure logic, ES module) · `app.js` · `style.css` · `manifest.json` ·
`demo/` (synthetic CSV, generated `demo-data.js`, `EXPECTED.md`) · `tests/` · `tools/`.

## Checks
```
node --test "mp/price-guard/tests/*.test.mjs"                         # unit, no npm deps
python3 -m http.server 8765 --bind 127.0.0.1 &                         # from repo root
node mp/price-guard/tools/build-single.mjs /tmp/pg.html                # one-file preview
node mp/price-guard/tests/e2e.browser.mjs http://127.0.0.1:8765/mp/price-guard/ /tmp/out /tmp/pg.html
node mp/price-guard/tools/build-demo.mjs                               # after editing demo/*.csv
```
