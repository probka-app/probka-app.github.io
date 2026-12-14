# YuVi Design System on the site (YUVI-DESIGN-IMPLEMENT-001)

Status: **Design System D, accepted by the owner (2026-12-08, YUVI-DESIGN-INTEGRATION-001), is the only design of the site.** LEGACY-REMOVE-001 removed the comparison variants A–C and the `?yv=` switch.
Version and file hashes: `DS_VERSION.json` (`python3 tools/ds_version.py` checks it; `--write` after a DS change).

Owner decisions applied: D is the default; the screen's main action (`.yv-btn--primary`, site `.btn.primary` / `.c-button.primary`) is white,
full width, 48 px, 16 px text, pill; secondary buttons stay compact (44 px, 14 px); page margin 20 px, 24 px from 400 px wide;
warnings are neutral (`.yv-status--warn`: white text + «!», tokens `--yv-warning` / `--yv-warning-mark`), no new colour.

One shared system for every YuVi page: this site (`/s/`), the owner cabinet and editor, the micro products (`mp/*`) and Workspace.
It is the existing UVT Design System v0.1, not a new one.

| File | What it is | Origin |
|---|---|---|
| `tokens.css` | colours, type, spacing, radius, 44 px target, focus, motion | byte copy of uvt-core `design/yuvi-ds/v0.1/tokens.css` @ a34730d (+1 provenance line), same blob as in PR #26 |
| `components.css` | buttons, fields, select, segmented choice, card, chip, status, note, disclosure, table, list, tab bar, dialog | uvt-core v0.1 `components.css` @ a34730d + additions marked in the file |
| `icons.js` | small 24×24 stroke icons (shown at 18–20 px); legacy emoji → icon map | from PR #26 (10 DS v0.1 icons + v0.2 candidates) |
| `nav.js` | shared folder navigation (NAVIGATION-001): `createNav` (one level per screen, «Назад»/«Головна», state and drafts kept) and `flowDiagram` (blocks and lines for real links) | new, CANDIDATE (YUVI-DESIGN-NAVIGATION-001); styles = the last section of `components.css` |
| `variants.css` | Design System D values (the only design) | new |

Rules (owner, UVT-CTX-0009): background always black; colours only black, white, gray, blue, green, red; small symbols and icons.
Blue = links and focus; green = success; red = error; a colour always comes with a word.

## Removed variants
A (blue button, compact), B (white button, compact) and C (blue button, soft) were candidates for comparison until the owner accepted D on 2026-12-08. They were removed in LEGACY-REMOVE-001 and live only in git history (PR #36). Nothing on the site can select them.

## Reuse in another page or product
```html
<link rel="stylesheet" href="/s/assets/ds/tokens.css">
<link rel="stylesheet" href="/s/assets/ds/components.css">
<link rel="stylesheet" href="/s/assets/ds/variants.css">   <!-- required: Design System D values; without it the page shows DS v0.1 defaults -->
<button class="yv-btn yv-btn--primary">Створити</button>
<input class="yv-input"> <div class="yv-card">…</div> <span class="yv-status yv-status--ok">Готово</span>
```
No build step and no framework. Icons: `import { iconSvg } from "/s/assets/ds/icons.js"`.

A page that already has its own colour variables can adopt the palette without touching its code by pointing them at the tokens,
for example `:root { --bg: var(--yv-bg); --card: var(--yv-surface-1); --fg: var(--yv-text); --mut: var(--yv-text-2); --accent: var(--yv-action); --ok: var(--yv-success); --bad: var(--yv-danger); }`.
This was checked on the four micro products (PR #32–#35) without changing them; see the PR description for the results and the remaining gaps.

## Navigation (YUVI-DESIGN-NAVIGATION-001, candidate)
```js
import { createNav, flowDiagram } from "/s/assets/ds/nav.js";
createNav(root, { tree: { id: "", label: "YuVi", children: [
  { id: "products", label: "Продукти", icon: "tools", children: async () => [...] },      // a folder: blocks of the next level
  { id: "requests", label: "Запити", render: (box, ctx) => { /* the real tool; may scroll */ } } ] },
  storageKey: "my.app.nav", bottomInset: () => 0 });
```
- One screen = one level. Blocks of a level fit the visible area: 2 columns (4 on a landscape phone), at least 64 px high,
  16 px text; if a level has more, it is shown in portions with «Попередні / Наступні», never smaller.
- «Назад» goes one level up (the real previous screen when there is one), «Головна» to the start screen in one tap.
  Both keep their place on every level; on the start screen they are hidden.
- The level is in the address (`#/products/...`), so a reload or a link opens the same level; browser back works.
- Going back keeps the screen as it was (portion, focused block, fields). Fields of a last-level tool are also kept in
  sessionStorage until the tool calls `ctx.clearDraft()` after saving (passwords and files are never stored).
- `flowDiagram(rows, links)` draws a line only for a listed link; linked blocks can open their level. The links are also listed as text for screen readers.
- No framework, no dependency on the site's `core.js`: Workspace and micro products can use the same file.

## APERTURE (DS 0.3.0-aperture.1, YUVI-DESIGN-APERTURE-003/004)

The owner approved the APERTURE visual direction on 2026-12-11 («Ось це вже той дизайн який мені подобається») and asked to apply
it everywhere with no way back to an earlier design. APERTURE is an evolution of D, not a new design system:

- **Main action** (`.yv-btn--primary`, `.btn.primary`, `.c-button.primary`): black void `#000000`, APERTURE edge
  `#e2ecfa → #8598b4 → #b5c7df` (1.5 px), faint halo `#9aafd1` at `.09`, white text, 48 px, 16 px, pill. A solid white or blue fill is retired.
- **Mark** (`aperture-mark.svg`): graphite tile `#25282d` (corner 23/96), black void (radius 33/96), edge 1.7/96, halo. App icons are rendered
  from it by `tools/aperture_icons.mjs` and locked in `tools/aperture_icons.lock.json`.
- Kept from D: black background, one screen one level with Back/Home, D surfaces, green/red only for status with a word or symbol,
  personal settings only inside this palette (a stored style can change the main action's void to a D surface, never its edge or shape).
- These are the start parameters of the APERTURE-003 demonstration, pending the owner's acceptance on a real iPhone.

Gate: `python3 tools/check_legacy.py` (also inside `node --test tests/design/*.test.mjs`); negative proof: `node --test tests/design/aperture_gate.test.mjs`.
