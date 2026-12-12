# YuVi Studio

Site: https://studio.yuvi.life (GitHub Pages from `main`).

Active site: `/s/` (sign-in, account, owner cabinet). `/` forwards to `/s/`; `paid.html` is the bank return page.
The old constructor and the R1 tools were retired by owner decision D-01 (2026-12-03/04); their code stays in the Git history.
`supabase/functions/` holds Edge Function sources; they are deployed separately and are not changed by the site.

## Release gate (APERTURE-004 ACCEPTANCE-001)
- `python3 tools/check_legacy.py` — the served tree; `--root DIR` — the same rules on a built output.
- `tests/design/build_preview.sh` refuses to write a ZIP unless the commit AND the built output pass the gate.
- `.github/workflows/release-gate.yml` — the gate as a check on every PR and push (report only).
- `.github/workflows/pages-gated.yml` — inert until the owner sets Settings → Pages → Source «GitHub Actions» and the variable
  `YUVI_PAGES_GATED=1`. Until then GitHub Pages publishes `main` directly and the gate is NOT enforced at publication.
