# YuVi Design System on the site (YUVI-DESIGN-IMPLEMENT-001)

Status: **Design System D accepted by the owner as the basis for integration (2026-12-08, YUVI-DESIGN-INTEGRATION-001); it is the only design.
The unapproved candidates A–C, the `?yv=` switch (`variant.js`) and the variant bar were removed on 2026-12-11 (owner: «Повністю прибери старий
непогоджений дизайн … не допускай повторного використання старого дизайну на сайті»); they stay only in the Git history. Not merged, not in production.**

Owner source (verbatim, 2026-12-08 21:33Z, Notion SENT-DESIGN-INTEGRATION-001): «Приймаю варіант D як візуальну основу подальшої інтеграції.
Основна дія екрана — біла кнопка на всю доступну ширину, висота 48 px, текст 16 px, повне заокруглення. Допоміжні кнопки компактні.
Відступи сторінки 20–24 px. Попередження поки нейтральні, без нового кольору. Використовуй наявну єдину YuVi Design System. Не створюй нову систему.»
Version and file hashes: `DS_VERSION.json` (`python3 tools/ds_version.py` checks it; `--write` after a DS change).

Owner decisions applied: D is the only design; the screen's main action (`.yv-btn--primary`, site `.btn.primary` / `.c-button.primary`) is white,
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
| `variants.css` | Design System D values (white main button, soft shape, page margin 20–24 px) | new; A–C removed 2026-12-11 |

Rules (owner, UVT-CTX-0009): background always black; colours only black, white, gray, blue, green, red; small symbols and icons.
Blue = links and focus; green = success; red = error; a colour always comes with a word.

## Design System D (the only design)
| main button | shape and surfaces |
|---|---|
| white, black text, full width, 48 px, 16 px, pill | soft: radius 18/12, surfaces `#141414`/`#1f1f1f`, border `#333333` |

`python3 tools/check_design.py` checks WCAG contrast for every text/accent pair on every surface, the palette, and that no old design hook
(variant switch, `?yv=`, light theme, off-palette colours in served pages) comes back on the active site.

## Reuse in another page or product
```html
<link rel="stylesheet" href="/s/assets/ds/tokens.css">
<link rel="stylesheet" href="/s/assets/ds/components.css">
<link rel="stylesheet" href="/s/assets/ds/variants.css">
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
