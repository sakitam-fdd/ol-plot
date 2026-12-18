import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import { Style } from 'ol/style';
import Feature from 'ol/Feature';
import Map from 'ol/Map';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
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
