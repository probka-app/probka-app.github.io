#!/usr/bin/env bash
# Builds the PRIVATE, SYNTHETIC design preview ZIP from a commit (YUVI-DESIGN-IMPLEMENT-001-R2, R3).
# Usage: tests/design/build_preview.sh <commit> <out-dir> [price-guard-commit]
# R3: with a Price Guard commit (PR #33, read-only), the DS test copy is included at /preview/mp/price-guard/ (engine, app and
# style byte-identical; tests/design/mp-reuse/build_copy.sh checks it), so the reuse proof can be opened, not only read in logs.
# The site files are taken byte-for-byte from <commit>, with exactly one preview-only change, recorded in build.json:
#   s/assets/core.js loads /preview/fake-supabase.js instead of the supabase-js CDN file, so no request leaves the preview.
# _headers adds a CSP that only allows this origin (connect-src 'self'), so even a mistake cannot reach Supabase.
set -euo pipefail
commit=$(git rev-parse "$1"); out=$2; pg=${3:-}; site="$out/site"
rm -rf "$site"; mkdir -p "$site"
git archive "$commit" | tar -x -C "$site"
mkdir -p "$site/preview"; cp "$site"/tests/design/preview/* "$site/preview/"
rm -rf "$site/supabase" "$site/tools" "$site/tests" "$site/CNAME" "$site/README.md"
cdn='https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js'
n=$(grep -c "$cdn" "$site/s/assets/core.js"); [ "$n" = 1 ] || { echo "expected 1 CDN line, got $n"; exit 1; }
sed -i "s#$cdn#/preview/fake-supabase.js#" "$site/s/assets/core.js"
mp=""
if [ -n "$pg" ]; then
  tmp=$(mktemp -d); "$(dirname "$0")/mp-reuse/build_copy.sh" "$pg" "$tmp" >/dev/null
  mkdir -p "$site/preview/mp"; cp -R "$tmp/copy/mp/price-guard" "$site/preview/mp/price-guard"; rm -rf "$site/preview/mp/price-guard/tests" "$site/preview/mp/price-guard/tools"
  mp=",\"price-guard test copy (PR #33 @ $(git rev-parse "$pg")): preview/mp/price-guard/\""
fi
cat > "$site/_headers" <<'H'
/*
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'; object-src 'none'
  X-Robots-Tag: noindex, nofollow
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
H
cat > "$site/build.json" <<J
{"task":"YUVI-DESIGN-IMPLEMENT-001-R3","repo":"probka-app/probka-app.github.io","pr":36,"commit":"$commit",
 "data":"synthetic only: no Supabase, no external hosts (CSP connect-src 'self')",
 "preview_only_changes":["s/assets/core.js: supabase-js CDN URL -> /preview/fake-supabase.js (1 line)","_headers","build.json","preview/ (copy of tests/design/preview/)"$mp],
 "removed":["supabase/","tools/","tests/","CNAME","README.md"],"status":"candidate; Design System D (owner 2026-12-08, INTEGRATION-001) is the only design; merge and production not approved"}
J
(cd "$site" && find . -type f ! -name MANIFEST.sha256 | sort | xargs sha256sum > MANIFEST.sha256)
rm -f "$out/yuvi-design-preview-r2.zip"; (cd "$site" && zip -q -r -X "../yuvi-design-preview-r2.zip" .)
sha256sum "$out/yuvi-design-preview-r2.zip"
