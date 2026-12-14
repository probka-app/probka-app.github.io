# Design e2e (R2) — private preview only

Runs against the synthetic preview build (no Supabase, no external hosts). Nothing here is served by the live site.

```
tests/design/build_preview.sh <commit> /tmp/pv          # builds /tmp/pv/site + zip
node tests/design/e2e/serve.cjs /tmp/pv/site 8787 &       # applies the _headers CSP
OUT=/tmp/out node tests/design/e2e/e2e_ui.cjs             # components (Design System D) x 3 surfaces, choice flow, start page
OUT=/tmp/out node tests/design/e2e/e2e_editor.cjs         # editor, design check, legacy settings, production guard
OUT=/tmp/out node tests/design/e2e/e2e_legacy.cjs         # LEGACY-REMOVE-001: every state frame by frame with slow assets, D only
python3 tests/design/e2e/legacy_pixels.py /tmp/legacy/frames   # no pixel of a retired-design colour in any frame
OUT=/tmp/out node tests/design/e2e/e2e_nav.cjs            # NAVIGATION-001: one level per screen on 6 phone sizes, back, home, history, drafts, scheme, a11y
node --test tests/design/aperture_gate.test.mjs                # APERTURE-004: the gate FAILS on each retired style put back (10 cases + control)
```

Micro-product reuse (test copy of Price Guard from PR #33, read-only; engine.js/app.js/style.css byte-identical):

```
tests/design/mp-reuse/build_copy.sh <pr33-commit> /tmp/mpr
(cd /tmp/mpr/copy && python3 -m http.server 8765 --bind 127.0.0.1 &) ; (cd /tmp/mpr/orig && python3 -m http.server 8766 --bind 127.0.0.1 &)
(cd /tmp/mpr/copy && node --test mp/price-guard/tests/*.test.mjs)
node /tmp/mpr/copy/mp/price-guard/tests/e2e.browser.mjs http://127.0.0.1:8765/mp/price-guard/ /tmp/mpr/e2e
OUT=/tmp/out node tests/design/e2e/mp_ds.cjs              # contrast, targets, colours: own vs DS copy
```

Note: the preview CSP (`script-src 'self'`) blocks the inline forwarder script of `/index.html`, so in the preview `/` goes to `/s/` by the meta refresh and drops the query (`?paid=1`). The live site runs the script and keeps it (checked on studio.yuvi.life 2026-12-11). The legacy e2e therefore checks only what is shown, not the target address, for `/?paid=1` and sign-in links.
