import { afterEach, describe, expect, test, vi } from 'vitest';
import { Collection, Feature, Map } from 'ol';
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom';
import DragPan from 'ol/interaction/DragPan';
import Plot from '../base';
import { Polygon, Polyline } from '../geometry';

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

function createMockCanvasContext() {
  const calls: Array<{ op: string; args: any[] }> = [];
  const ctx: any = {
    calls,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: vi.fn(() => calls.push({ op: 'save', args: [] })),
    restore: vi.fn(() => calls.push({ op: 'restore', args: [] })),
    setTransform: vi.fn((...args) => calls.push({ op: 'setTransform', args })),
    clearRect: vi.fn((...args) => calls.push({ op: 'clearRect', args })),
    beginPath: vi.fn(() => calls.push({ op: 'beginPath', args: [] })),
    arc: vi.fn((...args) => calls.push({ op: 'arc', args })),
    fill: vi.fn(() => calls.push({ op: 'fill', args: [ctx.fillStyle] })),
    stroke: vi.fn(() => calls.push({ op: 'stroke', args: [ctx.strokeStyle, ctx.lineWidth] })),
    moveTo: vi.fn((...args) => calls.push({ op: 'moveTo', args })),
    lineTo: vi.fn((...args) => calls.push({ op: 'lineTo', args })),
    fillRect: vi.fn((...args) => calls.push({ op: 'fillRect', args })),
    fillText: vi.fn((...args) => calls.push({ op: 'fillText', args })),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
  };
  return ctx;
}

function createCanvasHarness(options: { editRenderer?: 'dom' | 'canvas'; historyLimit?: number } = {}) {
  const dragPan = new DragPan();
  dragPan.setActive(true);
  const dblClickZoom = new DoubleClickZoom();
  dblClickZoom.setActive(true);
  const interactions = new Collection<any>([dragPan, dblClickZoom]);
  const layers = new Collection<any>();
  const overlays = new Collection<any>();

  const mapListeners = new globalThis.Map<string, Set<(event?: any) => unknown>>();
  const viewportListeners = new globalThis.Map<string, Set<(event?: any) => void>>();
  const windowListeners = new globalThis.Map<string, Set<(event?: any) => void>>();
  const docListeners = new globalThis.Map<string, Set<(event?: any) => void>>();

  const appendedToBody: any[] = [];
  const createdCanvases: any[] = [];
  const targetElement = { style: { cursor: 'grab' }, addEventListener: vi.fn(), removeEventListener: vi.fn() };

  vi.stubGlobal('document', {
    body: {
      append: vi.fn((el: any) => appendedToBody.push(el)),
    },
    addEventListener: vi.fn((type: string, fn: any) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set());
      docListeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: any) => {
      docListeners.get(type)?.delete(fn);
    }),
    getElementById: vi.fn(() => null),
    createElement: vi.fn((tag: string) => {
      const ctx = tag === 'canvas' ? createMockCanvasContext() : null;
      const el: any = {
        tagName: tag.toUpperCase(),
        className: '',
        type: '',
        textContent: '',
        disabled: false,
        width: 0,
        height: 0,
        style: {},
        dataset: {},
        children: [],
        getContext: tag === 'canvas' ? vi.fn(() => ctx) : undefined,
        _ctx: ctx,
        focus: vi.fn(),
        remove: vi.fn(() => {
          const idx = appendedToBody.indexOf(el);
          if (idx >= 0) appendedToBody.splice(idx, 1);
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        appendChild: vi.fn(),
      };
      if (tag === 'canvas') createdCanvases.push(el);
      return el;
    }),
  });

  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: vi.fn((type: string, fn: any) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: any) => {
      windowListeners.get(type)?.delete(fn);
    }),
  });

  const viewport: any = {
    addEventListener: vi.fn((type: string, fn: any) => {
      if (!viewportListeners.has(type)) viewportListeners.set(type, new Set());
      viewportListeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: any) => {
      viewportListeners.get(type)?.delete(fn);
    }),
    getBoundingClientRect: vi.fn(() => ({ left: 0, top: 0, right: 400, bottom: 300 })),
  };

  let hitFeatureForBody: Feature | undefined;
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
    getViewport: vi.fn(() => viewport),
    getTargetElement: vi.fn(() => targetElement),
    getPixelFromCoordinate: vi.fn((coord: number[]) => [coord[0], coord[1]]),
    getEventPixel: vi.fn((e: any) => [e.clientX, e.clientY]),
    getView: vi.fn(() => ({ getResolution: () => 1 })),
    forEachFeatureAtPixel: vi.fn((_pixel: number[], cb: (f: Feature) => unknown) =>
      hitFeatureForBody ? cb(hitFeatureForBody) : undefined,
    ),
    render: vi.fn(),
    on: vi.fn((type: string, fn: any) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    }),
    un: vi.fn((type: string, fn: any) => {
      mapListeners.get(type)?.delete(fn);
    }),
    addEventListener: vi.fn((type: string, fn: any) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: any) => {
      mapListeners.get(type)?.delete(fn);
    }),
  }) as Map;

  const plot = new Plot(map, {
    editRenderer: options.editRenderer ?? 'canvas',
    historyLimit: options.historyLimit ?? 20,
  });

  const addPolygon = (
    points: [number, number][] = [
      [100, 100],
      [200, 100],
      [200, 200],
    ],
  ) => {
    const geom = new Polygon([], points, {});
    const feature = new Feature(geom);
    feature.set('isPlot', true);
    plot.plotDraw.drawLayer.getSource()!.addFeature(feature);
    return feature;
  };

  const addPolyline = (
    points: [number, number][] = [
      [50, 50],
      [150, 50],
      [250, 50],
    ],
  ) => {
    const geom = new Polyline([], points, {});
    const feature = new Feature(geom);
    feature.set('isPlot', true);
    plot.plotDraw.drawLayer.getSource()!.addFeature(feature);
    return feature;
  };

  const dispatchMap = (type: string, event: any) => {
    let propagate: unknown = true;
    const listeners = Array.from(mapListeners.get(type) ?? []);
    for (let i = 0; i < listeners.length; i += 1) {
      const res = listeners[i](event);
      if (res === false) {
        propagate = false;
        break;
      }
    }
    return propagate;
  };

  const setBodyHit = (f: Feature | undefined) => {
    hitFeatureForBody = f;
  };

  return {
    plot,
    map,
    dragPan,
    dblClickZoom,
    interactions,
    layers,
    overlays,
    targetElement,
    mapListeners,
    viewportListeners,
    windowListeners,
    docListeners,
    appendedToBody,
    createdCanvases,
    addPolygon,
    addPolyline,
    dispatchMap,
    setBodyHit,
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PlotEdit dual renderer & Canvas control points', () => {
  test('AC-7 & AC-8: defaults to dom, canvas creates zero DOM overlays, renders bare non-ol-layer canvas, and switches cleanly mid-drag', () => {
    const defaultHarness = createCanvasHarness({ editRenderer: undefined });
    const defaultPlot = new Plot(defaultHarness.map);
    expect(defaultPlot.plotEdit.controlPointRenderer).toBe('dom');
    defaultPlot.destroy();

    const h = createCanvasHarness({ editRenderer: 'canvas' });
    expect(h.plot.plotEdit.controlPointRenderer).toBe('canvas');

    const feature = h.addPolygon();
    feature.set('lockedVertices', [1]);
    h.plot.plotEdit.vertexTools = true;
    h.plot.plotEdit.controlPointStyle = { radius: 6, hoverFill: '#ff0000' };

    const layersBefore = h.layers.getLength();
    const interactionsBefore = h.interactions.getLength();

    h.plot.plotEdit.activate(feature);

    // Zero DOM overlays, zero managed layers added, zero interactions added (AC-8, AC-11, AC-14)
    expect(h.overlays.getLength()).toBe(0);
    expect(h.layers.getLength()).toBe(layersBefore);
    expect(h.interactions.getLength()).toBe(interactionsBefore);

    // Verify unmanaged Layer has no renderer and no source -> skipped by OL forEachFeatureAtPixel (AC-11)
    const renderer = (h.plot.plotEdit as any).canvasRenderer;
    const unmanagedLayer = renderer.layer;
    expect(unmanagedLayer.hasRenderer()).toBe(false);
    expect(unmanagedLayer.getSource()).toBeNull();

    // Hover vertex 0 and render frame with DPR 2 and rotated transform
    h.dispatchMap('pointermove', { pixel: [100, 100], originalEvent: { pointerType: 'mouse' } });
    expect(h.targetElement.style.cursor).toBe('move');

    const canvasEl = unmanagedLayer.render({
      size: [400, 300],
      pixelRatio: 2,
      coordinateToPixelTransform: [1, 0, 0, 1, 0, 0],
      viewState: {},
    });

    expect(canvasEl.tagName).toBe('CANVAS');
    expect(canvasEl.className).toBe('ol-plot-edit-layer');
    expect(canvasEl.className).not.toContain('ol-layer');
    expect(canvasEl.width).toBe(800);
    expect(canvasEl.height).toBe(600);

    const ctx = canvasEl._ctx;
    const fillColors = ctx.calls.filter((c: any) => c.op === 'fill').map((c: any) => c.args[0]);
    expect(fillColors).toContain('#ff0000'); // hovered custom fill
    expect(fillColors).toContain('#94a3b8'); // locked vertex 1 fill
    const labels = ctx.calls.filter((c: any) => c.op === 'fillText').map((c: any) => c.args[0]);
    expect(labels).toEqual(['1', '2', '3']);

    // Start dragging vertex 0, then switch renderer mid-drag -> commits history & keeps activePlot (AC-8)
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [100, 100],
        coordinate: [100, 100],
        originalEvent: { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true },
        activePointers: [{ pointerId: 1 }],
      }),
    ).toBe(false);
    expect(h.dragPan.getActive()).toBe(false);

    h.dispatchMap('pointerdrag', {
      pixel: [120, 130],
      coordinate: [120, 130],
      originalEvent: { pointerId: 1, preventDefault: vi.fn() },
      activePointers: [{ pointerId: 1 }],
    });

    h.plot.plotEdit.controlPointRenderer = 'dom';
    expect(h.plot.plotEdit.activePlot).toBe(feature);
    expect(h.dragPan.getActive()).toBe(true);
    expect((feature.getGeometry() as any).getPoints()[0]).toEqual([120, 130]);
    expect(h.plot.history.canUndo()).toBe(true);

    // Switch back to canvas and deactivate -> complete cleanup
    h.plot.plotEdit.controlPointRenderer = 'canvas';
    h.plot.plotEdit.deactivate();
    expect(h.targetElement.style.cursor).toBe('grab');
    expect(h.mapListeners.get('pointerdown')?.size ?? 0).toBe(0);
    expect(h.viewportListeners.get('contextmenu')?.size ?? 0).toBe(0);
    h.plot.destroy();
  });

  test('AC-9: drags unlocked vertex with history transaction, blocks locked vertex, drags body, and recovers on blur/pointercancel/lost pointerup', async () => {
    const h = createCanvasHarness({ editRenderer: 'canvas' });
    const feature = h.addPolygon([
      [100, 100],
      [200, 100],
      [200, 200],
    ]);
    feature.set('lockedVertices', [1]);
    h.plot.plotEdit.activate(feature);

    // Drag unlocked vertex 0
    const dragPreventDefault = vi.fn();
    const upPreventDefault = vi.fn();
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [102, 102],
        coordinate: [102, 102],
        originalEvent: { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(false);
    expect(h.dragPan.getActive()).toBe(false);

    h.dispatchMap('pointerdrag', {
      pixel: [110, 115],
      coordinate: [110, 115],
      originalEvent: { pointerId: 1, preventDefault: dragPreventDefault },
    });
    expect(dragPreventDefault).toHaveBeenCalledOnce();
    expect((feature.getGeometry() as any).getPoints()[0]).toEqual([110, 115]);

    h.dispatchMap('pointerup', {
      pixel: [110, 115],
      coordinate: [110, 115],
      preventDefault: upPreventDefault,
      originalEvent: { type: 'pointerup', pointerId: 1 },
    });
    expect(upPreventDefault).toHaveBeenCalledOnce();
    expect(h.dragPan.getActive()).toBe(true);
    expect(h.plot.history.canUndo()).toBe(true);

    // Locked vertex 1 cannot be moved
    h.dispatchMap('pointerdown', {
      pixel: [200, 100],
      coordinate: [200, 100],
      originalEvent: { button: 0, pointerId: 2, pointerType: 'mouse', isPrimary: true },
    });
    h.dispatchMap('pointerdrag', {
      pixel: [240, 140],
      coordinate: [240, 140],
      originalEvent: { pointerId: 2, preventDefault: vi.fn() },
    });
    h.dispatchMap('pointerup', {
      pixel: [240, 140],
      coordinate: [240, 140],
      preventDefault: vi.fn(),
      originalEvent: { type: 'pointerup', pointerId: 2 },
    });
    expect((feature.getGeometry() as any).getPoints()[1]).toEqual([200, 100]);

    // Body drag translates all vertices, respects capabilities.draggable === false
    h.setBodyHit(feature);
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [160, 140],
        coordinate: [160, 140],
        originalEvent: { button: 0, pointerId: 3, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(false);
    h.dispatchMap('pointerdrag', {
      pixel: [170, 150],
      coordinate: [170, 150],
      originalEvent: { pointerId: 3, preventDefault: vi.fn() },
    });
    expect((feature.getGeometry() as any).getPoints()[1]).toEqual([210, 110]);

    // Window blur ends drag, restores DragPan, allows clean next drag
    Array.from(h.windowListeners.get('blur') ?? []).forEach((fn) => fn());
    expect(h.dragPan.getActive()).toBe(true);

    // Lost pointerup on stopEvent overlay recovered via window capture macrotask fallback
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [160, 140],
        coordinate: [160, 140],
        originalEvent: { button: 0, pointerId: 4, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(false);
    expect(h.dragPan.getActive()).toBe(false);
    Array.from(h.windowListeners.get('pointerup') ?? []).forEach((fn) => fn({ type: 'pointerup', pointerId: 4 }));
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
    expect(h.dragPan.getActive()).toBe(true);

    // pointercancel mapped by OL as POINTERUP commits and does not count as tap
    h.dispatchMap('pointerdown', {
      pixel: [120, 125],
      coordinate: [120, 125],
      originalEvent: { button: 0, pointerId: 5, pointerType: 'mouse', isPrimary: true },
    });
    h.dispatchMap('pointerup', {
      pixel: [120, 125],
      coordinate: [120, 125],
      preventDefault: vi.fn(),
      originalEvent: { type: 'pointercancel', pointerId: 5 },
    });
    expect(h.dragPan.getActive()).toBe(true);

    // capabilities.draggable === false disables body drag
    feature.getGeometry()!.set('capabilities', { draggable: false });
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [160, 140],
        coordinate: [160, 140],
        originalEvent: { button: 0, pointerId: 6, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(true);
    expect(h.dragPan.getActive()).toBe(true);

    h.plot.destroy();
  });

  test('AC-10: vertexTools midpoint tap inserts, midpoint drag does not insert, double-tap removes vertex, right-click opens menu', async () => {
    const h = createCanvasHarness({ editRenderer: 'canvas' });
    const feature = h.addPolyline([
      [50, 50],
      [150, 50],
      [250, 50],
    ]);
    feature.set('lockedVertices', [2]);
    h.plot.plotEdit.vertexTools = true;
    h.plot.plotEdit.activate(feature);

    // Midpoint 0 is at [100, 50]. Press + drag on midpoint must NOT insert & must keep dragPan disabled during drag
    h.dispatchMap('pointerdown', {
      pixel: [100, 50],
      coordinate: [100, 50],
      originalEvent: { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true },
    });
    expect(h.dragPan.getActive()).toBe(false);
    h.dispatchMap('pointerdrag', {
      pixel: [110, 60],
      coordinate: [110, 60],
      originalEvent: { pointerId: 1, preventDefault: vi.fn() },
    });
    const midDragUpPrevent = vi.fn();
    h.dispatchMap('pointerup', {
      pixel: [110, 60],
      coordinate: [110, 60],
      preventDefault: midDragUpPrevent,
      originalEvent: { type: 'pointerup', pointerId: 1 },
    });
    expect(midDragUpPrevent).toHaveBeenCalledOnce();
    expect((feature.getGeometry() as any).getPoints().length).toBe(3);

    // Clean tap on midpoint 0 (simulating browser capture -> microtask checkpoint -> bubble pointerup!)
    h.dispatchMap('pointerdown', {
      pixel: [100, 50],
      coordinate: [100, 50],
      originalEvent: { button: 0, pointerId: 2, pointerType: 'mouse', isPrimary: true },
    });
    Array.from(h.windowListeners.get('pointerup') ?? []).forEach((fn) => fn({ type: 'pointerup', pointerId: 2 }));
    await Promise.resolve();
    const midTapPrevent = vi.fn();
    h.dispatchMap('pointerup', {
      pixel: [100, 50],
      coordinate: [100, 50],
      preventDefault: midTapPrevent,
      originalEvent: { type: 'pointerup', pointerId: 2 },
    });
    expect(midTapPrevent).toHaveBeenCalledOnce();
    expect((feature.getGeometry() as any).getPoints().length).toBe(4);
    expect(feature.get('lockedVertices')).toEqual([3]);

    // Double-tap unlocked vertex 1 ([100, 50]) within 300ms (with capture -> microtask -> bubble) deletes it
    const tapVertex = async (px: [number, number], id: number) => {
      const prevent = vi.fn();
      h.dispatchMap('pointerdown', {
        pixel: px,
        coordinate: px,
        originalEvent: { button: 0, pointerId: id, pointerType: 'mouse', isPrimary: true },
      });
      Array.from(h.windowListeners.get('pointerup') ?? []).forEach((fn) => fn({ type: 'pointerup', pointerId: id }));
      await Promise.resolve();
      h.dispatchMap('pointerup', {
        pixel: px,
        coordinate: px,
        preventDefault: prevent,
        originalEvent: { type: 'pointerup', pointerId: id },
      });
      return prevent;
    };
    expect(await tapVertex([100, 50], 3)).toHaveBeenCalledOnce();
    expect((feature.getGeometry() as any).getPoints().length).toBe(4);
    expect(await tapVertex([101, 51], 4)).toHaveBeenCalledOnce();
    expect((feature.getGeometry() as any).getPoints().length).toBe(3);
    expect(feature.get('lockedVertices')).toEqual([2]);

    // Right-click unlocked vertex 1 ([150, 50]) opens enabled .ol-plot-vertex-menu and click deletes vertex
    const ctxEvent = { clientX: 150, clientY: 50, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    Array.from(h.viewportListeners.get('contextmenu') ?? []).forEach((fn) => fn(ctxEvent));
    expect(ctxEvent.preventDefault).toHaveBeenCalledOnce();
    expect(ctxEvent.stopPropagation).toHaveBeenCalledOnce();
    expect(h.appendedToBody.length).toBe(1);
    const menuBtn = h.appendedToBody[0];
    expect(menuBtn.className).toBe('ol-plot-vertex-menu');
    expect(menuBtn.disabled).toBe(false);
    menuBtn.onclick();
    expect((feature.getGeometry() as any).getPoints().length).toBe(2);
    expect(h.appendedToBody.length).toBe(0);

    // Right-click when at minimumPoints (2) opens disabled menu that closes on Escape
    const ctxLocked = { clientX: 50, clientY: 50, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    Array.from(h.viewportListeners.get('contextmenu') ?? []).forEach((fn) => fn(ctxLocked));
    expect(h.appendedToBody.length).toBe(1);
    expect(h.appendedToBody[0].disabled).toBe(true);
    Array.from(h.docListeners.get('keydown') ?? []).forEach((fn) => fn({ key: 'Escape' }));
    expect(h.appendedToBody.length).toBe(0);

    // When vertexTools is false, right-click on vertex still prevents native context menu without opening menu
    h.plot.plotEdit.vertexTools = false;
    const ctxOff = { clientX: 50, clientY: 50, preventDefault: vi.fn(), stopPropagation: vi.fn() };
    Array.from(h.viewportListeners.get('contextmenu') ?? []).forEach((fn) => fn(ctxOff));
    expect(ctxOff.preventDefault).toHaveBeenCalledOnce();
    expect(h.appendedToBody.length).toBe(0);

    h.plot.destroy();
  });

  test('AC-11, AC-12, AC-13 & AC-14: touch radius, multi-touch passthrough & mid-drag abort, priority, post-added DragPan, external updates', () => {
    const h = createCanvasHarness({ editRenderer: 'canvas' });
    const feature = h.addPolygon([
      [100, 100],
      [200, 100],
      [200, 200],
    ]);
    h.plot.plotEdit.activate(feature);

    // Mouse 14px away misses vertex, touch 14px away hits & drags vertex (AC-12)
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [114, 100],
        coordinate: [114, 100],
        originalEvent: { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(true);

    expect(
      h.dispatchMap('pointerdown', {
        pixel: [114, 100],
        coordinate: [114, 100],
        originalEvent: { button: 0, pointerId: 2, pointerType: 'touch', isPrimary: true },
        activePointers: [{ pointerId: 2 }],
      }),
    ).toBe(false);
    expect(h.dragPan.getActive()).toBe(false);

    h.dispatchMap('pointerdrag', {
      pixel: [130, 100],
      coordinate: [130, 100],
      originalEvent: { pointerId: 2, pointerType: 'touch', preventDefault: vi.fn() },
      activePointers: [{ pointerId: 2 }],
    });
    expect((feature.getGeometry() as any).getPoints()[0]).toEqual([130, 100]);

    // Second finger joins mid-drag -> immediately commits & ends drag, releases dragPan (AC-12)
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [160, 160],
        coordinate: [160, 160],
        originalEvent: { button: 0, pointerId: 3, pointerType: 'touch', isPrimary: false },
        activePointers: [{ pointerId: 2 }, { pointerId: 3 }],
      }),
    ).toBe(true);
    expect(h.dragPan.getActive()).toBe(true);

    // Subsequent drag after multi-touch abort does not move vertex
    h.dispatchMap('pointerdrag', {
      pixel: [180, 180],
      coordinate: [180, 180],
      originalEvent: { pointerId: 2, preventDefault: vi.fn() },
      activePointers: [{ pointerId: 2 }, { pointerId: 3 }],
    });
    expect((feature.getGeometry() as any).getPoints()[0]).toEqual([130, 100]);

    // Two-finger initial pinch is not intercepted
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [130, 100],
        coordinate: [130, 100],
        originalEvent: { button: 0, pointerId: 4, pointerType: 'touch', isPrimary: true },
        activePointers: [{ pointerId: 4 }, { pointerId: 5 }],
      }),
    ).toBe(true);
    expect(h.dragPan.getActive()).toBe(true);

    // Non-primary mouse button (right-click button 2) is not intercepted on pointerdown
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [130, 100],
        coordinate: [130, 100],
        originalEvent: { button: 2, pointerId: 6, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(true);

    // AC-14: DragPan added AFTER PlotEdit activates is still leased & disabled during vertex drag
    const lateDragPan = new DragPan();
    lateDragPan.setActive(true);
    h.interactions.push(lateDragPan);

    // Priority: vertex > body even when body hit also returns activePlot
    h.setBodyHit(feature);
    expect(
      h.dispatchMap('pointerdown', {
        pixel: [130, 100],
        coordinate: [130, 100],
        originalEvent: { button: 0, pointerId: 7, pointerType: 'mouse', isPrimary: true },
      }),
    ).toBe(false);
    expect(lateDragPan.getActive()).toBe(false);
    h.dispatchMap('pointerdrag', {
      pixel: [140, 100],
      coordinate: [140, 100],
      originalEvent: { pointerId: 7, preventDefault: vi.fn() },
    });
    // Only vertex 0 moved, vertex 1 stayed at [200, 100] (proving vertex won over body!)
    expect((feature.getGeometry() as any).getPoints()[0]).toEqual([140, 100]);
    expect((feature.getGeometry() as any).getPoints()[1]).toEqual([200, 100]);
    h.dispatchMap('pointerup', {
      pixel: [140, 100],
      coordinate: [140, 100],
      preventDefault: vi.fn(),
      originalEvent: { type: 'pointerup', pointerId: 7 },
    });
    expect(lateDragPan.getActive()).toBe(true);

    // AC-13: External updates trigger unmanaged layer.changed()
    const changedSpy = vi.spyOn((h.plot.plotEdit as any).canvasRenderer.layer, 'changed');
    h.plot.plotEdit.setControlPoints([
      [145, 105],
      [200, 100],
      [200, 200],
    ]);
    h.plot.plotEdit.rotate(15);
    h.plot.plotEdit.scale(1.1);
    h.plot.store.update(feature.getId()!, { lockedVertices: [0] });
    h.plot.plotEdit.controlPointStyle = { radius: 7 };
    h.plot.plotEdit.vertexTools = true;
    expect(changedSpy.mock.calls.length).toBeGreaterThanOrEqual(6);

    h.plot.destroy();
  });
});
