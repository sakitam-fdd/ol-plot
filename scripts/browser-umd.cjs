const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');

async function run(browser, root) {
  const dir = path.resolve(root);
  const olDir = path.dirname(require.resolve('ol/package.json', { paths: [dir] }));
  const version = require(path.join(olDir, 'package.json')).version;
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setContent('<div id="map" style="width:800px;height:500px"></div>');
  for (const file of [path.join(olDir, 'ol.css'), path.join(dir, 'dist/ol-plot.css')])
    await page.addStyleTag({ path: file });
  // OL 6 distributes its browser build separately, in the official release archive.
  const bundle =
    version.startsWith('6.') && process.env.OL_RELEASES
      ? path.join(process.env.OL_RELEASES, 'v' + version + '-dist', 'ol.js')
      : path.join(olDir, 'dist/ol.js');
  const url = 'https://ol.test/ol.js';
  await page.route(url, (route) => route.fulfill({ path: bundle, contentType: 'application/javascript' }));
  await page.addScriptTag({ url });
  await page.addScriptTag({ path: path.join(dir, 'dist/ol-plot.js') });
  assert.deepEqual(errors, []);
  await page.evaluate(() => {
    const center = ol.proj.fromLonLat([116, 39]);
    const map = new ol.Map({ target: 'map', view: new ol.View({ center, zoom: 6 }) });
    map.renderSync();
    const plot = new olPlot.default(map);
    const zoom = map
      .getInteractions()
      .getArray()
      .find((i) => i instanceof ol.interaction.DoubleClickZoom);
    window.pairs = 0;
    map.on('dblclick', () => {
      window.pairs++;
    });
    window.viewState = () => [...map.getView().getCenter(), map.getView().getResolution(), zoom.getActive()];
    window.begin = (continuous, stopClick) =>
      plot.plotDraw.activate('Point', stopClick === undefined ? { continuous } : { continuous, stopClick });
    window.clearPlot = () => plot.plotUtils.removeAllFeatures();
    window.check = () => {
      if (plot.store.getAll().length !== 3 || !plot.plotDraw.isDrawing()) throw Error('continuous drawing');
      plot.plotDraw.cancel();
      plot.plotUtils.addFeatures([
        {
          geometry: { type: 'PlotText', coordinates: center },
          properties: { id: 'note', value: 'test', width: 100, height: 50, style: {} },
        },
      ]);
      const data = plot.exportScene();
      plot.plotUtils.removeAllFeatures();
      plot.importScene(data);
      const text = map.getOverlayById('note');
      if (!(text instanceof ol.Overlay) || plot.store.getAll().length !== 3) throw Error('restore');
      const [x, y] = ol.proj.toLonLat(text.getPosition());
      if (Math.abs(x - 116) > 1e-7 || Math.abs(y - 39) > 1e-7) throw Error('projection');
      plot.plotEdit.activate(plot.store.getAll()[0]);
      plot.plotEdit.deactivate();
      if (!zoom.getActive()) throw Error('zoom not restored');
      zoom.setActive(false);
      plot.plotDraw.activate('Circle');
      plot.plotDraw.cancel();
      plot.destroy();
      if (map.getOverlays().getLength() || zoom.getActive()) throw Error('cleanup');
    };
  });
  const before = await page.evaluate(() => viewState());
  await page.evaluate(() => begin(false));
  await page.mouse.click(180, 140);
  await page.mouse.click(580, 360);
  await page.waitForTimeout(550);
  assert.equal(await page.evaluate(() => window.pairs), 0, 'default stopClick must suppress paired dblclick');
  assert.deepEqual(await page.evaluate(() => viewState()), before, version + ' point then distant click (stopClick)');
  await page.evaluate(() => clearPlot());
  await page.evaluate(() => begin(false, false));
  await page.mouse.click(180, 140);
  await page.mouse.click(580, 360);
  await page.waitForTimeout(550);
  assert.equal(await page.evaluate(() => window.pairs), 1, 'the rapid clicks must be paired by OL when stopClick is false');
  assert.deepEqual(await page.evaluate(() => viewState()), before, version + ' point then distant click');
  await page.evaluate(() => begin(true));
  await page.mouse.click(200, 200);
  await page.mouse.click(450, 200);
  await page.evaluate(() => check());
  await page.mouse.dblclick(530, 330);
  await page.waitForTimeout(550);
  assert.deepEqual(await page.evaluate(() => viewState()), [...before.slice(0, 3), false]);
  assert.deepEqual(errors, []);
  await page.close();
  console.log('UMD', version, 'passed');
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    for (const root of ['packages/ol-plot', ...process.argv.slice(2)]) await run(browser, root);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
