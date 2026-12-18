import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import Map from 'ol/Map';
import View from 'ol/View';
import type LineString from 'ol/geom/LineString';
import type Point from 'ol/geom/Point';
import Plot from '../base';
import {
  bufferGeometry,
  combine,
  computeSpatialMetrics,
  createBoundingBox,
  createCentroidPoint,
  explodePolygonParts,
  explodeToPoints,
  interpolatePoints,
  mergeLines,
  mergePointsToCentroid,
  mergePointsToLine,
  mergePointsToPolygon,
  polygonToLine,
  simplifyLine,
  splitLineAtRatio,
  splitLineByLine,
  splitLineToSegments,
  splitPolygonByLine,
} from '../../modules/topology';
import { PlotTypes } from '../utils/PlotTypes';

vi.mock('../utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

function createPlot() {
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('document', {
    getElementById: () => null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const layers = new Collection<any>();
  const map = Object.assign(Object.create(Map.prototype), {
    addInteraction: () => undefined,
    addLayer: (l: any) => layers.push(l),
    getInteractions: () => new Collection(),
    getLayers: () => layers,
    getOverlays: () => new Collection(),
    getOverlayById: () => null,
    getView: () => new View({ projection: 'EPSG:3857', center: [11585000, 3579000], zoom: 11 }),
    getPixelFromCoordinate: (p: number[]) => p,
    getViewport: () => ({}) as HTMLElement,
    on: () => undefined,
    un: () => undefined,
    removeInteraction: () => undefined,
    removeLayer: (l: any) => layers.remove(l),
  }) as Map;
  return new Plot(map, { historyLimit: 20 });
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
});

describe('topology split, merge, buffer and spatial metrics', () => {
  test('point split/merge/interpolation operations support undo/redo', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POINT, [[11580000, 3575000]]);
    plot.plotDraw.drawCoordinates(PlotTypes.POINT, [[11584000, 3575000]]);
    plot.plotDraw.drawCoordinates(PlotTypes.POINT, [[11582000, 3579000]]);
    const pts = plot.store.getAll();

    const inter = interpolatePoints(plot, [pts[0], pts[1]], 4, { replace: false });
    expect(inter).toHaveLength(3);
    expect(plot.store.getAll()).toHaveLength(6);
    expect(plot.history.undo()).toBe(true);
    expect(plot.store.getAll()).toHaveLength(3);

    const centroid = mergePointsToCentroid(plot, pts, { replace: false });
    expect(centroid).toHaveLength(1);
    expect((centroid[0].getGeometry() as Point).getCoordinates()[0]).toBeCloseTo(11582000, 3);

    const line = mergePointsToLine(plot, pts, { replace: false });
    expect(line[0].getGeometry()!.getType()).toBe('LineString');

    const poly = mergePointsToPolygon(plot, pts, { replace: false });
    expect(poly[0].getGeometry()!.getType()).toBe('Polygon');

    const exploded = explodeToPoints(plot, [poly[0]], { replace: false });
    expect(exploded).toHaveLength(3);
  });

  test('line split, ratio split, segment break, merge and simplify', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
      [11580000, 3575000],
      [11585000, 3575000],
      [11590000, 3575000],
    ]);
    const line = plot.store.getAll()[0];

    // Ratio split (non-destructive)
    const ratioParts = splitLineAtRatio(plot, line, 0.5, { replace: false });
    expect(ratioParts).toHaveLength(2);

    // Line-by-line split (replace)
    const splitParts = splitLineByLine(
      plot,
      line,
      [
        [11582500, 3573000],
        [11582500, 3577000],
      ],
      { replace: true },
    );
    expect(splitParts).toHaveLength(2);
    expect(plot.history.undo()).toBe(true);
    expect(plot.store.get(line.getId()!)).toBeDefined();

    // Break into segments then connect back
    const segs = splitLineToSegments(plot, line, { replace: true });
    expect(segs).toHaveLength(2);
    const merged = mergeLines(plot, segs, 'connect', { replace: true });
    expect(merged).toHaveLength(1);
    expect((merged[0].getGeometry() as LineString).getCoordinates()).toHaveLength(3);

    const multi = mergeLines(plot, ratioParts, 'multi', { replace: false });
    expect(multi[0].getGeometry()!.getType()).toBe('MultiLineString');

    // Simplify
    plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
      [11580000, 3580000],
      [11581000, 3580005],
      [11582000, 3580000],
    ]);
    const noisy = plot.store.getAll().at(-1)!;
    const simp = simplifyLine(plot, noisy, 100, { replace: true });
    expect((simp[0].getGeometry() as LineString).getCoordinates()).toHaveLength(2);
  });

  test('polygon split by line on EPSG:3857 coordinates, explode, polygonToLine and combine', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POLYGON, [
      [11580000, 3575000],
      [11590000, 3575000],
      [11590000, 3585000],
      [11580000, 3585000],
    ]);
    const poly = plot.store.getAll()[0];

    expect(() =>
      splitPolygonByLine(plot, poly, [
        [11585000, 3580000],
        [11586000, 3580000],
      ]),
    ).toThrow();

    const pieces = splitPolygonByLine(
      plot,
      poly,
      [
        [11585000, 3574000],
        [11585000, 3586000],
      ],
      { replace: true },
    );
    expect(pieces).toHaveLength(2);
    expect(plot.store.getAll()).toHaveLength(2);

    const lines = polygonToLine(plot, [pieces[0]], { replace: false });
    expect(lines[0].getGeometry()!.getType()).toBe('LineString');

    // Combine with replace: true and undo
    const count = combine(plot, pieces, 'union', { replace: true });
    expect(count).toBe(1);
    expect(plot.store.getAll().filter((f) => f.getGeometry()!.getType().includes('Polygon'))).toHaveLength(1);
    expect(plot.history.undo()).toBe(true);

    // Explode MultiPolygon / PolygonWithHoles
    const withHole = plot.store.getAll().find((f) => f.getGeometry()!.getType() === 'Polygon')!;
    const [hx0, hy0, hx1, hy1] = withHole.getGeometry()!.getExtent();
    const hcx = (hx0 + hx1) / 2;
    const hcy = (hy0 + hy1) / 2;
    plot.plotDraw.drawHole(withHole);
    (plot.plotDraw as any).mapFirstClickHandler({
      type: 'click',
      coordinate: [hcx - 500, hcy - 500],
      originalEvent: {},
    });
    (plot.plotDraw as any).mapNextClickHandler({
      type: 'click',
      coordinate: [hcx + 500, hcy - 500],
      originalEvent: {},
    });
    (plot.plotDraw as any).mapNextClickHandler({
      type: 'click',
      coordinate: [hcx + 500, hcy + 500],
      originalEvent: {},
    });
    expect(plot.plotDraw.finish()).toBe(true);
    const exploded = explodePolygonParts(plot, withHole, { replace: true });
    expect(exploded).toHaveLength(2);
  });

  test('bufferGeometry, bbox, centroid and computeSpatialMetrics', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    plot.plotDraw.drawCoordinates(PlotTypes.POINT, [[11585000, 3579000]]);
    plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
      [11580000, 3579000],
      [11590000, 3579000],
    ]);
    plot.plotDraw.drawCoordinates(PlotTypes.POLYGON, [
      [11582000, 3576000],
      [11588000, 3576000],
      [11588000, 3582000],
      [11582000, 3582000],
    ]);
    const [pt, line, poly] = plot.store.getAll();

    const ptBuf = bufferGeometry(plot, [pt], 500, { replace: false });
    expect(ptBuf[0].getGeometry()!.getType()).toBe('Polygon');

    const lineBuf = bufferGeometry(plot, [line], 300, { replace: false });
    expect(lineBuf[0].getGeometry()!.getType()).toBe('Polygon');

    const polyShrink = bufferGeometry(plot, [poly], -200, { replace: false });
    expect(polyShrink[0].getGeometry()!.getType()).toBe('Polygon');

    const bbox = createBoundingBox(plot, [line, poly], { replace: false });
    expect(bbox[0].getGeometry()!.getType()).toBe('Polygon');

    const centroidPt = createCentroidPoint(plot, [poly]);
    expect(centroidPt[0].getGeometry()!.getType()).toBe('Point');

    const polyReport = computeSpatialMetrics(plot, [poly]);
    expect(polyReport.kind).toBe('polygon');
    expect(polyReport.totalAreaKm2).toBeGreaterThan(20);
    expect(polyReport.perimeterKm).toBeGreaterThan(15);

    const mixedReport = computeSpatialMetrics(plot, [pt, poly]);
    expect(mixedReport.kind).toBe('mixed');
    expect(mixedReport.pointInsidePolygon).toBe(true);
    expect(mixedReport.nearestDistanceM).toBeGreaterThan(0);

    const crossReport = computeSpatialMetrics(plot, [line, poly]);
    expect(crossReport.intersectionPoints.length).toBeGreaterThanOrEqual(2);
  });
});
