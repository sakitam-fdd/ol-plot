import type Plot from 'ol-plot/core';
import type Feature from 'ol/Feature.js';
import { getUserProjection, transform } from 'ol/proj.js';

type Layout = 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY' | 'spaceX' | 'spaceY';
type Selection = 'all' | 'invert' | 'type';
let clipboard: ReturnType<Plot['exportScene']> | undefined;
let copies = 0;

export function editing(plot: Plot) {
  const { store, plotEdit: edit, history } = plot;
  const map = plot.plotDraw.map;
  const available = () => store.getAll().filter((f) => !f.get('locked'));
  function targets() {
    const multi = store.getSelected();
    const items: Feature[] = multi.length ? multi : edit.activePlot ? [edit.activePlot] : [];
    return items.filter((f) => !f.get('locked') && store.get(f.getId()!) === f);
  }
  function choose(items: Feature[]) {
    edit.deactivate();
    store.select(items);
    return items.length;
  }
  function select(mode: Selection, type?: string) {
    const current = new Set(targets());
    return choose(
      available().filter((f) => mode === 'all' || (mode === 'invert' ? !current.has(f) : f.get('plotType') === type)),
    );
  }
  function click(feature: Feature | undefined, event: MouseEvent) {
    if (!event.shiftKey && !event.ctrlKey && !event.metaKey) return false;
    const items = new Set(targets());
    if (feature && !feature.get('locked') && feature.get('isPlot')) {
      if ((event.ctrlKey || event.metaKey) && items.has(feature)) items.delete(feature);
      else items.add(feature);
    }
    choose(Array.from(items));
    return true;
  }
  function move(items: Feature[], offset: (index: number) => number[]) {
    if (!items.length) return 0;
    choose(items);
    history.transaction(() =>
      items.forEach((f, i) => {
        const [dx, dy] = offset(i);
        if (!dx && !dy) return;
        const shape = f.getGeometry() as any;
        const a = map.getCoordinateFromPixel([0, 0]),
          b = map.getCoordinateFromPixel([dx, dy]);
        store.begin(f);
        shape.setPoints(shape.getPoints().map(([x, y]: number[]) => [x + (b[0] - a[0]), y + (b[1] - a[1])]));
        store.commit(f);
      }),
    );
    return items.length;
  }
  function arrange(mode: Layout) {
    const axis = ['left', 'right', 'spaceX', 'centerX'].includes(mode) ? 0 : 1;
    const list = targets()
      .map((f) => {
        const shape = f.getGeometry() as any;
        const flat = shape.getFlatCoordinates();
        let lo = Infinity,
          hi = -Infinity;
        for (let i = 0; i < flat.length; i += shape.getStride()) {
          const p = map.getPixelFromCoordinate([flat[i], flat[i + 1]])[axis];
          lo = Math.min(lo, p);
          hi = Math.max(hi, p);
        }
        return { f, lo, hi };
      })
      .sort((a, b) => a.lo - b.lo);
    const space = mode.startsWith('space');
    if (list.length < (space ? 3 : 2)) return 0;
    const min = list[0].lo,
      max = Math.max(...list.map((i) => i.hi));
    const gap = (max - min - list.reduce((sum, v) => sum + v.hi - v.lo, 0)) / (list.length - 1);
    let cursor = min;
    return move(
      list.map((i) => i.f),
      (i) => {
        const { lo, hi } = list[i];
        const d = space
          ? cursor - lo
          : mode.startsWith('center')
          ? (min + max - lo - hi) / 2
          : ['right', 'bottom'].includes(mode)
          ? max - hi
          : min - lo;
        cursor += hi - lo + gap;
        return axis ? [0, d] : [d, 0];
      },
    );
  }
  function copy() {
    const ids = new Set(targets().map((f) => f.getId()));
    if (!ids.size) return 0;
    const data = plot.exportScene(['group', 'name', 'lockedVertices']);
    data.features = data.features.filter((f) => f.geometry.type !== 'PlotText' && ids.has(f.id));
    clipboard = data;
    copies = 0;
    return data.features.length;
  }
  function paste() {
    if (!clipboard?.features.length) return 0;
    const data: typeof clipboard = JSON.parse(JSON.stringify(clipboard));
    const projection = (getUserProjection() || map.getView().getProjection()).getCode();
    const p = map.getCoordinateFromPixel([0, 0]),
      q = map.getCoordinateFromPixel([16 * (copies + 1), 16 * (copies + 1)]);
    for (const f of data.features) {
      delete f.id;
      f.properties.points = f.properties.points!.map((pt) => {
        const [x, y] = transform(pt, data.projection, projection);
        return [x + (q[0] - p[0]), y + (q[1] - p[1])];
      });
    }
    const before = new Set(store.getAll());
    // The scene reader regenerates geometry from its projected control points.
    data.projection = projection;
    plot.importScene(data);
    copies++;
    return choose(store.getAll().filter((f) => !before.has(f)));
  }
  function remove() {
    const items = targets();
    history.transaction(() => items.forEach((f) => store.remove(f.getId()!)));
    choose([]);
    return items.length;
  }
  return {
    select,
    click,
    arrange,
    copy,
    paste,
    remove,
    targets,
    duplicate: () => (copy() ? paste() : 0),
    nudge: (dx: number, dy: number) => move(targets(), () => [dx, dy]),
  };
}
