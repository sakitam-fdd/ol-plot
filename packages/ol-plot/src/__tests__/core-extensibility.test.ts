import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import type Feature from 'ol/Feature';
import OlMap from 'ol/Map';
import View from 'ol/View';
import type { LineString, Polygon } from 'ol/geom';
import { Fill, Stroke, Style } from 'ol/style';
import Plot, {
  PlotTypes,
  ShapeRegistry,
  getPlotParams,
  getPlotType,
  patchPlotParams,
  registerDrawingShapes,
} from '../index';
import BasePlot, {
  ShapeRegistry as BaseShapeRegistry,
  getPlotParams as baseGetPlotParams,
  getPlotType as baseGetPlotType,
  patchPlotParams as basePatchPlotParams,
} from '../base';
import CorePlot, {
  ShapeRegistry as CoreShapeRegistry,
  getPlotParams as coreGetPlotParams,
  getPlotType as coreGetPlotType,
  patchPlotParams as corePatchPlotParams,
} from '../../modules/core';
import { ClosedCurve, Curve } from '../geometry';
import { getControlPointMidpoints } from '../core/compound';
import { simplifyLine } from '../../modules/topology';
import PlotTextBox from '../geometry/Text/PlotTextBox';
import type { Coordinate } from '../types';

function createMockElement(tagName = 'div') {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const attrs = new Map<string, string>();
  const children: any[] = [];
  const el: any = {
    nodeType: 1,
    nodeName: tagName.toUpperCase(),
    tagName: tagName.toUpperCase(),
    type: '',
    id: '',
    className: '',
    title: '',
    value: '',
    textContent: '',
    disabled: false,
    hidden: false,
    offsetWidth: 120,
    offsetHeight: 60,
    dataset: {} as Record<string, string>,
    style: {
      setProperty(k: string, v: string) {
        (this as any)[k] = v;
      },
      getPropertyValue(k: string) {
        return (this as any)[k] || '';
      },
    } as Record<string, any>,
    children,
    get childNodes() {
      return children;
    },
    parentNode: null as any,
    appendChild(child: any) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild?.(child);
      }
      child.parentNode = el;
      children.push(child);
      return child;
    },
    insertBefore(child: any, ref: any) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild?.(child);
      }
      child.parentNode = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    removeChild(child: any) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    append(...nodes: any[]) {
      nodes.forEach((n) => this.appendChild(n));
    },
    remove() {
      el.parentNode?.removeChild?.(el);
    },
    setAttribute(name: string, val: string) {
      attrs.set(name, String(val));
      if (name === 'id') el.id = String(val);
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    addEventListener(type: string, fn: (...args: any[]) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, event: any = {}) {
      const ev = {
        type,
        target: el,
        currentTarget: el,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        stopImmediatePropagation: vi.fn(),
        ...event,
      };
      listeners.get(type)?.forEach((fn) => fn(ev));
      if (type === 'click' && typeof el.onclick === 'function') el.onclick(ev);
      return ev;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 }),
    focus: vi.fn(),
    get firstElementChild() {
      return children[0] || null;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    querySelectorAll(selector: string) {
      const results: any[] = [];
      const walk = (node: any) => {
        node.children?.forEach((c: any) => {
          if (
            (selector.startsWith('.') && c.className.split(/\s+/).includes(selector.slice(1))) ||
            c.tagName.toLowerCase() === selector.toLowerCase()
          ) {
            results.push(c);
          }
          walk(c);
        });
      };
      walk(el);
      return results;
    },
  };
  return el;
}

function createHarness(options: Record<string, unknown> = {}) {
  const byId = new Map<string, any>();
  const body = createMockElement('body');
  const mapParent = createMockElement('div');
  const mapTarget = createMockElement('div');
  mapParent.appendChild(mapTarget);
  body.appendChild(mapParent);

  const registerTree = (el: any) => {
    if (el.id) byId.set(el.id, el);
    el.children?.forEach(registerTree);
  };

  const doc = {
    body,
    createElement: (tag: string) => {
      const el = createMockElement(tag);
      const origAppend = el.appendChild.bind(el);
      el.appendChild = (child: any) => {
        const res = origAppend(child);
        registerTree(child);
        return res;
      };
      return el;
    },
    getElementById: (id: string) => {
      registerTree(body);
      return byId.get(id) ?? null;
    },
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };

  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    matchMedia: () => ({ matches: false }),
  });

  const mapListeners = new Map<string, Set<(...args: any[]) => void>>();
  const layers = new Collection<any>();
  const overlays = new Collection<any>();
  const interactions = new Collection<any>();
  const render = vi.fn();

  const overlayContainer = createMockElement('div');
  const overlayStopContainer = createMockElement('div');
  const map = Object.assign(Object.create(OlMap.prototype), {
    addInteraction: (i: any) => interactions.push(i),
    removeInteraction: (i: any) => interactions.remove(i),
    getInteractions: () => interactions,
    addLayer: (l: any) => layers.push(l),
    removeLayer: (l: any) => layers.remove(l),
    getLayers: () => layers,
    addOverlay: (o: any) => {
      overlays.push(o);
      o.setMap?.(map);
    },
    removeOverlay: (o: any) => {
      overlays.remove(o);
      o.setMap?.(null);
    },
    getOverlays: () => overlays,
    getOverlayById: (id: string) => overlays.getArray().find((o: any) => o.getId?.() === id) ?? null,
    getOverlayContainer: () => overlayContainer,
    getOverlayContainerStopEvent: () => overlayStopContainer,
    getTargetElement: () => mapTarget,
    getViewport: () => mapTarget,
    getView: () => new View({ projection: 'EPSG:3857', center: [0, 0], resolution: 1 }),
    getPixelFromCoordinate: (p: number[]) => [p[0], p[1]],
    getCoordinateFromPixel: (p: number[]) => [p[0], p[1]],
    getEventPixel: (e: any) => [e?.clientX ?? 0, e?.clientY ?? 0],
    getEventCoordinate: (e: any) => [e?.clientX ?? 0, e?.clientY ?? 0],
    forEachFeatureAtPixel: () => undefined,
    render,
    on: (type: string, fn: (...args: any[]) => void) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    },
    un: (type: string, fn: (...args: any[]) => void) => {
      mapListeners.get(type)?.delete(fn);
    },
    emit: (type: string, ev: any) => {
      mapListeners.get(type)?.forEach((fn) => fn(ev));
    },
  }) as OlMap & { emit: (type: string, ev: any) => void };

  const plot = new Plot(map, { historyLimit: 30, ...options });
  return { plot, map, render, overlays, layers, doc, mapTarget };
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('1. Curve & ClosedCurve vertex deduplication', () => {
  test('Curve produces smooth geometry with zero consecutive duplicate vertices', () => {
    const pts: Coordinate[] = [
      [0, 0],
      [10, 20],
      [25, 5],
      [40, 25],
    ];
    const curve = new Curve([], pts, {});
    const coords = curve.getCoordinates() as Coordinate[];
    expect(coords[0]).toEqual(pts[0]);
    expect(coords[coords.length - 1]).toEqual(pts[pts.length - 1]);
    expect(coords.length).toBeGreaterThan(pts.length);
    for (let i = 1; i < coords.length; i += 1) {
      const same = coords[i][0] === coords[i - 1][0] && coords[i][1] === coords[i - 1][1];
      expect(same).toBe(false);
    }
  });

  test('ClosedCurve produces closed ring with zero consecutive duplicate vertices', () => {
    const pts: Coordinate[] = [
      [0, 0],
      [20, 0],
      [25, 15],
      [5, 20],
    ];
    const closed = new ClosedCurve([], pts, {});
    const ring = closed.getCoordinates()[0] as Coordinate[];
    expect(ring.length).toBeGreaterThan(pts.length);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    expect(closed.getArea()).toBeGreaterThan(0);
    for (let i = 1; i < ring.length; i += 1) {
      const same = ring[i][0] === ring[i - 1][0] && ring[i][1] === ring[i - 1][1];
      expect(same).toBe(false);
    }
  });
});

describe('2. Freehand simplification & generalized 2-point drag draw', () => {
  test('simplifies dense FreeHandLine and FreePolygon strokes on commit and supports simplifyTolerancePx: 0', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    // Build a dense 2-segment L-shaped freehand stroke (100 collinear points + corner + 100 collinear points)
    plot.plotDraw.activate(PlotTypes.FREEHANDLINE);
    (plot.plotDraw as any).mapFirstClickHandler({ coordinate: [0, 0], originalEvent: {} });
    for (let i = 1; i <= 100; i += 1) {
      (plot.plotDraw as any).mapMouseMoveHandler({ coordinate: [i * 5, 0.2 * Math.sin(i)] });
    }
    for (let i = 1; i <= 100; i += 1) {
      (plot.plotDraw as any).mapMouseMoveHandler({ coordinate: [500, i * 5] });
    }
    expect(plot.plotDraw.points.length).toBeGreaterThan(150);
    expect(plot.plotDraw.finish()).toBe(true);
    const simplifiedLine = plot.store.getAll()[0];
    const pts = (simplifiedLine.getGeometry() as any).getPoints() as Coordinate[];
    expect(pts.length).toBeLessThan(15);
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([500, 500]);

    // With simplifyTolerancePx: 0, no points are removed
    plot.plotDraw.activate(PlotTypes.FREEHANDLINE, { simplifyTolerancePx: 0 });
    (plot.plotDraw as any).mapFirstClickHandler({ coordinate: [0, 0], originalEvent: {} });
    for (let i = 1; i <= 20; i += 1) {
      (plot.plotDraw as any).mapMouseMoveHandler({ coordinate: [i * 10, 0] });
    }
    expect(plot.plotDraw.finish()).toBe(true);
    const unsimplified = plot.store.getAll()[1];
    expect((unsimplified.getGeometry() as any).getPoints()).toHaveLength(21);

    // FreePolygon also simplifies cleanly while keeping positive area
    plot.plotDraw.activate(PlotTypes.FREE_POLYGON, { simplifyTolerancePx: 2 });
    (plot.plotDraw as any).mapFirstClickHandler({ coordinate: [0, 0], originalEvent: {} });
    for (let i = 1; i <= 30; i += 1) (plot.plotDraw as any).mapMouseMoveHandler({ coordinate: [i * 10, 0] });
    for (let i = 1; i <= 30; i += 1) (plot.plotDraw as any).mapMouseMoveHandler({ coordinate: [300, i * 10] });
    for (let i = 1; i <= 30; i += 1) (plot.plotDraw as any).mapMouseMoveHandler({ coordinate: [300 - i * 10, 300] });
    expect(plot.plotDraw.finish()).toBe(true);
    const freePoly = plot.store.getAll()[2];
    expect((freePoly.getGeometry() as any).getPoints().length).toBeLessThan(20);
    expect((freePoly.getGeometry() as Polygon).getArea()).toBeGreaterThan(0);
  });

  test('generalizes drawMethod: drag to any 2-point built-in, extension, or custom registered shape', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());
    registerDrawingShapes(plot.registry);
    plot.registry.register({
      type: 'CustomDragBox',
      geometry: 'Polygon',
      minPoints: 2,
      maxPoints: 2,
      generate: ([a, b]) => (b ? [a, [b[0], a[1]], b, [a[0], b[1]]] : []),
    });

    [PlotTypes.STRAIGHT_ARROW, PlotTypes.RECTFLAG, 'RegularPolygon', 'Star', 'CustomDragBox'].forEach((type) => {
      expect(() => plot.plotDraw.activate(type, { drawMethod: 'drag' })).not.toThrow();
      expect(plot.plotDraw.isDrawing()).toBe(true);
      plot.plotDraw.deactivate();
    });

    expect(() => plot.plotDraw.activate(PlotTypes.POLYGON, { drawMethod: 'drag' })).toThrow();
    expect(() => plot.plotDraw.activate(PlotTypes.ARC, { drawMethod: 'drag' })).toThrow();
    expect(() => plot.plotDraw.activate(PlotTypes.POINT, { drawMethod: 'drag' })).toThrow();
  });
});

describe('3. Compound custom-shape preservation, ring-boundary midpoints, and topology params', () => {
  test('preserves custom plotType, domain params, and managedStyle across drawHole/appendPart and serialization', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    plot.registry.register({
      type: 'CustomZone',
      geometry: 'Polygon',
      minPoints: 3,
      defaultParams: { zoneCode: 'Z1', severity: 2 },
      capabilities: { compound: true, editableVertices: true },
      style: () => (feature) => {
        const p = getPlotParams<{ zoneCode?: string }>(feature as Feature, { zoneCode: 'Z0' });
        return new Style({
          fill: new Fill({ color: p.zoneCode === 'Z2' ? 'rgba(255,0,0,0.3)' : 'rgba(0,0,255,0.3)' }),
          stroke: new Stroke({ color: '#111', width: 2 }),
        });
      },
      generate: (pts) => (pts.length >= 3 ? [pts] : []),
    });

    expect(
      plot.plotDraw.drawCoordinates(
        'CustomZone',
        [
          [0, 0],
          [100, 0],
          [100, 100],
          [0, 100],
        ],
        { params: { zoneCode: 'Z2' } },
      ),
    ).toBe(true);
    const feature = plot.store.getAll()[0];
    expect(feature.get('managedStyle')).toBe(true);

    // Draw a hole into the custom compound polygon
    expect(plot.plotDraw.drawHole(feature)).toBe(true);
    (plot.plotDraw as any).mapFirstClickHandler({ coordinate: [20, 20], originalEvent: {} });
    (plot.plotDraw as any).mapNextClickHandler({ coordinate: [50, 20], originalEvent: {} });
    (plot.plotDraw as any).mapNextClickHandler({ coordinate: [50, 50], originalEvent: {} });
    (plot.plotDraw as any).mapNextClickHandler({ coordinate: [20, 50], originalEvent: {} });
    expect(plot.plotDraw.finish()).toBe(true);

    expect(getPlotType(feature)).toBe('CustomZone');
    expect(feature.get('plotType')).toBe('CustomZone');
    expect(feature.get('managedStyle')).toBe(true);
    expect(getPlotParams(feature)).toEqual({ zoneCode: 'Z2', severity: 2, parts: [[4, 4]] });

    // Append a second polygon part -> MultiPolygon geometry while keeping CustomZone plotType
    expect(plot.plotDraw.appendPart(feature)).toBe(true);
    (plot.plotDraw as any).mapFirstClickHandler({ coordinate: [200, 0], originalEvent: {} });
    (plot.plotDraw as any).mapNextClickHandler({ coordinate: [260, 0], originalEvent: {} });
    (plot.plotDraw as any).mapNextClickHandler({ coordinate: [260, 60], originalEvent: {} });
    expect(plot.plotDraw.finish()).toBe(true);

    expect(getPlotType(feature)).toBe('CustomZone');
    expect(feature.getGeometry()?.getType()).toBe('MultiPolygon');
    expect(getPlotParams(feature)).toEqual({ zoneCode: 'Z2', severity: 2, parts: [[4, 4], [3]] });

    // Midpoints must NEVER bridge across separate rings!
    const geom = feature.getGeometry() as any;
    const pts = geom.getPoints() as Coordinate[];
    const mids = getControlPointMidpoints(pts, geom);
    // Ring 0 has 4 edges, hole has 4 edges, part 2 has 3 edges => 11 midpoints total
    expect(mids).toHaveLength(11);
    // Edge 3 closes ring 0: midpoint between pts[3]=(0,100) and pts[0]=(0,0) -> (0,50), NOT bridging to pts[4]=(20,20)!
    expect(mids[3].coordinate).toEqual([0, 50]);
    expect(mids[3].insertIndex).toBe(4);
    // Edge 7 closes hole: midpoint between pts[7]=(20,50) and pts[4]=(20,20) -> (20,35)
    expect(mids[7].coordinate).toEqual([20, 35]);
    expect(mids[7].insertIndex).toBe(8);

    // Inserting a vertex on the custom compound shape updates parts cleanly
    plot.plotEdit.activate(feature);
    expect(plot.plotEdit.insertVertex(4, [0, 50])).toBe(true);
    expect(getPlotParams(feature).parts).toEqual([[5, 4], [3]]);
    expect(plot.history.undo()).toBe(true);
    expect(getPlotParams(feature).parts).toEqual([[4, 4], [3]]);

    // Round-trip through getFeatures -> addFeatures preserves custom plotType, parts, domain params & managedStyle
    const dumped = plot.plotUtils.getFeatures();
    plot.plotUtils.removeAllFeatures();
    plot.plotUtils.addFeatures(dumped);
    const restored = plot.store.getAll()[0];
    expect(getPlotType(restored)).toBe('CustomZone');
    expect(restored.getGeometry()?.getType()).toBe('MultiPolygon');
    expect(getPlotParams(restored)).toEqual({ zoneCode: 'Z2', severity: 2, parts: [[4, 4], [3]] });
    expect(restored.get('managedStyle')).toBe(true);
  });

  test('topology.ts addVectorShape preserves template params and uses managedStyle instead of markerManagedStyle', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
      [0, 0],
      [100, 1],
      [200, 0],
    ]);
    const line = plot.store.getAll()[0];
    plot.store.update(line.getId()!, { params: { domainTag: 'corridor-1', level: 3 } });

    const [simplified] = simplifyLine(plot, line, 10, { replace: false });
    expect(getPlotParams(simplified)).toEqual({ domainTag: 'corridor-1', level: 3 });
    expect(simplified.get('markerManagedStyle')).toBeUndefined();
  });
});

describe('4. Serialization, PlotStore, PlotEdit, PlotDraw & wrapX fixes', () => {
  test('PlotUtils.getFeatures serializes custom top-level attributes and guards non-string fill colors', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POLYGON, [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    const feature = plot.store.getAll()[0];
    feature.set('name', 'Sector Alpha');
    feature.set('group', 'ops');
    feature.set('lockedVertices', [0, 2]);
    feature.set('meta', { priority: 1 });

    // Non-string/non-array CanvasPattern-like fill color must not throw or warn
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fakePattern = { setTransform: () => undefined } as unknown as CanvasPattern;
    feature.setStyle(
      new Style({ fill: new Fill({ color: fakePattern }), stroke: new Stroke({ color: '#222', width: 2 }) }),
    );
    expect(plot.plotUtils.getFill_(feature.getStyle())).toBeUndefined();

    const dumped = plot.plotUtils.getFeatures();
    expect(warn).not.toHaveBeenCalled();
    expect(dumped[0].properties.attributes).toEqual({
      name: 'Sector Alpha',
      group: 'ops',
      lockedVertices: [0, 2],
      meta: { priority: 1 },
    });

    plot.plotUtils.removeAllFeatures();
    plot.plotUtils.addFeatures(dumped);
    const restored = plot.store.getAll()[0];
    expect(restored.get('name')).toBe('Sector Alpha');
    expect(restored.get('group')).toBe('ops');
    expect(restored.get('lockedVertices')).toEqual([0, 2]);
    expect(restored.get('meta')).toEqual({ priority: 1 });
  });

  test('PlotStore deep-clones JSON arrays, coalesces update(mergeMs), supports changeType, and fixes annotations', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    const changeActions: string[] = [];
    const selectionCounts: number[] = [];
    plot.store.on('change', (ev) => changeActions.push(ev.action));
    plot.store.on('selectionChange', (ev) => selectionCounts.push(ev.features.length));

    plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
      [0, 0],
      [20, 30],
      [40, 0],
    ]);
    const line = plot.store.getAll()[0];
    const id = line.getId()!;
    plot.store.select([line]);
    expect(selectionCounts).toEqual([1]);

    // Deep clone lockedVertices in snapshot/commit
    const locked = [0];
    plot.store.update(id, { lockedVertices: locked });
    locked.push(99);
    expect(line.get('lockedVertices')).toEqual([0]);

    // mergeMs history coalescing on rapid updates
    plot.store.update(id, { opacity: 0.2 }, 500);
    plot.store.update(id, { opacity: 0.5 }, 500);
    plot.store.update(id, { opacity: 0.9 }, 500);
    expect(line.get('opacity')).toBe(0.9);
    expect(plot.history.undo()).toBe(true);
    expect(line.get('opacity')).toBeUndefined();
    expect(plot.history.redo()).toBe(true);
    expect(line.get('opacity')).toBe(0.9);

    // Atomic undoable changeType between compatible line types
    expect(plot.store.changeType(id, PlotTypes.CURVE)).toBe(true);
    expect(getPlotType(line)).toBe(PlotTypes.CURVE);
    expect((line.getGeometry() as LineString).getCoordinates().length).toBeGreaterThan(3);

    // Incompatible geometry family rejected
    expect(plot.store.changeType(id, PlotTypes.POLYGON)).toBe(false);
    expect(getPlotType(line)).toBe(PlotTypes.CURVE);

    // Undo reverts type back to Polyline
    expect(plot.history.undo()).toBe(true);
    expect(getPlotType(line)).toBe(PlotTypes.POLYLINE);
    expect(plot.history.redo()).toBe(true);
    expect(getPlotType(line)).toBe(PlotTypes.CURVE);

    // Annotation update re-applies annotationStyle & copy isolates 'dimension' Text style
    plot.plotDraw.drawCoordinates(
      PlotTypes.POLYLINE,
      [
        [0, 0],
        [100, 0],
      ],
      { annotation: { kind: 'dimension', text: 'm', color: '#111' } },
    );
    const dim = plot.store.getAll()[1];
    const dimId = dim.getId()!;
    plot.store.update(dimId, { annotation: { kind: 'dimension', text: 'km', color: '#e11d48' } });
    const styleFnOrig = dim.getStyle() as (f: Feature) => Style;
    expect(typeof styleFnOrig).toBe('function');
    const copy = plot.store.copy(dimId, [0, 50])!;
    // Shorten the copy geometry so its length differs from original
    (copy.getGeometry() as any).setPoints([
      [0, 50],
      [25, 50],
    ]);
    const origRendered = styleFnOrig(dim);
    const copyStyleFn = copy.getStyle() as (f: Feature) => Style;
    const copyRendered = copyStyleFn(copy);
    expect(origRendered).not.toBe(copyRendered);
    expect(origRendered.getText()?.getText()).toBe('100.00 km');
    expect(copyRendered.getText()?.getText()).toBe('25.00 km');
    expect(changeActions.length).toBeGreaterThan(0);
  });

  test('PlotEdit hoists map.render() out of initControlPoints loop and syncs DOM mode on propertychange', () => {
    const { plot, render } = createHarness({ editRenderer: 'dom' });
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POLYGON, [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]);
    const poly = plot.store.getAll()[0];
    render.mockClear();

    plot.plotEdit.activate(poly);
    // 4 vertices -> map.render() should be called once, not 4 times
    expect(render).toHaveBeenCalledTimes(1);

    // Updating lockedVertices triggers DOM sync via feature propertychange
    render.mockClear();
    poly.set('lockedVertices', [1]);
    expect(render).toHaveBeenCalledTimes(1);
    const cpElements = (plot.plotEdit as any).controlPoints.map((ov: any) => ov.getElement());
    expect(cpElements[1].dataset.locked).toBe('true');
  });

  test('PlotDraw exposes canFinish/canUndo/canRedo and PlotOptions.wrapX wires into drawLayer & sketch', () => {
    const { plot: defaultPlot } = createHarness();
    cleanups.push(() => defaultPlot.destroy());
    expect((defaultPlot.plotDraw.drawLayer.getSource() as any).getWrapX()).toBe(false);
    expect(((defaultPlot.plotDraw as any).sketch.getSource() as any).getWrapX()).toBe(false);

    const { plot: wrappedPlot } = createHarness({ wrapX: true });
    cleanups.push(() => wrappedPlot.destroy());
    expect((wrappedPlot.plotDraw.drawLayer.getSource() as any).getWrapX()).toBe(true);
    expect(((wrappedPlot.plotDraw as any).sketch.getSource() as any).getWrapX()).toBe(true);

    expect(wrappedPlot.plotDraw.canFinish()).toBe(false);
    expect(wrappedPlot.plotDraw.canUndo()).toBe(false);
    expect(wrappedPlot.plotDraw.canRedo()).toBe(false);

    wrappedPlot.plotDraw.activate(PlotTypes.POLYGON);
    (wrappedPlot.plotDraw as any).mapFirstClickHandler({ coordinate: [0, 0], originalEvent: {} });
    expect(wrappedPlot.plotDraw.canUndo()).toBe(true);
    expect(wrappedPlot.plotDraw.canFinish()).toBe(false);

    (wrappedPlot.plotDraw as any).mapNextClickHandler({ coordinate: [10, 0], originalEvent: {} });
    expect(wrappedPlot.plotDraw.canFinish()).toBe(false);

    (wrappedPlot.plotDraw as any).mapNextClickHandler({ coordinate: [10, 10], originalEvent: {} });
    expect(wrappedPlot.plotDraw.canFinish()).toBe(true);

    expect(wrappedPlot.plotDraw.undo()).toBe(true);
    expect(wrappedPlot.plotDraw.canFinish()).toBe(false);
    expect(wrappedPlot.plotDraw.canRedo()).toBe(true);

    expect(wrappedPlot.plotDraw.redo()).toBe(true);
    expect(wrappedPlot.plotDraw.canFinish()).toBe(true);
    expect(wrappedPlot.plotDraw.canRedo()).toBe(false);

    expect(wrappedPlot.plotDraw.finish()).toBe(true);
    expect(wrappedPlot.plotDraw.canFinish()).toBe(false);
    expect(wrappedPlot.plotDraw.canUndo()).toBe(false);
  });
});

describe('5. CSS packaging & Touch/A11y controls', () => {
  test('PlotTextBox renders focusable <button type="button"> close and resize controls with keyboard support', () => {
    const { plot, map } = createHarness();
    cleanups.push(() => plot.destroy());

    const box = new PlotTextBox({ id: 'tb-1', position: [10, 20], width: 120, height: 60, value: 'Note' }, plot);
    map.addOverlay(box);

    const root = (box as any).element;
    const closeBtn = root.querySelectorAll('.ol-plot-text-editor-close')[0];
    const resizeBtn = root.querySelectorAll('.ol-plot-text-editor-resize')[0];

    expect(closeBtn.tagName).toBe('BUTTON');
    expect(closeBtn.type).toBe('button');
    expect(closeBtn.getAttribute('aria-label')).toBeTruthy();

    expect(resizeBtn.tagName).toBe('BUTTON');
    expect(resizeBtn.type).toBe('button');
    expect(resizeBtn.getAttribute('aria-label')).toBeTruthy();

    // Keyboard arrow resize works
    resizeBtn.dispatch('keydown', { key: 'ArrowRight' });
    const textarea = box.getTextAreaFromContent_() as any;
    expect(textarea.style.width).toBe('130px');

    // Close button click disposes & removes overlay
    closeBtn.dispatch('click');
    expect(map.getOverlays().getArray()).not.toContain(box);
  });

  test('CanvasControlPointRenderer uses >= 22px coarse hit radius and base.less owns coarse pointer rules', () => {
    const { plot } = createHarness({ editRenderer: 'canvas' });
    cleanups.push(() => plot.destroy());
    plot.plotEdit.vertexTools = true;

    plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
      [0, 0],
      [100, 0],
    ]);
    const line = plot.store.getAll()[0];
    plot.plotEdit.activate(line);

    const renderer = (plot.plotEdit as any).canvasRenderer;
    // 20px away from vertex (0,0) -> hits on touch (radius >= 22), misses on mouse (radius 9)
    expect(renderer.hitTest([20, 0], 'touch')).toMatchObject({ kind: 'vertex', index: 0 });
    expect(renderer.hitTest([20, 0], 'mouse')).toBeNull();
    // 20px away from midpoint (50,0) -> hits on touch (radius >= 22), misses on mouse (radius 11)
    expect(renderer.hitTest([50, 20], 'touch')).toMatchObject({ kind: 'midpoint', index: 0 });
    expect(renderer.hitTest([50, 20], 'mouse')).toBeNull();

    // CSS packaging verification
    const baseLess = fs.readFileSync(path.resolve(__dirname, '../less/base.less'), 'utf8');
    const editLess = fs.readFileSync(path.resolve(__dirname, '../less/edit-control.less'), 'utf8');
    expect(baseLess).toMatch(/@media\s*\(pointer:\s*coarse\)/);
    expect(baseLess).toMatch(/\.plot-helper-control-point-div::after/);
    expect(baseLess).toMatch(/\.ol-plot-midpoint[\s\S]*?width:\s*44px/);
    expect(editLess).not.toMatch(/\.plot-helper-control-point-div::after/);
  });
});

describe('6. Core extensibility exports, version/migrate, onVertexSplice, and preservePlotMeta GeoJSON', () => {
  test('exports ShapeRegistry, getPlotType, getPlotParams, patchPlotParams across index/base/core and exposes plot.registry', () => {
    expect(ShapeRegistry).toBe(BaseShapeRegistry);
    expect(ShapeRegistry).toBe(CoreShapeRegistry);
    expect(getPlotType).toBe(BasePlot ? baseGetPlotType : getPlotType);
    expect(getPlotType).toBe(coreGetPlotType);
    expect(getPlotParams).toBe(baseGetPlotParams);
    expect(getPlotParams).toBe(coreGetPlotParams);
    expect(patchPlotParams).toBe(basePatchPlotParams);
    expect(patchPlotParams).toBe(corePatchPlotParams);
    expect(CorePlot).toBe(BasePlot);

    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());
    expect(plot.registry).toBe(plot.plotDraw.registry);

    // StyleFunction reading live params via getPlotParams + incremental patchPlotParams
    plot.registry.register({
      type: 'CorridorLine',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { widthPx: 4, color: '#2563eb' },
      style: () => (feature) => {
        const p = getPlotParams<{ widthPx: number; color: string }>(feature as Feature, {
          widthPx: 4,
          color: '#2563eb',
        });
        return new Style({ stroke: new Stroke({ color: p.color, width: p.widthPx }) });
      },
      generate: (pts) => pts,
    });

    plot.plotDraw.drawCoordinates('CorridorLine', [
      [0, 0],
      [50, 0],
    ]);
    const feature = plot.store.getAll()[0];
    expect(getPlotType(feature)).toBe('CorridorLine');
    expect(patchPlotParams(plot, feature, { widthPx: 10 }, { mergeMs: 300 })).toBe(true);
    expect(patchPlotParams(plot, String(feature.getId()), { color: '#dc2626' }, { mergeMs: 300 })).toBe(true);

    const styleFn = feature.getStyle() as (f: Feature) => Style;
    const rendered = styleFn(feature);
    expect(rendered.getStroke()?.getWidth()).toBe(10);
    expect(rendered.getStroke()?.getColor()).toBe('#dc2626');

    // Coalesced undo reverts both patches at once
    expect(plot.history.undo()).toBe(true);
    expect(getPlotParams(feature)).toEqual({ widthPx: 4, color: '#2563eb' });
  });

  test('supports PlotShapeDefinition version/migrate and onVertexSplice hooks', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    const migrateSpy = vi.fn((params: Record<string, unknown>, fromVersion: number) => ({
      ...params,
      migratedFrom: fromVersion,
      weights: Array.isArray(params.oldWeights) ? params.oldWeights : [1, 1],
    }));

    plot.registry.register({
      type: 'WeightedLine',
      geometry: 'LineString',
      minPoints: 2,
      version: 2,
      migrate: migrateSpy,
      capabilities: { editableVertices: true },
      onVertexSplice: (op, index, _point, params) => {
        const weights = Array.isArray(params.weights) ? [...(params.weights as number[])] : [];
        if (op === 'insert') weights.splice(index, 0, 5);
        else weights.splice(index, 1);
        return { ...params, weights };
      },
      generate: (pts) => pts,
    });

    // Restore legacy v1 data (no version field) -> runs migrate(params, 1)
    plot.plotUtils.addFeatures([
      {
        id: 'w-1',
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [10, 0],
            [20, 0],
          ],
        },
        properties: {
          type: 'WeightedLine',
          points: [
            [0, 0],
            [10, 0],
            [20, 0],
          ],
          params: { oldWeights: [1, 2, 3] },
        },
      },
    ]);

    expect(migrateSpy).toHaveBeenCalledTimes(1);
    expect(migrateSpy).toHaveBeenCalledWith({ oldWeights: [1, 2, 3] }, 1);
    const feat = plot.store.get('w-1')!;
    expect(getPlotParams(feat).weights).toEqual([1, 2, 3]);
    expect(getPlotParams(feat).migratedFrom).toBe(1);

    // Serialized feature carries version: 2, so second restore does NOT re-run migrate
    const dumped = plot.plotUtils.getFeatures();
    expect(dumped[0].properties.version).toBe(2);
    plot.plotUtils.removeAllFeatures();
    plot.plotUtils.addFeatures(dumped);
    expect(migrateSpy).toHaveBeenCalledTimes(1);

    // onVertexSplice updates weights on insert/remove and supports atomic undo
    const restored = plot.store.get('w-1')!;
    plot.plotEdit.activate(restored);
    expect(plot.plotEdit.insertVertex(1, [5, 5])).toBe(true);
    expect(getPlotParams(restored).weights).toEqual([1, 5, 2, 3]);
    expect(plot.plotEdit.removeVertex(2)).toBe(true);
    expect(getPlotParams(restored).weights).toEqual([1, 5, 3]);
    expect(plot.history.undo()).toBe(true);
    expect(getPlotParams(restored).weights).toEqual([1, 5, 2, 3]);
  });

  test('exportGeoJSON / importGeoJSON round-trips custom shapes when preservePlotMeta: true', () => {
    const { plot } = createHarness();
    cleanups.push(() => plot.destroy());

    plot.registry.register({
      type: 'BeaconArc',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { radiusKm: 12 },
      generate: (pts) => pts,
    });

    plot.plotDraw.drawCoordinates(
      'BeaconArc',
      [
        [100000, 100000],
        [200000, 200000],
      ],
      { params: { radiusKm: 25, label: 'B1' } },
    );
    const feat = plot.store.getAll()[0];
    feat.set('name', 'North Beacon');
    feat.set('sector', 'A');

    // Default exportGeoJSON omits _olPlot metadata
    const plainFc = plot.exportGeoJSON();
    expect((plainFc.features[0].properties as any)._olPlot).toBeUndefined();

    // preservePlotMeta: true preserves plotType, points, params, and custom attributes
    const metaFc = plot.exportGeoJSON({ preservePlotMeta: true });
    expect((metaFc.features[0].properties as any)._olPlot.plotType).toBe('BeaconArc');
    expect((metaFc.features[0].properties as any).name).toBe('North Beacon');

    plot.plotUtils.removeAllFeatures();
    plot.importGeoJSON(metaFc, { preservePlotMeta: true });

    const restored = plot.store.getAll()[0];
    expect(getPlotType(restored)).toBe('BeaconArc');
    expect(getPlotParams(restored)).toEqual({ radiusKm: 25, label: 'B1' });
    expect(restored.get('name')).toBe('North Beacon');
    expect(restored.get('sector')).toBe('A');
    expect(restored.get('_olPlot')).toBeUndefined();
    const pts = (restored.getGeometry() as any).getPoints() as Coordinate[];
    expect(pts[0][0]).toBeCloseTo(100000, 2);
    expect(pts[1][1]).toBeCloseTo(200000, 2);
  });
});
