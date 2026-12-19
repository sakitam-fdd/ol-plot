#!/usr/bin/env bash
# Run against the built single and VitePress sites in the same workspace.
set -euo pipefail
export PLOT_URL="http://127.0.0.1:${PLOT_PORT:-4517}/"
export DOCS_URL="http://127.0.0.1:${DOCS_PORT:-4518}/ol-plot/examples/playground.html"
(cd playground/single && exec ./node_modules/.bin/vite preview --host 127.0.0.1 --port "${PLOT_PORT:-4517}" --strictPort) &
single_pid=$!
(cd docs && exec ./node_modules/.bin/vitepress preview . --host 127.0.0.1 --port "${DOCS_PORT:-4518}") &
docs_pid=$!
trap 'kill "$single_pid" "$docs_pid" 2>/dev/null || true' EXIT
for url in "$PLOT_URL" "$DOCS_URL"; do
  curl --retry 15 --retry-connrefused --retry-delay 1 -fs "$url" >/dev/null
done
kill -0 "$single_pid" "$docs_pid"
node scripts/view-regression.cjs
node scripts/browser-umd.cjs
node scripts/playground-view.cjs
node scripts/browser-smoke.cjs
node scripts/browser-quality.cjs
node scripts/browser-meteorology.cjs
