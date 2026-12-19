const fs = require('node:fs');
const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const { buildSync } = require('esbuild');
const path = require('node:path');
for (const file of [
  'ol-plot.es.js',
  'ol-plot.js',
  'core.mjs',
  'editor.mjs',
  'workflow.mjs',
  'meteorology.mjs',
  'editor.css',
  'ol-plot.css',
]) {
  const size = gzipSync(fs.readFileSync('packages/ol-plot/dist/' + file)).length;
  console.log(file, size);
}
const out = buildSync({
  stdin: {
    contents: "import Plot from 'ol-plot/core'; import 'ol-plot/core.css'; window.Plot=Plot;",
    resolveDir: path.resolve('playground/single'),
  },
  bundle: true,
  outdir: 'check',
  write: false,
});
for (const f of out.outputFiles)
  assert.doesNotMatch(f.text, /ol-plot-selection-frame|polygon-clipping|ColdFront|ThunderstormArea/);
