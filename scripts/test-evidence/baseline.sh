#!/bin/bash
set -euo pipefail
dir=scripts/test-evidence
out=reports/baseline
mkdir -p "$out"
revision=$(node "$dir/collect.mjs" --print-revision .)
status=0
./node_modules/.bin/playwright test baseline.spec.mjs --reporter=json > "$out/browser.json" || status=$?
node "$dir/collect.mjs" --from playwright-json --input "$out/browser.json" --suite webhub-baseline --evidence-kind actual --run baseline --revision-from-git . --out "$out/observed.json"
node "$dir/check-results.mjs" --declared "$dir/declared.json" --observed "$out/observed.json" --expect-revision "$revision" --report "$out/report.json" --text "$out/report.txt"
exit "$status"
