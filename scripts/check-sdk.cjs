const fs = require('node:fs');
const assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const { buildSync } = require('esbuild');
const path = require('node:path');
for (const [file, limit] of Object.entries({
  'ol-plot.es.js': 53000,
  'ol-plot.js': 55000,
  'core.mjs': 49000,
  'editor.mjs': 5500,
  'workflow.mjs': 2200,
  'editor.css': 900,
  'ol-plot.css': 3000,
})) {
  const size = gzipSync(fs.readFileSync('packages/ol-plot/dist/' + file)).length;
  console.log(file, size);
  assert.ok(size <= limit, file + ' exceeds gzip budget ' + limit);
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
for (const f of out.outputFiles) assert.doesNotMatch(f.text, /ol-plot-selection-frame|polygon-clipping/);
