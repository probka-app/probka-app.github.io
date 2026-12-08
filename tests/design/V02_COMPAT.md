# Contract yuvi.mp v0.2 (proposal) — compatibility of DS 0.2.0-d.1 (YUVI-DESIGN-INTEGRATION-001, 2026-12-08)

Source of the proposal: Notion YUVI-MP-REGISTRY-001, entry 2026-12-07 19:47 UTC (from the design thread; not an owner decision).
v0.2 is still a proposal. This note checks the three points against what exists now; it does not approve anything.

| v0.2 point | State at PR #36 a5afcfa + Workspace 277db6f | Verdict |
|---|---|---|
| 1. Shared DS under a versioned path `/s/assets/ds/v0.1/`, never overwritten | The DS lives at the flat path `/s/assets/ds/`. D changed `variants.css` and `components.css` in place; the version is now recorded in `s/assets/ds/DS_VERSION.json` (0.2.0-d.1, sha256 of the four files, checked by `tools/check_design.py`). Nothing is published yet (no merge), so no consumer depends on the old bytes. | **Gap.** Content is versioned, the path is not. Proposed fix at merge time: serve the accepted files under `/s/assets/ds/v0.2/` as well, and never edit that folder again. Needs the owner's decision on v0.2. |
| 2. Each product keeps a pinned copy with DS_VERSION (version + sha256); updates only by its own PR | Workspace: `app/ds/` pinned from a5afcfa, `design/ds-pin/PIN.json` + `DS_VERSION.json`, test `tests/ds-pin.test.mjs`. Price Guard test copy: pinned by `tests/design/mp-reuse/build_copy.sh` at build time. Micro-product PRs #32–#35 are not changed. | **Compatible.** PIN/DS_VERSION live outside the served folder in Workspace because its bundle scanner refuses 64-hex strings (scanner not weakened). |
| 3. A product adds only an adapter, no engine or logic change | Workspace: `adapter.workspace.css` + link lines in `app/index.html` (Google Fonts removed); screens, catalog, navigation, engines unchanged. Price Guard copy: only `<head>` links + `adapter.css`; engine.js/app.js/style.css byte-identical; unit 50/50, e2e 17/17. | **Compatible.** |
| Gap noted on 07.12: no warning token | DS now has `--yv-warning` / `--yv-warning-mark` (neutral white text + mark; owner 08.12: no new colour). Price Guard adapter maps `--warn` to it. | **Closed** (by the owner's decision). |

Other differences a v0.2 text would need to state:
- The DS has no light theme. Workspace's theme switch («Тема») no longer changes colours; the button is still there (screens unchanged).
- The main action is full width. A product with two primary buttons in one row would get two full-width rows; the DS rule stays «one main action per screen».
