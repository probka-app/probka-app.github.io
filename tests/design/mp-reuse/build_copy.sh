#!/usr/bin/env bash
# R2 reuse proof. Builds a TEST COPY of Price Guard (PR #33 head, read-only) that uses the shared DS files, without changing
# the product: engine.js, app.js and style.css are copied byte for byte and their SHA-256 are compared with the source.
# Usage: tests/design/mp-reuse/build_copy.sh <price-guard-commit> <outdir>
set -euo pipefail
SRC_COMMIT="${1:?commit of PR #33}"; OUT="${2:?out dir}"; HERE="$(cd "$(dirname "$0")" && pwd)"; REPO="$(cd "$HERE/../../.." && pwd)"
mkdir -p "$OUT/orig" "$OUT/copy"
git -C "$REPO" archive "$SRC_COMMIT" mp/price-guard | tar -x -C "$OUT/orig"
cp -R "$OUT/orig/mp" "$OUT/copy/"
D="$OUT/copy/mp/price-guard"; mkdir -p "$D/ds"
# pinned copies of the shared DS files (same bytes as s/assets/ds at this commit)
cp "$REPO/s/assets/ds/tokens.css" "$REPO/s/assets/ds/components.css" "$REPO/s/assets/ds/variants.css" "$D/ds/"
cp "$HERE/adapter.price-guard.css" "$D/ds/adapter.css"
# index.html: only the <head> gets the DS links after the product's own stylesheet, and the candidate variant D marker
python3 - "$D/index.html" <<'PY'
import sys; p=sys.argv[1]; s=open(p,encoding="utf-8").read()
a='<link rel="stylesheet" href="style.css">'; assert s.count(a)==1
s=s.replace(a,'<link rel="stylesheet" href="ds/tokens.css">\n<link rel="stylesheet" href="ds/components.css">\n<link rel="stylesheet" href="ds/variants.css">\n'+a+'\n<link rel="stylesheet" href="ds/adapter.css">')
assert s.count('<html lang="uk">')==1; s=s.replace('<html lang="uk">','<html lang="uk" data-yv-variant="d">')
open(p,"w",encoding="utf-8").write(s)
PY
for f in engine.js app.js style.css demo/demo-data.js manifest.json; do
  a=$(sha256sum "$OUT/orig/mp/price-guard/$f" | cut -d' ' -f1); b=$(sha256sum "$D/$f" | cut -d' ' -f1)
  [ "$a" = "$b" ] && echo "identical $f $a" || { echo "CHANGED $f"; exit 1; }
done
diff -u "$OUT/orig/mp/price-guard/index.html" "$D/index.html" > "$OUT/index.diff" || true
echo "copy ready: $D"
