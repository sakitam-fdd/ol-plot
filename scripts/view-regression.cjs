const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const p = await browser.newPage();
    await p.setContent(
      '<div id="map" style="width:800px;height:500px"></div><div id="other" style="width:500px;height:240px"></div>',
    );
    const result = require('esbuild').buildSync({
      stdin: {
        resolveDir: require('node:path').resolve('playground/single'),
        contents: `
 import Plot from 'ol-plot';
 import {editing} from 'ol-plot/workflow';
 import { Map, View } from 'ol';
 import 'ol/ol.css';
 import 'ol-plot/style.css';
 const map=new Map({target:'map',view:new View({center:[0,0],zoom:4})});
 map.renderSync();
 const plot=new Plot(map,{historyLimit:20});
 plot.plotEdit.vertexTools=true;
 plot.plotEdit.snap={vertex:true};
 window.workflowTest=()=>{
   const w=editing(plot);
   if(w.select('all')!==3)throw Error('selection');
   plot.history.beginEdit();
   const snapshot=()=>JSON.stringify(plot.exportScene().features.sort((a,b)=>String(a.id).localeCompare(String(b.id))));
   const original=snapshot();
   if(w.arrange('spaceX')!==3 || w.nudge(9,8)!==3 || w.duplicate()!==3)throw Error('batch');
   plot.history.cancelEdit();
   if(snapshot()!==original)throw Error('rollback');
   const other=new Map({target:'other',view:new View({projection:'EPSG:4326',center:[0,0],zoom:5})});
   other.renderSync();
   const target=new Plot(other,{historyLimit:10});
   if(editing(target).paste()!==3)throw Error('cross-instance paste');
   const points=target.store.getAll()[0].getGeometry().getPoints();
   if(points.some(([x,y])=>Math.abs(x)>180||Math.abs(y)>90))throw Error('projection');
   target.history.undo();
   if(target.store.getAll().length)throw Error('paste history');
   target.destroy();other.dispose();
 };
 window.anchor=()=>plot.store.getAll().find(f=>f.get('plotType')==='Circle').getGeometry().getPoints()[0];
 window.points=()=>plot.plotEdit.activePlot.getGeometry().getPoints();
 
 plot.plotDraw.on('drawEnd',e=>plot.plotEdit.activate(e.feature));
 window.state=()=>[...map.getView().getCenter(),map.getView().getResolution(),map.getView().getZoom()];
 window.start=t=>{plot.plotEdit.deactivate();plot.plotDraw.activate(t)};
 window.end=()=>plot.plotEdit.deactivate();
 `,
      },
      outdir: 'qa',
      bundle: true,
      write: false,
    });
    for (const file of result.outputFiles)
      if (file.path.endsWith('css')) await p.addStyleTag({ content: file.text });
      else await p.addScriptTag({ content: file.text });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const initial = await p.evaluate(() => state());
    for (const type of ['RectAngle', 'Circle', 'Polyline']) {
      await p.evaluate((t) => start(t), type);
      await p.mouse.click(type === 'Polyline' ? 190 : 130, 120);
      if (type === 'Polyline') await p.waitForTimeout(300);
      await p.mouse.dblclick(410, 345);
      await p.waitForTimeout(600);
      const current = await p.evaluate(() => state());
      console.log(type, initial, current);
      assert.deepEqual(current, initial);
    }
    await p.locator('.ol-plot-midpoint').first().click({ timeout: 2000 });
    assert.equal((await p.evaluate(() => points())).length, 3);
    const vertex = p.locator('[data-vertex="2"]');
    const box = await vertex.boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.mouse.move(135, 124, { steps: 6 });
    await p.mouse.up();
    const edited = await p.evaluate(() => points());
    assert.deepEqual(edited[1], await p.evaluate(() => anchor()));
    await vertex.click({ button: 'right', timeout: 2000 });
    await p.locator('.ol-plot-vertex-menu').click({ timeout: 2000 });
    assert.equal((await p.evaluate(() => points())).length, 2);
    await p.evaluate(() => end());
    await p.evaluate(() => workflowTest());
    assert.deepEqual(await p.evaluate(() => state()), initial);
    await p.waitForTimeout(320);
    await p.mouse.dblclick(510, 300);
    await p.waitForTimeout(600);
    assert.equal(await p.evaluate(() => state()[3]), 5);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
