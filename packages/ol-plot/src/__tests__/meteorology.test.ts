import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import type Feature from 'ol/Feature';
import Map from 'ol/Map';
import View from 'ol/View';
import Point from 'ol/geom/Point';
import type { State as RenderState } from 'ol/render';
import { clearUserProjection, fromLonLat, setUserProjection } from 'ol/proj';
import { Stroke, Style } from 'ol/style';
import type { StyleFunction } from 'ol/style/Style';
import Plot from '../base';
import type { Coordinate } from '../types';
import { PlotTypes } from '../utils/PlotTypes';
import {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_AREA_Z_INDEX,
  METEOROLOGICAL_LABEL_Z_INDEX,
  METEOROLOGICAL_LINE_Z_INDEX,
  METEOROLOGICAL_TYPES,
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  hasMeteorologicalSelfIntersection,
  importMeteorologicalGeoJSON,
  isMeteorologicalGeoJSON,
  isMeteorologicalType,
  registerMeteorologicalShapes,
  reverseMeteorologicalDirection,
  updateMeteorologicalParams,
} from '../../modules/meteorology';

vi.mock('../utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

function createPlot(projection = 'EPSG:3857', editRenderer: 'dom' | 'canvas' = 'dom') {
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
    getView: () => new View({ center: [0, 0], zoom: 4, projection }),
    getPixelFromCoordinate: (p: number[]) => p,
    getCoordinateFromPixel: (p: number[]) => p,
    getViewport: () => ({}) as HTMLElement,
    on: () => undefined,
    un: () => undefined,
    removeInteraction: () => undefined,
    removeLayer: (l: any) => layers.remove(l),
  }) as Map;
  return new Plot(map, { historyLimit: 20, editRenderer });
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
});

describe('ol-plot/meteorology registration, capabilities and single-part guard (AC-1, AC-3, AC-4)', () => {
  test('registers all 12 PascalCase meteorological shapes, exposes type guard, and uninstalls idempotently', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    METEOROLOGICAL_TYPES.forEach((type) => {
      expect(plot.plotDraw.registry.has(type)).toBe(false);
      expect(isMeteorologicalType(type)).toBe(true);
    });
    expect(isMeteorologicalType('cold_front')).toBe(false);
    expect(isMeteorologicalType('Polyline')).toBe(false);
    expect(isMeteorologicalType(null)).toBe(false);

    const uninstall = registerMeteorologicalShapes(plot.plotDraw.registry);

    METEOROLOGICAL_TYPES.forEach((type) => {
      expect(plot.plotDraw.registry.has(type)).toBe(true);
      const def = plot.plotDraw.registry.get(type);
      expect(def).toBeDefined();
      expect(def?.capabilities).toEqual({
        draggable: true,
        rotatable: true,
        scalable: true,
        editableVertices: true,
        compound: false,
      });
      if (type === 'ThunderstormArea' || type === 'WeatherArea' || type === 'PrecipitationArea') {
        expect(def?.geometry).toBe('Polygon');
        expect(def?.minPoints).toBe(3);
      } else {
        expect(def?.geometry).toBe('LineString');
        expect(def?.minPoints).toBe(2);
      }
    });

    uninstall();
    uninstall(); // idempotent

    METEOROLOGICAL_TYPES.forEach((type) => {
      expect(plot.plotDraw.registry.has(type)).toBe(false);
    });
  });

  test('generates smooth Catmull-Rom geometries with setPoints(getPoints()) equivalence and safe 2-point preview', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const openControls: Coordinate[] = [
      [0, 0],
      [1000, 500],
      [2000, 100],
      [3000, 800],
    ];
    expect(plot.plotDraw.drawCoordinates('ColdFront', openControls)).toBe(true);
    const front = plot.store.getAll()[0];
    const frontGeom: any = front.getGeometry();
    const coordsBefore = frontGeom.getCoordinates();
    expect(coordsBefore.length).toBeGreaterThan(openControls.length);
    expect(coordsBefore[0]).toEqual(openControls[0]);
    expect(coordsBefore[coordsBefore.length - 1]).toEqual(openControls[openControls.length - 1]);
    frontGeom.setPoints(frontGeom.getPoints());
    expect(frontGeom.getCoordinates()).toEqual(coordsBefore);

    // 2-point preview on ThunderstormArea does not throw and produces closed degenerate ring
    const previewShape: any = plot.plotDraw.registry.create(
      'ThunderstormArea',
      [
        [0, 0],
        [500, 500],
      ],
      {},
    );
    expect(previewShape).toBeDefined();
    expect(previewShape.getCoordinates()).toEqual([
      [
        [0, 0],
        [500, 500],
        [0, 0],
      ],
    ]);

    const areaControls: Coordinate[] = [
      [0, 0],
      [2000, 0],
      [2000, 2000],
      [0, 2000],
    ];
    expect(plot.plotDraw.drawCoordinates('ThunderstormArea', areaControls)).toBe(true);
    const area = plot.store.getAll()[1];
    const areaGeom: any = area.getGeometry();
    const ring = areaGeom.getCoordinates()[0];
    expect(ring.length).toBeGreaterThan(areaControls.length + 1);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
  });

  test('blocks appendPart and drawHole on all meteorological shapes without mutating feature state', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates(
        'ColdFront',
        [
          [0, 0],
          [1000, 1000],
        ],
        { params: { symbolSide: 'right', level: 850 } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'ThunderstormArea',
        [
          [0, 0],
          [1000, 0],
          [1000, 1000],
        ],
        { params: { intensity: '强雷暴' } },
      ),
    ).toBe(true);

    const [front, area] = plot.store.getAll();
    const frontStyle = front.getStyle();
    const areaStyle = area.getStyle();

    expect(plot.plotDraw.appendPart(front)).toBe(false);
    expect(plot.plotDraw.drawHole(front)).toBe(false);
    expect(plot.plotDraw.appendPart(area)).toBe(false);
    expect(plot.plotDraw.drawHole(area)).toBe(false);

    expect(front.get('plotType')).toBe('ColdFront');
    expect(front.get('params')).toMatchObject({ symbolSide: 'right', level: 850 });
    expect(front.getStyle()).toBe(frontStyle);
    expect(area.get('plotType')).toBe('ThunderstormArea');
    expect(area.get('params')).toMatchObject({ intensity: '强雷暴' });
    expect(area.getStyle()).toBe(areaStyle);
  });
});

interface MiniRecordedOp {
  op: 'stroke' | 'fill' | 'clip';
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineDash: number[];
}

function createMiniRecordingCtx() {
  const ops: MiniRecordedOp[] = [];
  let strokeStyle = '#000';
  let fillStyle = '#000';
  let lineWidth = 1;
  let lineDash: number[] = [];
  const stack: Array<{ strokeStyle: string; fillStyle: string; lineWidth: number; lineDash: number[] }> = [];

  const ctx = {
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string) {
      strokeStyle = v;
    },
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      fillStyle = v;
    },
    get lineWidth() {
      return lineWidth;
    },
    set lineWidth(v: number) {
      lineWidth = v;
    },
    lineCap: 'butt',
    lineJoin: 'miter',
    save() {
      stack.push({ strokeStyle, fillStyle, lineWidth, lineDash: lineDash.slice() });
    },
    restore() {
      const prev = stack.pop();
      if (prev) {
        ({ strokeStyle, fillStyle, lineWidth } = prev);
        lineDash = prev.lineDash;
      }
    },
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arc() {},
    closePath() {},
    setLineDash(d: number[]) {
      lineDash = d.slice();
    },
    stroke() {
      ops.push({ op: 'stroke', strokeStyle, fillStyle, lineWidth, lineDash: lineDash.slice() });
    },
    fill() {
      ops.push({ op: 'fill', strokeStyle, fillStyle, lineWidth, lineDash: lineDash.slice() });
    },
    clip() {
      ops.push({ op: 'clip', strokeStyle, fillStyle, lineWidth, lineDash: lineDash.slice() });
    },
  };

  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

function resolveFeatureStyles(feature: Feature, resolution = 1): Style[] {
  const rawStyle = feature.getStyle();
  expect(typeof rawStyle).toBe('function');
  const resolved = (rawStyle as StyleFunction)(feature, resolution);
  if (!resolved) return [];
  return Array.isArray(resolved) ? resolved : [resolved];
}

function makeRenderState(ctx: CanvasRenderingContext2D, feature: Feature, pixelRatio = 1): RenderState {
  return {
    context: ctx,
    feature,
    geometry: feature.getGeometry() as any,
    pixelRatio,
    resolution: 1,
    rotation: 0,
  };
}

describe('three-tier rendering, labels, layering and theme overrides (AC-5, AC-6, AC-8, AC-9, AC-10, AC-11)', () => {
  test('uses custom renderer + hitDetectionRenderer for 8 line symbol types and never puts text on renderer styles', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const customLineTypes = [
      'ColdFront',
      'WarmFront',
      'StationaryFront',
      'OccludedFront',
      'ShearLine',
      'ConvergenceLine',
      'JetAxis',
      'Streamline',
    ] as const;

    customLineTypes.forEach((type) => {
      expect(
        plot.plotDraw.drawCoordinates(
          type,
          [
            [0, 100],
            [240, 100],
          ],
          { params: { label: `${type}标签` } },
        ),
      ).toBe(true);
      const feature = plot.store.getAll()[plot.store.getAll().length - 1];
      const styles = resolveFeatureStyles(feature);
      expect(styles).toHaveLength(2);

      const [mainStyle, labelStyle] = styles;
      expect(mainStyle.getZIndex()).toBe(METEOROLOGICAL_LINE_Z_INDEX);
      expect(typeof mainStyle.getRenderer()).toBe('function');
      expect(typeof mainStyle.getHitDetectionRenderer()).toBe('function');
      expect(mainStyle.getText()).toBeNull();

      // Label is emitted on a separate Style object at zIndex 200
      expect(labelStyle.getZIndex()).toBe(METEOROLOGICAL_LABEL_Z_INDEX);
      expect(labelStyle.getRenderer()).toBeNull();
      const text = labelStyle.getText();
      expect(text?.getText()).toBe(`${type}标签`);
      expect(text?.getRotateWithView()).toBe(false);
      expect(text?.getOverflow()).toBe(true);
      expect(text?.getPlacement()).toBe('point');
      expect(labelStyle.getGeometry()).toBeInstanceOf(Point);

      // Invoking main renderer produces non-empty canvas ops; hitDetectionRenderer draws wide stroke without fills
      const recMain = createMiniRecordingCtx();
      mainStyle.getRenderer()!(
        [
          [0, 100],
          [240, 100],
        ],
        makeRenderState(recMain.ctx, feature, 1),
      );
      expect(recMain.ops.length).toBeGreaterThan(0);

      const recHit = createMiniRecordingCtx();
      mainStyle.getHitDetectionRenderer()!(
        [
          [0, 100],
          [240, 100],
        ],
        makeRenderState(recHit.ctx, feature, 1),
      );
      const hitStrokes = recHit.ops.filter((o) => o.op === 'stroke');
      expect(hitStrokes).toHaveLength(1);
      expect(hitStrokes[0].lineWidth).toBeGreaterThanOrEqual(14);
      expect(recHit.ops.filter((o) => o.op === 'fill')).toHaveLength(0);
    });
  });

  test('uses native Stroke for RidgeAxis, TroughAxis, SquallLine, and degraded ConvergenceLine; status does not mutate style', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates(
        'RidgeAxis',
        [
          [0, 0],
          [100, 50],
        ],
        { params: { level: 500, levelType: 'isobaric', status: 'forecast' } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'TroughAxis',
        [
          [0, 10],
          [100, 60],
        ],
        { params: { level: 500, status: 'history' } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'SquallLine',
        [
          [0, 20],
          [200, 20],
        ],
        { params: { linePattern: 'dash-dot-dot', status: 'amended' } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'ConvergenceLine',
        [
          [0, 30],
          [200, 30],
        ],
        { params: { showConvergenceCue: false } },
      ),
    ).toBe(true);

    const [ridge, trough, squall, degradedConv] = plot.store.getAll();

    const ridgeStyles = resolveFeatureStyles(ridge);
    expect(ridgeStyles).toHaveLength(2);
    expect(ridgeStyles[0].getRenderer()).toBeNull();
    expect(ridgeStyles[0].getStroke()?.getColor()).toBe(DEFAULT_METEOROLOGICAL_THEME.RidgeAxis.color);
    expect(ridgeStyles[0].getStroke()?.getLineDash()).toBeNull();
    expect(ridgeStyles[1].getText()?.getText()).toBe('500 hPa');

    const troughStyles = resolveFeatureStyles(trough);
    expect(troughStyles).toHaveLength(2);
    expect(troughStyles[0].getRenderer()).toBeNull();
    expect(troughStyles[0].getStroke()?.getLineDash()).toEqual([13, 9]);
    expect(troughStyles[1].getText()?.getText()).toBe('500 hPa');

    const squallStyles = resolveFeatureStyles(squall);
    expect(squallStyles).toHaveLength(1);
    expect(squallStyles[0].getRenderer()).toBeNull();
    expect(squallStyles[0].getStroke()?.getColor()).toBe(DEFAULT_METEOROLOGICAL_THEME.SquallLine.color);
    expect(squallStyles[0].getStroke()?.getLineDash()).toEqual([19, 8, 2, 7, 2, 8]);
    expect(squallStyles[0].getStroke()?.getLineCap()).toBe('round');

    const convStyles = resolveFeatureStyles(degradedConv);
    expect(convStyles).toHaveLength(1);
    expect(convStyles[0].getRenderer()).toBeNull();
    expect(convStyles[0].getStroke()?.getColor()).toBe(DEFAULT_METEOROLOGICAL_THEME.ConvergenceLine.color);
  });

  test('assembles JetAxis offset label with override/hide rules and layers ThunderstormArea beneath lines', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates(
        'JetAxis',
        [
          [0, 0],
          [100, 50],
          [200, 0],
        ],
        { params: { value: 70, unit: 'kt', level: 200, levelType: 'isobaric' } },
      ),
    ).toBe(true);
    const jet = plot.store.getAll()[0];
    const jetStyles = resolveFeatureStyles(jet);
    expect(jetStyles).toHaveLength(2);
    const jetText = jetStyles[1].getText();
    expect(jetText?.getText()).toBe('70 kt / 200 hPa');
    expect(jetText?.getOffsetY()).toBe(-18);
    expect(jetText?.getBackgroundFill()?.getColor()).toBe(DEFAULT_METEOROLOGICAL_THEME.JetAxis.labelBackgroundColor);
    expect(jetText?.getBackgroundStroke()?.getColor()).toBe(DEFAULT_METEOROLOGICAL_THEME.JetAxis.labelBorderColor);

    // Explicit label overrides structured assembly
    plot.store.update(jet.getId()!, {
      params: { ...jet.get('params'), label: '高空急流主轴' },
    });
    expect(resolveFeatureStyles(jet)[1].getText()?.getText()).toBe('高空急流主轴');

    // showLabel: false hides label style completely
    plot.store.update(jet.getId()!, {
      params: { ...jet.get('params'), showLabel: false },
    });
    expect(resolveFeatureStyles(jet)).toHaveLength(1);

    // Layering: ColdFront drawn first, overlapping ThunderstormArea drawn second -> ThunderstormArea stays beneath
    expect(
      plot.plotDraw.drawCoordinates('ColdFront', [
        [0, 50],
        [200, 50],
      ]),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'ThunderstormArea',
        [
          [0, 0],
          [200, 0],
          [200, 200],
          [0, 200],
        ],
        { params: { intensity: '强雷暴', validTime: '12:00Z' } },
      ),
    ).toBe(true);

    const front = plot.store.getAll()[1];
    const storm = plot.store.getAll()[2];

    const frontStyles = resolveFeatureStyles(front);
    const stormStyles = resolveFeatureStyles(storm);
    expect(stormStyles).toHaveLength(3);
    expect(stormStyles[0].getZIndex()).toBe(METEOROLOGICAL_AREA_Z_INDEX);
    expect(stormStyles[0].getFill()?.getColor()).toBe(DEFAULT_METEOROLOGICAL_THEME.ThunderstormArea.fillColor);
    expect(stormStyles[0].getStroke()?.getLineDash()).toEqual([9, 5]);
    expect(stormStyles[0].getRenderer()).toBeNull();

    expect(stormStyles[1].getZIndex()).toBe(METEOROLOGICAL_AREA_Z_INDEX);
    expect(typeof stormStyles[1].getRenderer()).toBe('function');
    expect(typeof stormStyles[1].getHitDetectionRenderer()).toBe('function');

    expect(stormStyles[2].getZIndex()).toBe(METEOROLOGICAL_LABEL_Z_INDEX);
    expect(stormStyles[2].getText()?.getText()).toBe('强雷暴 / 12:00Z');
    expect(stormStyles[2].getText()?.getOverflow()).toBe(true);
    expect(stormStyles[2].getText()?.getRotateWithView()).toBe(false);

    // zIndex hierarchy: area (10) < line (100) < label (200)
    expect(stormStyles[0].getZIndex()!).toBeLessThan(frontStyles[0].getZIndex()!);
    expect(frontStyles[0].getZIndex()!).toBeLessThan(stormStyles[2].getZIndex()!);

    // showDecorations: false omits decoration style
    plot.store.update(storm.getId()!, {
      params: { ...storm.get('params'), showDecorations: false },
    });
    const stormNoDeco = resolveFeatureStyles(storm);
    expect(stormNoDeco).toHaveLength(2);
    expect(stormNoDeco[0].getFill()).not.toBeNull();
    expect(stormNoDeco[1].getText()?.getText()).toBe('强雷暴 / 12:00Z');
  });

  test('applies custom MeteorologicalTheme overrides immediately and preserves them across scene restore', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(
      registerMeteorologicalShapes(plot.plotDraw.registry, {
        theme: {
          ColdFront: { color: '#003399' },
          ShearLine: { shearMode: 'double-dashed', doubleDashOffsetPx: 3 },
          JetAxis: { labelOffsetY: -26 },
          ThunderstormArea: { fillColor: 'rgba(255, 200, 0, 0.25)' },
        },
      }),
    );

    expect(
      plot.plotDraw.drawCoordinates('ColdFront', [
        [0, 100],
        [200, 100],
      ]),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates('ShearLine', [
        [0, 100],
        [200, 100],
      ]),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'JetAxis',
        [
          [0, 100],
          [200, 100],
        ],
        { params: { value: 90, unit: 'kt' } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates('ThunderstormArea', [
        [0, 0],
        [100, 0],
        [100, 100],
      ]),
    ).toBe(true);

    const checkTheme = () => {
      const [front, shear, jet, storm] = plot.store.getAll();

      const recFront = createMiniRecordingCtx();
      resolveFeatureStyles(front)[0].getRenderer()!(
        [
          [0, 100],
          [200, 100],
        ],
        makeRenderState(recFront.ctx, front, 1),
      );
      expect(recFront.ops.find((o) => o.op === 'stroke')?.strokeStyle).toBe('#003399');

      const recShear = createMiniRecordingCtx();
      resolveFeatureStyles(shear)[0].getRenderer()!(
        [
          [0, 100],
          [200, 100],
        ],
        makeRenderState(recShear.ctx, shear, 1),
      );
      const shearStrokes = recShear.ops.filter((o) => o.op === 'stroke');
      expect(shearStrokes).toHaveLength(2);
      expect(shearStrokes[0].lineDash.length).toBeGreaterThan(0);

      expect(resolveFeatureStyles(jet)[1].getText()?.getOffsetY()).toBe(-26);
      expect(resolveFeatureStyles(storm)[0].getFill()?.getColor()).toBe('rgba(255, 200, 0, 0.25)');
    };

    checkTheme();
    const scene = plot.exportScene();
    plot.plotUtils.removeAllFeatures();
    plot.importScene(scene);
    checkTheme();
  });
});

describe('helpers, managed style protection, copy isolation, editing and PlotUtils degradation (AC-2, AC-7, AC-8, AC-9, AC-12)', () => {
  test('updateMeteorologicalParams updates params with undo/redo and rejects locked or non-meteorological features', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates(
        'ColdFront',
        [
          [0, 0],
          [100, 50],
          [200, 0],
        ],
        { params: { symbolSide: 'left', symbolSpacingPx: 38, level: 850 } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.POLYLINE, [
        [0, 0],
        [50, 50],
      ]),
    ).toBe(true);

    const [front, poly] = plot.store.getAll();
    const frontId = front.getId()!;

    expect(
      updateMeteorologicalParams(plot, frontId, {
        symbolSide: 'right',
        symbolSpacingPx: 52,
        level: 700,
        validTime: '2026-06-01T12:00Z',
        label: '强冷锋',
      }),
    ).toBe(true);
    expect(front.get('params')).toMatchObject({
      symbolSide: 'right',
      symbolSpacingPx: 52,
      level: 700,
      validTime: '2026-06-01T12:00Z',
      label: '强冷锋',
    });
    expect((front.getGeometry() as any).get('params')?.params).toMatchObject({
      symbolSide: 'right',
      symbolSpacingPx: 52,
      level: 700,
      validTime: '2026-06-01T12:00Z',
      label: '强冷锋',
    });
    expect(resolveFeatureStyles(front)[1].getText()?.getText()).toBe('强冷锋');

    // Undo and redo precisely revert and replay params
    expect(plot.history.undo()).toBe(true);
    expect(front.get('params')).toMatchObject({ symbolSide: 'left', symbolSpacingPx: 38, level: 850 });
    expect(front.get('params').label).toBeUndefined();
    expect(resolveFeatureStyles(front)).toHaveLength(1);

    expect(plot.history.redo()).toBe(true);
    expect(front.get('params')).toMatchObject({ symbolSide: 'right', symbolSpacingPx: 52, label: '强冷锋' });
    expect(resolveFeatureStyles(front)[1].getText()?.getText()).toBe('强冷锋');

    // Clearing optional label via undefined reverts to no label
    expect(updateMeteorologicalParams(plot, frontId, { label: undefined })).toBe(true);
    expect(front.get('params').label).toBeUndefined();
    expect(resolveFeatureStyles(front)).toHaveLength(1);

    // Rejects non-meteorological, missing, and locked features
    expect(updateMeteorologicalParams(plot, poly.getId()!, { label: 'nope' })).toBe(false);
    expect(updateMeteorologicalParams(plot, 'missing-id', { label: 'nope' })).toBe(false);
    plot.store.update(frontId, { locked: true });
    expect(updateMeteorologicalParams(plot, frontId, { symbolSide: 'left' })).toBe(false);
  });

  test('resets to defaultParams instead of resurrecting stale initialParams when params are cleared via store.update(id, { params: undefined })', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates(
        'ColdFront',
        [
          [0, 100],
          [240, 100],
        ],
        { params: { symbolSide: 'right', color: '#ff0000', label: '初始强冷锋' } },
      ),
    ).toBe(true);

    const front = plot.store.getAll()[0];
    const initialStyles = resolveFeatureStyles(front);
    expect(initialStyles).toHaveLength(2);
    expect(initialStyles[1].getText()?.getText()).toBe('初始强冷锋');

    // Clearing params via store.update must fall back to defaultParams (symbolSide: 'left', default blue, no label)
    expect(plot.store.update(front.getId()!, { params: undefined })).toBe(true);
    expect(front.get('params')).toBeUndefined();
    const clearedStyles = resolveFeatureStyles(front);
    expect(clearedStyles).toHaveLength(1);

    const rec = createMiniRecordingCtx();
    clearedStyles[0].getRenderer()!(
      [
        [0, 100],
        [240, 100],
      ],
      makeRenderState(rec.ctx, front, 1),
    );
    expect(rec.ops.find((o) => o.op === 'stroke')?.strokeStyle).toBe(DEFAULT_METEOROLOGICAL_THEME.ColdFront.color);

    // Undo restores creation-time initial params and label
    expect(plot.history.undo()).toBe(true);
    const undoneStyles = resolveFeatureStyles(front);
    expect(undoneStyles).toHaveLength(2);
    expect(undoneStyles[1].getText()?.getText()).toBe('初始强冷锋');
  });

  test('flipMeteorologicalSide flips only 4 fronts (preserving phase & controls) and reverseMeteorologicalDirection flips only JetAxis/Streamline', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const pts: Coordinate[] = [
      [0, 0],
      [100, 40],
      [200, 10],
    ];
    expect(plot.plotDraw.drawCoordinates('StationaryFront', pts, { params: { symbolSide: 'left', phase: 1 } })).toBe(
      true,
    );
    expect(plot.plotDraw.drawCoordinates('ShearLine', pts)).toBe(true);
    expect(plot.plotDraw.drawCoordinates('JetAxis', pts, { params: { flowDirection: 'forward' } })).toBe(true);
    expect(plot.plotDraw.drawCoordinates('Streamline', pts, { params: { flowDirection: 'forward' } })).toBe(true);

    const [stationary, shear, jet, streamline] = plot.store.getAll();

    // Flip stationary front: swaps symbolSide without changing phase or control points
    expect(flipMeteorologicalSide(plot, stationary.getId()!)).toBe(true);
    expect(stationary.get('params')).toMatchObject({ symbolSide: 'right', phase: 1 });
    expect((stationary.getGeometry() as any).getPoints()).toEqual(pts);
    expect(plot.history.undo()).toBe(true);
    expect(stationary.get('params')).toMatchObject({ symbolSide: 'left', phase: 1 });
    expect(plot.history.redo()).toBe(true);
    expect(stationary.get('params')).toMatchObject({ symbolSide: 'right', phase: 1 });

    // Verify remaining 3 front types also support flipMeteorologicalSide
    (['ColdFront', 'WarmFront', 'OccludedFront'] as const).forEach((frontType) => {
      expect(plot.plotDraw.drawCoordinates(frontType, pts)).toBe(true);
      const created = plot.store.getAll().find((f) => f.get('plotType') === frontType)!;
      expect(created.get('params').symbolSide).toBe('left');
      expect(flipMeteorologicalSide(plot, created.getId()!)).toBe(true);
      expect(created.get('params').symbolSide).toBe('right');
      expect(flipMeteorologicalSide(plot, created.getId()!)).toBe(true);
      expect(created.get('params').symbolSide).toBe('left');
    });

    // ShearLine and directional lines reject flipMeteorologicalSide
    expect(flipMeteorologicalSide(plot, shear.getId()!)).toBe(false);
    expect(flipMeteorologicalSide(plot, jet.getId()!)).toBe(false);
    expect(flipMeteorologicalSide(plot, streamline.getId()!)).toBe(false);

    // Reverse direction toggles flowDirection WITHOUT reversing control points
    expect(reverseMeteorologicalDirection(plot, jet.getId()!)).toBe(true);
    expect(jet.get('params').flowDirection).toBe('reverse');
    expect((jet.getGeometry() as any).getPoints()).toEqual(pts);
    expect(plot.history.undo()).toBe(true);
    expect(jet.get('params').flowDirection).toBe('forward');

    expect(reverseMeteorologicalDirection(plot, streamline.getId()!)).toBe(true);
    expect(streamline.get('params').flowDirection).toBe('reverse');
    expect((streamline.getGeometry() as any).getPoints()).toEqual(pts);

    // Fronts and shear lines reject reverseMeteorologicalDirection
    expect(reverseMeteorologicalDirection(plot, stationary.getId()!)).toBe(false);
    expect(reverseMeteorologicalDirection(plot, shear.getId()!)).toBe(false);
  });

  test('detects self-intersection softly on ThunderstormArea and open meteorological lines', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates('ThunderstormArea', [
        [0, 0],
        [200, 0],
        [200, 200],
        [0, 200],
      ]),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates('ThunderstormArea', [
        [0, 0],
        [200, 200],
        [200, 0],
        [0, 200],
      ]),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates('ColdFront', [
        [0, 0],
        [100, 100],
        [100, 0],
        [0, 100],
      ]),
    ).toBe(true);

    const [simpleArea, bowtieArea, crossingFront] = plot.store.getAll();
    expect(hasMeteorologicalSelfIntersection(simpleArea)).toBe(false);
    expect(hasMeteorologicalSelfIntersection(bowtieArea)).toBe(true);
    expect(hasMeteorologicalSelfIntersection(crossingFront)).toBe(true);
  });

  test('protects managed style from store.setStyle, isolates store.copy, round-trips via PlotUtils & Scene, supports DOM/Canvas edit, and degrades legacy PlotUtils safely', () => {
    const plot = createPlot('EPSG:3857', 'canvas');
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const pts: Coordinate[] = [
      [100, 100],
      [300, 250],
      [500, 120],
    ];
    expect(
      plot.plotDraw.drawCoordinates('ColdFront', pts, {
        params: { symbolSide: 'left', level: 850, metadata: { source: 'manual' } },
      }),
    ).toBe(true);

    // Explicit static style override remains unmanaged and allows setStyle
    const customStatic = new Style({ stroke: new Stroke({ color: '#ff00ff', width: 2 }) });
    expect(plot.plotDraw.drawCoordinates('RidgeAxis', pts, { style: customStatic })).toBe(true);

    const [front, staticRidge] = plot.store.getAll();
    const originalStyle = front.getStyle();

    // Managed style rejects overwrite via store.setStyle
    expect(plot.store.setStyle(front, customStatic)).toBe(false);
    expect(front.getStyle()).toBe(originalStyle);

    // Non-managed explicit static style allows store.setStyle
    const nextStatic = new Style({ stroke: new Stroke({ color: '#00ff00', width: 3 }) });
    expect(plot.store.setStyle(staticRidge, nextStatic)).toBe(true);
    expect(staticRidge.getStyle()).toBe(nextStatic);

    // Copy deep-clones params and resolves independent managed style
    const copy = plot.store.copy(front.getId()!, [50, 50])!;
    expect(copy).toBeDefined();
    expect(copy.get('params')).toEqual(front.get('params'));
    expect(copy.get('params')).not.toBe(front.get('params'));
    expect(copy.get('params').metadata).not.toBe(front.get('params').metadata);
    expect(typeof copy.getStyle()).toBe('function');
    expect(copy.getStyle()).not.toBe(front.getStyle());

    expect(updateMeteorologicalParams(plot, copy.getId()!, { symbolSide: 'right', level: 500 })).toBe(true);
    expect(copy.get('params')).toMatchObject({ symbolSide: 'right', level: 500 });
    expect(front.get('params')).toMatchObject({ symbolSide: 'left', level: 850 });

    // PlotEdit activates and edits cleanly in both 'canvas' and 'dom' renderer modes
    plot.plotEdit.activate(front);
    expect(plot.plotEdit.activePlot).toBe(front);
    plot.plotEdit.deactivate();
    expect(plot.plotEdit.activePlot).toBeNull();

    plot.plotEdit.controlPointRenderer = 'dom';
    plot.plotEdit.activate(front);
    expect(plot.plotEdit.activePlot).toBe(front);
    plot.plotEdit.deactivate();

    // PlotUtils legacy style methods degrade silently without throwing or warning
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      expect(plot.plotUtils.getStyleCode(front)).toBeUndefined();
      expect(() => plot.plotUtils.setBorderColor(front, '#111111')).not.toThrow();
      expect(() => plot.plotUtils.setBorderWidth(front, 9)).not.toThrow();
      expect(() => plot.plotUtils.setBackgroundColor(front, '#222222')).not.toThrow();
      expect(() => plot.plotUtils.setOpacity(front, 0.2)).not.toThrow();
      expect(front.getStyle()).toBe(originalStyle);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }

    // PlotUtils getFeatures -> removeAllFeatures -> addFeatures round-trip
    const exportedRaw = plot.plotUtils.getFeatures();
    plot.plotUtils.removeAllFeatures();
    expect(plot.store.getAll()).toHaveLength(0);
    plot.plotUtils.addFeatures(exportedRaw);
    const restoredRaw = plot.store.getAll();
    expect(restoredRaw).toHaveLength(3);
    const restoredCopy = restoredRaw.find((f) => f.getId() === copy.getId())!;
    expect(restoredCopy.get('params')).toMatchObject({ symbolSide: 'right', level: 500 });
    expect((restoredCopy.getGeometry() as any).getPoints()).toEqual(pts.map(([x, y]) => [x + 50, y + 50]));
    expect(typeof restoredCopy.getStyle()).toBe('function');

    // Scene exportScene -> removeAllFeatures -> importScene round-trip
    const scene = plot.exportScene(['name']);
    plot.plotUtils.removeAllFeatures();
    plot.importScene(scene);
    const restoredScene = plot.store.get(copy.getId()!)!;
    expect(restoredScene.get('params')).toMatchObject({ symbolSide: 'right', level: 500 });
    expect(typeof restoredScene.getStyle()).toBe('function');
  });
});

describe('meteorological GeoJSON adapter (AC-11)', () => {
  test('exports EPSG:4326 meteorological GeoJSON with PascalCase type, optional controlPoints, filtering, and leaves plot.exportGeoJSON unchanged', () => {
    const plot = createPlot('EPSG:3857');
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const frontLonLat: Coordinate[] = [
      [110, 30],
      [115, 34],
      [120, 32],
    ];
    const stormLonLat: Coordinate[] = [
      [112, 26],
      [116, 26],
      [116, 29],
      [112, 29],
    ];
    const polyLonLat: Coordinate[] = [
      [105, 25],
      [108, 28],
    ];

    expect(
      plot.plotDraw.drawCoordinates(
        'ColdFront',
        frontLonLat.map((p) => fromLonLat(p) as Coordinate),
        { params: { symbolSide: 'right', level: 850, validTime: '2026-06-01T00:00Z' } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'ThunderstormArea',
        stormLonLat.map((p) => fromLonLat(p) as Coordinate),
        { params: { intensity: '强雷暴', showDecorations: true } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        PlotTypes.POLYLINE,
        polyLonLat.map((p) => fromLonLat(p) as Coordinate),
      ),
    ).toBe(true);

    // Default export filters to meteorological features only and includes controlPoints in EPSG:4326
    const fc = exportMeteorologicalGeoJSON(plot);
    expect(fc.type).toBe('FeatureCollection');
    expect(fc.features).toHaveLength(2);

    // meteorologyOnly: false includes non-meteorological plot features too
    const fcAll = exportMeteorologicalGeoJSON(plot, { meteorologyOnly: false });
    expect(fcAll.features).toHaveLength(3);

    const exportedFront = fc.features[0];
    expect(exportedFront.geometry.type).toBe('LineString');
    expect(exportedFront.properties.type).toBe('ColdFront');
    expect(exportedFront.properties.symbolSide).toBe('right');
    expect(exportedFront.properties.level).toBe(850);
    expect(exportedFront.properties.validTime).toBe('2026-06-01T00:00Z');
    expect(exportedFront.properties.controlPoints).toHaveLength(3);
    expect(exportedFront.properties.controlPoints![0][0]).toBeCloseTo(110, 5);
    expect(exportedFront.properties.controlPoints![0][1]).toBeCloseTo(30, 5);
    // Display geometry is smooth (more vertices than controlPoints) and in EPSG:4326
    const frontCoords = exportedFront.geometry.coordinates as Coordinate[];
    expect(frontCoords.length).toBeGreaterThan(3);
    expect(frontCoords[0][0]).toBeCloseTo(110, 5);

    const exportedStorm = fc.features[1];
    expect(exportedStorm.geometry.type).toBe('Polygon');
    expect(exportedStorm.properties.type).toBe('ThunderstormArea');
    expect(exportedStorm.properties.intensity).toBe('强雷暴');
    expect(exportedStorm.properties.controlPoints).toHaveLength(4);
    const stormRing = (exportedStorm.geometry.coordinates as Coordinate[][])[0];
    expect(stormRing[0]).toEqual(stormRing[stormRing.length - 1]);

    // includeControlPoints: false omits controlPoints
    const fcNoControls = exportMeteorologicalGeoJSON(plot, { includeControlPoints: false });
    expect(fcNoControls.features[0].properties.controlPoints).toBeUndefined();
    expect(fcNoControls.features[1].properties.controlPoints).toBeUndefined();

    // typeMap overrides outgoing type
    const fcMapped = exportMeteorologicalGeoJSON(plot, { typeMap: { ColdFront: 'cold_front' } });
    expect(fcMapped.features[0].properties.type).toBe('cold_front');
    expect(fcMapped.features[1].properties.type).toBe('ThunderstormArea');

    // Existing plot.exportGeoJSON still exports all 3 features without controlPoints/meteorological schema changes
    const genericFc = plot.exportGeoJSON();
    expect(genericFc.features).toHaveLength(3);
    expect((genericFc.features[0].properties as Record<string, unknown> | undefined)?.controlPoints).toBeUndefined();

    // Round-trip import back into clean plot restores exact control points and managed style
    plot.plotUtils.removeAllFeatures();
    const imported = importMeteorologicalGeoJSON(plot, fc);
    expect(imported).toHaveLength(2);
    expect(imported[0].get('plotType')).toBe('ColdFront');
    expect(imported[0].get('params')).toMatchObject({ symbolSide: 'right', level: 850 });
    expect(typeof imported[0].getStyle()).toBe('function');
    const restoredPts = (imported[0].getGeometry() as any).getPoints() as Coordinate[];
    expect(restoredPts).toHaveLength(3);
    expect(restoredPts[0][0]).toBeCloseTo(fromLonLat([110, 30])[0], 3);
    expect(restoredPts[0][1]).toBeCloseTo(fromLonLat([110, 30])[1], 3);

    // Single undo removes the entire imported transaction
    expect(plot.history.undo()).toBe(true);
    expect(plot.store.getAll()).toHaveLength(0);
    expect(plot.history.redo()).toBe(true);
    expect(plot.store.getAll()).toHaveLength(2);
  });

  test('imports all 12 built-in snake_case aliases, custom typeAliases preserving sourceType, and geometry fallback without controlPoints', () => {
    const plot = createPlot('EPSG:4326');
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const snakePairs: Array<[string, string, 'LineString' | 'Polygon']> = [
      ['cold_front', 'ColdFront', 'LineString'],
      ['warm_front', 'WarmFront', 'LineString'],
      ['stationary_front', 'StationaryFront', 'LineString'],
      ['occluded_front', 'OccludedFront', 'LineString'],
      ['ridge_axis', 'RidgeAxis', 'LineString'],
      ['trough_axis', 'TroughAxis', 'LineString'],
      ['shear_line', 'ShearLine', 'LineString'],
      ['convergence_line', 'ConvergenceLine', 'LineString'],
      ['squall_line', 'SquallLine', 'LineString'],
      ['jet_axis', 'JetAxis', 'LineString'],
      ['streamline', 'Streamline', 'LineString'],
      ['thunderstorm_area', 'ThunderstormArea', 'Polygon'],
    ];

    const fc = {
      type: 'FeatureCollection' as const,
      features: [
        ...snakePairs.map(([alias, , geomType], idx) => ({
          type: 'Feature' as const,
          geometry:
            geomType === 'Polygon'
              ? {
                  type: 'Polygon' as const,
                  coordinates: [
                    [
                      [100 + idx, 20],
                      [102 + idx, 20],
                      [102 + idx, 22],
                      [100 + idx, 22],
                      [100 + idx, 20],
                    ] as Coordinate[],
                  ],
                }
              : {
                  type: 'LineString' as const,
                  coordinates: [
                    [100 + idx, 20],
                    [101 + idx, 21],
                    [102 + idx, 20],
                  ] as Coordinate[],
                },
          properties: { type: alias },
        })),
        {
          type: 'Feature' as const,
          geometry: {
            type: 'LineString' as const,
            coordinates: [
              [115, 30],
              [117, 32],
              [119, 31],
            ] as Coordinate[],
          },
          properties: { type: '低压脊', level: 500, levelType: 'isobaric' as const },
        },
      ],
    };

    const imported = importMeteorologicalGeoJSON(plot, fc, {
      typeAliases: { 低压脊: 'TroughAxis' },
      defaultParams: { status: 'forecast' },
    });
    expect(imported).toHaveLength(13);

    snakePairs.forEach(([alias, canonical], idx) => {
      expect(imported[idx].get('plotType')).toBe(canonical);
      expect(imported[idx].get('params')).toMatchObject({ sourceType: alias, status: 'forecast' });
    });

    // Polygon imported without controlPoints strips closing vertex cleanly
    const stormPts = (imported[11].getGeometry() as any).getPoints() as Coordinate[];
    expect(stormPts).toHaveLength(4);

    // Custom alias '低压脊' -> 'TroughAxis' preserving sourceType
    const legacyTrough = imported[12];
    expect(legacyTrough.get('plotType')).toBe('TroughAxis');
    expect(legacyTrough.get('params')).toMatchObject({
      sourceType: '低压脊',
      level: 500,
      levelType: 'isobaric',
      status: 'forecast',
    });

    // preserveSourceType re-emits '低压脊' as properties.type
    const reExported = exportMeteorologicalGeoJSON(plot, { preserveSourceType: true });
    expect(reExported.features.find((f) => f.id === legacyTrough.getId())?.properties.type).toBe('低压脊');
    expect(reExported.features.find((f) => f.id === imported[0].getId())?.properties.type).toBe('cold_front');

    // Canonical export emits PascalCase while keeping sourceType in properties
    const canonicalExported = exportMeteorologicalGeoJSON(plot);
    const canonicalLegacy = canonicalExported.features.find((f) => f.id === legacyTrough.getId());
    expect(canonicalLegacy?.properties.type).toBe('TroughAxis');
    expect(canonicalLegacy?.properties.sourceType).toBe('低压脊');
  });

  test('validates meteorological GeoJSON imports atomically without mutating store on error', () => {
    const plot = createPlot('EPSG:4326');
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    expect(() => importMeteorologicalGeoJSON(plot, { type: 'Feature', features: [] } as any)).toThrow(
      'Expected FeatureCollection',
    );

    expect(() =>
      importMeteorologicalGeoJSON(plot, {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [0, 0],
                [1, 1],
              ],
            },
            properties: { type: 'ColdFront' },
          },
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [2, 2],
                [3, 3],
              ],
            },
            properties: { type: 'UnknownWeatherThing' },
          },
        ],
      }),
    ).toThrow(/Unsupported meteorological type/);

    // Atomic: zero features added when second feature fails validation
    expect(plot.store.getAll()).toHaveLength(0);

    // Duplicate ID check prevents partial import
    const inserted = importMeteorologicalGeoJSON(plot, {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'meteo-1',
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
          properties: { type: 'ColdFront' },
        },
      ],
    });
    expect(inserted).toHaveLength(1);
    expect(() =>
      importMeteorologicalGeoJSON(plot, {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            id: 'meteo-1',
            geometry: {
              type: 'LineString',
              coordinates: [
                [2, 2],
                [3, 3],
              ],
            },
            properties: { type: 'WarmFront' },
          },
        ],
      }),
    ).toThrow('Duplicate feature id');

    // Honors OpenLayers userProjection (e.g. useGeographic / EPSG:4326 on an EPSG:3857 view)
    const plotUserProj = createPlot('EPSG:3857');
    cleanups.push(() => plotUserProj.destroy());
    cleanups.push(registerMeteorologicalShapes(plotUserProj.plotDraw.registry));
    setUserProjection('EPSG:4326');
    try {
      expect(
        plotUserProj.plotDraw.drawCoordinates('ColdFront', [
          [116.4, 39.9],
          [121.5, 31.2],
        ]),
      ).toBe(true);
      const userFc = exportMeteorologicalGeoJSON(plotUserProj);
      expect(userFc.features[0].properties.controlPoints![0][0]).toBeCloseTo(116.4, 6);
      expect(userFc.features[0].properties.controlPoints![0][1]).toBeCloseTo(39.9, 6);
    } finally {
      clearUserProjection();
    }

    // Rejects import when meteorological shapes are not registered
    const barePlot = createPlot('EPSG:4326');
    cleanups.push(() => barePlot.destroy());
    expect(() =>
      importMeteorologicalGeoJSON(barePlot, {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            geometry: {
              type: 'LineString',
              coordinates: [
                [0, 0],
                [1, 1],
              ],
            },
            properties: { type: 'ColdFront' },
          },
        ],
      }),
    ).toThrow(/not registered/);
  });

  test('isMeteorologicalGeoJSON detects canonical, snake_case, and custom-alias meteorological FeatureCollections', () => {
    expect(isMeteorologicalGeoJSON(null)).toBe(false);
    expect(isMeteorologicalGeoJSON({ type: 'Feature', features: [] })).toBe(false);
    expect(isMeteorologicalGeoJSON({ type: 'FeatureCollection', features: [] })).toBe(false);

    expect(
      isMeteorologicalGeoJSON({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { type: 'ColdFront' } },
          {
            type: 'Feature',
            geometry: { type: 'Polygon', coordinates: [] },
            properties: { type: 'thunderstorm_area' },
          },
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { type: 'JET_AXIS' } },
        ],
      }),
    ).toBe(true);

    // Mixed collection with non-meteorological feature returns false
    expect(
      isMeteorologicalGeoJSON({
        type: 'FeatureCollection',
        features: [
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { type: 'ColdFront' } },
          { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { type: 'Polyline' } },
        ],
      }),
    ).toBe(false);

    // Custom typeAliases are honored
    const legacyCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: { type: '低压脊' } },
      ],
    };
    expect(isMeteorologicalGeoJSON(legacyCollection)).toBe(false);
    expect(isMeteorologicalGeoJSON(legacyCollection, { typeAliases: { 低压脊: 'TroughAxis' } })).toBe(true);
  });
});
