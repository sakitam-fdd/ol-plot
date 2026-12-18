const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function smoke() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('https://*.tile.openstreetmap.org/**', (route) => route.abort());
    await page.route('https://tile.openstreetmap.org/**', (route) => route.abort());
    await page.goto(process.env.PLOT_URL || 'http://127.0.0.1:4517/');
    const map = page.locator('#map');
    const tool = (name) => page.locator('[data-type="' + name + '"]').click();
    const count = async (n) => assert.equal(await page.locator('#feature-count').textContent(), String(n));
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('#tools button').first().waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.ok((await map.boundingBox()).height > 100);
    }
    const box = await map.boundingBox();
    const point = (x, y) => page.mouse.click(box.x + x, box.y + y);
    const pause = () => page.waitForTimeout(320);
    await tool('Point');
    await point(190, 150);
    await pause();
    await count(1);
    await page.locator('#point-size').fill('15');
    await page.locator('#deactivate-edit').click();
    await page.locator('#activate-edit').click();
    await tool('Polyline');
    await point(110, 300);
    await pause();
    await page.mouse.dblclick(box.x + 320, box.y + 350);
    await pause();
    await count(2);
    const work = (label) => page.getByRole('button', { name: label, exact: true }).click();
    await work('编辑工作台');
    await page.getByLabel('名称', { exact: true }).fill('line');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Delete');
    await count(2);
    await page.getByLabel('名称', { exact: true }).fill('line');
    await work('保存属性');
    await work('锁定');
    await work('解锁');
    await work('应用坐标');
    await page.locator('#stroke-width').fill('6');
    await tool('Polygon');
    await point(130, 450);
    await pause();
    await point(310, 450);
    await pause();
    await point(230, 610);
    await page.keyboard.press('Enter');
    await pause();
    await count(3);
    await page.locator('#fill-opacity').fill('0.5');
    await tool('Polyline');
    await point(160, 300);
    await page.mouse.move(box.x + 230, box.y + 340);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#cancel-draw').isDisabled());
    await page.locator('#save').click();
    const snapshot = await page.evaluate(() => JSON.parse(localStorage.getItem('ol-plot:native-playground:scene')));
    assert.equal(snapshot.length, 3);
    assert.equal(snapshot.find((f) => f.properties.type === 'Polyline').properties.attributes.name, 'line');
    await work('编辑工作台');
    await work('开始事务');
    await map.focus();
    for (const key of ['Control+a', 'ArrowRight', 'Control+c', 'Control+v']) await page.keyboard.press(key);
    await count(6);
    await work('编辑工作台');
    await work('回滚事务');
    await work('关闭');
    await count(3);
    assert.equal(snapshot.find((f) => f.properties.type === 'Point').properties.style.image.image.radius, 15);
    assert.equal(snapshot.find((f) => f.properties.type === 'Polyline').properties.style.stroke.strokeWidth, 6);
    assert.equal(snapshot.find((f) => f.properties.type === 'Polygon').properties.style.fill.opacity, 0.5);
    await page.locator('#clear').click();
    await count(0);
    await page.locator('#restore').click();
    await count(3);
    await pause();
    const action = (name) => page.getByRole('button', { name, exact: true }).click();
    await action('卸载编辑控件');
    assert.equal(await page.locator('.ol-plot-selection-frame').count(), 0);
    await action('启用编辑控件');
    assert.equal(await page.locator('.ol-plot-selection-frame').count(), 1);
    const events = page.locator('.plot-events');
    async function selectBox(x, y, X, Y, modifier) {
      await action('框选');
      if (modifier) await page.keyboard.down(modifier);
      await page.mouse.move(box.x + x, box.y + y);
      await page.mouse.down();
      await page.mouse.move(box.x + X, box.y + Y, { steps: 4 });
      await page.mouse.up();
      if (modifier) await page.keyboard.up(modifier);
      return events.textContent();
    }
    await action('范围框选');
    assert.equal(await selectBox(80, 270, 350, 375), 'selectionChange · 1');
    assert.equal(await selectBox(90, 410, 370, 650, 'Shift'), 'selectionChange · 2');
    assert.equal(await selectBox(80, 270, 350, 375, 'Control'), 'selectionChange · 1');
    await action('精确相交');
    assert.equal(await selectBox(100, 420, 250, 510), 'selectionChange · 0');
    await action('全包含');
    await action('启用约束');
    await selectBox(65, 245, 400, 670);
    const rotation = await page.getByRole('button', { name: '旋转', exact: true }).boundingBox();
    await page.mouse.move(rotation.x + 15, rotation.y + 15);
    await page.mouse.down();
    await page.mouse.move(rotation.x - 200, rotation.y + 250);
    assert.match(await events.textContent(), /transformStart/);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.ok(await page.locator('.ol-plot-selection-frame').isHidden());
    assert.equal(await events.getAttribute('data-cancelled'), 'true');
    await action('关闭约束');
    await action('框选');
    await page.mouse.move(box.x + 65, box.y + 245);
    await page.mouse.down();
    await page.mouse.move(box.x + 400, box.y + 670, { steps: 5 });
    await page.mouse.up();
    const result = page.locator('#tools output:not(.plot-events)');
    assert.equal(await result.textContent(), '已选 2');
    await page.getByRole('button', { name: '旋转' }).press('Enter');
    assert.equal(await result.textContent(), '已变换 2 / 2');
    const pivot = page.locator('.ol-plot-pivot');
    await pivot.press('ArrowRight');
    const scale = await page.getByRole('button', { name: '缩放', exact: true }).boundingBox();
    await page.mouse.move(scale.x + scale.width / 2, scale.y + scale.height / 2);
    await page.mouse.down();
    await page.mouse.move(scale.x + 60, scale.y + 40, { steps: 4 });
    assert.ok(await page.locator('.ol-plot-selection-frame canvas').isVisible());
    await page.mouse.up();
    assert.ok(await page.locator('.ol-plot-selection-frame canvas').isHidden());
    assert.equal(await result.textContent(), '已变换 2 / 2');
    assert.match(await events.textContent(), /transformEnd/);
    await action('删除选中');
    await count(1);
    await action('撤销');
    await count(3);
    for (const size of [1000, 10000]) {
      await action(size + ' 点基准');
      console.log(size, await result.textContent());
      assert.match(await result.textContent(), /命中 3510/);
    }
    await tool('TextArea');
    await point(140, 200);
    await pause();
    await point(370, 310);
    await page.locator('textarea.ol-plot-text-editor').fill('Annotation');
    await count(4);
    for (const ratio of [1, 2]) {
      const download = page.waitForEvent('download', { timeout: 10000 });
      await action(ratio === 1 ? '导出 PNG' : '高清 PNG');
      const file = await download;
      assert.equal(file.suggestedFilename(), 'plot.png');
      const png = require('node:fs').readFileSync(await file.path());
      const ink = await page.evaluate(async (data) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + data;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height).data.some((v, i) => i % 4 === 3 && v > 0);
      }, png.toString('base64'));
      assert.ok(ink);
      const size = await page.locator('#map .ol-viewport').evaluate((el) => [el.clientWidth, el.clientHeight]);
      assert.deepEqual(
        [png.readUInt32BE(16), png.readUInt32BE(20)],
        size.map((n) => n * ratio),
      );
    }
    await action('撤销');
    assert.equal(await page.locator('textarea.ol-plot-text-editor').inputValue(), '');
    await action('重做');
    assert.equal(await page.locator('textarea.ol-plot-text-editor').inputValue(), 'Annotation');
    await page.locator('#clear').click();
    await count(0);
    await action('撤销');
    await count(4);
    assert.equal(await page.locator('textarea.ol-plot-text-editor').inputValue(), 'Annotation');
    await action('撤销');
    assert.equal(await page.locator('textarea.ol-plot-text-editor').inputValue(), '');
    await action('撤销');
    await count(3);
    await action('重做');
    await action('重做');
    assert.equal(await page.locator('textarea.ol-plot-text-editor').inputValue(), 'Annotation');
    await action('重做');
    await count(0);
    await tool('Polyline');
    await point(200, 300);
    await point(430, 400);
    await page.keyboard.press('Enter');
    await pause();
    const control = page.locator('.plot-helper-control-point-div').first();
    const initial = await control.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
    for (const type of ['touchStart', 'touchMove', 'touchEnd']) {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints:
          type === 'touchEnd'
            ? []
            : [
                {
                  x: initial.x + initial.width / 2 + (type === 'touchMove' ? 40 : 0),
                  y: initial.y + initial.height / 2,
                },
              ],
      });
    }
    await pause();
    assert.ok(Math.abs((await control.boundingBox()).x - initial.x - 40) < 2);
    await page.locator('#clear').click();
    for (const offset of [0, 100]) {
      await tool('RectAngle');
      await point(120 + offset, 200 + offset);
      await point(360 + offset, 440 + offset);
      await pause();
    }
    await count(2);
    for (const op of ['合并面', '相交面', '面差集', '对称差']) {
      await action('框选');
      await page.mouse.move(box.x + 65, box.y + 155);
      await page.mouse.down();
      await page.mouse.move(box.x + 490, box.y + 590, { steps: 5 });
      await page.mouse.up();
      await action(op);
      await page.waitForFunction(() => document.querySelector('#tools output').value.includes('新增结果'));
      await count(3);
      await action('撤销');
      await count(2);
    }
    for (const size of [1000, 10000]) {
      await action(size + ' 点渲染');
      await page.waitForFunction(() => document.querySelector('#tools output').value.includes('帧均值'), null, {
        timeout: 15000,
      });
      console.log(await result.textContent());
      await count(2);
    }
    await page.locator('#clear').click();
    await action('插件菱形');
    await point(150, 230);
    await point(280, 360);
    await pause();
    await count(1);
    await page.locator('#clear').click();
    const bundle = require('esbuild').buildSync({
      stdin: {
        contents: require('node:fs').readFileSync('scripts/browser-lifecycle.js', 'utf8'),
        resolveDir: require('node:path').resolve('playground/single'),
      },
      nodePaths: ['single', 'vue3'].map((name) => require('node:path').resolve('playground', name, 'node_modules')),
      outdir: 'browser-smoke',
      define: {
        'process.env.NODE_ENV': '"production"',
        __VUE_OPTIONS_API__: 'true',
        __VUE_PROD_DEVTOOLS__: 'false',
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
      },
      write: false,
      bundle: true,
    });
    await page.addScriptTag({ content: bundle.outputFiles.find((file) => file.path.endsWith('.js')).text });
    await page.evaluate(() => window.verifyLifecycle());
    assert.deepEqual(errors, []);
    console.log('Browser smoke passed');
  } finally {
    await browser.close();
  }
}

smoke().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
