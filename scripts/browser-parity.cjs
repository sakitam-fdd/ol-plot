// Supply package roots with their own node_modules/ol. The first is the reference.
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    let baseline;
    for (const root of ['packages/ol-plot', ...process.argv.slice(2)]) {
      const dir = resolve(root);
      const version = require(require.resolve('ol/package.json', { paths: [dir] })).version;
      const page = await browser.newPage({ deviceScaleFactor: 1 });
      await page.setContent(
        '<style>body{margin:0}</style><div id="map" style="width:480px;height:320px;background:white"></div>',
      );
      const bundle = buildSync({
        stdin: {
          resolveDir: dir,
          contents: `
 import Plot from './dist/ol-plot.es.js';
 import {Map,View} from 'ol';
 const map=new Map({target:'map',controls:[],view:new View({center:[0,0],zoom:6})});
 map.renderSync();
 const plot=new Plot(map);
 const draw=(kind,pixels,params)=>{
 if(!plot.plotDraw.drawCoordinates(kind,pixels.map(p=>map.getCoordinateFromPixel(p)),params))throw Error(kind);
 };
 draw('ClosedCurve',[[45,50],[125,35],[192,142],[80,189]]);
 draw('Polyline',[[35,270],[380,270]],{annotation:{kind:'dimension',text:'m'}});
 draw('Point',[[310,95]],{annotation:{kind:'number',text:'12'}});
 map.renderSync();
 window.ready=plot.store.getAll().length;
 `,
        },
        bundle: true,
        write: false,
      });
      await page.addStyleTag({ path: require.resolve('ol/ol.css', { paths: [dir] }) });
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      assert.equal(await page.evaluate(() => window.ready), 3);
      const shot = (await page.locator('#map').screenshot()).toString('base64');
      baseline ??= shot;
      const diff = await page.evaluate(
        async ([a, b]) => {
          const read = async (src) => {
            const img = new Image();
            img.src = 'data:image/png;base64,' + src;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = img.width;
            canvas.height = img.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            return ctx.getImageData(0, 0, img.width, img.height).data;
          };
          const x = await read(a),
            y = await read(b);
          let count = 0,
            ink = 0;
          for (let i = 0; i < x.length; i += 4) {
            if (y[i] < 235) ink++;
            if (Math.max(...[0, 1, 2].map((k) => Math.abs(x[i + k] - y[i + k]))) > 24) count++;
          }
          return { count, ink };
        },
        [baseline, shot],
      );
      console.log(version, diff);
      assert.ok(diff.ink > 500 && diff.count < 480 * 320 * 0.005);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
