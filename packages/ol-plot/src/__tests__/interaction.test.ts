import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import { Style } from 'ol/style';
import Feature from 'ol/Feature';
import Map from 'ol/Map';
import MapBrowserEventHandler from 'ol/MapBrowserEventHandler';
import Observable from 'ol/Observable';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
import Plot from '../base';
import PlotDraw from '../core/PlotDraw';
import PlotEdit from '../core/PlotEdit';
import { PlotStore } from '../core/PlotStore';
import Polygon from '../geometry/Polygon/Polygon';
import { PlotTypes } from '../utils/PlotTypes';

vi.mock('../utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

const cleanups: Array<() => void> = [];

function createDraw(doubleClickZoomActive = true) {
  const doubleClickZoom = new DoubleClickZoom();
  doubleClickZoom.setActive(doubleClickZoomActive);
  const interactions = new Collection([doubleClickZoom]);
  const layers = new Collection<any>();
  const map = Object.assign(Object.create(Map.prototype), {
    addInteraction: vi.fn((interaction) => interactions.push(interaction)),
    addLayer: vi.fn((layer) => layers.push(layer)),
    getInteractions: vi.fn(() => interactions),
    getPixelFromCoordinate: (point) => point,
    getView: () => ({ getResolution: () => 1 }),
    removeLayer: (layer) => layers.remove(layer),
    getLayers: vi.fn(() => layers),
    getViewport: vi.fn(() => ({}) as HTMLElement),
    on: vi.fn(),
    removeInteraction: vi.fn((interaction) => interactions.remove(interaction)),
    un: vi.fn(),
  }) as Map;
  const draw = new PlotDraw(map, {}, {} as any);
  cleanups.push(() => {
    draw.deactivate();
    draw.dispose();
  });
  const click = (x: number, y: number, originalEvent = {}) => {
    const handler = draw.plot ? 'mapNextClickHandler' : 'mapFirstClickHandler';
    (draw as any)[handler]({ type: 'click', coordinate: [x, y], originalEvent });
  };
  return { doubleClickZoom, draw, click, layers, source: draw.drawLayer.getSource()! };
}

afterEach(() => {
  cleanups.splice(0).forEach((cleanup) => cleanup());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PlotDraw map interaction lifecycle', () => {
  test('keeps DoubleClickZoom disabled until the finishing dblclick is fully handled', () => {
    vi.useFakeTimers();
    const { doubleClickZoom, draw, click } = createDraw();
    const event = {
      type: 'dblclick',
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    };

    draw.activate(PlotTypes.POLYLINE);
    expect(doubleClickZoom.getActive()).toBe(false);

    click(0, 0);
    click(10, 10);
    const finishDrawing = vi.spyOn(draw.plot!, 'finishDrawing');
    (draw as any).mapDoubleClickHandler(event);

    expect(finishDrawing).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(draw.isDrawing()).toBe(false);
    expect(doubleClickZoom.getActive()).toBe(false);

    vi.runOnlyPendingTimers();
    expect(doubleClickZoom.getActive()).toBe(true);
  });

  test('releases the completion listeners after singleclick, double click, timeout or disposal', () => {
    vi.useFakeTimers();
    const { draw, click } = createDraw();
    const listeners = new globalThis.Map<string, (event?: unknown) => void>();
    vi.mocked(draw.map.on).mockImplementation(((type: string, fn: () => void) => listeners.set(type, fn)) as any);
    vi.mocked(draw.map.un).mockImplementation(((type: string, fn: () => void) => {
      if (listeners.get(type) === fn) listeners.delete(type);
    }) as any);
    const complete = () => {
      draw.activate(PlotTypes.POINT);
      click(0, 0);
      expect(listeners.has('dblclick')).toBe(true);
    };
    complete();
    listeners.get('singleclick')!();
    expect(listeners.size).toBe(0);
    complete();
    const event = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    listeners.get('dblclick')!(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(listeners.size).toBe(0);
    complete();
    vi.runAllTimers();
    expect(listeners.size).toBe(0);
    complete();
    draw.dispose();
    expect(listeners.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('restores the host interaction state on explicit cancellation', () => {
    const enabled = createDraw(true);
    enabled.draw.activate(PlotTypes.POLYGON);
    enabled.draw.deactivate();
    expect(enabled.doubleClickZoom.getActive()).toBe(true);

    const disabled = createDraw(false);
    disabled.draw.activate(PlotTypes.POLYGON);
    disabled.draw.deactivate();
    expect(disabled.doubleClickZoom.getActive()).toBe(false);
  });

  test('does not change map interactions for an unsupported plot type', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { doubleClickZoom, draw } = createDraw();

    draw.activate('UnknownPlot' as PlotTypes);

    expect(draw.isDrawing()).toBe(false);
    expect(doubleClickZoom.getActive()).toBe(true);
    expect(warn).toHaveBeenCalledWith('不存在的标绘类型！');
  });

  test('guards trailing dblclick on textAreaDrawEnd, drag pointerup, and repeated deactiveMapTools calls', () => {
    vi.useFakeTimers();
    const { doubleClickZoom, draw } = createDraw(true);
    const mapListeners = new globalThis.Map<string, (event?: any) => void>();
    const windowListeners = new globalThis.Map<string, Set<(event?: any) => void>>();
    const stubWindow = {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: vi.fn((type: string, fn: (event?: any) => void) => {
        if (!windowListeners.has(type)) windowListeners.set(type, new Set());
        windowListeners.get(type)!.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: (event?: any) => void) => {
        windowListeners.get(type)?.delete(fn);
      }),
    };
    vi.stubGlobal('window', stubWindow);

    vi.mocked(draw.map.on).mockImplementation(((type: string, fn: any) => mapListeners.set(type, fn)) as any);
    vi.mocked(draw.map.un).mockImplementation(((type: string, fn: any) => {
      if (mapListeners.get(type) === fn) mapListeners.delete(type);
    }) as any);
    (draw.map as any).addEventListener = vi.fn((type: string, fn: any) => mapListeners.set(type, fn));
    (draw.map as any).removeEventListener = vi.fn((type: string, fn: any) => {
      if (mapListeners.get(type) === fn) mapListeners.delete(type);
    });

    (draw as any).deactiveMapTools();
    (draw as any).deactiveMapTools();
    expect(doubleClickZoom.getActive()).toBe(false);
    draw.deactivate();
    expect(doubleClickZoom.getActive()).toBe(true);

    draw.plotParams = {};
    (draw as any).textAreaDrawEnd({ originalEvent: {} });
    expect(mapListeners.has('dblclick')).toBe(true);
    const textDblClick = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    mapListeners.get('dblclick')!(textDblClick);
    expect(textDblClick.preventDefault).toHaveBeenCalledOnce();
    expect(textDblClick.stopPropagation).toHaveBeenCalledOnce();
    expect(mapListeners.has('dblclick')).toBe(false);

    draw.activate(PlotTypes.RECTANGLE, { drawMethod: 'drag' });
    mapListeners.get('pointerdown')!({
      coordinate: [0, 0],
      originalEvent: { isPrimary: true, button: 0, pointerId: 1, type: 'pointerdown' },
    });
    mapListeners.get('pointerup')!({
      type: 'pointerup',
      coordinate: [20, 20],
      preventDefault: vi.fn(),
      originalEvent: { isPrimary: true, button: 0, pointerId: 1, type: 'pointerup' },
    });
    expect(draw.isDrawing()).toBe(false);
    expect(mapListeners.has('dblclick')).toBe(true);
    const dragDblClick = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    mapListeners.get('dblclick')!(dragDblClick);
    expect(dragDblClick.preventDefault).toHaveBeenCalledOnce();
    expect(dragDblClick.stopPropagation).toHaveBeenCalledOnce();
    expect(mapListeners.has('dblclick')).toBe(false);
  });
});

describe('PlotEdit target, cursor and DragPan lifecycle', () => {
  function setupEdit(options: { dragPanActive?: boolean; targetElement?: any } = {}) {
    const dragPan = new DragPan();
    dragPan.setActive(options.dragPanActive ?? true);
    const interactions = new Collection([dragPan]);
    const mapListeners = new globalThis.Map<string, (event?: any) => void>();
    const windowListeners = new globalThis.Map<string, Set<(event?: any) => void>>();

    vi.stubGlobal('document', {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      getElementById: vi.fn(() => null),
    });
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: vi.fn((type: string, fn: (event?: any) => void) => {
        if (!windowListeners.has(type)) windowListeners.set(type, new Set());
        windowListeners.get(type)!.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: (event?: any) => void) => {
        windowListeners.get(type)?.delete(fn);
      }),
    });

    const map = Object.assign(Object.create(Map.prototype), {
      getInteractions: vi.fn(() => interactions),
      getViewport: vi.fn(() => ({}) as HTMLElement),
      getTargetElement: vi.fn(() => options.targetElement),
      forEachFeatureAtPixel: vi.fn(),
      render: vi.fn(),
      on: vi.fn((type: string, fn: any) => mapListeners.set(type, fn)),
      un: vi.fn((type: string, fn: any) => {
        if (mapListeners.get(type) === fn) mapListeners.delete(type);
      }),
    }) as Map;

    const geometry = new Polygon(
      [],
      [
        [0, 0],
        [10, 0],
        [10, 10],
      ],
      {},
    );
    const feature = new Feature(geometry);
    feature.set('isPlot', true);

    const edit = new PlotEdit(map);
    cleanups.push(() => {
      edit.deactivate();
      edit.dispose();
    });
    return { dragPan, map, feature, edit, mapListeners, windowListeners };
  }

  test('handles missing target element and restores previous host cursor on hover-out', () => {
    const detached = setupEdit({ targetElement: undefined });
    expect(() => {
      detached.edit.activate(detached.feature);
      detached.map.forEachFeatureAtPixel = vi.fn(() => detached.feature) as any;
      (detached.edit as any).plotMouseOverOutHandler({ pixel: [0, 0] });
      detached.map.forEachFeatureAtPixel = vi.fn(() => undefined) as any;
      (detached.edit as any).plotMouseOverOutHandler({ pixel: [50, 50] });
      detached.edit.deactivate();
    }).not.toThrow();

    const targetElement = { style: { cursor: 'crosshair' } };
    const attached = setupEdit({ targetElement });
    attached.edit.activate(attached.feature);
    attached.map.forEachFeatureAtPixel = vi.fn(() => attached.feature) as any;
    (attached.edit as any).plotMouseOverOutHandler({ pixel: [0, 0] });
    expect(targetElement.style.cursor).toBe('move');

    attached.map.forEachFeatureAtPixel = vi.fn(() => undefined) as any;
    (attached.edit as any).plotMouseOverOutHandler({ pixel: [50, 50] });
    expect(targetElement.style.cursor).toBe('crosshair');
  });

  test('restores DragPan prior state on window blur or pointerup and ignores non-primary buttons', () => {
    const activeCase = setupEdit({ dragPanActive: true, targetElement: { style: { cursor: '' } } });
    activeCase.edit.activate(activeCase.feature);
    (activeCase.edit as any).plotMouseDownHandler({
      coordinate: [0, 0],
      originalEvent: { button: 2 },
    });
    expect(activeCase.dragPan.getActive()).toBe(true);

    (activeCase.edit as any).plotMouseDownHandler({
      coordinate: [0, 0],
      originalEvent: { button: 0 },
    });
    (activeCase.edit as any).disableMapDragPan();
    expect(activeCase.dragPan.getActive()).toBe(false);
    expect(activeCase.windowListeners.get('blur')?.size).toBe(1);
    expect(activeCase.windowListeners.get('pointerup')?.size).toBe(1);

    Array.from(activeCase.windowListeners.get('blur')!)[0]();
    expect(activeCase.dragPan.getActive()).toBe(true);
    expect(activeCase.windowListeners.get('blur')?.size).toBe(0);
    expect(activeCase.windowListeners.get('pointerup')?.size).toBe(0);

    const inactiveCase = setupEdit({ dragPanActive: false, targetElement: { style: { cursor: '' } } });
    inactiveCase.edit.activate(inactiveCase.feature);
    (inactiveCase.edit as any).plotMouseDownHandler({
      coordinate: [0, 0],
      originalEvent: { button: 0 },
    });
    (inactiveCase.edit as any).disableMapDragPan();
    expect(inactiveCase.dragPan.getActive()).toBe(false);
    Array.from(inactiveCase.windowListeners.get('pointerup')!)[0]();
    expect(inactiveCase.dragPan.getActive()).toBe(false);
  });
});

describe('draw sessions', () => {
  test('keeps preview out of committed data on switch and cancel', () => {
    const { draw, click, source, layers } = createDraw();
    draw.activate(PlotTypes.POLYLINE);
    click(0, 0);
    (draw as any).mapMouseMoveHandler({ coordinate: [12, 20] });
    expect(layers.getLength()).toBe(2);
    expect(source.getFeatures()).toHaveLength(0);
    draw.activate(PlotTypes.RECTANGLE);
    expect(layers.getLength()).toBe(1);
    click(0, 0);
    draw.cancel();
    expect(layers.getLength()).toBe(1);
    expect(source.getFeatures()).toHaveLength(0);
  });
  test('rejects invalid shapes and commits confirmed points only', () => {
    const { draw, click, source } = createDraw();
    draw.activate(PlotTypes.POLYGON);
    click(0, 0);
    click(NaN, 0);
    expect(draw.finish()).toBe(false);
    click(10, 0);
    click(20, 0);
    expect(draw.finish()).toBe(false);
    click(10, 10);
    (draw as any).mapMouseMoveHandler({ coordinate: [30, 20] });
    expect(draw.finish()).toBe(true);
    expect(source.getFeatures()[0].getGeometry().getPoints()).toHaveLength(4);
    draw.activate(PlotTypes.RECTANGLE);
    click(0, 0);
    click(10, 0);
    expect(draw.isDrawing()).toBe(true);
    click(10, 10);
    expect(source.getFeatures()).toHaveLength(2);
  });
  test('applies style before drawStart, respects cancellation and rearming', () => {
    const { draw, click, source } = createDraw();
    const style = new Style();
    draw.once('drawStart' as any, (e: any) => {
      expect(e.feature.getStyle()).toBe(style);
      expect(e.feature.get('id')).toBe('a');
      draw.cancel();
    });
    draw.activate(PlotTypes.POINT, { style, id: 'a' });
    click(0, 0);
    expect(source.getFeatures()).toHaveLength(0);
    draw.on('drawEnd' as any, () => draw.activate(PlotTypes.POLYLINE));
    draw.activate(PlotTypes.POINT, { continuous: true });
    click(0, 0);
    expect(draw.plotType).toBe(PlotTypes.POLYLINE);
    expect(source.getFeatures()).toHaveLength(1);
  });
  test('restores zoom if listeners throw', () => {
    const { draw, click, doubleClickZoom } = createDraw();
    draw.on('drawStart' as any, () => {
      throw new Error('failure');
    });
    draw.activate(PlotTypes.POINT);
    expect(() => click(1, 2)).toThrow('failure');
    expect(doubleClickZoom.getActive()).toBe(true);
  });
  test('ignores only the matching delayed singleclick', () => {
    const { draw, click } = createDraw();
    const originalEvent = {};
    draw.activate(PlotTypes.POINT);
    click(2, 3, originalEvent);
    expect(draw.shouldIgnoreMapEvent({ originalEvent })).toBe(true);
    expect(draw.shouldIgnoreMapEvent({ originalEvent: {} })).toBe(false);
  });
  test('allows undo to first point, redo, validation and continuous drawing', () => {
    const { draw, click, source } = createDraw();
    draw.activate(PlotTypes.POLYLINE, { continuous: true, validate: (points) => points.length > 2 });
    click(0, 0);
    click(10, 10);
    expect(draw.finish()).toBe(false);
    draw.undo();
    draw.undo();
    draw.redo();
    draw.redo();
    expect(draw.points).toEqual([
      [0, 0],
      [10, 10],
    ]);
    click(20, 20);
    expect(draw.finish()).toBe(true);
    expect(draw.isDrawing()).toBe(true);
    expect(source.getFeatures()).toHaveLength(1);
    draw.options.isClear = true;
    draw.activate(PlotTypes.POINT);
    click(10, 10);
    expect(source.getFeatures()).toHaveLength(1);
  });
});

test('mode and behavior plugins are scoped to a session', () => {
  const { draw, source } = createDraw();
  const release = vi.fn();
  const unregister = draw.registry.registerBehavior('round', ([x, y]) => [Math.round(x), Math.round(y)]);
  draw.registry.registerMode('pair', ({ add }) => {
    add([0.3, 0.6]);
    add([10, 20]);
    return release;
  });
  draw.activate(PlotTypes.RECTANGLE, { mode: 'pair', behaviors: ['round'] });
  expect(source.getFeatures()[0].getGeometry().getPoints()).toEqual([
    [0, 1],
    [10, 20],
  ]);
  expect(release).toHaveBeenCalledOnce();
  unregister();
  expect(() => draw.activate(PlotTypes.POINT, { behaviors: ['round'] })).toThrow();
  expect(
    draw.drawCoordinates(PlotTypes.RECTANGLE, [
      [0, 0],
      [0.1, 0.1],
    ]),
  ).toBe(true);
});

test('supports definition validation, MultiPolygon/MultiLineString, and drawHole/appendPart with undo/redo', () => {
  const doubleClickZoom = new DoubleClickZoom();
  const interactions = new Collection([doubleClickZoom]);
  const layers = new Collection<any>();
  const map = Object.assign(Object.create(Map.prototype), {
    addInteraction: vi.fn((interaction) => interactions.push(interaction)),
    addLayer: vi.fn((layer) => layers.push(layer)),
    getInteractions: vi.fn(() => interactions),
    getPixelFromCoordinate: (point: number[]) => point,
    getView: () => ({ getResolution: () => 1 }),
    removeLayer: (layer: any) => layers.remove(layer),
    getLayers: vi.fn(() => layers),
    getViewport: vi.fn(() => ({}) as HTMLElement),
    on: vi.fn(),
    removeInteraction: vi.fn((interaction) => interactions.remove(interaction)),
    un: vi.fn(),
  }) as Map;

  const ctx: any = {
    plotEdit: { activePlot: null, deactivate: vi.fn() },
  };
  const draw = new PlotDraw(map, { historyLimit: 10 }, ctx);
  ctx.plotDraw = draw;
  const store = new PlotStore(ctx, 10);
  ctx.store = store;
  ctx.history = store.history;
  cleanups.push(() => {
    draw.deactivate();
    draw.dispose();
    store.dispose();
  });

  const click = (x: number, y: number) => {
    const handler = draw.plot ? 'mapNextClickHandler' : 'mapFirstClickHandler';
    (draw as any)[handler]({ type: 'click', coordinate: [x, y], originalEvent: {} });
  };

  draw.registry.register({
    type: 'MinSpan',
    geometry: 'LineString',
    minPoints: 2,
    maxPoints: 2,
    validate: ([a, b]) => !!b && Math.hypot(b[0] - a[0], b[1] - a[1]) >= 10,
    generate: (pts) => pts,
  });
  expect(
    draw.drawCoordinates('MinSpan', [
      [0, 0],
      [3, 4],
    ]),
  ).toBe(false);
  expect(
    draw.drawCoordinates('MinSpan', [
      [0, 0],
      [10, 0],
    ]),
  ).toBe(true);

  draw.activate('MultiPolygon');
  click(0, 0);
  click(20, 0);
  click(20, 20);
  click(0, 20);
  expect(draw.finish()).toBe(true);
  const polyFeature = store.getAll()[1];
  expect(polyFeature.get('plotType')).toBe('MultiPolygon');

  expect(draw.drawHole(polyFeature)).toBe(true);
  click(30, 30);
  click(35, 30);
  click(35, 35);
  expect(draw.finish()).toBe(false);
  expect(draw.isDrawing()).toBe(true);
  draw.cancel();

  expect(draw.drawHole(polyFeature)).toBe(true);
  click(4, 4);
  click(10, 4);
  click(10, 10);
  expect(draw.finish()).toBe(true);
  expect((polyFeature.getGeometry() as any).getCoordinates()[0]).toHaveLength(2);

  expect(draw.appendPart(polyFeature)).toBe(true);
  click(30, 0);
  click(40, 0);
  click(40, 10);
  expect(draw.finish()).toBe(true);
  expect((polyFeature.getGeometry() as any).getCoordinates()).toHaveLength(2);

  expect(store.history.undo()).toBe(true);
  expect((polyFeature.getGeometry() as any).getCoordinates()).toHaveLength(1);
  expect((polyFeature.getGeometry() as any).getCoordinates()[0]).toHaveLength(2);
  expect(store.history.undo()).toBe(true);
  expect((polyFeature.getGeometry() as any).getCoordinates()[0]).toHaveLength(1);
  expect(store.history.redo()).toBe(true);
  expect((polyFeature.getGeometry() as any).getCoordinates()[0]).toHaveLength(2);

  draw.activate('MultiLineString');
  click(0, 0);
  click(10, 0);
  expect(draw.finish()).toBe(true);
  const lineFeature = store.getAll()[2];
  expect(lineFeature.get('plotType')).toBe('MultiLineString');
  expect(draw.appendPart(lineFeature)).toBe(true);
  click(20, 0);
  click(30, 0);
  expect(draw.finish()).toBe(true);
  expect((lineFeature.getGeometry() as any).getCoordinates()).toHaveLength(2);
});

test('PlotEdit enforces rotatable, scalable and draggable capabilities', () => {
  vi.stubGlobal('document', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getElementById: vi.fn(() => null),
  });
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const targetElement = { style: { cursor: '' } };
  const layers = new Collection<any>();
  const map = Object.assign(Object.create(Map.prototype), {
    addLayer: vi.fn((layer) => layers.push(layer)),
    getInteractions: vi.fn(() => new Collection()),
    getLayers: vi.fn(() => layers),
    getViewport: vi.fn(() => ({}) as HTMLElement),
    getTargetElement: vi.fn(() => targetElement),
    forEachFeatureAtPixel: vi.fn(),
    render: vi.fn(),
    on: vi.fn(),
    un: vi.fn(),
  }) as Map;
  const draw = new PlotDraw(map, {}, {} as any);
  draw.registry.register({
    type: 'StaticCard',
    geometry: 'Polygon',
    minPoints: 2,
    maxPoints: 2,
    capabilities: { draggable: false, rotatable: false, scalable: false },
    generate: ([a, b]) => (b ? [a, [b[0], a[1]], b, [a[0], b[1]]] : []),
  });
  const shape = draw.registry.create(
    'StaticCard',
    [
      [0, 0],
      [10, 10],
    ],
    {},
  )!;
  const feature = new Feature(shape);
  feature.set('isPlot', true);
  const edit = new PlotEdit(map);
  cleanups.push(() => {
    edit.deactivate();
    edit.dispose();
    draw.dispose();
  });
  edit.activate(feature);
  expect(edit.rotate(45)).toBe(false);
  expect(edit.scale(2)).toBe(false);
  map.forEachFeatureAtPixel = vi.fn(() => feature) as any;
  (edit as any).plotMouseOverOutHandler({ pixel: [0, 0] });
  expect(targetElement.style.cursor).toBe('');
  (edit as any).plotMouseDownHandler({ coordinate: [5, 5], originalEvent: { button: 0 } });
  expect((edit as any).startPoint).toBeNull();
});

describe('drawing UX enhancements', () => {
  test('sets and restores host cursor, crosshair DOM, right-click undo/cancel, and fast distant dblclick guard', () => {
    const targetElement = { style: { cursor: 'grab' }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const viewportListeners = new globalThis.Map<string, Set<(e: any) => void>>();
    const appended: any[] = [];
    const viewport = {
      addEventListener: vi.fn((type: string, fn: any) => {
        if (!viewportListeners.has(type)) viewportListeners.set(type, new Set());
        viewportListeners.get(type)!.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: any) => {
        viewportListeners.get(type)?.delete(fn);
      }),
      appendChild: vi.fn((el: any) => {
        el.remove = vi.fn();
        el.style = { setProperty: vi.fn() };
        appended.push(el);
        return el;
      }),
    };
    const stubDoc = {
      createElement: vi.fn(() => ({ className: '', hidden: false, style: { setProperty: vi.fn() }, remove: vi.fn() })),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('document', stubDoc);
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });

    const doubleClickZoom = new DoubleClickZoom();
    const dragPan = new DragPan();
    const interactions = new Collection([doubleClickZoom, dragPan]);
    const layers = new Collection<any>();
    const mapListeners = new globalThis.Map<string, any>();
    const map = Object.assign(Object.create(Map.prototype), {
      addInteraction: vi.fn((i) => interactions.push(i)),
      addLayer: vi.fn((l) => layers.push(l)),
      getInteractions: vi.fn(() => interactions),
      getPixelFromCoordinate: (p: number[]) => p,
      getView: () => ({ getResolution: () => 1 }),
      removeLayer: (l: any) => layers.remove(l),
      getLayers: vi.fn(() => layers),
      getViewport: vi.fn(() => viewport as unknown as HTMLElement),
      getTargetElement: vi.fn(() => targetElement as unknown as HTMLElement),
      on: vi.fn((t: string, fn: any) => mapListeners.set(t, fn)),
      un: vi.fn((t: string, fn: any) => {
        if (mapListeners.get(t) === fn) mapListeners.delete(t);
      }),
      addEventListener: vi.fn((t: string, fn: any) => mapListeners.set(t, fn)),
      removeEventListener: vi.fn((t: string, fn: any) => {
        if (mapListeners.get(t) === fn) mapListeners.delete(t);
      }),
      removeInteraction: vi.fn((i) => interactions.remove(i)),
    }) as Map;

    const draw = new PlotDraw(map, {}, {} as any);
    cleanups.push(() => {
      draw.deactivate();
      draw.dispose();
    });

    // Cursor + crosshair + right-click undo/cancel
    draw.activate(PlotTypes.POLYLINE, { showAnchor: true });
    expect(targetElement.style.cursor).toBe('crosshair');
    expect(dragPan.getActive()).toBe(true);
    (draw as any).mapMouseMoveHandler({ coordinate: [10, 20], pixel: [10, 20] });
    expect(appended).toHaveLength(1);
    expect(appended[0].style.setProperty).toHaveBeenCalledWith('--x', '10px');

    (draw as any).mapFirstClickHandler({ type: 'click', coordinate: [0, 0], pixel: [0, 0], originalEvent: {} });
    (draw as any).mapNextClickHandler({ type: 'click', coordinate: [50, 0], pixel: [50, 0], originalEvent: {} });
    // Fast distant dblclick should NOT finish
    (draw as any).mapDoubleClickHandler({
      type: 'dblclick',
      coordinate: [50, 0],
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(draw.isDrawing()).toBe(true);

    // Same-spot dblclick SHOULD finish
    (draw as any).mapNextClickHandler({ type: 'click', coordinate: [50, 0], pixel: [50, 0], originalEvent: {} });
    (draw as any).mapDoubleClickHandler({
      type: 'dblclick',
      coordinate: [50, 0],
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(draw.isDrawing()).toBe(false);
    expect(targetElement.style.cursor).toBe('grab');
    expect(appended[0].remove).toHaveBeenCalled();

    // Right-click undo then cancel
    draw.activate(PlotTypes.POLYLINE);
    (draw as any).mapFirstClickHandler({ type: 'click', coordinate: [0, 0], pixel: [0, 0], originalEvent: {} });
    const ctxListener = Array.from(viewportListeners.get('contextmenu')!)[0];
    const evt1 = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    ctxListener(evt1); // undoes first point -> resets to 0 points
    expect(evt1.preventDefault).toHaveBeenCalledOnce();
    expect(draw.isDrawing()).toBe(true);
    expect(draw.points).toHaveLength(0);
    const ctxListener2 = Array.from(viewportListeners.get('contextmenu')!)[0];
    ctxListener2({ preventDefault: vi.fn(), stopPropagation: vi.fn() }); // cancels drawing
    expect(draw.isDrawing()).toBe(false);

    // Auto mode disables DragPan during drawing and supports click-move-click
    draw.activate(PlotTypes.RECTANGLE, { drawMethod: 'auto' });
    expect(dragPan.getActive()).toBe(false);
    mapListeners.get('pointerdown')!({
      coordinate: [0, 0],
      pixel: [0, 0],
      originalEvent: { isPrimary: true, button: 0, pointerId: 1 },
    });
    mapListeners.get('pointerup')!({
      coordinate: [0, 0],
      pixel: [0, 0],
      preventDefault: vi.fn(),
      originalEvent: { isPrimary: true, button: 0, pointerId: 1, type: 'pointerup' },
    });
    expect(draw.isDrawing()).toBe(true);
    mapListeners.get('pointerdown')!({
      coordinate: [30, 40],
      pixel: [30, 40],
      preventDefault: vi.fn(),
      originalEvent: { isPrimary: true, button: 0, pointerId: 1 },
    });
    expect(draw.isDrawing()).toBe(false);
    expect(dragPan.getActive()).toBe(true);
    expect(draw.drawLayer.getSource()!.getFeatures()).toHaveLength(2);
  });
});

function createPointerMapHarness(options: { dragPanActive?: boolean; doubleClickZoomActive?: boolean } = {}) {
  const createEventHub = () => {
    const map = new globalThis.Map<string, Set<(e: any) => void>>();
    return {
      listeners: map,
      addEventListener: vi.fn((type: string, fn: any) => {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type)!.add(fn);
      }),
      removeEventListener: vi.fn((type: string, fn: any) => {
        map.get(type)?.delete(fn);
      }),
      dispatch(type: string, event: any) {
        Array.from(map.get(type) ?? []).forEach((fn) => fn(event));
      },
    };
  };

  const docHub = createEventHub();
  const winHub = createEventHub();
  const viewportHub = createEventHub();
  const targetElement = { style: { cursor: 'grab' }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
  const overlayContainer = {
    appendChild: vi.fn(),
    insertBefore: vi.fn(),
    removeChild: vi.fn(),
    firstChild: null,
    childNodes: [],
  };

  const stubDoc: any = {
    addEventListener: docHub.addEventListener,
    removeEventListener: docHub.removeEventListener,
    getElementById: vi.fn(() => null),
    createElement: vi.fn(() => {
      const el: any = {
        className: '',
        hidden: false,
        textContent: '',
        style: { setProperty: vi.fn() },
        children: [],
        classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false) },
        setAttribute: vi.fn(),
        appendChild: vi.fn((child: any) => {
          el.children.push(child);
          el.firstElementChild = el.children[0];
          el.lastElementChild = el.children[el.children.length - 1];
          return child;
        }),
        append: vi.fn((...nodes: any[]) => {
          el.children.push(...nodes);
          el.firstElementChild = el.children[0];
          el.lastElementChild = el.children[el.children.length - 1];
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        remove: vi.fn(),
        dataset: {},
      };
      return el;
    }),
  };

  const viewport: any = {
    addEventListener: viewportHub.addEventListener,
    removeEventListener: viewportHub.removeEventListener,
    getRootNode: () => stubDoc,
    appendChild: vi.fn((el: any) => el),
  };

  class PointerEventStub {
    type: string;

    clientX: number;

    clientY: number;

    button: number;

    pointerId: number;

    pointerType: string;

    isPrimary: boolean;

    target: any;

    defaultPrevented = false;

    constructor(type: string, init: Record<string, any> = {}) {
      this.type = type;
      this.clientX = init.clientX ?? 0;
      this.clientY = init.clientY ?? 0;
      this.button = init.button ?? 0;
      this.pointerId = init.pointerId ?? 1;
      this.pointerType = init.pointerType ?? 'mouse';
      this.isPrimary = init.isPrimary ?? true;
      this.target = init.target ?? viewport;
    }

    preventDefault() {
      this.defaultPrevented = true;
    }
  }

  vi.stubGlobal('document', stubDoc);
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: winHub.addEventListener,
    removeEventListener: winHub.removeEventListener,
  });
  vi.stubGlobal('PointerEvent', PointerEventStub);

  const dragPan = new DragPan();
  dragPan.setActive(options.dragPanActive ?? true);
  const doubleClickZoom = new DoubleClickZoom();
  doubleClickZoom.setActive(options.doubleClickZoomActive ?? true);
  const interactions = new Collection<any>([doubleClickZoom, dragPan]);
  const layers = new Collection<any>();
  const overlays = new Collection<any>();

  const observable = new Observable();
  Object.setPrototypeOf(observable, Map.prototype);
  const map = Object.assign(observable, {
    addInteraction: vi.fn((i) => interactions.push(i)),
    removeInteraction: vi.fn((i) => interactions.remove(i)),
    getInteractions: vi.fn(() => interactions),
    addLayer: vi.fn((l) => layers.push(l)),
    removeLayer: vi.fn((l) => layers.remove(l)),
    getLayers: vi.fn(() => layers),
    addOverlay: vi.fn((o) => overlays.push(o)),
    removeOverlay: vi.fn((o) => overlays.remove(o)),
    getOverlays: vi.fn(() => overlays),
    getOverlayById: vi.fn(() => undefined),
    getOverlayContainer: vi.fn(() => overlayContainer),
    getOverlayContainerStopEvent: vi.fn(() => overlayContainer),
    getViewport: vi.fn(() => viewport),
    getOwnerDocument: vi.fn(() => stubDoc),
    getTargetElement: vi.fn(() => targetElement),
    getEventPixel: (evt: any) => [evt.clientX, evt.clientY],
    getCoordinateFromPixel: (px: number[]) => [px[0], px[1]],
    getCoordinateFromPixelInternal: (px: number[]) => [px[0], px[1]],
    getPixelFromCoordinate: (pt: number[]) => [pt[0], pt[1]],
    getView: () => ({ getResolution: () => 1, getProjection: () => undefined }),
    forEachFeatureAtPixel: vi.fn(),
    render: vi.fn(),
  }) as unknown as Map;

  const handler = new MapBrowserEventHandler(map, 1);
  const eventTypes = ['pointerdown', 'pointermove', 'pointerdrag', 'pointerup', 'click', 'singleclick', 'dblclick'];
  eventTypes.forEach((type) => {
    handler.addEventListener(type, (evt: any) => {
      map.dispatchEvent(evt);
    });
  });

  cleanups.push(() => {
    handler.dispose();
  });

  const makePointer = (
    type: string,
    x: number,
    y: number,
    extra: Partial<{ button: number; pointerId: number; pointerType: string; isPrimary: boolean }> = {},
  ) =>
    new PointerEventStub(type, {
      clientX: x,
      clientY: y,
      button: extra.button ?? 0,
      pointerId: extra.pointerId ?? 1,
      pointerType: extra.pointerType ?? 'mouse',
      isPrimary: extra.isPrimary ?? true,
      target: viewport,
    });

  const pointerDown = (x: number, y: number, extra?: any) => {
    const evt = makePointer('pointerdown', x, y, extra);
    viewportHub.dispatch('pointerdown', evt);
    return evt;
  };
  const pointerMove = (x: number, y: number, extra?: any) => {
    const evt = makePointer('pointermove', x, y, extra);
    viewportHub.dispatch('pointermove', evt);
    docHub.dispatch('pointermove', evt);
    return evt;
  };
  const pointerUp = (x: number, y: number, extra?: any) => {
    const evt = makePointer('pointerup', x, y, extra);
    docHub.dispatch('pointerup', evt);
    return evt;
  };
  const tap = (x: number, y: number, extra?: any) => {
    pointerDown(x, y, extra);
    pointerUp(x, y, extra);
  };

  return {
    map,
    dragPan,
    doubleClickZoom,
    interactions,
    layers,
    overlays,
    targetElement,
    viewportHub,
    winHub,
    pointerDown,
    pointerMove,
    pointerUp,
    tap,
  };
}

describe('Issue #16 & TextArea unified drawing regression', () => {
  test('stopClick defaults to true and suppresses host click/singleclick/dblclick for single-point, fixed-point, polyline, and early-dblclick shapes', () => {
    vi.useFakeTimers();
    const h = createPointerMapHarness();
    const clicks: any[] = [];
    const singleClicks: any[] = [];
    const dblClicks: any[] = [];
    h.map.on('click', (e) => clicks.push(e));
    h.map.on('singleclick', (e) => singleClicks.push(e));
    h.map.on('dblclick', (e) => dblClicks.push(e));

    const plot = new Plot(h.map);
    cleanups.push(() => plot.destroy());

    // 1) Point (single click)
    plot.plotDraw.activate(PlotTypes.POINT);
    h.tap(10, 10);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);
    expect(dblClicks).toHaveLength(0);

    // Subsequent normal map click fires both click and singleclick
    h.tap(120, 120);
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(1);
    expect(singleClicks).toHaveLength(1);

    // 2) Circle (2-point fixed click mode)
    clicks.length = 0;
    singleClicks.length = 0;
    plot.plotDraw.activate(PlotTypes.CIRCLE);
    h.tap(20, 20);
    vi.advanceTimersByTime(300);
    h.tap(60, 20);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);

    // 3) Polyline: fast distant 2nd click does NOT finish, mid-draw drag does NOT add vertex,
    // and immediate same-spot double-tap finishes without leaking host click/dblclick
    plot.plotDraw.activate(PlotTypes.POLYLINE);
    h.tap(0, 0);
    vi.advanceTimersByTime(80);
    h.tap(60, 0);
    expect(plot.plotDraw.isDrawing()).toBe(true);
    expect(plot.plotDraw.points).toHaveLength(2);

    // Mid-draw pan drag (> 6px) must NOT add a vertex
    h.pointerDown(60, 0);
    h.pointerMove(85, 0);
    h.pointerUp(85, 0);
    expect(plot.plotDraw.points).toHaveLength(2);

    // Immediate same-spot double-tap finishes
    vi.advanceTimersByTime(80);
    h.tap(60, 0);
    vi.advanceTimersByTime(60);
    h.tap(60, 0);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    expect(h.doubleClickZoom.getActive()).toBe(true);
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);
    expect(dblClicks).toHaveLength(0);

    // 4) Early double-tap finish on shapes with fixPointCount/maxPoints > minPoints
    plot.plotDraw.registry.register({
      type: 'TestCappedCurve',
      geometry: 'LineString',
      minPoints: 3,
      maxPoints: 4,
      generate: (pts) => pts,
    });
    const earlyCases: Array<{ type: PlotTypes | string; pts: Array<[number, number]> }> = [
      {
        type: PlotTypes.DOUBLE_ARROW,
        pts: [
          [0, 0],
          [40, 0],
          [40, 40],
        ],
      },
      {
        type: PlotTypes.GATHERING_PLACE,
        pts: [
          [0, 0],
          [40, 20],
        ],
      },
      {
        type: 'TestCappedCurve',
        pts: [
          [0, 0],
          [20, 20],
          [40, 0],
        ],
      },
    ];
    earlyCases.forEach((item) => {
      plot.plotDraw.activate(item.type);
      expect(plot.plotDraw.isDrawing()).toBe(true);
      item.pts.forEach(([x, y]) => {
        h.tap(x, y);
        vi.advanceTimersByTime(300);
      });
      // Double-tap on last vertex finishes early before fixPointCount/maxPoints
      const [lx, ly] = item.pts[item.pts.length - 1];
      h.tap(lx, ly);
      vi.advanceTimersByTime(60);
      h.tap(lx, ly);
      expect(plot.plotDraw.isDrawing()).toBe(false);
      vi.advanceTimersByTime(300);
    });
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);
    expect(dblClicks).toHaveLength(0);
  });

  test('stopClick: false preserves OL click/singleclick with shouldIgnoreMapEvent, and synthetic click dispatch still works under default stopClick', () => {
    vi.useFakeTimers();
    const h = createPointerMapHarness();
    const singleClicks: any[] = [];
    h.map.on('singleclick', (e) => singleClicks.push(e));

    const plot = new Plot(h.map, { stopClick: false });
    cleanups.push(() => plot.destroy());

    plot.plotDraw.activate(PlotTypes.POINT);
    h.tap(15, 25);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    vi.advanceTimersByTime(300);
    expect(singleClicks).toHaveLength(1);
    expect(plot.shouldIgnoreMapEvent(singleClicks[0])).toBe(true);

    h.tap(80, 90);
    vi.advanceTimersByTime(300);
    expect(singleClicks).toHaveLength(2);
    expect(plot.shouldIgnoreMapEvent(singleClicks[1])).toBe(false);

    // Per-call stopClick: false overrides default stopClick: true
    const plotDefault = new Plot(h.map);
    cleanups.push(() => plotDefault.destroy());
    singleClicks.length = 0;
    plotDefault.plotDraw.activate(PlotTypes.POINT, { stopClick: false });
    h.tap(30, 30);
    vi.advanceTimersByTime(300);
    expect(singleClicks).toHaveLength(1);
    expect(plotDefault.shouldIgnoreMapEvent(singleClicks[0])).toBe(true);

    // Synthetic map.dispatchEvent({ type: 'click', coordinate }) still finishes under default stopClick: true
    plotDefault.plotDraw.activate(PlotTypes.POINT);
    h.map.dispatchEvent({ type: 'click', coordinate: [45, 55], originalEvent: {} } as any);
    expect(plotDefault.plotDraw.isDrawing()).toBe(false);
  });

  test('dragMode auto suppresses trailing pointerup click/singleclick on 2nd click finish, cleans up on blur, and supports continuous mode', () => {
    vi.useFakeTimers();
    const h = createPointerMapHarness();
    const clicks: any[] = [];
    const singleClicks: any[] = [];
    h.map.on('click', (e) => clicks.push(e));
    h.map.on('singleclick', (e) => singleClicks.push(e));

    const plot = new Plot(h.map);
    cleanups.push(() => plot.destroy());

    // Click-move-click Ellipse with drawMethod: 'auto'
    plot.plotDraw.activate(PlotTypes.ELLIPSE, { drawMethod: 'auto' });
    expect(h.dragPan.getActive()).toBe(false);
    h.tap(10, 10);
    expect(plot.plotDraw.isDrawing()).toBe(true);
    h.pointerMove(80, 60);
    h.pointerDown(80, 60);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    expect(h.dragPan.getActive()).toBe(true);
    h.pointerUp(80, 60);
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);

    // window.blur between 2nd pointerdown and pointerup cleans up guard so next click works normally
    plot.plotDraw.activate(PlotTypes.RECTANGLE, { drawMethod: 'auto' });
    h.tap(5, 5);
    h.pointerMove(40, 40);
    h.pointerDown(40, 40);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    h.winHub.dispatch('blur', {});
    h.pointerUp(40, 40);
    vi.advanceTimersByTime(300);
    clicks.length = 0;
    singleClicks.length = 0;
    h.tap(100, 100);
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(1);
    expect(singleClicks).toHaveLength(1);

    // continuous: true with drawMethod: 'auto' draws 2 rectangles cleanly with zero leaked clicks
    clicks.length = 0;
    singleClicks.length = 0;
    plot.plotDraw.activate(PlotTypes.RECTANGLE, { drawMethod: 'auto', continuous: true });
    h.tap(0, 0);
    h.pointerMove(20, 20);
    h.tap(20, 20);
    expect(plot.plotDraw.isDrawing()).toBe(true);
    h.tap(30, 30);
    h.pointerMove(60, 60);
    h.tap(60, 60);
    plot.plotDraw.deactivate();
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);
    expect(plot.plotDraw.drawLayer.getSource()!.getFeatures()).toHaveLength(4);
  });

  test('TextArea uses unified dragMode + sketch layer (no ol/interaction/Draw), supports click-move-click, drag, undo, continuous, and guards errors', () => {
    vi.useFakeTimers();
    const h = createPointerMapHarness();
    const clicks: any[] = [];
    const singleClicks: any[] = [];
    h.map.on('click', (e) => clicks.push(e));
    h.map.on('singleclick', (e) => singleClicks.push(e));

    const plot = new Plot(h.map);
    cleanups.push(() => plot.destroy());
    const drawEnds: any[] = [];
    plot.plotDraw.on('drawEnd', (e: any) => drawEnds.push(e));

    const initialInteractions = h.interactions.getLength();
    plot.plotDraw.activate(PlotTypes.TEXTAREA);
    // No ol/interaction/Draw added; DragPan & DoubleClickZoom leased; sketch not eagerly mounted
    expect(h.interactions.getLength()).toBe(initialInteractions);
    expect(h.dragPan.getActive()).toBe(false);
    expect(h.doubleClickZoom.getActive()).toBe(false);
    expect(h.layers.getLength()).toBe(1);

    // Touch move must NOT mount/show pen cursor
    h.pointerMove(10, 10, { pointerType: 'touch' });
    expect(h.layers.getLength()).toBe(1);

    // Mouse move mounts sketch with className & pen cursor
    h.pointerMove(15, 20, { pointerType: 'mouse' });
    expect(h.layers.getLength()).toBe(2);
    const sketchLayer = h.layers.item(1);
    expect(sketchLayer.getClassName()).toBe('ol-layer ol-plot-sketch');
    expect(sketchLayer.getSource().getFeatures()).toHaveLength(1);

    // pointerleave removes pen cursor
    h.viewportHub.dispatch('pointerleave', {});
    expect(sketchLayer.getSource().getFeatures()).toHaveLength(0);

    // Click-move-click with fast slip > 6px on 2nd click still finishes cleanly on 2nd pointerdown
    h.tap(10, 10);
    expect(plot.plotDraw.canUndo()).toBe(true);
    expect(plot.plotDraw.drawLayer.getSource()!.getFeatures()).toHaveLength(0);
    h.pointerMove(130, 80);
    expect(plot.plotDraw.drawLayer.getSource()!.getFeatures()).toHaveLength(0);

    // Undo removes 1st point and keeps TextArea active
    expect(plot.plotDraw.undo()).toBe(true);
    expect(plot.plotDraw.points).toHaveLength(0);
    expect(plot.plotDraw.isDrawing()).toBe(true);

    // Now complete click-move-click with pointer slip between 2nd down and up
    h.tap(10, 10);
    h.pointerMove(130, 80);
    h.pointerDown(130, 80);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    h.pointerMove(145, 95);
    h.pointerUp(145, 95);
    vi.advanceTimersByTime(300);

    expect(drawEnds).toHaveLength(1);
    expect(drawEnds[0].feature.getWidth()).toBe(120);
    expect(drawEnds[0].feature.getHeight()).toBe(70);
    expect(h.dragPan.getActive()).toBe(true);
    expect(h.doubleClickZoom.getActive()).toBe(true);
    expect(h.layers.getLength()).toBe(1);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);

    // Direct drag-draw enforces min 40x24 box size
    plot.plotDraw.activate(PlotTypes.TEXTAREA);
    h.pointerDown(20, 20);
    h.pointerMove(30, 28);
    h.pointerUp(30, 28);
    vi.advanceTimersByTime(300);
    expect(drawEnds).toHaveLength(2);
    expect(drawEnds[1].feature.getWidth()).toBe(40);
    expect(drawEnds[1].feature.getHeight()).toBe(24);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);

    // Explicit click mode + continuous: true
    plot.plotDraw.activate(PlotTypes.TEXTAREA, { drawMethod: 'click', continuous: true });
    expect(h.dragPan.getActive()).toBe(true);
    h.tap(0, 0);
    h.tap(80, 50);
    expect(drawEnds).toHaveLength(3);
    expect(plot.plotDraw.isDrawing()).toBe(true);
    plot.plotDraw.deactivate();
    vi.advanceTimersByTime(300);
    expect(clicks).toHaveLength(0);
    expect(singleClicks).toHaveLength(0);

    // Missing getPixelFromCoordinate falls back safely to 40x24 and drawEnd throwing still cleans up
    const throwingPlot = new Plot(h.map);
    cleanups.push(() => throwingPlot.destroy());
    (h.map as any).getPixelFromCoordinate = () => undefined;
    throwingPlot.plotDraw.on('drawEnd', () => {
      throw new Error('listener boom');
    });
    throwingPlot.plotDraw.activate(PlotTypes.TEXTAREA);
    h.tap(10, 10);
    expect(() => h.pointerDown(90, 60)).toThrow('listener boom');
    expect(throwingPlot.plotDraw.isDrawing()).toBe(false);
    expect(h.dragPan.getActive()).toBe(true);
    expect(h.doubleClickZoom.getActive()).toBe(true);
    expect(h.layers.getLength()).toBe(1);
  });

  test('showVertices lazily mounts sketch on mouse pointermove before 1st click, skips touch, and clears on pointerleave/deactivate', () => {
    const h = createPointerMapHarness();
    const plot = new Plot(h.map);
    cleanups.push(() => plot.destroy());

    plot.plotDraw.activate(PlotTypes.POLYGON, { showVertices: true });
    expect(h.layers.getLength()).toBe(1);

    // Touch move does NOT show pre-click dot or mount sketch
    h.pointerMove(10, 15, { pointerType: 'touch' });
    expect(h.layers.getLength()).toBe(1);

    // Mouse move lazily mounts sketch and tracks pre-click cursor dot
    h.pointerMove(25, 35, { pointerType: 'mouse' });
    expect(h.layers.getLength()).toBe(2);
    const sketchLayer = h.layers.item(1);
    expect(sketchLayer.getClassName()).toBe('ol-layer ol-plot-sketch');
    const [vertexFeature] = sketchLayer.getSource().getFeatures();
    expect(vertexFeature.getGeometry().getCoordinates()).toEqual([[25, 35]]);

    // pointerleave clears pre-click vertex coordinates
    h.viewportHub.dispatch('pointerleave', {});
    expect(vertexFeature.getGeometry().getCoordinates()).toEqual([]);

    // deactivate unmounts sketch
    plot.plotDraw.deactivate();
    expect(h.layers.getLength()).toBe(1);
  });

  test('avoidAxisCollapse prevents zero-area collapse on 2-point bounding-box shapes while preserving Polyline axis snap', () => {
    const h = createPointerMapHarness();
    const plot = new Plot(h.map);
    cleanups.push(() => plot.destroy());

    // RectAngle with snap.axis and angleStep: 90 must NOT collapse to dx=0 or dy=0
    plot.plotDraw.activate(PlotTypes.RECTANGLE, { snap: { axis: true }, angleStep: 90 });
    h.tap(0, 0);
    h.tap(50, 4);
    const rectFeat = plot.plotDraw.drawLayer.getSource()!.getFeatures()[0];
    const rectExt = rectFeat.getGeometry()!.getExtent();
    expect(rectExt[2] - rectExt[0]).toBeGreaterThan(0);
    expect(rectExt[3] - rectExt[1]).toBeGreaterThan(0);

    // Ellipse with snap.axis must NOT collapse
    plot.plotDraw.activate(PlotTypes.ELLIPSE, { snap: { axis: true }, angleStep: 90 });
    h.tap(0, 0);
    h.tap(4, 60);
    const ellipseFeat = plot.plotDraw.drawLayer.getSource()!.getFeatures()[1];
    const ellipseExt = ellipseFeat.getGeometry()!.getExtent();
    expect(ellipseExt[2] - ellipseExt[0]).toBeGreaterThan(0);
    expect(ellipseExt[3] - ellipseExt[1]).toBeGreaterThan(0);

    // Polyline still snaps to horizontal axis under snap.axis (isolated from prior vertices)
    plot.plotDraw.activate(PlotTypes.POLYLINE, { snap: { axis: true } });
    h.tap(100, 100);
    h.tap(150, 103);
    expect(plot.plotDraw.finish()).toBe(true);
    const lineFeat = plot.plotDraw.drawLayer.getSource()!.getFeatures()[2];
    const linePts = (lineFeat.getGeometry() as any).getPoints();
    expect(linePts[1][1]).toBe(100);
  });

  test('PlotMode.add(originalEvent), PlotEdit.deactivate(event), plot.shouldIgnoreMapEvent, and legacy RectAngle isFill normalization', () => {
    const h = createPointerMapHarness();
    const plot = new Plot(h.map);
    cleanups.push(() => plot.destroy());

    // Custom PlotMode forwards originalEvent into consumed set
    const modeOrig = { tag: 'mode-finish' };
    plot.plotDraw.registry.registerMode('test-mode-consumed', (ctx) => {
      ctx.add([12, 34], modeOrig);
      return () => {};
    });
    plot.plotDraw.activate(PlotTypes.POINT, { mode: 'test-mode-consumed' });
    expect(plot.plotDraw.isDrawing()).toBe(false);
    expect(plot.shouldIgnoreMapEvent({ originalEvent: modeOrig })).toBe(true);
    expect(plot.shouldIgnoreMapEvent({ originalEvent: { tag: 'next' } })).toBe(false);

    // Legacy RectAngle top-level { isFill: false } normalized into params.isFill
    plot.plotDraw.activate(PlotTypes.RECTANGLE, { isFill: false } as any);
    h.tap(0, 0);
    h.tap(40, 30);
    const rectFeat = plot.plotDraw.drawLayer.getSource()!.getFeatures()[1];
    expect(rectFeat.get('isFill')).toBeUndefined();
    expect(rectFeat.get('params')?.isFill).toBe(false);
    expect(rectFeat.getGeometry()?.get('params')?.params?.isFill).toBe(false);

    // PlotEdit.deactivate(event) marks originalEvent only when actively editing
    const idleOrig = { tag: 'idle-click' };
    plot.plotEdit.deactivate({ originalEvent: idleOrig });
    expect(plot.shouldIgnoreMapEvent({ originalEvent: idleOrig })).toBe(false);

    plot.plotEdit.activate(rectFeat);
    const exitOrig = { tag: 'edit-exit-click' };
    plot.plotEdit.deactivate({ originalEvent: exitOrig });
    expect(plot.shouldIgnoreMapEvent({ originalEvent: exitOrig })).toBe(true);
    expect(plot.shouldIgnoreMapEvent({ originalEvent: { tag: 'after-exit' } })).toBe(false);
  });
});
