import { combine } from 'ol-plot/topology';
import Feature from 'ol/Feature.js';
import Polygon from 'ol/geom/Polygon.js';
import { createApp, h, nextTick, shallowRef } from 'vue';
import PlotVue from 'ol-plot-vue';
// Bundled by browser-smoke.cjs as a separate consumer of the built SDK.
import { Map, View } from 'ol';
import DragPan from 'ol/interaction/DragPan.js';
import Plot, { PlotTypes, registerDrawingShapes } from 'ol-plot';

window.verifyLifecycle = async () => {
  const target = document.createElement('div');
  target.style.cssText = 'width:500px;height:400px';
  document.body.appendChild(target);
  const drag = new DragPan();
  const map = new Map({
    target,
    interactions: [drag],
    view: new View({ center: [0, 0], resolution: 1 }),
  });
  map.renderSync();
  const first = new Plot(map, { layerName: 'first' });
  const other = new Plot(map, { layerName: 'other', historyLimit: 20 });
  const addText = (owner, id) =>
    owner.plotUtils.addFeatures([
      {
        geometry: { type: 'PlotText', coordinates: [0, 0] },
        properties: { id, value: 'test', width: 100, height: 50, style: {} },
      },
    ]);
  addText(first, 'first-note');
  addText(other, 'second-note');
  const text = map.getOverlayById('first-note');
  const check = (condition, name) => {
    if (!condition) throw Error(name);
  };
  const outer = [
    [0, 0],
    [0, 10],
    [10, 10],
    [10, 0],
    [0, 0],
  ];
  const hole = [
    [1, 1],
    [4, 1],
    [4, 4],
    [1, 4],
    [1, 1],
  ];
  const area = (rings) => new Feature(new Polygon(rings));
  check(combine(other, [area([outer, hole])], 'repair') === 1, 'normalize winding');
  check(other.store.getAll()[0].getGeometry().getCoordinates()[0].length === 2, 'hole preserved');
  other.history.undo();
  let invalid = false;
  try {
    combine(
      other,
      [
        area([
          outer,
          [
            [0, 1],
            [4, 1],
            [4, 4],
            [0, 1],
          ],
        ]),
      ],
      'repair',
    );
  } catch (e) {
    invalid = e.message.includes('接触');
  }
  check(invalid, 'reject touching hole');
  check(
    combine(
      other,
      [
        area([
          [
            [0, 0],
            [10, 10],
            [0, 10],
            [10, 0],
            [0, 0],
          ],
        ]),
      ],
      'repair',
    ) === 2,
    'repair crossing',
  );
  other.history.undo();
  const frames = () => map.getViewport().querySelectorAll('.ol-plot-selection-frame').length;
  check(frames() === 0, 'control opt in');
  const changes = [];
  const advanced = other.attachEditControl({
    allow: { remove: false },
    scaleAxis: 'x',
    rotationRange: [-30, 30],
    sizeRange: [10, 200],
    onEvent: (e) => changes.push(e),
  });
  other.plotDraw.drawCoordinates('Polyline', [
    [0, 0],
    [100, 50],
  ]);
  const testLine = other.store.getAll()[0];
  other.store.select([testLine]);
  advanced.scale(5);
  const bounds = testLine.getGeometry().getExtent();
  check(
    bounds[2] - bounds[0] <= 200 && bounds[2] - bounds[0] > 180 && bounds[3] - bounds[1] === 50,
    'bounded x scaling',
  );
  advanced.rotate(100);
  check(changes.at(-1).type === 'transformEnd' && changes.at(-1).value === 30, 'angle constraint');
  advanced.removeSelected();
  check(other.store.getAll().length === 1, 'remove permission');
  advanced.destroy();
  other.store.remove(testLine.getId());
  other.history.clear();
  const ctl = first.attachEditControl();
  check(ctl === first.attachEditControl() && frames() === 1, 'idempotent control');
  ctl.start();
  ctl.destroy();
  ctl.destroy();
  check(frames() === 0, 'detach control');
  first.attachEditControl();
  check(first.plotUtils.getFeatures().length === 1, 'text isolation');
  const startDrag = async () => {
    text.getElement().focus();
    text.getElement().setSelectionRange(0, 0);
    text.getElement().dispatchEvent(new MouseEvent('mousedown'));
    await new Promise((resolve) => setTimeout(resolve, 350));
    check(!drag.getActive(), 'drag start');
  };
  await startDrag();
  text.getElement().blur();
  check(drag.getActive(), 'restore on blur');
  await startDrag();
  first.destroy();
  check(frames() === 0, 'plot destroys control');
  check(drag.getActive(), 'restore on destroy');
  check(other.plotUtils.getFeatures().length === 1, 'other instance retained');
  map.getOverlayById('second-note').element.querySelector('.ol-plot-text-editor-close').click();
  check(other.plotUtils.getFeatures().length === 0, 'close');
  const pointer = (type, coordinate, isPrimary = true) =>
    map.dispatchEvent({
      type,
      coordinate,
      originalEvent: { pointerId: 1, pointerType: 'pen', button: 0, isPrimary },
      preventDefault() {},
    });
  const activateDrag = () => other.plotDraw.activate(PlotTypes.RECTANGLE, { drawMethod: 'drag', showVertices: true });
  activateDrag();
  pointer('pointerdown', [0, 0]);
  pointer('pointerdrag', [20, 30]);
  pointer('pointerup', [20, 30]);
  check(other.plotUtils.getFeatures().length === 1 && !other.plotDraw.isDrawing(), 'drag commit');
  activateDrag();
  pointer('pointerdown', [0, 0]);
  pointer('pointerdown', [1, 1], false);
  check(!other.plotDraw.isDrawing(), 'multitouch cancel');
  activateDrag();
  pointer('pointerdown', [0, 0]);
  window.dispatchEvent(new PointerEvent('pointercancel'));
  check(!other.plotDraw.isDrawing() && other.plotUtils.getFeatures().length === 1, 'pointercancel');
  other.plotDraw.activate(PlotTypes.POLYLINE);
  map.dispatchEvent({ type: 'click', coordinate: [0, 0] });
  map.dispatchEvent({ type: 'click', coordinate: [20, 0] });
  check(other.plotDraw.finish(), 'line commit');
  const { store, history, plotEdit } = other;
  const line = store.getAll().find((f) => f.get('plotType') === 'Polyline');
  const id = line.getId();
  check(store.get(id) === line && store.getByExtent([-10, -10, 30, 5]).includes(line), 'query');
  plotEdit.activate(line);
  check(plotEdit.insertVertex(1, [5, 5]), 'insert');
  check(plotEdit.removeVertex(1) && !plotEdit.removeVertex(1), 'minimum');
  check(plotEdit.rotate(90, [0, 0]) && plotEdit.scale(2, [0, 0]), 'transform');
  check(Math.abs(line.getGeometry().getPoints()[1][1] - 40) < 1e-6, 'updated control points');
  history.undo();
  check(store.get(id) === line && Math.abs(line.getGeometry().getPoints()[1][1] - 20) < 1e-6, 'undo in place');
  history.redo();
  check(Math.abs(line.getGeometry().getPoints()[1][1] - 40) < 1e-6, 'redo');
  const actions = [];
  store.on('change', (e) => actions.push(e.action));
  history.transaction(() => {
    store.update(id, { group: 'transport', locked: true });
    check(!store.remove(id), 'locked');
    const copy = store.copy(id, [5, 0]);
    store.select([line, copy]);
    check(store.getSelected().length === 2, 'selection');
  });
  check(actions.join(',') === 'update,create', 'events');
  history.undo();
  check(store.getAll().length === 2 && !line.get('locked'), 'transaction');
  check(store.remove(id), 'single removal');
  history.undo();
  check(store.get(id) === line, 'restore identity');
  store.update(id, { name: 'road' });
  const scene = JSON.parse(JSON.stringify(other.exportScene(['name'])));
  const json = other.exportGeoJSON(['name']);
  check(json.features.find((f) => f.id === id).properties.name === 'road', 'attributes');
  other.plotUtils.removeAllFeatures();
  other.importScene(scene);
  check(store.get(id).get('name') === 'road', 'scene');
  plotEdit.activate(store.get(id));
  check(plotEdit.scale(0.5, [0, 0]), 'edit after restore');
  other.plotUtils.removeAllFeatures();
  other.importGeoJSON(json);
  check(Math.abs(store.get(id).getGeometry().getPoints()[1][1] - 40) < 1e-5, 'geojson transform');
  other.plotUtils.removeAllFeatures();
  const kit = registerDrawingShapes(other.plotDraw.registry);
  check(
    other.plotDraw.drawCoordinates('Annulus', [
      [0, 0],
      [50, 0],
    ]),
    'ring',
  );
  const rings = other.exportGeoJSON();
  other.plotUtils.removeAllFeatures();
  other.importGeoJSON(rings);
  check(store.getAll()[0].getGeometry().getCoordinates().length === 2, 'hole restored');
  const multi = {
    type: 'FeatureCollection',
    features: [{ geometry: { type: 'MultiPolygon', coordinates: [rings.features[0].geometry.coordinates] } }],
  };
  other.importGeoJSON(multi);
  check(
    store.getAll().some((f) => f.getGeometry().getType() === 'MultiPolygon'),
    'multipart',
  );
  kit();
  for (const kind of ['label', 'number', 'callout', 'dimension']) {
    other.plotUtils.removeAllFeatures();
    const lineAnnotation = ['callout', 'dimension'].includes(kind);
    check(
      other.plotDraw.drawCoordinates(
        lineAnnotation ? 'Polyline' : 'Point',
        lineAnnotation
          ? [
              [0, 0],
              [30, 40],
            ]
          : [[0, 0]],
        { annotation: { kind, text: kind === 'number' ? 2 : 'A' } },
      ),
      'draw ' + kind,
    );
    const saved = other.exportScene();
    other.plotUtils.removeAllFeatures();
    other.importScene(saved);
    map.renderSync();
    const painted = Array.from(target.querySelectorAll('canvas')).some((canvas) => {
      const bytes = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      return bytes.some((v, i) => i % 4 === 3 && v > 0) && canvas.toDataURL().startsWith('data:image/png');
    });
    check(painted, 'canvas ' + kind);
  }
  other.plotDraw.activate(PlotTypes.POLYLINE);
  map.dispatchEvent({ type: 'click', coordinate: [0, 0] });
  other.destroy();
  check(map.getLayers().getLength() === 2, 'draft removed on destroy');
  const newMap = new Map({ view: new View({ center: [0, 0], resolution: 1 }) });
  const current = shallowRef(map);
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const app = createApp({ render: () => h(PlotVue.plot, { map: current.value }) });
  const clicks = (targetMap) => targetMap.getListeners('click')?.length || 0;
  const before = clicks(map);
  const after = clicks(newMap);
  app.mount(mount);
  await nextTick();
  check(clicks(map) === before + 1, 'Vue mount');
  current.value = newMap;
  await nextTick();
  check(clicks(map) === before && clicks(newMap) === after + 1, 'Vue map swap');
  app.unmount();
  check(clicks(newMap) === after, 'Vue unmount');
  mount.remove();
  newMap.dispose();
  map.dispose();
  target.remove();
};
