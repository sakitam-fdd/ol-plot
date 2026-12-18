const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');
const { resolve } = require('node:path');
async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const bundle = buildSync({
      stdin: {
        resolveDir: resolve('playground/single'),
        contents: `
 import Plot from 'ol-plot/core';
 import 'ol-plot/core.css';
 import {Map,View} from 'ol';
 window.PlotClass=Plot;
 window.stress=(count)=>{
   for(let i=0;i<count;i++){
     const map=new Map({target:'map',controls:[],view:new View({zoom:5,center:[0,0]})});
     map.renderSync();
     const plot=new Plot(map,{historyLimit:10});
     plot.plotEdit.vertexTools=true;
     plot.plotDraw.drawCoordinates('Polyline',[[0,0],[1000,1000]]);
     plot.plotEdit.activate(plot.store.getAll()[0]);
     if(!plot.plotEdit.insertVertex(1,[400,500]))throw Error('insert');
     plot.plotDraw.activate('Circle');
     plot.plotDraw.cancel();
     plot.destroy();map.dispose();
   }
 };
 window.prepare=async(projection,zoom,rotation)=>{
   const {attachEditControl}=await import('ol-plot/editor');
   const map=new Map({target:'map',controls:[],view:new View({projection,zoom,rotation,center:[0,0]})});
   map.renderSync();
   const plot=new Plot(map);
   const point=(x,y)=>map.getCoordinateFromPixel([x,y]);
   plot.plotDraw.drawCoordinates('Polygon',[point(60,80),point(300,110),point(140,240)]);
   map.renderSync();
   const features=plot.store.getAll();
   if(features.length!==1)throw Error('polygon missing');
   window.cycle=(count)=>{
     for(let i=0;i<count;i++){
       const control=attachEditControl(plot);
       plot.store.select(features);
       control.destroy();
     }
     map.renderSync();
   };
   window.show=()=>{const c=attachEditControl(plot);plot.store.select(features);map.renderSync();window.hide=()=>c.destroy()};
   window.release=()=>{plot.destroy();map.dispose()};
 };`,
      },
      bundle: true,
      write: false,
      outdir: 'qa',
      define: { 'process.env.NODE_ENV': '"production"' },
    });
    for (const [projection, zoom, rotation, dpr] of [
      ['EPSG:3857', 4, 0, 1],
      ['EPSG:4326', 7, 0.5, 2],
    ]) {
      const page = await browser.newPage({ deviceScaleFactor: dpr });
      await page.setContent('<div id="map" style="width:420px;height:340px;background:white"></div>');
      await page.addStyleTag({ path: 'playground/single/node_modules/ol/ol.css' });
      await page.addStyleTag({ path: 'packages/ol-plot/dist/editor.css' });
      await page.addStyleTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.css')).text });
      await page.addScriptTag({ content: bundle.outputFiles.find((f) => f.path.endsWith('.js')).text });
      await page.evaluate((args) => window.prepare(...args), [projection, zoom, rotation]);
      const map = page.locator('#map');
      const before = await map.screenshot();
      await page.evaluate(() => window.show());
      const active = await map.screenshot();
      assert.ok(!active.equals(before));
      await page.evaluate(() => {
        window.hide();
        window.cycle(10);
      });
      const cdp = await page.context().newCDPSession(page);
      const heap = async () => {
        await cdp.send('HeapProfiler.collectGarbage');
        return (await cdp.send('Runtime.getHeapUsage')).usedSize;
      };
      const start = await heap();
      await page.evaluate(() => window.cycle(250));
      const end = await heap();
      assert.equal(await page.locator('.ol-plot-selection-frame,.ol-plot-selection-mask').count(), 0);
      assert.ok((await map.screenshot()).equals(before), 'visual changes after detach');
      await page.evaluate(() => window.show());
      assert.ok((await map.screenshot()).equals(active), 'visual changes after remount');
      console.log(projection, zoom, rotation, dpr, '250 cycles after GC', start, end);
      await page.evaluate(() => {
        window.release();
        delete window.release;
        delete window.show;
        delete window.hide;
        delete window.cycle;
      });
      if (dpr === 1) {
        for (let i = 0; i < 20; i++) await page.evaluate(() => window.stress(50));
        await page.waitForTimeout(250);
        await heap();
        const { result } = await cdp.send('Runtime.evaluate', { expression: 'window.PlotClass.prototype' });
        const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId });
        const retained = await cdp.send('Runtime.callFunctionOn', {
          objectId: objects.objectId,
          functionDeclaration: 'function(){return this.length}',
          returnByValue: true,
        });
        console.log('1000 map cycles, retained plots', retained.result.value);
        assert.equal(retained.result.value, 0);
        assert.equal(await page.locator('.ol-viewport,.ol-plot-midpoint,.plot-helper-control-point-div').count(), 0);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
