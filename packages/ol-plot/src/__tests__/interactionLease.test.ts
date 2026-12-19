import { afterEach, describe, expect, test, vi } from 'vitest';
import { Collection, Feature, Map } from 'ol';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
import Plot from '../base';
import { getInteractionLease } from '../core/InteractionLease';
import PlotTextBox from '../geometry/Text/PlotTextBox';
import { Polygon } from '../geometry';
import { PlotTypes } from '../utils/PlotTypes';

vi.mock('@/utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  getStyle: vi.fn(() => ''),
  hasClass: vi.fn(() => false),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
  setStyle: vi.fn(),
}));

function createMockMap(
  options: {
    dragPans?: DragPan[];
    doubleClickZooms?: DoubleClickZoom[];
    targetElement?: any;
  } = {},
) {
  const dragPans = options.dragPans ?? [new DragPan()];
  const doubleClickZooms = options.doubleClickZooms ?? [new DoubleClickZoom()];
  const interactions = new Collection<any>([...dragPans, ...doubleClickZooms]);
  const layers = new Collection<any>();
  const overlays = new Collection<any>();
  const mapListeners = new globalThis.Map<string, Set<(event?: any) => void>>();

  const overlayContainer = {
    appendChild: vi.fn(),
    insertBefore: vi.fn(),
    removeChild: vi.fn(),
    firstChild: null,
    childNodes: [],
  };

  const map = Object.assign(Object.create(Map.prototype), {
    addInteraction: vi.fn((interaction) => interactions.push(interaction)),
    removeInteraction: vi.fn((interaction) => interactions.remove(interaction)),
    getInteractions: vi.fn(() => interactions),
    addLayer: vi.fn((layer) => layers.push(layer)),
    removeLayer: vi.fn((layer) => layers.remove(layer)),
    getLayers: vi.fn(() => layers),
    addOverlay: vi.fn((overlay) => overlays.push(overlay)),
    removeOverlay: vi.fn((overlay) => overlays.remove(overlay)),
    getOverlays: vi.fn(() => overlays),
    getOverlayById: vi.fn(() => undefined),
    getOverlayContainer: vi.fn(() => overlayContainer),
    getOverlayContainerStopEvent: vi.fn(() => overlayContainer),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getViewport: vi.fn(
      () =>
        ({
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        }) as any,
    ),
    getTargetElement: vi.fn(() => options.targetElement),
    getPixelFromCoordinate: vi.fn((point) => point),
    getView: vi.fn(() => ({ getResolution: () => 1 })),
    forEachFeatureAtPixel: vi.fn(),
    render: vi.fn(),
    on: vi.fn((type: string, fn: any) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    }),
    un: vi.fn((type: string, fn: any) => {
      mapListeners.get(type)?.delete(fn);
    }),
  }) as Map;

  const emit = (type: string, event: any) => {
    Array.from(mapListeners.get(type) ?? []).forEach((fn) => fn(event));
  };

  return { map, interactions, dragPans, doubleClickZooms, mapListeners, emit };
}

function stubDomGlobals() {
  const windowListeners = new globalThis.Map<string, Set<(event?: any) => void>>();
  vi.stubGlobal('document', {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getElementById: vi.fn(() => null),
    createElement: vi.fn(() => ({
      style: {},
      children: [],
      classList: { add: vi.fn(), remove: vi.fn(), contains: vi.fn(() => false) },
      setAttribute: vi.fn(),
      appendChild: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      remove: vi.fn(),
      dataset: {},
    })),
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
  return { windowListeners };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('InteractionLease contract', () => {
  test('AC-1 & AC-3: restores mixed initial states across multiple DragPan and DoubleClickZoom instances', () => {
    const dp1 = new DragPan();
    const dp2 = new DragPan();
    dp1.setActive(true);
    dp2.setActive(false);

    const dcz1 = new DoubleClickZoom();
    const dcz2 = new DoubleClickZoom();
    dcz1.setActive(false);
    dcz2.setActive(true);

    const { map } = createMockMap({ dragPans: [dp1, dp2], doubleClickZooms: [dcz1, dcz2] });
    const lease = getInteractionLease(map);
    const owner = Symbol('owner');

    lease.acquire(owner, ['dragPan', 'doubleClickZoom']);
    expect(dp1.getActive()).toBe(false);
    expect(dp2.getActive()).toBe(false);
    expect(dcz1.getActive()).toBe(false);
    expect(dcz2.getActive()).toBe(false);

    lease.releaseAll(owner);
    expect(dp1.getActive()).toBe(true);
    expect(dp2.getActive()).toBe(false);
    expect(dcz1.getActive()).toBe(false);
    expect(dcz2.getActive()).toBe(true);
  });

  test('AC-3: tracks interactions added and removed during an active lease', () => {
    const dp1 = new DragPan();
    dp1.setActive(true);
    const { map, interactions } = createMockMap({ dragPans: [dp1] });
    const lease = getInteractionLease(map);
    const owner = Symbol('owner');

    lease.acquire(owner, 'dragPan');
    expect(dp1.getActive()).toBe(false);

    const dpAdded = new DragPan();
    dpAdded.setActive(true);
    interactions.push(dpAdded);
    expect(dpAdded.getActive()).toBe(false);

    interactions.remove(dp1);
    expect(dp1.getActive()).toBe(true);

    // Host flips removed interaction after removal; lease should no longer touch it.
    dp1.setActive(false);

    lease.release(owner, 'dragPan');
    expect(dpAdded.getActive()).toBe(true);
    expect(dp1.getActive()).toBe(false);
  });

  test('AC-2: reference-counts concurrent owners and shares registry across independent module instances', async () => {
    const dp = new DragPan();
    dp.setActive(true);
    const { map } = createMockMap({ dragPans: [dp] });

    const lease1 = getInteractionLease(map);
    vi.resetModules();
    const reloaded = await import('../core/InteractionLease');
    const lease2 = reloaded.getInteractionLease(map);

    expect(lease2).toBe(lease1);

    const ownerA = Symbol('A');
    const ownerB = Symbol('B');

    lease1.acquire(ownerA, 'dragPan');
    expect(dp.getActive()).toBe(false);

    lease2.acquire(ownerB, 'dragPan');
    expect(dp.getActive()).toBe(false);

    lease1.release(ownerA, 'dragPan');
    expect(dp.getActive()).toBe(false);

    lease2.release(ownerB, 'dragPan');
    expect(dp.getActive()).toBe(true);
  });

  test('AC-4: respects host external setActive(false) and setActive(true) during lease and defer window', () => {
    vi.useFakeTimers();
    const dp = new DragPan();
    dp.setActive(true);
    const dcz = new DoubleClickZoom();
    dcz.setActive(false);

    const { map } = createMockMap({ dragPans: [dp], doubleClickZooms: [dcz] });
    const lease = getInteractionLease(map);
    const owner = Symbol('owner');

    // Host disables initially-active DragPan during lease -> stays false after release.
    lease.acquire(owner, 'dragPan');
    expect(dp.getActive()).toBe(false);
    dp.setActive(false);
    lease.release(owner, 'dragPan');
    expect(dp.getActive()).toBe(false);

    // Host enables initially-inactive DoubleClickZoom during lease -> re-suppressed until release, then true.
    lease.acquire(owner, 'doubleClickZoom');
    expect(dcz.getActive()).toBe(false);
    dcz.setActive(true);
    expect(dcz.getActive()).toBe(false);

    // Deferred release: host modifies during defer window too.
    lease.release(owner, 'doubleClickZoom', { defer: true });
    expect(dcz.getActive()).toBe(false);
    dcz.setActive(false);
    vi.runOnlyPendingTimers();
    expect(dcz.getActive()).toBe(false);

    // Host enables during defer window -> suppressed until timer fires, then true.
    dcz.setActive(false);
    lease.acquire(owner, 'doubleClickZoom');
    lease.release(owner, 'doubleClickZoom', { defer: true });
    dcz.setActive(true);
    expect(dcz.getActive()).toBe(false);
    vi.runOnlyPendingTimers();
    expect(dcz.getActive()).toBe(true);
  });

  test('AC-5: deferred release cancels on re-acquire without losing original snapshot and survives releaseAll', () => {
    vi.useFakeTimers();
    const dcz = new DoubleClickZoom();
    dcz.setActive(true);
    const { map } = createMockMap({ doubleClickZooms: [dcz] });
    const lease = getInteractionLease(map);
    const ownerA = Symbol('A');
    const ownerB = Symbol('B');

    lease.acquire(ownerA, 'doubleClickZoom');
    lease.release(ownerA, 'doubleClickZoom', { defer: true });
    expect(dcz.getActive()).toBe(false);

    // Re-acquire by another owner before timer fires cancels pending restore & keeps original snapshot (true).
    lease.acquire(ownerB, 'doubleClickZoom');
    vi.runOnlyPendingTimers();
    expect(dcz.getActive()).toBe(false);

    // Release ownerB with defer, then destroy ownerB (releaseAll) during defer window -> restore still executes.
    lease.release(ownerB, 'doubleClickZoom', { defer: true });
    lease.releaseAll(ownerB);
    expect(dcz.getActive()).toBe(false);

    vi.runOnlyPendingTimers();
    expect(dcz.getActive()).toBe(true);
  });

  test('AC-6: cursor ownership restores in any exit order and respects host takeover', () => {
    const targetElement = { style: { cursor: 'grab' } };
    const { map } = createMockMap({ targetElement });
    const lease = getInteractionLease(map);
    const draw = Symbol('draw');
    const edit = Symbol('edit');

    // LIFO exit
    lease.setCursor(draw, 'crosshair');
    expect(targetElement.style.cursor).toBe('crosshair');
    lease.setCursor(edit, 'move');
    expect(targetElement.style.cursor).toBe('move');
    lease.setCursor(edit, null);
    expect(targetElement.style.cursor).toBe('crosshair');
    lease.setCursor(draw, null);
    expect(targetElement.style.cursor).toBe('grab');

    // FIFO exit
    lease.setCursor(draw, 'crosshair');
    lease.setCursor(edit, 'move');
    lease.setCursor(draw, null);
    expect(targetElement.style.cursor).toBe('move');
    lease.setCursor(edit, null);
    expect(targetElement.style.cursor).toBe('grab');

    // Host takeover while SDK holds cursor
    lease.setCursor(draw, 'crosshair');
    expect(targetElement.style.cursor).toBe('crosshair');
    targetElement.style.cursor = 'wait';
    lease.setCursor(draw, null);
    expect(targetElement.style.cursor).toBe('wait');
  });

  test('tolerates detached map targets and lightweight mock interactions without on/un', () => {
    const fakeDragPan = Object.assign(Object.create(DragPan.prototype), {
      active: true,
      getActive() {
        return this.active;
      },
      setActive(v: boolean) {
        this.active = v;
      },
    });
    const fakeMap = Object.assign(Object.create(Map.prototype), {
      getInteractions: () => ({ getArray: () => [fakeDragPan] }),
      getTargetElement: () => undefined,
    }) as Map;

    const lease = getInteractionLease(fakeMap);
    const owner = Symbol('owner');
    expect(() => {
      lease.acquire(owner, 'dragPan');
      lease.setCursor(owner, 'crosshair');
      expect(fakeDragPan.getActive()).toBe(false);
      lease.releaseAll(owner);
      expect(fakeDragPan.getActive()).toBe(true);
    }).not.toThrow();
  });
});

describe('Multi-module & multi-Plot InteractionLease integration', () => {
  test('AC-2, AC-5 & AC-6: two Plot instances and PlotTextBox coordinate DragPan, DoubleClickZoom, and cursor safely', () => {
    vi.useFakeTimers();
    stubDomGlobals();
    const targetElement = { style: { cursor: 'grab' }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const dp = new DragPan();
    dp.setActive(true);
    const dcz = new DoubleClickZoom();
    dcz.setActive(true);
    const { map, emit } = createMockMap({ dragPans: [dp], doubleClickZooms: [dcz], targetElement });

    const plotA = new Plot(map);
    const plotB = new Plot(map);

    // PlotA starts drag-method draw (acquires doubleClickZoom + dragPan + crosshair cursor)
    plotA.plotDraw.activate(PlotTypes.RECTANGLE, { drawMethod: 'drag' });
    expect(dp.getActive()).toBe(false);
    expect(dcz.getActive()).toBe(false);
    expect(targetElement.style.cursor).toBe('crosshair');

    // PlotB activates edit & hovers feature (sets move cursor) and starts body drag (acquires dragPan)
    const feature = new Feature(
      new Polygon(
        [],
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        {},
      ),
    );
    feature.set('isPlot', true);
    plotB.plotEdit.activate(feature);
    (map.forEachFeatureAtPixel as any) = vi.fn(() => feature);
    emit('pointermove', { pixel: [5, 5] });
    expect(targetElement.style.cursor).toBe('move');

    emit('pointerdown', { coordinate: [5, 5], originalEvent: { button: 0 } });
    expect(dp.getActive()).toBe(false);

    // PlotTextBox also acquires DragPan concurrently
    const textBox = new PlotTextBox({}, plotA);
    textBox.setMap(map);
    textBox.disableMapDragPan();
    expect(dp.getActive()).toBe(false);

    // PlotA finishes drawing -> DragPan stays false (held by plotB & textBox), cursor stays 'move' (held by plotB)
    plotA.plotDraw.deactivate();
    expect(dcz.getActive()).toBe(true);
    expect(dp.getActive()).toBe(false);
    expect(targetElement.style.cursor).toBe('move');

    // PlotB stops dragging and deactivates -> DragPan stays false (held by textBox), cursor restores to 'grab'
    plotB.plotEdit.deactivate();
    expect(dp.getActive()).toBe(false);
    expect(targetElement.style.cursor).toBe('grab');

    // PlotTextBox removed from map (setMap(null)) -> DragPan finally restores to true using cached leasedMap
    textBox.setMap(null);
    expect(dp.getActive()).toBe(true);

    // DoubleClick finish + immediate destroy during defer window still restores DoubleClickZoom on next macrotask
    plotA.plotDraw.activate(PlotTypes.POLYLINE);
    expect(dcz.getActive()).toBe(false);
    (plotA.plotDraw as any).mapFirstClickHandler({ type: 'click', coordinate: [0, 0], originalEvent: {} });
    (plotA.plotDraw as any).mapNextClickHandler({ type: 'click', coordinate: [10, 10], originalEvent: {} });
    (plotA.plotDraw as any).mapDoubleClickHandler({
      type: 'dblclick',
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });
    expect(dcz.getActive()).toBe(false);

    plotA.destroy();
    expect(dcz.getActive()).toBe(false);
    vi.runOnlyPendingTimers();
    expect(dcz.getActive()).toBe(true);

    textBox.dispose();
    plotB.destroy();
  });

  test('AC-1: standalone PlotEdit.dispose() and PlotDraw.dispose() release held leases and cursor', () => {
    stubDomGlobals();
    const targetElement = { style: { cursor: 'default' }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const dp = new DragPan();
    dp.setActive(true);
    const dcz = new DoubleClickZoom();
    dcz.setActive(true);
    const { map, emit } = createMockMap({ dragPans: [dp], doubleClickZooms: [dcz], targetElement });

    const plot = new Plot(map);
    plot.plotDraw.activate(PlotTypes.POLYGON);
    expect(dcz.getActive()).toBe(false);
    expect(targetElement.style.cursor).toBe('crosshair');

    // Calling dispose directly without deactivate()
    plot.plotDraw.dispose();
    expect(dcz.getActive()).toBe(true);
    expect(targetElement.style.cursor).toBe('default');

    const feature = new Feature(
      new Polygon(
        [],
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        {},
      ),
    );
    feature.set('isPlot', true);
    plot.plotEdit.activate(feature);
    (map.forEachFeatureAtPixel as any) = vi.fn(() => feature);
    emit('pointermove', { pixel: [5, 5] });
    emit('pointerdown', { coordinate: [5, 5], originalEvent: { button: 0 } });
    expect(dp.getActive()).toBe(false);
    expect(targetElement.style.cursor).toBe('move');

    plot.plotEdit.dispose();
    expect(dp.getActive()).toBe(true);
    expect(targetElement.style.cursor).toBe('default');
  });

  test('AC-1 & AC-2: TextArea default auto drawMode leases DragPan and DoubleClickZoom and restores initial states on finish/cancel/dispose', () => {
    stubDomGlobals();
    const targetElement = { style: { cursor: 'default' }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const dpEnabled = new DragPan();
    dpEnabled.setActive(true);
    const dpDisabled = new DragPan();
    dpDisabled.setActive(false);
    const dcz = new DoubleClickZoom();
    dcz.setActive(false);
    const { map } = createMockMap({
      dragPans: [dpEnabled, dpDisabled],
      doubleClickZooms: [dcz],
      targetElement,
    });

    const plotA = new Plot(map);
    const plotB = new Plot(map);

    // TextArea default 'auto' acquires dragPan + doubleClickZoom without touching initially-disabled snapshot
    plotA.plotDraw.activate(PlotTypes.TEXTAREA);
    expect(dpEnabled.getActive()).toBe(false);
    expect(dpDisabled.getActive()).toBe(false);
    expect(dcz.getActive()).toBe(false);

    // Cancel restores initial states accurately (dpEnabled -> true, dpDisabled -> false, dcz -> false)
    plotA.plotDraw.cancel();
    expect(dpEnabled.getActive()).toBe(true);
    expect(dpDisabled.getActive()).toBe(false);
    expect(dcz.getActive()).toBe(false);

    // Concurrent second Plot holding dragPan stays disabled when TextArea disposes
    plotA.plotDraw.activate(PlotTypes.TEXTAREA);
    plotB.plotDraw.activate(PlotTypes.RECTANGLE, { drawMethod: 'drag' });
    plotA.plotDraw.dispose();
    expect(dpEnabled.getActive()).toBe(false);
    plotB.plotDraw.dispose();
    expect(dpEnabled.getActive()).toBe(true);
    expect(dpDisabled.getActive()).toBe(false);
    expect(dcz.getActive()).toBe(false);
  });
});
