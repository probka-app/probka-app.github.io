# YuVi Studio

Site: https://studio.yuvi.life (GitHub Pages from `main`).

Active site: `/s/` (sign-in, account, owner cabinet). `/` forwards to `/s/`; `paid.html` is the bank return page.
The old constructor and the R1 tools were retired by owner decision D-01 (2026-12-03/04); their code stays in the Git history.
`supabase/functions/` holds Edge Function sources; they are deployed separately and are not changed by the site.

## yuvi.life (головна платформи)

`portal/` is the main page of the YuVi platform for `yuvi.life`. It is a self-contained static site with relative links,
so it does not touch `/s/`, `CNAME` or studio.yuvi.life. GitHub Pages serves only one domain per repository, so
`yuvi.life` is served from this folder by Cloudflare Pages (owner's setup, see the PR): connect this repository,
framework preset "None", build command empty, build output directory `portal`, production branch `main`, then add
the custom domain `yuvi.life` (and `www.yuvi.life`). `portal/_headers` sets the security headers there.
Checks: `node --test tests/portal/portal.test.mjs`.
