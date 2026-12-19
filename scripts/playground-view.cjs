const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function verify(browser, url, docs, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('https://**/*', (route) => route.abort());
  await page.goto(url);
  const map = page.locator(docs ? '.map-target' : '#map');
  const point = page.locator(docs ? '.tool-group button' : '[data-type="Point"]').first();
  // Seeded shapes can intentionally move a point by the snap tolerance.
  if (docs) await page.getByRole('button', { name: '清空画布', exact: true }).click();
  await point.click();
  await map.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await page.waitForTimeout(320);
  const bounds = await map.boundingBox();
  const x = Math.round(bounds.x + bounds.width * 0.32),
    y = Math.round(bounds.y + bounds.height * 0.4);
  const x2 = Math.round(bounds.x + bounds.width * 0.63),
    y2 = Math.round(bounds.y + bounds.height * 0.64);
  await page.mouse.click(x, y);
  await page.mouse.click(x2, y2);
  await page.waitForTimeout(650);
  const handle = page.locator('.plot-helper-control-point-div[data-vertex="1"]');
  async function checkPosition() {
    await handle.waitFor({ state: 'visible' });
    const now = await map.boundingBox();
    const box = await handle.boundingBox();
    const shift = [box.x + box.width / 2 - now.x - (x - bounds.x), box.y + box.height / 2 - now.y - (y - bounds.y)];
    assert.deepEqual([now.width, now.height], [bounds.width, bounds.height]);
    assert.ok(
      shift.every((d) => Math.abs(d) <= 1),
      JSON.stringify({ url, width, shift }),
    );
    console.log(docs ? 'docs' : 'single', width, 'shift', shift);
  }
  const hitCanvas = await page.evaluate(
    ([px, py]) => document.elementFromPoint(px, py)?.tagName === 'CANVAS',
    [x2, y2],
  );
  assert.equal(await handle.count(), hitCanvas ? 0 : 1);
  if (hitCanvas) {
    await page.mouse.click(x, y);
    await page.waitForTimeout(350);
  }
  await checkPosition();
  const click = (name) => page.getByRole('button', { name, exact: true }).click();
  await click('取消激活');
  assert.equal(await handle.count(), 0);
  await click('激活编辑');
  await page.waitForTimeout(550);
  await checkPosition();
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    for (const width of [1440, 768, 375]) {
      await verify(browser, process.env.PLOT_URL || 'http://127.0.0.1:4517/', false, width);
      if (process.env.DOCS_URL) await verify(browser, process.env.DOCS_URL, true, width);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
