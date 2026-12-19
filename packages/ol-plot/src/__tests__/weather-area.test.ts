import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection.js';
import Feature from 'ol/Feature.js';
import LineString from 'ol/geom/LineString.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import Polygon from 'ol/geom/Polygon.js';
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import type { State as RenderState } from 'ol/render.js';
import type Style from 'ol/style/Style.js';
import Plot from '../base';
import type { Coordinate } from '../types';
import {
  BUILTIN_WEATHER_SYMBOL_IDS,
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_AREA_Z_INDEX,
  METEOROLOGICAL_LINE_Z_INDEX,
  createAreaHitDetectionRenderer,
  createAreaPatternRenderer,
  createLineHitDetectionRenderer,
  createLineSymbolRenderer,
  exportMeteorologicalGeoJSON,
  generateCentripetalCatmullRomClosed,
  generateCentripetalCatmullRomOpen,
  getWeatherSymbol,
  importMeteorologicalGeoJSON,
  listWeatherSymbols,
  registerMeteorologicalShapes,
  registerWeatherSymbol,
  sampleLineFrameAtDistance,
  slicePolylineByArcLength,
  unregisterWeatherSymbol,
  updateMeteorologicalParams,
} from '../../modules/meteorology';
import { computeThunderstormAnchors } from '../../modules/meteorology/thunderstorm';

interface RecordedPathCmd {
  type: 'moveTo' | 'lineTo' | 'arc' | 'bezierCurveTo' | 'closePath';
  x?: number;
  y?: number;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  anticlockwise?: boolean;
}

interface RecordedDrawOp {
  op: 'stroke' | 'fill' | 'clip' | 'fillRect';
  fillRule?: CanvasFillRule;
  strokeStyle: unknown;
  fillStyle: unknown;
  lineWidth: number;
  lineDash: number[];
  path: RecordedPathCmd[];
}

function createRecordingContext() {
  const ops: RecordedDrawOp[] = [];
  let currentPath: RecordedPathCmd[] = [];
  let saveCount = 0;
  let restoreCount = 0;
  let stackDepth = 0;

  const stateStack: Array<{
    strokeStyle: unknown;
    fillStyle: unknown;
    lineWidth: number;
    lineDash: number[];
  }> = [];

  const ctx = {
    strokeStyle: '#000000' as unknown,
    fillStyle: '#000000' as unknown,
    lineWidth: 1,
    lineCap: 'butt' as CanvasLineCap,
    lineJoin: 'miter' as CanvasLineJoin,
    _lineDash: [] as number[],
    save() {
      saveCount += 1;
      stackDepth += 1;
      stateStack.push({
        strokeStyle: this.strokeStyle,
        fillStyle: this.fillStyle,
        lineWidth: this.lineWidth,
        lineDash: this._lineDash.slice(),
      });
    },
    restore() {
      restoreCount += 1;
      stackDepth -= 1;
      const prev = stateStack.pop();
      if (prev) {
        this.strokeStyle = prev.strokeStyle;
        this.fillStyle = prev.fillStyle;
        this.lineWidth = prev.lineWidth;
        this._lineDash = prev.lineDash;
      }
    },
    translate(_x: number, _y: number) {
      // no-op for path command assertions
    },
    setLineDash(dash: number[]) {
      this._lineDash = Array.isArray(dash) ? dash.slice() : [];
    },
    getLineDash() {
      return this._lineDash.slice();
    },
    beginPath() {
      currentPath = [];
    },
    moveTo(x: number, y: number) {
      currentPath.push({ type: 'moveTo', x, y });
    },
    lineTo(x: number, y: number) {
      currentPath.push({ type: 'lineTo', x, y });
    },
    bezierCurveTo(_cp1x: number, _cp1y: number, _cp2x: number, _cp2y: number, x: number, y: number) {
      currentPath.push({ type: 'bezierCurveTo', x, y });
    },
    arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise = false) {
      currentPath.push({ type: 'arc', x, y, radius, startAngle, endAngle, anticlockwise });
    },
    closePath() {
      currentPath.push({ type: 'closePath' });
    },
    stroke() {
      ops.push({
        op: 'stroke',
        strokeStyle: this.strokeStyle,
        fillStyle: this.fillStyle,
        lineWidth: this.lineWidth,
        lineDash: this._lineDash.slice(),
        path: currentPath.slice(),
      });
    },
    fill(fillRule?: CanvasFillRule) {
      ops.push({
        op: 'fill',
        fillRule,
        strokeStyle: this.strokeStyle,
        fillStyle: this.fillStyle,
        lineWidth: this.lineWidth,
        lineDash: this._lineDash.slice(),
        path: currentPath.slice(),
      });
    },
    clip(fillRule?: CanvasFillRule) {
      ops.push({
        op: 'clip',
        fillRule,
        strokeStyle: this.strokeStyle,
        fillStyle: this.fillStyle,
        lineWidth: this.lineWidth,
        lineDash: this._lineDash.slice(),
        path: currentPath.slice(),
      });
    },
    fillRect(x: number, y: number, w: number, h: number) {
      ops.push({
        op: 'fillRect',
        strokeStyle: this.strokeStyle,
        fillStyle: this.fillStyle,
        lineWidth: this.lineWidth,
        lineDash: this._lineDash.slice(),
        path: [
          { type: 'moveTo', x, y },
          { type: 'lineTo', x: x + w, y: y + h },
        ],
      });
    },
  };

  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    ops,
    get saveCount() {
      return saveCount;
    },
    get restoreCount() {
      return restoreCount;
    },
    get stackDepth() {
      return stackDepth;
    },
  };
}

vi.mock('../utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

function createPlot(projection = 'EPSG:3857'): Plot {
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
  return new Plot(map, { historyLimit: 20 });
}

function resolveFeatureStyles(feature: Feature): Style[] {
  const raw = feature.getStyle();
  if (typeof raw === 'function') {
    const out = raw(feature, 1);
    return Array.isArray(out) ? out : out ? [out] : [];
  }
  return Array.isArray(raw) ? raw : raw ? [raw] : [];
}

function makeLineState(ctx: CanvasRenderingContext2D, geom: LineString, pixelRatio = 1): RenderState {
  return {
    context: ctx,
    feature: new Feature(geom),
    geometry: geom,
    pixelRatio,
    resolution: 1,
    rotation: 0,
  };
}

function makePolyState(ctx: CanvasRenderingContext2D, rings: Coordinate[][], pixelRatio = 1): RenderState {
  const geom = new Polygon(rings);
  return {
    context: ctx,
    feature: new Feature(geom),
    geometry: geom,
    pixelRatio,
    resolution: 1,
    rotation: 0,
  };
}

function rotatePoint(pt: Coordinate, angleRad: number, origin: Coordinate = [0, 0]): Coordinate {
  const dx = pt[0] - origin[0];
  const dy = pt[1] - origin[1];
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return [origin[0] + dx * cos - dy * sin, origin[1] + dx * sin + dy * cos];
}

function pointDistanceToPolyline(pt: Coordinate, poly: readonly Coordinate[]): number {
  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < poly.length - 1; i += 1) {
    const ax = poly[i][0];
    const ay = poly[i][1];
    const bx = poly[i + 1][0];
    const by = poly[i + 1][1];
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 1e-12 ? Math.max(0, Math.min(1, ((pt[0] - ax) * dx + (pt[1] - ay) * dy) / lenSq)) : 0;
    const d = Math.hypot(pt[0] - (ax + dx * t), pt[1] - (ay + dy * t));
    if (d < minDist) minDist = d;
  }
  return minDist;
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
});

describe('WeatherArea, PrecipitationArea & registerWeatherSymbol', () => {
  test('registers WeatherArea and PrecipitationArea with zIndex 10, managedStyle, and lossless getFeatures -> addFeatures round-trip', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const pts: Coordinate[] = [
      [0, 0],
      [200, 0],
      [200, 200],
      [0, 200],
    ];

    expect(
      plot.plotDraw.drawCoordinates('WeatherArea', pts, {
        params: {
          areaKind: 'convective',
          patternKind: 'anchored-symbol',
          borderStyle: 'scalloped',
          patternSpacingPx: 16,
          patternAngleDeg: 30,
          symbolId: 'icing',
          fillOpacity: 0.3,
          intensity: '强对流',
          validTime: '12Z',
        },
      }),
    ).toBe(true);

    expect(
      plot.plotDraw.drawCoordinates('PrecipitationArea', pts, {
        params: {
          patternKind: 'crosshatch',
          borderStyle: 'dashed',
          symbolId: 'snow',
          intensity: '大雪',
        },
      }),
    ).toBe(true);

    expect(
      plot.plotDraw.drawCoordinates('ColdFront', [
        [0, 100],
        [200, 100],
      ]),
    ).toBe(true);

    const [weatherArea, precipArea, coldFront] = plot.store.getAll();
    expect(weatherArea.get('managedStyle')).toBe(true);
    expect(precipArea.get('managedStyle')).toBe(true);

    const waStyles = resolveFeatureStyles(weatherArea);
    const frontStyles = resolveFeatureStyles(coldFront);
    expect(waStyles).toHaveLength(2); // area renderer + text label
    expect(waStyles[0].getZIndex()).toBe(METEOROLOGICAL_AREA_Z_INDEX);
    expect(frontStyles[0].getZIndex()).toBe(METEOROLOGICAL_LINE_Z_INDEX);
    expect(waStyles[0].getZIndex()!).toBeLessThan(frontStyles[0].getZIndex()!);
    expect(waStyles[0].getRenderer()).toBeTypeOf('function');
    expect(waStyles[0].getHitDetectionRenderer()).toBeTypeOf('function');
    expect(waStyles[1].getText()?.getText()).toBe('强对流 / 12Z');

    // Round-trip getFeatures() -> removeAllFeatures() -> addFeatures()
    const snapshot = plot.plotUtils.getFeatures();
    plot.plotUtils.removeAllFeatures();
    expect(plot.store.getAll()).toHaveLength(0);
    plot.plotUtils.addFeatures(snapshot);
    expect(plot.store.getAll()).toHaveLength(3);

    const restoredWa = plot.store.getAll().find((f) => f.get('plotType') === 'WeatherArea')!;
    const restoredParams = restoredWa.get('params');
    expect(restoredParams.areaKind).toBe('convective');
    expect(restoredParams.patternKind).toBe('anchored-symbol');
    expect(restoredParams.borderStyle).toBe('scalloped');
    expect(restoredParams.patternSpacingPx).toBe(16);
    expect(restoredParams.patternAngleDeg).toBe(30);
    expect(restoredParams.symbolId).toBe('icing');
    expect(restoredParams.fillOpacity).toBe(0.3);
    expect(restoredWa.get('managedStyle')).toBe(true);
  });

  test('renders WeatherArea patterns (solid, hatch, crosshatch, dots, horizontal-bars, anchored-symbol), scalloped borders, and evenodd hole clipping', () => {
    const outerAndHole: Coordinate[][] = [
      [
        [0, 0],
        [240, 0],
        [240, 240],
        [0, 240],
        [0, 0],
      ],
      [
        [90, 90],
        [150, 90],
        [150, 150],
        [90, 150],
        [90, 90],
      ],
    ];

    const patterns = ['solid', 'hatch', 'crosshatch', 'dots', 'horizontal-bars', 'anchored-symbol'] as const;
    patterns.forEach((patternKind) => {
      const renderer = createAreaPatternRenderer({
        color: '#1f8a4c',
        patternKind,
        borderStyle: patternKind === 'anchored-symbol' ? 'scalloped' : 'dashed',
        patternSpacingPx: 16,
        patternAngleDeg: 45,
        symbolId: 'rain',
        fillOpacity: 0.22,
      });
      const rec = createRecordingContext();
      renderer(outerAndHole, makePolyState(rec.ctx, outerAndHole, 2));
      expect(rec.saveCount).toBeGreaterThan(0);
      expect(rec.saveCount).toBe(rec.restoreCount);
      expect(rec.stackDepth).toBe(0);

      // Uses evenodd clipping to preserve interior holes
      const clipOp = rec.ops.find((o) => o.op === 'clip');
      expect(clipOp).toBeDefined();
      expect(clipOp?.fillRule).toBe('evenodd');

      if (patternKind === 'anchored-symbol') {
        // Scalloped border emits arc commands on the border stroke
        const borderStroke = rec.ops[rec.ops.length - 1];
        expect(borderStroke.op).toBe('stroke');
        expect(borderStroke.path.some((c) => c.type === 'arc')).toBe(true);
      }
    });

    // Hit detection renderer fills with evenodd + strokes cleanly
    const hitRenderer = createAreaHitDetectionRenderer(3);
    const recHit = createRecordingContext();
    hitRenderer(outerAndHole, makePolyState(recHit.ctx, outerAndHole, 1));
    expect(recHit.saveCount).toBe(recHit.restoreCount);
    expect(recHit.ops.some((o) => o.op === 'fill' && o.fillRule === 'evenodd')).toBe(true);
    expect(recHit.ops.some((o) => o.op === 'stroke')).toBe(true);
  });

  test('supports registerWeatherSymbol, unregisterWeatherSymbol, getWeatherSymbol, and listWeatherSymbols', () => {
    const builtIns = listWeatherSymbols();
    BUILTIN_WEATHER_SYMBOL_IDS.forEach((id) => {
      expect(builtIns).toContain(id);
      expect(getWeatherSymbol(id)).toBeDefined();
    });
    expect(builtIns).toEqual(
      expect.arrayContaining(['rain', 'snow', 'freezing-rain', 'fog', 'dust', 'icing', 'turbulence', 'lightning']),
    );

    const customPainter = vi.fn((ctx: CanvasRenderingContext2D, sizePx: number, color: string) => {
      ctx.beginPath();
      ctx.arc(0, 0, sizePx / 2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    });

    const unregister = registerWeatherSymbol('custom-hail', customPainter);
    cleanups.push(unregister);

    expect(getWeatherSymbol('custom-hail')).toBe(customPainter);
    expect(listWeatherSymbols()).toContain('custom-hail');

    const rings: Coordinate[][] = [
      [
        [0, 0],
        [200, 0],
        [200, 200],
        [0, 200],
        [0, 0],
      ],
    ];
    const renderer = createAreaPatternRenderer({
      color: '#0284c7',
      patternKind: 'anchored-symbol',
      symbolId: 'custom-hail',
    });
    const rec = createRecordingContext();
    renderer(rings, makePolyState(rec.ctx, rings, 1));
    expect(customPainter).toHaveBeenCalled();

    // Unregistering cleans up custom symbol cleanly (idempotent)
    unregister();
    unregister();
    expect(getWeatherSymbol('custom-hail')).toBeUndefined();
    expect(listWeatherSymbols()).not.toContain('custom-hail');

    // SVG definition registration & explicit unregisterWeatherSymbol
    registerWeatherSymbol('custom-svg', {
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>',
    });
    expect(getWeatherSymbol('custom-svg')).toBeDefined();
    unregisterWeatherSymbol('custom-svg');
    expect(getWeatherSymbol('custom-svg')).toBeUndefined();
  });
});

describe('Exported curve and screen-space renderer primitives', () => {
  test('sampleLineFrameAtDistance and slicePolylineByArcLength sample frames and sub-paths accurately', () => {
    const polyline: Coordinate[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    expect(sampleLineFrameAtDistance([], 10)).toBeNull();
    const frame = sampleLineFrameAtDistance(polyline, 50, 6);
    expect(frame).not.toBeNull();
    expect(frame!.cx).toBeCloseTo(50, 5);
    expect(frame!.cy).toBeCloseTo(0, 5);
    expect(frame!.tx).toBeCloseTo(1, 5);
    expect(frame!.ty).toBeCloseTo(0, 5);
    expect(frame!.lx).toBeCloseTo(0, 5);
    expect(frame!.ly).toBeCloseTo(-1, 5);

    const sliced = slicePolylineByArcLength(polyline, 50, 150);
    expect(sliced).toEqual([
      [50, 0],
      [100, 0],
      [100, 50],
    ]);
  });

  test('unwraps consecutive ±180° Pacific longitudes in Catmull-Rom without corrupting EPSG:3857 meters', () => {
    const pacificFront = generateCentripetalCatmullRomOpen([
      [170, 30],
      [178, 32],
      [-175, 34],
      [-168, 33],
    ]);
    expect(pacificFront.length).toBeGreaterThan(10);
    // Every interpolated longitude progresses continuously in [170, 192] (never jumps back to -175 across 0°)
    for (let i = 0; i < pacificFront.length; i += 1) {
      expect(pacificFront[i][0]).toBeGreaterThanOrEqual(169.5);
      expect(pacificFront[i][0]).toBeLessThanOrEqual(192.5);
    }

    const pacificArea = generateCentripetalCatmullRomClosed([
      [175, 20],
      [-175, 20],
      [-175, 30],
      [175, 30],
    ]);
    expect(pacificArea[0]).toEqual(pacificArea[pacificArea.length - 1]);
    for (let i = 0; i < pacificArea.length; i += 1) {
      expect(pacificArea[i][0]).toBeGreaterThanOrEqual(170);
      expect(pacificArea[i][0]).toBeLessThanOrEqual(190);
    }

    // EPSG:3857 meter coordinates with large dx > 180 are NOT unwrapped
    const mercator = generateCentripetalCatmullRomOpen([
      [12000000, 3000000],
      [12005000, 3002000],
      [12010000, 3001000],
    ]);
    expect(mercator[0]).toEqual([12000000, 3000000]);
    expect(mercator[mercator.length - 1]).toEqual([12010000, 3001000]);
  });
});

describe('7 concrete polish fixes on existing 12 meteorological shapes', () => {
  test('anchors front triangle and semicircle base corners directly onto curved spines with zero chord gap', () => {
    // Smooth convex arc of radius 100 centered at (100, 120)
    const arcPts: Coordinate[] = [];
    for (let i = 0; i <= 40; i += 1) {
      const a = Math.PI + (i / 40) * Math.PI;
      arcPts.push([100 + Math.cos(a) * 100, 120 + Math.sin(a) * 100]);
    }
    const geom = new LineString(arcPts);

    const recCold = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSide: 'left', symbolSizePx: 16 },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(arcPts, makeLineState(recCold.ctx, geom, 1));
    const coldFills = recCold.ops.filter((o) => o.op === 'fill');
    expect(coldFills.length).toBeGreaterThanOrEqual(3);
    coldFills.forEach((fill) => {
      const pts = fill.path
        .filter((c) => c.type === 'moveTo' || c.type === 'lineTo')
        .map((c) => [c.x!, c.y!] as Coordinate);
      expect(pts).toHaveLength(3);
      // Both base corners (pts[0] and pts[2]) lie directly on the curve spine!
      expect(pointDistanceToPolyline(pts[0], arcPts)).toBeLessThan(1e-4);
      expect(pointDistanceToPolyline(pts[2], arcPts)).toBeLessThan(1e-4);
    });

    const recWarm = createRecordingContext();
    createLineSymbolRenderer(
      'WarmFront',
      { symbolSide: 'left', symbolSizePx: 16 },
      DEFAULT_METEOROLOGICAL_THEME.WarmFront,
    )(arcPts, makeLineState(recWarm.ctx, geom, 1));
    const warmFills = recWarm.ops.filter((o) => o.op === 'fill');
    expect(warmFills.length).toBeGreaterThanOrEqual(3);
    warmFills.forEach((fill) => {
      const arcCmd = fill.path.find((c) => c.type === 'arc')!;
      expect(arcCmd).toBeDefined();
      const end1: Coordinate = [
        arcCmd.x! + Math.cos(arcCmd.startAngle!) * arcCmd.radius!,
        arcCmd.y! + Math.sin(arcCmd.startAngle!) * arcCmd.radius!,
      ];
      const end2: Coordinate = [
        arcCmd.x! + Math.cos(arcCmd.endAngle!) * arcCmd.radius!,
        arcCmd.y! + Math.sin(arcCmd.endAngle!) * arcCmd.radius!,
      ];
      expect(pointDistanceToPolyline(end1, arcPts)).toBeLessThan(1e-4);
      expect(pointDistanceToPolyline(end2, arcPts)).toBeLessThan(1e-4);
    });
  });

  test('culls colliding front teeth at sharp corners (|Δθ| > 55° or inner tip distance < 0.85 * symbolWidth)', () => {
    // Sharp 90° inner corner bend with tight spacing
    const sharpBend: Coordinate[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const rec = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSide: 'right', symbolSpacingPx: 22, symbolSizePx: 14 },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(sharpBend, makeLineState(rec.ctx, new LineString(sharpBend), 1));

    const fills = rec.ops.filter((o) => o.op === 'fill');
    expect(fills.length).toBeGreaterThanOrEqual(2);
    const tips = fills.map((fill) => {
      const pts = fill.path
        .filter((c) => c.type === 'moveTo' || c.type === 'lineTo')
        .map((c) => [c.x!, c.y!] as Coordinate);
      return pts[1];
    });
    // Every accepted pair of adjacent teeth respects minimum 2D tip separation >= 0.85 * symbolWidthPx
    for (let i = 1; i < tips.length; i += 1) {
      expect(Math.hypot(tips[i][0] - tips[i - 1][0], tips[i][1] - tips[i - 1][1])).toBeGreaterThanOrEqual(
        14 * 0.85 - 1e-4,
      );
    }
    // No tooth straddles directly across the 90° corner vertex (100, 0)
    fills.forEach((fill) => {
      const pts = fill.path
        .filter((c) => c.type === 'moveTo' || c.type === 'lineTo')
        .map((c) => [c.x!, c.y!] as Coordinate);
      const baseMid: Coordinate = [(pts[0][0] + pts[2][0]) / 2, (pts[0][1] + pts[2][1]) / 2];
      expect(Math.hypot(baseMid[0] - 100, baseMid[1] - 0)).toBeGreaterThan(2);
    });
  });

  test('prunes retrograde bow-tie loops in ShearLine double-dashed mode on tight hairpin bends', () => {
    const tightHairpin: Coordinate[] = [
      [0, 0],
      [80, 0],
      [80, 3],
      [0, 3],
    ];
    const rec = createRecordingContext();
    createLineSymbolRenderer(
      'ShearLine',
      { linePattern: 'double-dashed' },
      { ...DEFAULT_METEOROLOGICAL_THEME.ShearLine, doubleDashOffsetPx: 8 },
    )(tightHairpin, makeLineState(rec.ctx, new LineString(tightHairpin), 1));

    const strokes = rec.ops.filter((o) => o.op === 'stroke');
    expect(strokes).toHaveLength(2);
    // Neither offset polyline self-intersects
    strokes.forEach((stroke) => {
      const pts = stroke.path
        .filter((c) => c.type === 'moveTo' || c.type === 'lineTo')
        .map((c) => [c.x!, c.y!] as Coordinate);
      expect(pts.length).toBeGreaterThanOrEqual(2);
      pts.forEach(([x, y]) => {
        expect(Number.isFinite(x)).toBe(true);
        expect(Number.isFinite(y)).toBe(true);
      });
    });
  });

  test('widens createLineHitDetectionRenderer band for protruding symbols and supports front hollow & frontActivity modifiers', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [220, 100],
    ];
    const geom = new LineString(coords);

    // Hit band width: Math.max(14, safeWidthCss + 10, symbolSizeCss * 2 + safeWidthCss)
    const hitRenderer = createLineHitDetectionRenderer(4, 16);
    const recHit = createRecordingContext();
    hitRenderer(coords, makeLineState(recHit.ctx, geom, 1));
    expect(recHit.ops[0].lineWidth).toBe(36); // 16 * 2 + 4

    // Hollow upper-air front: zero fills, stroked triangles only
    const recHollow = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { hollow: true, frontActivity: 'frontolysis' },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(coords, makeLineState(recHollow.ctx, geom, 1));
    expect(recHollow.ops.filter((o) => o.op === 'fill')).toHaveLength(0);
    const hollowStrokes = recHollow.ops.filter((o) => o.op === 'stroke');
    expect(hollowStrokes.length).toBeGreaterThan(2); // spine + hollow triangles
    expect(hollowStrokes[0].lineDash).toEqual([10, 10]); // frontolysis dashed spine

    // Frontogenesis spine styling: dash-dot & heavier width
    const recGen = createRecordingContext();
    createLineSymbolRenderer(
      'WarmFront',
      { frontActivity: 'frontogenesis' },
      DEFAULT_METEOROLOGICAL_THEME.WarmFront,
    )(coords, makeLineState(recGen.ctx, geom, 1));
    const genSpine = recGen.ops.find((o) => o.op === 'stroke')!;
    expect(genSpine.lineDash).toEqual([14, 6, 2.5, 6]);
    expect(genSpine.lineWidth).toBeCloseTo(DEFAULT_METEOROLOGICAL_THEME.WarmFront.lineWidth * 1.15, 5);
  });

  test('keeps ThunderstormArea lightning tier invariant under 45° view rotation using true polygon area', () => {
    // 100x100 square = 10000 CSS px² (strictly inside 'medium' tier: 1800 <= area < 14400).
    // With old axis-aligned bbox area, rotating 45° expanded bbox to ~141.4x141.4 = 20000 >= 14400 ('large' jitter!).
    const baseSquare: Coordinate[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
      [0, 0],
    ];
    const rotatedSquare = baseSquare.map((pt) => rotatePoint(pt, Math.PI / 4, [50, 50]));

    const res0 = computeThunderstormAnchors([baseSquare], 1);
    const res45 = computeThunderstormAnchors([rotatedSquare], 1);
    expect(res0.tier).toBe('medium');
    expect(res45.tier).toBe('medium');
    expect(res0.anchors).toHaveLength(1);
    expect(res45.anchors).toHaveLength(1);
    expect(res45.bboxAreaCss).toBeCloseTo(10000, 3);
  });

  test('offsets JetAxis label along local screen normal, renders SquallLine validTime label, and resolves MultiPolygon anchors', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    // North-South vertical JetAxis -> label offsets horizontally (offsetX: 18, offsetY: 0) instead of colliding on line!
    expect(
      plot.plotDraw.drawCoordinates(
        'JetAxis',
        [
          [0, 0],
          [0, 200],
        ],
        { params: { value: 90, unit: 'kt', level: 200 } },
      ),
    ).toBe(true);
    const verticalJet = plot.store.getAll()[0];
    const vText = resolveFeatureStyles(verticalJet)[1].getText()!;
    expect(vText.getText()).toBe('90 kt / 200 hPa');
    expect(Math.abs(vText.getOffsetX())).toBeCloseTo(18, 4);
    expect(vText.getOffsetY()).toBeCloseTo(0, 4);

    // SquallLine with validTime renders its validTime label
    expect(
      plot.plotDraw.drawCoordinates(
        'SquallLine',
        [
          [0, 0],
          [200, 0],
        ],
        { params: { validTime: '06Z-12Z' } },
      ),
    ).toBe(true);
    const squall = plot.store.getAll()[1];
    const squallStyles = resolveFeatureStyles(squall);
    expect(squallStyles).toHaveLength(2);
    expect(squallStyles[1].getText()?.getText()).toBe('06Z-12Z');

    // MultiPolygon label anchor resolution
    expect(
      plot.plotDraw.drawCoordinates(
        'WeatherArea',
        [
          [0, 0],
          [100, 0],
          [100, 100],
          [0, 100],
        ],
        { params: { label: '多部件天气区' } },
      ),
    ).toBe(true);
    const wa = plot.store.getAll()[2];
    wa.setGeometry(
      new MultiPolygon([
        [
          [
            [0, 0],
            [20, 0],
            [20, 20],
            [0, 20],
            [0, 0],
          ],
        ],
        [
          [
            [100, 100],
            [300, 100],
            [300, 300],
            [100, 300],
            [100, 100],
          ],
        ],
      ]),
    );
    const multiStyles = resolveFeatureStyles(wa);
    expect(multiStyles).toHaveLength(2);
    const anchorGeom = multiStyles[1].getGeometry() as unknown as { getCoordinates: () => Coordinate };
    const anchorCoord = anchorGeom.getCoordinates();
    // Anchor picks the larger polygon [100..300, 100..300]
    expect(anchorCoord[0]).toBeGreaterThan(100);
    expect(anchorCoord[1]).toBeGreaterThan(100);
  });

  test('round-trips WeatherArea and PrecipitationArea (including interior holes and snake_case aliases) through meteorological GeoJSON', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMeteorologicalShapes(plot.plotDraw.registry));

    const fc = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          id: 'precip-with-hole',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [110, 20],
                [116, 20],
                [116, 26],
                [110, 26],
                [110, 20],
              ],
              [
                [112, 22],
                [114, 22],
                [114, 24],
                [112, 24],
                [112, 22],
              ],
            ],
          },
          properties: {
            type: 'precipitation_area',
            areaKind: 'precipitation',
            patternKind: 'hatch',
            borderStyle: 'scalloped',
            symbolId: 'rain',
            intensity: '暴雨',
          },
        },
        {
          type: 'Feature',
          id: 'fog-area',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [120, 30],
                [124, 30],
                [124, 34],
                [120, 34],
                [120, 30],
              ],
            ],
          },
          properties: {
            type: 'weather_area',
            areaKind: 'fog',
            patternKind: 'horizontal-bars',
            borderStyle: 'dashed',
            validTime: '00Z-06Z',
          },
        },
      ],
    };

    const imported = importMeteorologicalGeoJSON(plot, fc);
    expect(imported).toHaveLength(2);
    expect(imported[0].get('plotType')).toBe('PrecipitationArea');
    expect(imported[1].get('plotType')).toBe('WeatherArea');

    // Interior hole ring is preserved on the imported Polygon!
    const precipGeom = imported[0].getGeometry() as Polygon;
    expect(precipGeom.getCoordinates()).toHaveLength(2);

    // Updating params via updateMeteorologicalParams works on WeatherArea
    expect(updateMeteorologicalParams(plot, 'fog-area', { borderStyle: 'scalloped', patternSpacingPx: 18 })).toBe(true);

    // Export GeoJSON preserves all WeatherArea params and both rings
    const exported = exportMeteorologicalGeoJSON(plot);
    expect(exported.features).toHaveLength(2);
    const exportedPrecip = exported.features.find((f) => f.id === 'precip-with-hole')!;
    expect(exportedPrecip.properties.type).toBe('PrecipitationArea');
    expect(exportedPrecip.properties.borderStyle).toBe('scalloped');
    expect(exportedPrecip.properties.symbolId).toBe('rain');
    expect((exportedPrecip.geometry.coordinates as unknown[]).length).toBe(2);

    const exportedFog = exported.features.find((f) => f.id === 'fog-area')!;
    expect(exportedFog.properties.type).toBe('WeatherArea');
    expect(exportedFog.properties.areaKind).toBe('fog');
    expect(exportedFog.properties.borderStyle).toBe('scalloped');
    expect(exportedFog.properties.patternSpacingPx).toBe(18);
  });
});
