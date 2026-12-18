import type Map from 'ol/Map.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';

// Time forced OL frames, excluding the initial layer setup. Keep the published plot source untouched.
export async function benchmark(map: Map, n: number, signal: AbortSignal) {
  const heap = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  const before = heap();
  const [w, h] = map.getSize()!;
  const pixel = (i: number) => [(w * ((i % 100) + 0.5)) / 100, (h * (Math.floor(i / 100) + 0.5)) / (n / 100)];
  const features = Array.from({ length: n }, (_, i) => new Feature(new Point(map.getCoordinateFromPixel(pixel(i)))));
  const source = new VectorSource({ features });
  const layer = new VectorLayer({ source });
  let elapsed = 0,
    query = 0,
    edits = 0;
  try {
    map.addLayer(layer);
    map.renderSync();
    const begin = performance.now();
    for (let i = 0; i < 30; i++) {
      await new Promise<void>((resolve) => {
        function finish() {
          cancelAnimationFrame(id);
          signal.removeEventListener('abort', finish);
          resolve();
        }
        const id = requestAnimationFrame(finish);
        signal.addEventListener('abort', finish, { once: true });
        if (signal.aborted) finish();
      });
      if (signal.aborted) return '';
      const start = performance.now();
      const pos = map.getCoordinateFromPixel([w / 2 + i, h / 2]);
      const edit = features[i].getGeometry()!;
      edit.setCoordinates(pos);
      const changed = performance.now();
      source.getClosestFeatureToCoordinate(pos);
      const queried = performance.now();
      map.renderSync();
      elapsed += performance.now() - start;
      edits += changed - start;
      query += queried - changed;
    }
    const fps = 30000 / (performance.now() - begin);
    const after = heap();
    const usage =
      before !== undefined && after !== undefined
        ? '，堆变化 ' + ((after - before) / 1048576).toFixed(1) + ' MiB'
        : '，浏览器未提供堆读数';
    return (
      n +
      ' 点 · 30 帧均值 ' +
      (elapsed / 30).toFixed(2) +
      ' ms，含更新 ' +
      (edits / 30).toFixed(3) +
      ' ms、最近点查询 ' +
      (query / 30).toFixed(3) +
      ' ms，循环 ' +
      fps.toFixed(1) +
      ' FPS' +
      usage
    );
  } finally {
    map.removeLayer(layer);
    source.clear(true);
    layer.dispose();
    source.dispose();
  }
}
