import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import Map from 'ol/Map';
import View from 'ol/View';
import type { Icon } from 'ol/style';
import { RegularShape, Style, Fill, Stroke } from 'ol/style';
import Plot from '../base';
import PlotDraw from '../core/PlotDraw';
import { registerDrawingShapes } from '../core/extensions';
import { mountEditControl } from '../core/editControl';
import { registerMarkerShapes } from '../../modules/markers';
import * as Geometry from '../geometry';
import { PlotTypes } from '../utils/PlotTypes';
import type { Coordinate } from '../types';

vi.mock('../utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

interface MockElement {
  tagName: string;
  type: string;
  className: string;
  textContent: string;
  title: string;
  hidden: boolean;
  disabled: boolean;
  offsetLeft: number;
  offsetTop: number;
  offsetWidth: number;
  offsetHeight: number;
  width: number;
  height: number;
  style: Record<string, string>;
  children: MockElement[];
  listeners: Record<string, Array<(e: any) => void>>;
  append: (...els: MockElement[]) => void;
  remove: () => void;
  setAttribute: (k: string, v: string) => void;
  addEventListener: (type: string, fn: (e: any) => void) => void;
  removeEventListener: (type: string, fn: (e: any) => void) => void;
  setPointerCapture: ReturnType<typeof vi.fn>;
  getContext: () => Record<string, any>;
  onpointerdown?: (e: any) => void;
  onpointermove?: (e: any) => void;
  onpointerup?: (e: any) => void;
  onpointercancel?: (e: any) => void;
  onlostpointercapture?: (e: any) => void;
  onclick?: (e: any) => void;
  onkeydown?: (e: any) => void;
}

function createMockElement(tagName: string): MockElement {
  const el: MockElement = {
    tagName: tagName.toUpperCase(),
    type: '',
    className: '',
    textContent: '',
    title: '',
    hidden: false,
    disabled: false,
    offsetLeft: 0,
    offsetTop: 0,
    offsetWidth: 0,
    offsetHeight: 0,
    width: 0,
    height: 0,
    style: new Proxy<Record<string, string>>(
      {},
      {
        set(target, prop: string, value: string) {
          target[prop] = value;
          if (prop === 'left') el.offsetLeft = parseFloat(value) || 0;
          if (prop === 'top') el.offsetTop = parseFloat(value) || 0;
          if (prop === 'width') el.offsetWidth = parseFloat(value) || 0;
          if (prop === 'height') el.offsetHeight = parseFloat(value) || 0;
          return true;
        },
      },
    ),
    children: [],
    listeners: {},
    append(...els: MockElement[]) {
      this.children.push(...els);
    },
    remove: vi.fn(),
    setAttribute: vi.fn(),
    addEventListener(type: string, fn: (e: any) => void) {
      if (!this.listeners[type]) this.listeners[type] = [];
      this.listeners[type].push(fn);
    },
    removeEventListener(type: string, fn: (e: any) => void) {
      if (!this.listeners[type]) return;
      this.listeners[type] = this.listeners[type].filter((item) => item !== fn);
    },
    setPointerCapture: vi.fn(),
    getContext: () => ({
      strokeStyle: '',
      lineWidth: 1,
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      arc: vi.fn(),
      stroke: vi.fn(),
    }),
  };
  return el;
}

function createTestPlot() {
  const viewport = createMockElement('div');
  const mapListeners = new globalThis.Map<string, Set<(e: any) => void>>();
  vi.stubGlobal('HTMLButtonElement', {
    [Symbol.hasInstance]: (el: any) => el?.tagName === 'BUTTON',
  });
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('document', {
    createElement: (tag: string) => createMockElement(tag),
    getElementById: () => null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal(
    'Image',
    class MockImage {
      crossOrigin: string | null = null;

      src = '';

      addEventListener = vi.fn();

      removeEventListener = vi.fn();
    },
  );

  // World-to-screen mapping matching OpenLayers Y-up -> screen Y-down centered at (200, 200)
  const originX = 200;
  const originY = 200;
  const layers = new Collection<any>();
  const overlays = new Collection<any>();
  const map = Object.assign(Object.create(Map.prototype), {
    addInteraction: () => undefined,
    addLayer: (l: any) => layers.push(l),
    addOverlay: (o: any) => overlays.push(o),
    getInteractions: () => new Collection(),
    getLayers: () => layers,
    getOverlays: () => overlays,
    getOverlayById: () => null,
    getTargetElement: () => null,
    getView: () => new View({ center: [0, 0], zoom: 4, rotation: 0 }),
    getSize: () => [400, 400],
    isRendered: () => true,
    render: () => {
      mapListeners.get('postrender')?.forEach((fn) => fn({}));
    },
    getPixelFromCoordinate: ([x, y]: number[]) => [originX + x, originY - y],
    getCoordinateFromPixel: ([px, py]: number[]) => [px - originX, originY - py],
    getEventPixel: (e: { clientX: number; clientY: number }) => [e.clientX, e.clientY],
    getViewport: () => viewport as unknown as HTMLElement,
    on: (type: string, fn: (e: any) => void) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    },
    un: (type: string, fn: (e: any) => void) => {
      mapListeners.get(type)?.delete(fn);
    },
    removeInteraction: () => undefined,
    removeLayer: (l: any) => layers.remove(l),
    removeOverlay: (o: any) => overlays.remove(o),
  }) as Map;

  const plot = new Plot(map, { historyLimit: 50 });
  return { plot, map, viewport };
}

function rotateCoord([x, y]: Coordinate, degrees: number, [cx, cy]: Coordinate): Coordinate {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
}

function ringOf(geom: any): Coordinate[] {
  return geom.getCoordinates()[0] as Coordinate[];
}

function dist(a: Coordinate, b: Coordinate): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
});

describe('dual-OL diagnostic error message', () => {
  test('throws descriptive diagnostic error when passed a non-Map instance', () => {
    expect(() => new PlotDraw({} as any, {}, {} as any)).toThrow(/传入的不是地图对象！.*ol/);
  });
});

describe('oriented 2-point shapes rotation, resize, translation, and round-trip', () => {
  const orientedCases: Array<{
    name: string;
    type: string;
    points: Coordinate[];
    extraParams?: Record<string, unknown>;
    needsDrawingExtensions?: boolean;
  }> = [
    {
      name: 'RectFlag',
      type: PlotTypes.RECTFLAG,
      points: [
        [0, 10],
        [6, 0],
      ],
    },
    {
      name: 'RectFlag (45deg square diagonal)',
      type: PlotTypes.RECTFLAG,
      points: [
        [0, 10],
        [10, 0],
      ],
    },
    {
      name: 'TriangleFlag',
      type: PlotTypes.TRIANGLEFLAG,
      points: [
        [0, 10],
        [8, 0],
      ],
    },
    {
      name: 'CurveFlag',
      type: PlotTypes.CURVEFLAG,
      points: [
        [0, 10],
        [8, 0],
      ],
    },
    {
      name: 'RectAngle (fill)',
      type: PlotTypes.RECTANGLE,
      points: [
        [0, 0],
        [12, 6],
      ],
    },
    {
      name: 'RectAngle (outline)',
      type: PlotTypes.RECTANGLE,
      points: [
        [0, 0],
        [12, 6],
      ],
      extraParams: { isFill: false },
    },
    {
      name: 'Ellipse',
      type: PlotTypes.ELLIPSE,
      points: [
        [0, 0],
        [12, 6],
      ],
    },
    {
      name: 'RoundedRectangle',
      type: 'RoundedRectangle',
      points: [
        [0, 0],
        [12, 6],
      ],
      extraParams: { cornerRatio: 0.2 },
      needsDrawingExtensions: true,
    },
  ];

  const angles = [30, 45, 90, 180, 270];

  test.each(orientedCases)(
    '$name preserves exact rigid geometry across 30/45/90/180/270 deg (centered and off-center)',
    (c) => {
      const { plot } = createTestPlot();
      cleanups.push(() => plot.destroy());
      if (c.needsDrawingExtensions) {
        cleanups.push(registerDrawingShapes(plot.plotDraw.registry));
      }

      (['centered', 'off-center'] as const).forEach((pivotMode) => {
        angles.forEach((deg) => {
          plot.plotUtils.removeAllFeatures();
          expect(
            plot.plotDraw.drawCoordinates(
              c.type,
              c.points.map(([x, y]) => [x, y]),
              c.extraParams ? { params: c.extraParams } : {},
            ),
          ).toBe(true);
          const feature = plot.store.getAll()[0];
          const geom = feature.getGeometry() as any;
          const baseArea = geom.getArea();
          const baseRing = ringOf(geom).map(([x, y]) => [x, y] as Coordinate);
          const bounds = geom.getExtent();
          const pivot: Coordinate =
            pivotMode === 'centered' ? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] : [40, -25];

          expect(baseArea).toBeGreaterThan(0);

          plot.plotEdit.activate(feature);
          expect(plot.plotEdit.rotate(deg, pivotMode === 'centered' ? undefined : pivot)).toBe(true);

          const rotatedArea = geom.getArea();
          const rotatedRing = ringOf(geom);
          expect(rotatedArea).toBeGreaterThan(0);
          expect(rotatedArea).toBeCloseTo(baseArea, 6);
          expect(rotatedRing).toHaveLength(baseRing.length);

          // Every vertex must match exact rigid CCW rotation around pivot
          rotatedRing.forEach((pt, idx) => {
            const expected = rotateCoord(baseRing[idx], deg, pivot);
            expect(pt[0]).toBeCloseTo(expected[0], 6);
            expect(pt[1]).toBeCloseTo(expected[1], 6);
          });

          // For flags, explicitly check rotated flagpole vector orientation (top -> bottom)
          if (c.type === PlotTypes.RECTFLAG || c.type === PlotTypes.TRIANGLEFLAG || c.type === PlotTypes.CURVEFLAG) {
            const basePoleTop = baseRing[0];
            const basePoleBottom = baseRing[baseRing.length - 2];
            const rotPoleTop = rotatedRing[0];
            const rotPoleBottom = rotatedRing[rotatedRing.length - 2];
            const expectedPole = rotateCoord(
              [basePoleBottom[0] - basePoleTop[0], basePoleBottom[1] - basePoleTop[1]],
              deg,
              [0, 0],
            );
            expect(rotPoleBottom[0] - rotPoleTop[0]).toBeCloseTo(expectedPole[0], 6);
            expect(rotPoleBottom[1] - rotPoleTop[1]).toBeCloseTo(expectedPole[1], 6);
            expect(dist(rotPoleTop, rotPoleBottom)).toBeCloseTo(dist(basePoleTop, basePoleBottom), 6);
          }

          // Extra params (like cornerRatio) must be preserved alongside rotation
          if (c.extraParams?.cornerRatio !== undefined) {
            expect(feature.get('params')?.cornerRatio).toBe(c.extraParams.cornerRatio);
          }

          plot.plotEdit.deactivate();
        });
      });
    },
  );

  test('supports post-rotation corner drag resize, rigid translation, undo/redo, copy, and serialization round-trips', () => {
    const { plot } = createTestPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerDrawingShapes(plot.plotDraw.registry));

    const testShapes: Array<[string, Coordinate[], Record<string, unknown>?]> = [
      [
        PlotTypes.RECTFLAG,
        [
          [0, 10],
          [6, 0],
        ],
      ],
      [
        PlotTypes.TRIANGLEFLAG,
        [
          [0, 10],
          [6, 0],
        ],
      ],
      [
        PlotTypes.CURVEFLAG,
        [
          [0, 10],
          [6, 0],
        ],
      ],
      [
        PlotTypes.RECTANGLE,
        [
          [0, 0],
          [10, 4],
        ],
      ],
      [
        PlotTypes.ELLIPSE,
        [
          [0, 0],
          [10, 4],
        ],
      ],
      [
        'RoundedRectangle',
        [
          [0, 0],
          [10, 4],
        ],
        { cornerRatio: 0.2 },
      ],
    ];

    testShapes.forEach(([type, pts, extra]) => {
      plot.plotUtils.removeAllFeatures();
      plot.history.clear();
      expect(plot.plotDraw.drawCoordinates(type, pts, extra ? { params: extra } : {})).toBe(true);
      const feature = plot.store.getAll()[0];
      const geom = feature.getGeometry() as any;
      const originalPoints = geom.getPoints().map(([x, y]: Coordinate) => [x, y] as Coordinate);
      const originalArea = geom.getArea();

      // Rotate 45 deg
      plot.plotEdit.activate(feature);
      expect(plot.plotEdit.rotate(45)).toBe(true);
      const rotatedPoints = geom.getPoints().map(([x, y]: Coordinate) => [x, y] as Coordinate);
      const rotatedRing = ringOf(geom).map(([x, y]) => [x, y] as Coordinate);
      const rotatedParams = { ...feature.get('params') };
      expect(rotatedParams.rotation).toBeCloseTo(Math.PI / 4, 8);

      // 1) Undo / Redo reverts and replays BOTH points and rotation in 1 atomic step
      expect(plot.history.undo()).toBe(true);
      expect(geom.getPoints()).toEqual(originalPoints);
      expect(feature.get('params')?.rotation).toBeUndefined();
      expect(geom.getArea()).toBeCloseTo(originalArea, 6);

      expect(plot.history.redo()).toBe(true);
      expect(geom.getPoints()).toEqual(rotatedPoints);
      expect(feature.get('params')?.rotation).toBeCloseTo(Math.PI / 4, 8);
      ringOf(geom).forEach((p, idx) => {
        expect(p[0]).toBeCloseTo(rotatedRing[idx][0], 6);
        expect(p[1]).toBeCloseTo(rotatedRing[idx][1], 6);
      });

      // 2) getFeatures -> addFeatures round-trip
      const exportedRaw = plot.plotUtils.getFeatures();
      plot.plotUtils.removeAllFeatures();
      plot.plotUtils.addFeatures(exportedRaw);
      const restoredFromRaw = plot.store.getAll()[0];
      expect(restoredFromRaw.get('params')?.rotation).toBeCloseTo(Math.PI / 4, 8);
      ringOf(restoredFromRaw.getGeometry()).forEach((p, idx) => {
        expect(p[0]).toBeCloseTo(rotatedRing[idx][0], 6);
        expect(p[1]).toBeCloseTo(rotatedRing[idx][1], 6);
      });

      // 3) exportScene -> importScene round-trip
      const scene = plot.exportScene();
      plot.plotUtils.removeAllFeatures();
      plot.importScene(scene);
      const restoredFromScene = plot.store.getAll()[0];
      expect(restoredFromScene.get('params')?.rotation).toBeCloseTo(Math.PI / 4, 8);
      ringOf(restoredFromScene.getGeometry()).forEach((p, idx) => {
        expect(p[0]).toBeCloseTo(rotatedRing[idx][0], 6);
        expect(p[1]).toBeCloseTo(rotatedRing[idx][1], 6);
      });

      // 4) store.copy() preserves rotation and offset
      const copied = plot.store.copy(restoredFromScene.getId()!, [20, -15])!;
      expect(copied).toBeDefined();
      expect(copied.get('params')?.rotation).toBeCloseTo(Math.PI / 4, 8);
      ringOf(copied.getGeometry()).forEach((p, idx) => {
        expect(p[0]).toBeCloseTo(rotatedRing[idx][0] + 20, 6);
        expect(p[1]).toBeCloseTo(rotatedRing[idx][1] - 15, 6);
      });

      // 5) Rigid body translation keeps rotation and shifts every vertex identically
      const restoredGeom = restoredFromScene.getGeometry() as any;
      const shiftedPts = restoredGeom.getPoints().map(([x, y]: Coordinate) => [x + 12, y + 7] as Coordinate);
      restoredGeom.setPoints(shiftedPts);
      ringOf(restoredGeom).forEach((p, idx) => {
        expect(p[0]).toBeCloseTo(rotatedRing[idx][0] + 12, 6);
        expect(p[1]).toBeCloseTo(rotatedRing[idx][1] + 7, 6);
      });
      restoredGeom.setPoints(rotatedPoints);

      // 6) Corner drag resize along rotated local u-axis doubles local width
      const u = [Math.cos(Math.PI / 4), Math.sin(Math.PI / 4)];
      const [p0, p1] = restoredGeom.getPoints() as Coordinate[];
      const du = (p1[0] - p0[0]) * u[0] + (p1[1] - p0[1]) * u[1];
      const draggedP1: Coordinate = [p1[0] + du * u[0], p1[1] + du * u[1]];
      restoredGeom.updatePoint(draggedP1, 1);
      expect(restoredGeom.getPoints()[0]).toEqual(p0);
      if (type === 'RoundedRectangle') {
        // Width doubles (10 -> 20) while height (4) & corner radius r = min(w,h)*0.2 = 0.8 stay constant
        expect(restoredGeom.getArea()).toBeCloseTo(originalArea + 10 * 4, 2);
      } else {
        expect(restoredGeom.getArea()).toBeCloseTo(originalArea * 2, 3);
      }

      // 7) Single-axis scale after 45deg rotation scales cleanly along rotated local axis without collapsing
      plot.plotEdit.activate(restoredFromScene);
      const areaBeforeAxisScale = restoredGeom.getArea();
      expect(plot.plotEdit.scale(1.5, undefined, 'x')).toBe(true);
      if (type === 'RoundedRectangle') {
        // Width scales 20 -> 30 while height (4) & corner radius r = 0.8 stay constant
        expect(restoredGeom.getArea()).toBeCloseTo(areaBeforeAxisScale + 10 * 4, 2);
      } else {
        expect(restoredGeom.getArea()).toBeCloseTo(areaBeforeAxisScale * 1.5, 3);
      }
      plot.plotEdit.deactivate();
    });
  });

  test('direct constructor calls with { rotation } and undefined params on RectAngle work safely', () => {
    const rectNoParams = new Geometry.RectAngle(
      [],
      [
        [0, 0],
        [10, 5],
      ],
      undefined as any,
    );
    expect(rectNoParams.isFill).toBe(true);
    expect(rectNoParams.getArea()).toBeCloseTo(50, 6);

    const directFlag = new Geometry.RectFlag(
      [],
      [
        [0, 10],
        [6, 0],
      ],
      { rotation: Math.PI / 2 },
    );
    const envelopeFlag = new Geometry.RectFlag(
      [],
      [
        [0, 10],
        [6, 0],
      ],
      { params: { rotation: Math.PI / 2 } },
    );
    expect(directFlag.getCoordinates()).toEqual(envelopeFlag.getCoordinates());
    expect(directFlag.getArea()).toBeGreaterThan(0);

    const directEllipse = new Geometry.Ellipse(
      [],
      [
        [0, 0],
        [10, 4],
      ],
      { rotation: Math.PI / 3 },
    );
    const envelopeEllipse = new Geometry.Ellipse(
      [],
      [
        [0, 0],
        [10, 4],
      ],
      { params: { rotation: Math.PI / 3 } },
    );
    expect(directEllipse.getCoordinates()).toEqual(envelopeEllipse.getCoordinates());
    expect(directEllipse.getArea()).toBeGreaterThan(0);
  });
});

describe('editControl preview-angle sign parity and multi-select rotation', () => {
  test('CSS preview rotate(-value deg) matches committed CCW PlotEdit.rotate sign for multi-select RectFlag + RectAngle', () => {
    const { plot, viewport } = createTestPlot();
    cleanups.push(() => plot.destroy());
    const ctrl = mountEditControl(plot, {}, () => undefined);
    cleanups.push(() => ctrl.destroy());

    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.RECTFLAG, [
        [-20, 20],
        [-4, 0],
      ]),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.RECTANGLE, [
        [4, 0],
        [20, 16],
      ]),
    ).toBe(true);
    const [flag, rect] = plot.store.getAll();
    const flagBaseRing = ringOf(flag.getGeometry()).map(([x, y]) => [x, y] as Coordinate);
    const rectBaseRing = ringOf(rect.getGeometry()).map(([x, y]) => [x, y] as Coordinate);

    plot.store.select([flag, rect]);
    const box = viewport.children.find((el) => el.className === 'ol-plot-selection-frame')!;
    const rotateHandle = box.children.find((el) => el.textContent === '↻')!;
    expect(box.hidden).toBe(false);
    expect(rotateHandle.hidden).toBe(false);

    // Center of box in screen pixels
    const cxPx = box.offsetLeft + box.offsetWidth / 2;
    const cyPx = box.offsetTop + box.offsetHeight / 2;
    const worldCenter: Coordinate = [cxPx - 200, 200 - cyPx];

    // Drag 90 deg CCW on screen: start right of center -> drag straight UP above center
    rotateHandle.onpointerdown!({
      isPrimary: true,
      button: 0,
      pointerId: 1,
      clientX: cxPx + 50,
      clientY: cyPx,
      stopPropagation: vi.fn(),
    });
    rotateHandle.onpointermove!({
      type: 'pointermove',
      pointerId: 1,
      clientX: cxPx,
      clientY: cyPx - 50,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      stopPropagation: vi.fn(),
    });
    // CSS positive rotate() is CW, so rotate(-90deg) is 90 deg CCW on screen!
    expect(box.style.transform).toBe('rotate(-90deg)');

    rotateHandle.onpointerup!({
      type: 'pointerup',
      pointerId: 1,
      clientX: cxPx,
      clientY: cyPx - 50,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      stopPropagation: vi.fn(),
    });

    // Committed world geometry must match +90 deg CCW around the shared worldCenter
    ringOf(flag.getGeometry()).forEach((pt, idx) => {
      const expected = rotateCoord(flagBaseRing[idx], 90, worldCenter);
      expect(pt[0]).toBeCloseTo(expected[0], 5);
      expect(pt[1]).toBeCloseTo(expected[1], 5);
    });
    ringOf(rect.getGeometry()).forEach((pt, idx) => {
      const expected = rotateCoord(rectBaseRing[idx], 90, worldCenter);
      expect(pt[0]).toBeCloseTo(expected[0], 5);
      expect(pt[1]).toBeCloseTo(expected[1], 5);
    });
    expect(flag.get('params')?.rotation).toBeCloseTo(Math.PI / 2, 6);
    expect(rect.get('params')?.rotation).toBeCloseTo(Math.PI / 2, 6);

    // Single undo reverts BOTH features together
    expect(plot.history.undo()).toBe(true);
    ringOf(flag.getGeometry()).forEach((pt, idx) => {
      expect(pt[0]).toBeCloseTo(flagBaseRing[idx][0], 5);
      expect(pt[1]).toBeCloseTo(flagBaseRing[idx][1], 5);
    });
    ringOf(rect.getGeometry()).forEach((pt, idx) => {
      expect(pt[0]).toBeCloseTo(rectBaseRing[idx][0], 5);
      expect(pt[1]).toBeCloseTo(rectBaseRing[idx][1], 5);
    });
  });
});

describe('1-point symbols rotation and scaling', () => {
  test('managedStyle markers (ol-plot/markers) rotate with matching screen sign, scale, undo/redo, and round-trip', () => {
    const { plot, viewport } = createTestPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMarkerShapes(plot.plotDraw.registry));
    const ctrl = mountEditControl(plot, {}, () => undefined);
    cleanups.push(() => ctrl.destroy());

    expect(
      plot.plotDraw.drawCoordinates('Marker', [[10, 20]], {
        params: { color: '#ef4444', scale: 1, label: '指挥所' },
      }),
    ).toBe(true);
    const marker = plot.store.getAll()[0];

    // Handles must be visible in editControl for Marker
    plot.store.select([marker]);
    const box = viewport.children.find((el) => el.className === 'ol-plot-selection-frame')!;
    const rotateHandle = box.children.find((el) => el.textContent === '↻')!;
    const scaleHandle = box.children.find((el) => el.textContent === '⤢')!;
    expect(rotateHandle.hidden).toBe(false);
    expect(scaleHandle.hidden).toBe(false);

    plot.plotEdit.activate(marker);
    // Rotate +90 deg CCW -> OL Icon rotation is CW positive, so Icon gets -PI/2 (90 deg CCW on screen)
    expect(plot.plotEdit.rotate(90)).toBe(true);
    expect(((marker.getStyle() as Style).getImage() as Icon).getRotation()).toBeCloseTo(-Math.PI / 2, 6);
    expect(marker.get('params')?.rotation).toBeCloseTo(-Math.PI / 2, 6);
    expect(marker.get('params')?.label).toBe('指挥所');

    // Scale 1.5x -> scale becomes 1.5
    expect(plot.plotEdit.scale(1.5)).toBe(true);
    expect(((marker.getStyle() as Style).getImage() as Icon).getScale()).toBeCloseTo(1.5, 4);
    expect(marker.get('params')?.scale).toBeCloseTo(1.5, 4);

    // Scene round-trip preserves rotation and scale
    const scene = plot.exportScene();
    plot.plotUtils.removeAllFeatures();
    plot.importScene(scene);
    const restored = plot.store.getAll()[0];
    expect(((restored.getStyle() as Style).getImage() as Icon).getRotation()).toBeCloseTo(-Math.PI / 2, 6);
    expect(((restored.getStyle() as Style).getImage() as Icon).getScale()).toBeCloseTo(1.5, 4);
  });

  test('standard Point with static RegularShape/Icon clones style on rotate/scale, round-trips, and supports undo/redo', () => {
    const { plot } = createTestPlot();
    cleanups.push(() => plot.destroy());

    expect(plot.plotDraw.drawCoordinates(PlotTypes.POINT, [[5, 5]])).toBe(true);
    const pointFeature = plot.store.getAll()[0];
    const originalStyle = new Style({
      image: new RegularShape({
        points: 3,
        radius: 10,
        fill: new Fill({ color: '#2563eb' }),
        stroke: new Stroke({ color: '#fff', width: 2 }),
      }),
    });
    pointFeature.setStyle(originalStyle);
    plot.history.clear();

    plot.plotEdit.activate(pointFeature);
    expect(plot.plotEdit.rotate(45)).toBe(true);
    // Original style instance must NOT be mutated
    expect(originalStyle.getImage()!.getRotation()).toBe(0);
    expect((pointFeature.getStyle() as Style).getImage()!.getRotation()).toBeCloseTo(-Math.PI / 4, 6);

    expect(plot.plotEdit.scale(2)).toBe(true);
    expect((pointFeature.getStyle() as Style).getImage()!.getScale()).toBeCloseTo(2, 4);

    // Round-trip through getFeatures -> addFeatures
    const raw = plot.plotUtils.getFeatures();
    plot.plotUtils.removeAllFeatures();
    plot.plotUtils.addFeatures(raw);
    const restored = plot.store.getAll()[0];
    expect((restored.getStyle() as Style).getImage()!.getRotation()).toBeCloseTo(-Math.PI / 4, 6);
    expect((restored.getStyle() as Style).getImage()!.getScale()).toBeCloseTo(2, 4);
  });

  test('off-center rotate orbits 1-point symbol while rotating its icon; Point annotations block in-place rotate', () => {
    const { plot } = createTestPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMarkerShapes(plot.plotDraw.registry));

    expect(plot.plotDraw.drawCoordinates('Marker', [[10, 0]])).toBe(true);
    const marker = plot.store.getAll()[0];
    plot.plotEdit.activate(marker);
    expect(plot.plotEdit.rotate(90, [0, 0])).toBe(true);
    const [nx, ny] = (marker.getGeometry() as any).getPoints()[0];
    expect(nx).toBeCloseTo(0, 6);
    expect(ny).toBeCloseTo(10, 6);
    expect(((marker.getStyle() as Style).getImage() as Icon).getRotation()).toBeCloseTo(-Math.PI / 2, 6);
    plot.plotEdit.deactivate();

    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.POINT, [[0, 0]], {
        annotation: { kind: 'label', text: 'A' },
      }),
    ).toBe(true);
    const labelFeat = plot.store.getAll()[1];
    plot.plotEdit.activate(labelFeat);
    expect(plot.plotEdit.rotate(45)).toBe(false);
    expect(plot.plotEdit.scale(1.5)).toBe(false);
  });
});

describe('scalar-radius and 3-point circumcircle shapes under single-axis scaling', () => {
  test('Circle, RegularPolygon, Star, Annulus, Sector, AnnularSector, Arc, Lune scale isotropically without distortion on scaleAxis x/y', () => {
    const { plot, viewport } = createTestPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerDrawingShapes(plot.plotDraw.registry));
    const ctrl = mountEditControl(plot, { scaleAxis: 'x' }, () => undefined);
    cleanups.push(() => ctrl.destroy());

    // 1) Circle with vertical edge point (previously a silent no-op under scaleAxis: 'x')
    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.CIRCLE, [
        [0, 0],
        [0, 10],
      ]),
    ).toBe(true);
    const circle = plot.store.getAll()[0];
    const circleArea0 = (circle.getGeometry() as any).getArea();

    // editControl preview with scaleAxis: 'x' must preview uniform scale(v,v) for isotropic Circle
    plot.store.select([circle]);
    const box = viewport.children.find((el) => el.className === 'ol-plot-selection-frame')!;
    const scaleHandle = box.children.find((el) => el.textContent === '⤢')!;
    const cxPx = box.offsetLeft + box.offsetWidth / 2;
    const cyPx = box.offsetTop + box.offsetHeight / 2;
    scaleHandle.onpointerdown!({
      isPrimary: true,
      button: 0,
      pointerId: 2,
      clientX: cxPx + 20,
      clientY: cyPx,
      stopPropagation: vi.fn(),
    });
    scaleHandle.onpointermove!({
      type: 'pointermove',
      pointerId: 2,
      clientX: cxPx + 40,
      clientY: cyPx,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      stopPropagation: vi.fn(),
    });
    expect(box.style.transform).toBe('scale(2,2)');
    scaleHandle.onpointerup!({
      type: 'pointerup',
      pointerId: 2,
      clientX: cxPx + 40,
      clientY: cyPx,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      stopPropagation: vi.fn(),
    });
    expect((circle.getGeometry() as any).getArea()).toBeCloseTo(circleArea0 * 4, 2);

    // 2) RegularPolygon & Star: scale(2, undefined, 'x') preserves exact orientation angle and 4x area
    (
      [
        [
          'RegularPolygon',
          [
            [0, 0],
            [10, 10],
          ],
        ],
        [
          'Star',
          [
            [0, 0],
            [10, 10],
          ],
        ],
        [
          'Annulus',
          [
            [0, 0],
            [0, 10],
          ],
        ],
      ] as Array<[string, Coordinate[]]>
    ).forEach(([type, pts]) => {
      plot.plotUtils.removeAllFeatures();
      expect(plot.plotDraw.drawCoordinates(type, pts)).toBe(true);
      const feat = plot.store.getAll()[0];
      const geom = feat.getGeometry() as any;
      const beforeArea = geom.getArea();
      const [c0, e0] = geom.getPoints() as Coordinate[];
      const angleBefore = Math.atan2(e0[1] - c0[1], e0[0] - c0[0]);

      plot.plotEdit.activate(feat);
      expect(plot.plotEdit.scale(2, undefined, 'x')).toBe(true);
      const [c1, e1] = geom.getPoints() as Coordinate[];
      const angleAfter = Math.atan2(e1[1] - c1[1], e1[0] - c1[0]);
      expect(angleAfter).toBeCloseTo(angleBefore, 8);
      expect(geom.getArea()).toBeCloseTo(beforeArea * 4, 2);
      plot.plotEdit.deactivate();
    });

    // 3) Sector & AnnularSector: preserves exact startAngle and endAngle sweep, 4x area
    [PlotTypes.SECTOR, 'AnnularSector'].forEach((type) => {
      plot.plotUtils.removeAllFeatures();
      expect(
        plot.plotDraw.drawCoordinates(type, [
          [0, 0],
          [10, 0],
          [0, 10],
        ]),
      ).toBe(true);
      const feat = plot.store.getAll()[0];
      const geom = feat.getGeometry() as any;
      const beforeArea = geom.getArea();

      plot.plotEdit.activate(feat);
      expect(plot.plotEdit.scale(2, undefined, 'y')).toBe(true);
      const [c, p1, p2] = geom.getPoints() as Coordinate[];
      expect(Math.atan2(p1[1] - c[1], p1[0] - c[0])).toBeCloseTo(0, 8);
      expect(Math.atan2(p2[1] - c[1], p2[0] - c[0])).toBeCloseTo(Math.PI / 2, 8);
      expect(geom.getArea()).toBeCloseTo(beforeArea * 4, 2);
      plot.plotEdit.deactivate();
    });

    // 4) Arc & Lune (3-point circumcircle): exact 2x length / 4x area without center jump
    plot.plotUtils.removeAllFeatures();
    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.ARC, [
        [0, 0],
        [10, 0],
        [5, 5],
      ]),
    ).toBe(true);
    const arcFeat = plot.store.getAll()[0];
    const arcGeom = arcFeat.getGeometry() as any;
    const arcLen0 = arcGeom.getLength();
    plot.plotEdit.activate(arcFeat);
    expect(plot.plotEdit.scale(2, undefined, 'x')).toBe(true);
    expect(arcGeom.getLength()).toBeCloseTo(arcLen0 * 2, 3);
    plot.plotEdit.deactivate();

    plot.plotUtils.removeAllFeatures();
    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.LUNE, [
        [0, 0],
        [10, 0],
        [5, 5],
      ]),
    ).toBe(true);
    const luneFeat = plot.store.getAll()[0];
    const luneGeom = luneFeat.getGeometry() as any;
    const luneArea0 = luneGeom.getArea();
    plot.plotEdit.activate(luneFeat);
    expect(plot.plotEdit.scale(2, undefined, 'x')).toBe(true);
    expect(luneGeom.getArea()).toBeCloseTo(luneArea0 * 4, 2);
    plot.plotEdit.deactivate();
  });
});
