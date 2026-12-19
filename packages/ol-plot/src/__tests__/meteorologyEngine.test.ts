import { describe, expect, test } from 'vitest';
import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import MultiLineString from 'ol/geom/MultiLineString';
import Polygon from 'ol/geom/Polygon';
import type { State as RenderState } from 'ol/render';
import type { Coordinate } from '../types';
import { METEOROLOGICAL_TYPES } from '../../modules/meteorology/types';
import {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_AREA_Z_INDEX,
  METEOROLOGICAL_LABEL_Z_INDEX,
  METEOROLOGICAL_LINE_Z_INDEX,
  mergeMeteorologicalTheme,
  resolveLineDash,
} from '../../modules/meteorology/theme';
import {
  DEFAULT_CURVE_STEPS_PER_SEGMENT,
  DEFAULT_MAX_CURVE_VERTICES,
  findCurveSelfIntersections,
  generateCentripetalCatmullRomClosed,
  generateCentripetalCatmullRomOpen,
  hasCurveSelfIntersection,
} from '../../modules/meteorology/curve';
import {
  createLineHitDetectionRenderer,
  createLineSymbolRenderer,
  createMeteorologicalLineRenderers,
} from '../../modules/meteorology/lineEngine';
import {
  THUNDERSTORM_HIDE_AREA_CSS_PX2,
  THUNDERSTORM_LARGE_AREA_CSS_PX2,
  computeThunderstormAnchors,
  createThunderstormDecorationRenderers,
} from '../../modules/meteorology/thunderstorm';

describe('meteorology types and theme', () => {
  test('defines all 14 canonical PascalCase meteorological types', () => {
    expect(METEOROLOGICAL_TYPES).toEqual([
      'ColdFront',
      'WarmFront',
      'StationaryFront',
      'OccludedFront',
      'RidgeAxis',
      'TroughAxis',
      'ShearLine',
      'ConvergenceLine',
      'SquallLine',
      'JetAxis',
      'Streamline',
      'ThunderstormArea',
      'WeatherArea',
      'PrecipitationArea',
    ]);
  });

  test('provides spec-compliant default theme values and zIndex layering', () => {
    expect(METEOROLOGICAL_AREA_Z_INDEX).toBe(10);
    expect(METEOROLOGICAL_LINE_Z_INDEX).toBe(100);
    expect(METEOROLOGICAL_LABEL_Z_INDEX).toBe(200);

    expect(DEFAULT_METEOROLOGICAL_THEME.ColdFront).toMatchObject({
      color: '#2878c8',
      lineWidth: 4,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.WarmFront).toMatchObject({
      color: '#d84b45',
      lineWidth: 4,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.StationaryFront).toMatchObject({
      color: '#d84b45',
      secondaryColor: '#2878c8',
      lineWidth: 4,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.OccludedFront).toMatchObject({
      color: '#8547a8',
      lineWidth: 4,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.RidgeAxis).toMatchObject({
      color: '#ad7b32',
      lineWidth: 4.5,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.TroughAxis).toMatchObject({
      color: '#a66b35',
      lineWidth: 4.5,
      lineDash: [13, 9],
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.ShearLine).toMatchObject({
      color: '#465b70',
      lineWidth: 4,
      shearMode: 'ticks',
      doubleDashOffsetPx: 2.5,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.ConvergenceLine).toMatchObject({
      color: '#16846b',
      lineWidth: 4.2,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.SquallLine).toMatchObject({
      color: '#c83e45',
      lineWidth: 5,
      lineDash: [19, 9, 2, 9],
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.JetAxis).toMatchObject({
      color: '#7652a5',
      lineWidth: 8,
      labelOffsetY: -18,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.Streamline).toMatchObject({
      color: '#2878c8',
      lineWidth: 3.2,
      zIndex: 100,
    });
    expect(DEFAULT_METEOROLOGICAL_THEME.ThunderstormArea).toMatchObject({
      color: '#c65348',
      fillColor: 'rgba(239, 178, 168, 0.34)',
      lineWidth: 3,
      lineDash: [9, 5],
      zIndex: 10,
    });
  });

  test('merges partial theme overrides cleanly without mutating defaults or leaking arrays', () => {
    const customDash = [8, 4];
    const merged = mergeMeteorologicalTheme({
      ColdFront: { color: '#0055aa', lineWidth: undefined },
      ShearLine: { shearMode: 'double-dashed', doubleDashOffsetPx: 3.5, lineDash: customDash },
      JetAxis: { labelOffsetY: -24 },
    });

    expect(merged.ColdFront.color).toBe('#0055aa');
    expect(merged.ColdFront.lineWidth).toBe(4);
    expect(merged.ShearLine.shearMode).toBe('double-dashed');
    expect(merged.ShearLine.doubleDashOffsetPx).toBe(3.5);
    expect(merged.ShearLine.lineDash).toEqual([8, 4]);
    expect(merged.JetAxis.labelOffsetY).toBe(-24);

    // Mutating returned theme or input dash does not affect defaults or merged copy
    customDash.push(99);
    merged.TroughAxis.lineDash?.push(77);
    expect(merged.ShearLine.lineDash).toEqual([8, 4]);
    expect(DEFAULT_METEOROLOGICAL_THEME.ColdFront.color).toBe('#2878c8');
    expect(DEFAULT_METEOROLOGICAL_THEME.TroughAxis.lineDash).toEqual([13, 9]);
  });

  test('resolves line dash arrays for all meteorological line patterns', () => {
    expect(resolveLineDash('solid', [13, 9])).toBeUndefined();
    expect(resolveLineDash('dashed')).toEqual([13, 9]);
    expect(resolveLineDash('dash-dot')).toEqual([19, 9, 2, 9]);
    expect(resolveLineDash('dash-dot-dot')).toEqual([19, 8, 2, 7, 2, 8]);
    expect(resolveLineDash('double-dashed')).toEqual([12, 8]);
    expect(resolveLineDash(undefined, [9, 5])).toEqual([9, 5]);
  });
});

describe('centripetal Catmull-Rom curve kernel', () => {
  test('handles open curve edge cases, duplicate points, and 2-point fallback', () => {
    expect(DEFAULT_CURVE_STEPS_PER_SEGMENT).toBe(20);
    expect(DEFAULT_MAX_CURVE_VERTICES).toBe(2000);

    expect(generateCentripetalCatmullRomOpen([])).toEqual([]);
    expect(generateCentripetalCatmullRomOpen([[1, 2]])).toEqual([]);
    expect(
      generateCentripetalCatmullRomOpen([
        [0, 0],
        [10, 5],
      ]),
    ).toEqual([
      [0, 0],
      [10, 5],
    ]);

    // Consecutive duplicates within 1e-9 collapse safely without NaN
    expect(
      generateCentripetalCatmullRomOpen([
        [0, 0],
        [0, 0],
        [1e-10, 0],
        [10, 5],
        [10, 5],
      ]),
    ).toEqual([
      [0, 0],
      [10, 5],
    ]);

    // Non-finite coordinates are filtered safely
    expect(
      generateCentripetalCatmullRomOpen([
        [Number.NaN, 0],
        [0, 0],
        [Number.POSITIVE_INFINITY, 10],
        [10, 5],
      ]),
    ).toEqual([
      [0, 0],
      [10, 5],
    ]);
  });

  test('passes through all control points smoothly and stays symmetric on reversal', () => {
    const controls: Coordinate[] = [
      [0, 0],
      [20, 40],
      [60, 10],
      [100, 50],
    ];
    const curve = generateCentripetalCatmullRomOpen(controls);

    expect(curve).toHaveLength((controls.length - 1) * 20 + 1);
    curve.forEach(([x, y]) => {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    });

    // Exact interpolation of every control point
    controls.forEach((pt, idx) => {
      expect(curve[idx * 20][0]).toBeCloseTo(pt[0], 9);
      expect(curve[idx * 20][1]).toBeCloseTo(pt[1], 9);
    });

    // Reversal invariance: reversed controls produce identical geometry in reverse order
    const reversedCurve = generateCentripetalCatmullRomOpen(controls.slice().reverse());
    expect(reversedCurve).toHaveLength(curve.length);
    for (let i = 0; i < curve.length; i += 1) {
      const mirror = reversedCurve[curve.length - 1 - i];
      expect(mirror[0]).toBeCloseTo(curve[i][0], 6);
      expect(mirror[1]).toBeCloseTo(curve[i][1], 6);
    }

    // Non-uniform spacing does not produce cusp loops or wild overshoot (centripetal alpha = 0.5)
    const uneven = generateCentripetalCatmullRomOpen([
      [0, 0],
      [1, 0],
      [100, 0],
      [101, 50],
    ]);
    uneven.forEach(([x, y]) => {
      expect(x).toBeGreaterThan(-5);
      expect(x).toBeLessThan(105);
      expect(y).toBeGreaterThan(-15);
      expect(y).toBeLessThan(55);
    });
  });

  test('enforces the 2000 vertex hard cap on dense open and closed inputs', () => {
    const dense250: Coordinate[] = Array.from({ length: 250 }, (_, i) => [i * 10, Math.sin(i * 0.2) * 30]);
    const open250 = generateCentripetalCatmullRomOpen(dense250);
    expect(open250.length).toBeLessThanOrEqual(2000);
    expect(open250.length).toBeGreaterThan(250);
    expect(open250[0]).toEqual(dense250[0]);
    expect(open250[open250.length - 1]).toEqual(dense250[dense250.length - 1]);

    const dense2500: Coordinate[] = Array.from({ length: 2500 }, (_, i) => [i, Math.cos(i * 0.05) * 10]);
    const open2500 = generateCentripetalCatmullRomOpen(dense2500);
    expect(open2500.length).toBeLessThanOrEqual(2000);
    expect(open2500[0]).toEqual(dense2500[0]);
    expect(open2500[open2500.length - 1]).toEqual(dense2500[dense2500.length - 1]);

    const closed300: Coordinate[] = Array.from({ length: 300 }, (_, i) => {
      const a = (i / 300) * Math.PI * 2;
      return [Math.cos(a) * 100, Math.sin(a) * 100];
    });
    const closedResult = generateCentripetalCatmullRomClosed(closed300);
    expect(closedResult.length).toBeLessThanOrEqual(2000);
    expect(closedResult[0]).toEqual(closedResult[closedResult.length - 1]);
  });

  test('generates C1-continuous explicitly closed curves and detects self-intersections', () => {
    expect(generateCentripetalCatmullRomClosed([])).toEqual([]);
    expect(generateCentripetalCatmullRomClosed([[5, 5]])).toEqual([]);
    expect(
      generateCentripetalCatmullRomClosed([
        [0, 0],
        [20, 10],
      ]),
    ).toEqual([
      [0, 0],
      [20, 10],
      [0, 0],
    ]);

    const square: Coordinate[] = [
      [0, 0],
      [100, 0],
      [100, 100],
      [0, 100],
    ];
    const ring = generateCentripetalCatmullRomClosed(square);
    const ringWithClosingDup = generateCentripetalCatmullRomClosed([...square, [0, 0]]);
    expect(ring).toEqual(ringWithClosingDup);
    expect(ring).toHaveLength(square.length * 20 + 1);
    expect(ring[0]).toEqual(ring[ring.length - 1]);

    // Passes through all 4 vertices
    square.forEach((pt, idx) => {
      expect(ring[idx * 20][0]).toBeCloseTo(pt[0], 9);
      expect(ring[idx * 20][1]).toBeCloseTo(pt[1], 9);
    });

    // C1 seam continuity across ring[0]: seam corner matches interior corners identically
    // and converges to cosine 1.0 as step resolution increases
    const cornerCos = (pts: Coordinate[], idx: number) => {
      const prev = idx === 0 ? pts[pts.length - 2] : pts[idx - 1];
      const curr = pts[idx];
      const next = pts[idx + 1];
      const inDx = curr[0] - prev[0];
      const inDy = curr[1] - prev[1];
      const outDx = next[0] - curr[0];
      const outDy = next[1] - curr[1];
      return (inDx * outDx + inDy * outDy) / (Math.hypot(inDx, inDy) * Math.hypot(outDx, outDy));
    };
    expect(cornerCos(ring, 0)).toBeCloseTo(cornerCos(ring, 20), 10);
    const fineRing = generateCentripetalCatmullRomClosed(square, { stepsPerSegment: 100 });
    expect(cornerCos(fineRing, 0)).toBeGreaterThan(0.999);

    // Simple ring has no self-intersections
    expect(hasCurveSelfIntersection(ring, true)).toBe(false);
    expect(findCurveSelfIntersections(ring, true)).toEqual([]);

    // Figure-8 bowtie self-intersects
    const bowtie = generateCentripetalCatmullRomClosed([
      [0, 0],
      [100, 100],
      [100, 0],
      [0, 100],
    ]);
    expect(hasCurveSelfIntersection(bowtie, true)).toBe(true);
    expect(findCurveSelfIntersections(bowtie, true).length).toBeGreaterThan(0);
  });
});

interface RecordedPathCommand {
  type: 'moveTo' | 'lineTo' | 'arc' | 'closePath';
  x?: number;
  y?: number;
  radius?: number;
  startAngle?: number;
  endAngle?: number;
  anticlockwise?: boolean;
}

interface RecordedDrawOp {
  op: 'stroke' | 'fill' | 'clip';
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  lineDash: number[];
  path: RecordedPathCommand[];
}

interface CanvasStyleSnapshot {
  strokeStyle: string;
  fillStyle: string;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  lineDash: number[];
}

function createRecordingContext() {
  const ops: RecordedDrawOp[] = [];
  const stack: CanvasStyleSnapshot[] = [];
  let currentPath: RecordedPathCommand[] = [];
  let saveCount = 0;
  let restoreCount = 0;

  let state: CanvasStyleSnapshot = {
    strokeStyle: '#111111',
    fillStyle: '#222222',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDash: [3, 3],
  };

  const recordOp = (op: 'stroke' | 'fill' | 'clip') => {
    ops.push({
      op,
      strokeStyle: state.strokeStyle,
      fillStyle: state.fillStyle,
      lineWidth: state.lineWidth,
      lineCap: state.lineCap,
      lineJoin: state.lineJoin,
      lineDash: state.lineDash.slice(),
      path: currentPath.map((cmd) => ({ ...cmd })),
    });
  };

  const ctx = {
    get strokeStyle() {
      return state.strokeStyle;
    },
    set strokeStyle(v: string) {
      state.strokeStyle = v;
    },
    get fillStyle() {
      return state.fillStyle;
    },
    set fillStyle(v: string) {
      state.fillStyle = v;
    },
    get lineWidth() {
      return state.lineWidth;
    },
    set lineWidth(v: number) {
      state.lineWidth = v;
    },
    get lineCap() {
      return state.lineCap;
    },
    set lineCap(v: CanvasLineCap) {
      state.lineCap = v;
    },
    get lineJoin() {
      return state.lineJoin;
    },
    set lineJoin(v: CanvasLineJoin) {
      state.lineJoin = v;
    },
    save() {
      saveCount += 1;
      stack.push({ ...state, lineDash: state.lineDash.slice() });
    },
    restore() {
      restoreCount += 1;
      const popped = stack.pop();
      if (popped) {
        state = popped;
      }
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
    arc(x: number, y: number, radius: number, startAngle: number, endAngle: number, anticlockwise = false) {
      currentPath.push({ type: 'arc', x, y, radius, startAngle, endAngle, anticlockwise });
    },
    closePath() {
      currentPath.push({ type: 'closePath' });
    },
    setLineDash(dash: number[]) {
      state.lineDash = dash.slice();
    },
    getLineDash() {
      return state.lineDash.slice();
    },
    stroke() {
      recordOp('stroke');
    },
    fill() {
      recordOp('fill');
    },
    clip() {
      recordOp('clip');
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
      return stack.length;
    },
    get state() {
      return state;
    },
  };
}

function makeLineState(
  ctx: CanvasRenderingContext2D,
  geometry: LineString | MultiLineString,
  pixelRatio = 1,
  rotation = 0,
): RenderState {
  return {
    context: ctx,
    feature: new Feature(geometry),
    geometry,
    pixelRatio,
    resolution: 1,
    rotation,
  };
}

function rotatePoint(pt: Coordinate, angle: number): Coordinate {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [pt[0] * c - pt[1] * s, pt[0] * s + pt[1] * c];
}

function arcMidpoint(cmd: RecordedPathCommand): Coordinate {
  const x = cmd.x!;
  const y = cmd.y!;
  const r = cmd.radius!;
  const start = cmd.startAngle!;
  const midAngle = cmd.anticlockwise ? start - Math.PI / 2 : start + Math.PI / 2;
  return [x + r * Math.cos(midAngle), y + r * Math.sin(midAngle)];
}

function trianglePoints(op: RecordedDrawOp): Coordinate[] {
  return op.path
    .filter((cmd) => cmd.type === 'moveTo' || cmd.type === 'lineTo')
    .map((cmd) => [cmd.x!, cmd.y!] as Coordinate);
}

describe('screen-space line symbol engine: fronts and core invariants', () => {
  test('renders ColdFront blue line with triangles on left or right side and balances canvas state', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const geom = new LineString(coords);

    const recLeft = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSide: 'left' },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(coords, makeLineState(recLeft.ctx, geom, 1));
    expect(recLeft.saveCount).toBeGreaterThan(0);
    expect(recLeft.saveCount).toBe(recLeft.restoreCount);
    expect(recLeft.stackDepth).toBe(0);
    expect(recLeft.state.strokeStyle).toBe('#111111');
    expect(recLeft.state.lineDash).toEqual([3, 3]);

    const leftStrokes = recLeft.ops.filter((o) => o.op === 'stroke');
    const leftFills = recLeft.ops.filter((o) => o.op === 'fill');
    expect(leftStrokes).toHaveLength(1);
    expect(leftStrokes[0].strokeStyle).toBe('#2878c8');
    expect(leftStrokes[0].lineWidth).toBe(4);
    expect(leftFills.length).toBeGreaterThanOrEqual(4);
    leftFills.forEach((fill) => {
      expect(fill.fillStyle).toBe('#2878c8');
      const pts = trianglePoints(fill);
      expect(pts).toHaveLength(3);
      // Horizontal left-to-right line: screen left-handed normal points UP (y < 100)
      const apex = pts.reduce((best, p) => (Math.abs(p[1] - 100) > Math.abs(best[1] - 100) ? p : best), pts[0]);
      expect(apex[1]).toBeLessThan(95);
    });

    const recRight = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSide: 'right' },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(coords, makeLineState(recRight.ctx, geom, 1));
    const rightFills = recRight.ops.filter((o) => o.op === 'fill');
    expect(rightFills).toHaveLength(leftFills.length);
    rightFills.forEach((fill) => {
      const pts = trianglePoints(fill);
      const apex = pts.reduce((best, p) => (Math.abs(p[1] - 100) > Math.abs(best[1] - 100) ? p : best), pts[0]);
      expect(apex[1]).toBeGreaterThan(105);
    });
  });

  test('renders WarmFront red line with semicircles sweeping to left or right side', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const geom = new LineString(coords);

    const recLeft = createRecordingContext();
    createLineSymbolRenderer(
      'WarmFront',
      { symbolSide: 'left' },
      DEFAULT_METEOROLOGICAL_THEME.WarmFront,
    )(coords, makeLineState(recLeft.ctx, geom, 1));
    const leftFills = recLeft.ops.filter((o) => o.op === 'fill');
    expect(leftFills.length).toBeGreaterThanOrEqual(4);
    leftFills.forEach((fill) => {
      expect(fill.fillStyle).toBe('#d84b45');
      const arcCmd = fill.path.find((cmd) => cmd.type === 'arc');
      expect(arcCmd).toBeDefined();
      expect(arcCmd!.anticlockwise).toBe(true);
      expect(arcMidpoint(arcCmd!)[1]).toBeLessThan(95);
    });

    const recRight = createRecordingContext();
    createLineSymbolRenderer(
      'WarmFront',
      { symbolSide: 'right' },
      DEFAULT_METEOROLOGICAL_THEME.WarmFront,
    )(coords, makeLineState(recRight.ctx, geom, 1));
    const rightFills = recRight.ops.filter((o) => o.op === 'fill');
    expect(rightFills).toHaveLength(leftFills.length);
    rightFills.forEach((fill) => {
      const arcCmd = fill.path.find((cmd) => cmd.type === 'arc');
      expect(arcCmd).toBeDefined();
      expect(arcCmd!.anticlockwise).toBe(false);
      expect(arcMidpoint(arcCmd!)[1]).toBeGreaterThan(105);
    });
  });

  test('renders StationaryFront with exact midpoint color segments, symbolSide anchored to warm semicircle, and zero overhang', () => {
    const lengths = [120, 200, 217, 350];
    const endMargin = DEFAULT_METEOROLOGICAL_THEME.StationaryFront.endMarginPx ?? 14;

    lengths.forEach((length) => {
      const coords: Coordinate[] = [
        [0, 100],
        [length, 100],
      ];
      const geom = new LineString(coords);

      ([0, 1] as const).forEach((phase) => {
        (['left', 'right'] as const).forEach((symbolSide) => {
          const rec = createRecordingContext();
          createLineSymbolRenderer(
            'StationaryFront',
            { symbolSide, phase },
            DEFAULT_METEOROLOGICAL_THEME.StationaryFront,
          )(coords, makeLineState(rec.ctx, geom, 1));

          const strokes = rec.ops.filter((o) => o.op === 'stroke');
          const fills = rec.ops.filter((o) => o.op === 'fill');
          expect(strokes.length).toBe(fills.length);
          expect(strokes.length).toBeGreaterThanOrEqual(2);

          // Base segments partition [0, length] contiguously with butt caps
          let prevEnd = 0;
          const segBounds: Array<[number, number, string]> = [];
          strokes.forEach((s, idx) => {
            expect(s.lineCap).toBe('butt');
            const pts = s.path.filter((c) => c.type === 'moveTo' || c.type === 'lineTo').map((c) => c.x!);
            const segStart = Math.min(...pts);
            const segEnd = Math.max(...pts);
            expect(segStart).toBeCloseTo(prevEnd, 6);
            prevEnd = segEnd;
            const expectedColor = (idx + phase) % 2 === 0 ? '#d84b45' : '#2878c8';
            expect(s.strokeStyle).toBe(expectedColor);
            segBounds.push([segStart, segEnd, s.strokeStyle]);
          });
          expect(prevEnd).toBeCloseTo(length, 6);

          // Every symbol matches its segment color, stays strictly within its segment and end margins,
          // and warm semicircles stay on symbolSide while cold triangles stay on the opposite side
          const centers: number[] = [];
          fills.forEach((fill, idx) => {
            const [segStart, segEnd, segColor] = segBounds[idx];
            const isWarm = (idx + phase) % 2 === 0;
            expect(fill.fillStyle).toBe(segColor);

            if (isWarm) {
              const arcCmd = fill.path.find((c) => c.type === 'arc')!;
              expect(arcCmd).toBeDefined();
              const cx = arcCmd.x!;
              const r = arcCmd.radius!;
              centers.push(cx);
              expect(cx - r).toBeGreaterThanOrEqual(segStart - 1e-6);
              expect(cx + r).toBeLessThanOrEqual(segEnd + 1e-6);
              expect(cx - r).toBeGreaterThanOrEqual(endMargin - 1e-6);
              expect(cx + r).toBeLessThanOrEqual(length - endMargin + 1e-6);
              const midY = arcMidpoint(arcCmd)[1];
              if (symbolSide === 'left') expect(midY).toBeLessThan(100);
              else expect(midY).toBeGreaterThan(100);
            } else {
              const pts = trianglePoints(fill);
              expect(pts).toHaveLength(3);
              const xs = pts.map((p) => p[0]);
              const minX = Math.min(...xs);
              const maxX = Math.max(...xs);
              const cx = (minX + maxX) / 2;
              centers.push(cx);
              expect(minX).toBeGreaterThanOrEqual(segStart - 1e-6);
              expect(maxX).toBeLessThanOrEqual(segEnd + 1e-6);
              expect(minX).toBeGreaterThanOrEqual(endMargin - 1e-6);
              expect(maxX).toBeLessThanOrEqual(length - endMargin + 1e-6);
              const apex = pts.reduce((best, p) => (Math.abs(p[1] - 100) > Math.abs(best[1] - 100) ? p : best), pts[0]);
              if (symbolSide === 'left') expect(apex[1]).toBeGreaterThan(100);
              else expect(apex[1]).toBeLessThan(100);
            }
          });

          // Exact midpoint segmentation check between consecutive symbols
          for (let i = 0; i < centers.length - 1; i += 1) {
            expect(segBounds[i][1]).toBeCloseTo((centers[i] + centers[i + 1]) / 2, 6);
          }
        });
      });
    });
  });

  test('renders OccludedFront with purple same-side alternating semicircle and triangle', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [220, 100],
    ];
    const geom = new LineString(coords);

    const rec = createRecordingContext();
    createLineSymbolRenderer(
      'OccludedFront',
      { symbolSide: 'right', phase: 1 },
      DEFAULT_METEOROLOGICAL_THEME.OccludedFront,
    )(coords, makeLineState(rec.ctx, geom, 1));
    const strokes = rec.ops.filter((o) => o.op === 'stroke');
    const fills = rec.ops.filter((o) => o.op === 'fill');
    expect(strokes).toHaveLength(1);
    expect(strokes[0].strokeStyle).toBe('#8547a8');
    expect(fills.length).toBeGreaterThanOrEqual(4);

    fills.forEach((fill, idx) => {
      expect(fill.fillStyle).toBe('#8547a8');
      const arcCmd = fill.path.find((c) => c.type === 'arc');
      if (idx % 2 === 0) {
        // phase 1 starts with triangle on right side (y > 100)
        expect(arcCmd).toBeUndefined();
        const pts = trianglePoints(fill);
        const apex = pts.reduce((best, p) => (Math.abs(p[1] - 100) > Math.abs(best[1] - 100) ? p : best), pts[0]);
        expect(apex[1]).toBeGreaterThan(100);
      } else {
        // semicircle on same right side (y > 100)
        expect(arcCmd).toBeDefined();
        expect(arcMidpoint(arcCmd!)[1]).toBeGreaterThan(100);
      }
    });
  });

  test('degrades short lines to base line only and enforces sharp-bend minimum spacing floor', () => {
    const shortCoords: Coordinate[] = [
      [0, 100],
      [30, 100],
    ];
    const shortGeom = new LineString(shortCoords);

    (['ColdFront', 'WarmFront', 'StationaryFront', 'OccludedFront'] as const).forEach((type) => {
      const rec = createRecordingContext();
      createLineSymbolRenderer(
        type,
        {},
        DEFAULT_METEOROLOGICAL_THEME[type],
      )(shortCoords, makeLineState(rec.ctx, shortGeom, 1));
      expect(rec.ops.filter((o) => o.op === 'stroke')).toHaveLength(1);
      expect(rec.ops.filter((o) => o.op === 'fill')).toHaveLength(0);
    });

    // Sharp-bend minimum spacing floor: Math.max(symbolSpacingPx, symbolWidth * 1.4)
    const longCoords: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const recTight = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSpacingPx: 4, symbolSizePx: 14 },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(longCoords, makeLineState(recTight.ctx, new LineString(longCoords), 1));
    const fills = recTight.ops.filter((o) => o.op === 'fill');
    const centers = fills.map((fill) => {
      const xs = trianglePoints(fill).map((p) => p[0]);
      return (Math.min(...xs) + Math.max(...xs)) / 2;
    });
    expect(centers.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < centers.length; i += 1) {
      expect(centers[i] - centers[i - 1]).toBeGreaterThanOrEqual(14 * 1.4 - 1e-6);
    }

    // Hairpin sharp bend never yields NaN coordinates
    const hairpin: Coordinate[] = [
      [0, 0],
      [100, 0],
      [100, 2],
      [0, 2],
    ];
    const recHairpin = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      {},
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(hairpin, makeLineState(recHairpin.ctx, new LineString(hairpin), 1));
    recHairpin.ops.forEach((op) => {
      op.path.forEach((cmd) => {
        if (cmd.x !== undefined) expect(Number.isFinite(cmd.x)).toBe(true);
        if (cmd.y !== undefined) expect(Number.isFinite(cmd.y)).toBe(true);
      });
    });

    // Short-line fallback vs large symbolSpacingPx: 60px line with 120px spacing degrades to base line only
    const sixtyPx: Coordinate[] = [
      [0, 100],
      [60, 100],
    ];
    const recLargeSpacing = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSpacingPx: 120 },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(sixtyPx, makeLineState(recLargeSpacing.ctx, new LineString(sixtyPx), 1));
    expect(recLargeSpacing.ops.filter((o) => o.op === 'stroke')).toHaveLength(1);
    expect(recLargeSpacing.ops.filter((o) => o.op === 'fill')).toHaveLength(0);

    // At exactly 120px length with 120px spacing, one centered symbol fits cleanly
    const oneTwentyPx: Coordinate[] = [
      [0, 100],
      [120, 100],
    ];
    const recExactSpacing = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { symbolSpacingPx: 120 },
      DEFAULT_METEOROLOGICAL_THEME.ColdFront,
    )(oneTwentyPx, makeLineState(recExactSpacing.ctx, new LineString(oneTwentyPx), 1));
    expect(recExactSpacing.ops.filter((o) => o.op === 'stroke')).toHaveLength(1);
    expect(recExactSpacing.ops.filter((o) => o.op === 'fill')).toHaveLength(1);
  });

  test('respects custom MeteorologicalTheme.lineDash on line-symbol types while keeping ShearLine ticks solid by default', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const geom = new LineString(coords);
    const customTheme = mergeMeteorologicalTheme({
      ColdFront: { lineDash: [10, 6] },
      ConvergenceLine: { lineDash: [8, 4, 2, 4] },
    });

    const recCold = createRecordingContext();
    createLineSymbolRenderer('ColdFront', {}, customTheme.ColdFront)(coords, makeLineState(recCold.ctx, geom, 1));
    expect(recCold.ops.find((o) => o.op === 'stroke')?.lineDash).toEqual([10, 6]);

    // Explicit linePattern: 'solid' overrides custom theme.lineDash back to solid
    const recColdSolid = createRecordingContext();
    createLineSymbolRenderer(
      'ColdFront',
      { linePattern: 'solid' },
      customTheme.ColdFront,
    )(coords, makeLineState(recColdSolid.ctx, geom, 1));
    expect(recColdSolid.ops.find((o) => o.op === 'stroke')?.lineDash).toEqual([]);

    const recConv = createRecordingContext();
    createLineSymbolRenderer(
      'ConvergenceLine',
      { showConvergenceCue: true },
      customTheme.ConvergenceLine,
    )(coords, makeLineState(recConv.ctx, geom, 1));
    expect(recConv.ops.find((o) => o.op === 'stroke')?.lineDash).toEqual([8, 4, 2, 4]);

    // ShearLine in default ticks mode ignores theme.lineDash (reserved for double-dashed mode)
    const recShear = createRecordingContext();
    createLineSymbolRenderer(
      'ShearLine',
      {},
      DEFAULT_METEOROLOGICAL_THEME.ShearLine,
    )(coords, makeLineState(recShear.ctx, geom, 1));
    expect(recShear.ops.find((o) => o.op === 'stroke')?.lineDash).toEqual([]);
  });

  test('scales all physical pixel dimensions by pixelRatio, follows map rotation, and resets per MultiLineString part', () => {
    const coords1x: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const coords2x: Coordinate[] = [
      [0, 200],
      [400, 200],
    ];

    const rec1x = createRecordingContext();
    createLineSymbolRenderer(
      'WarmFront',
      {},
      DEFAULT_METEOROLOGICAL_THEME.WarmFront,
    )(coords1x, makeLineState(rec1x.ctx, new LineString(coords1x), 1));
    const rec2x = createRecordingContext();
    createLineSymbolRenderer(
      'WarmFront',
      {},
      DEFAULT_METEOROLOGICAL_THEME.WarmFront,
    )(coords2x, makeLineState(rec2x.ctx, new LineString(coords2x), 2));

    const fills1x = rec1x.ops.filter((o) => o.op === 'fill');
    const fills2x = rec2x.ops.filter((o) => o.op === 'fill');
    expect(fills2x).toHaveLength(fills1x.length);
    expect(rec2x.ops.find((o) => o.op === 'stroke')!.lineWidth).toBe(
      rec1x.ops.find((o) => o.op === 'stroke')!.lineWidth * 2,
    );
    const arc1 = fills1x[0].path.find((c) => c.type === 'arc')!;
    const arc2 = fills2x[0].path.find((c) => c.type === 'arc')!;
    expect(arc2.radius).toBeCloseTo(arc1.radius! * 2, 6);
    expect(arc2.x).toBeCloseTo(arc1.x! * 2, 6);

    // View rotation 0.5 rad and PI: symbol apex aligns with rotated left-handed normal (sin θ, -cos θ)
    [0.5, Math.PI].forEach((angle) => {
      const rotCoords: Coordinate[] = [rotatePoint([0, 0], angle), rotatePoint([200, 0], angle)];
      const recRot = createRecordingContext();
      createLineSymbolRenderer(
        'ColdFront',
        { symbolSide: 'left' },
        DEFAULT_METEOROLOGICAL_THEME.ColdFront,
      )(rotCoords, makeLineState(recRot.ctx, new LineString(rotCoords), 1, angle));
      const fills = recRot.ops.filter((o) => o.op === 'fill');
      expect(fills.length).toBeGreaterThanOrEqual(4);
      const expectedNx = Math.sin(angle);
      const expectedNy = -Math.cos(angle);
      fills.forEach((fill) => {
        const [b1, tip, b2] = trianglePoints(fill);
        const midX = (b1[0] + b2[0]) / 2;
        const midY = (b1[1] + b2[1]) / 2;
        const vx = tip[0] - midX;
        const vy = tip[1] - midY;
        const len = Math.hypot(vx, vy);
        expect(vx / len).toBeCloseTo(expectedNx, 5);
        expect(vy / len).toBeCloseTo(expectedNy, 5);
      });
    });

    // MultiLineString resets arc length and phase independently per part
    const multiCoords: Coordinate[][] = [
      [
        [0, 50],
        [150, 50],
      ],
      [
        [0, 150],
        [150, 150],
      ],
    ];
    const multiGeom = new MultiLineString(multiCoords);
    const recMulti = createRecordingContext();
    createLineSymbolRenderer(
      'StationaryFront',
      { phase: 0 },
      DEFAULT_METEOROLOGICAL_THEME.StationaryFront,
    )(multiCoords, makeLineState(recMulti.ctx, multiGeom, 1));
    const multiFills = recMulti.ops.filter((o) => o.op === 'fill');
    const part1Fills = multiFills.filter((f) => {
      const cmd = f.path.find((c) => c.y !== undefined)!;
      return cmd.y! < 100;
    });
    const part2Fills = multiFills.filter((f) => {
      const cmd = f.path.find((c) => c.y !== undefined)!;
      return cmd.y! > 100;
    });
    expect(part1Fills.length).toBeGreaterThanOrEqual(2);
    expect(part2Fills).toHaveLength(part1Fills.length);
    // Both parts start at phase 0 -> warm red semicircle first!
    expect(part1Fills[0].fillStyle).toBe('#d84b45');
    expect(part2Fills[0].fillStyle).toBe('#d84b45');
    expect(part1Fills[0].path.some((c) => c.type === 'arc')).toBe(true);
    expect(part2Fills[0].path.some((c) => c.type === 'arc')).toBe(true);
  });
});

describe('screen-space line symbol engine: shear, convergence, jet/streamline, and hit detection', () => {
  test('renders ShearLine symmetric crossing ticks perpendicular to local tangent and invariant to symbolSide', () => {
    const diag: Coordinate[] = [
      [0, 0],
      [160, 120],
    ];
    const geom = new LineString(diag);
    const tx = 160 / 200;
    const ty = 120 / 200;

    const recA = createRecordingContext();
    createLineSymbolRenderer(
      'ShearLine',
      { symbolSide: 'left' },
      DEFAULT_METEOROLOGICAL_THEME.ShearLine,
    )(diag, makeLineState(recA.ctx, geom, 1));
    const recB = createRecordingContext();
    createLineSymbolRenderer(
      'ShearLine',
      { symbolSide: 'right' },
      DEFAULT_METEOROLOGICAL_THEME.ShearLine,
    )(diag, makeLineState(recB.ctx, geom, 1));

    expect(recA.ops).toEqual(recB.ops);
    const strokes = recA.ops.filter((o) => o.op === 'stroke');
    expect(strokes.length).toBeGreaterThanOrEqual(5);
    expect(strokes[0].strokeStyle).toBe('#465b70');
    expect(strokes[0].lineWidth).toBe(4);

    const ticks = strokes.slice(1);
    ticks.forEach((tick) => {
      expect(tick.lineWidth).toBe(3);
      const pts = tick.path
        .filter((c) => c.type === 'moveTo' || c.type === 'lineTo')
        .map((c) => [c.x!, c.y!] as Coordinate);
      expect(pts).toHaveLength(2);
      const [p1, p2] = pts;
      const midX = (p1[0] + p2[0]) / 2;
      const midY = (p1[1] + p2[1]) / 2;
      // Midpoint lies on the line y = (3/4)x
      expect(midY).toBeCloseTo(midX * 0.75, 5);
      // Tick vector is orthogonal to tangent (tx, ty)
      const vx = p2[0] - p1[0];
      const vy = p2[1] - p1[1];
      const len = Math.hypot(vx, vy);
      expect(len).toBeGreaterThan(10);
      expect(Math.abs((vx / len) * tx + (vy / len) * ty)).toBeLessThan(1e-5);
    });
  });

  test('renders ShearLine double-dashed mode with screen-offset parallel dashed polylines scaled by pixelRatio', () => {
    const coords1x: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const coords2x: Coordinate[] = [
      [0, 200],
      [400, 200],
    ];
    const doubleTheme = {
      ...DEFAULT_METEOROLOGICAL_THEME.ShearLine,
      shearMode: 'double-dashed' as const,
      doubleDashOffsetPx: 2.5,
    };

    const rec1x = createRecordingContext();
    createLineSymbolRenderer(
      'ShearLine',
      {},
      doubleTheme,
    )(coords1x, makeLineState(rec1x.ctx, new LineString(coords1x), 1));
    const strokes1x = rec1x.ops.filter((o) => o.op === 'stroke');
    expect(strokes1x).toHaveLength(2);
    expect(rec1x.ops.filter((o) => o.op === 'fill')).toHaveLength(0);
    const ys1x = strokes1x.map((s) => s.path.find((c) => c.type === 'moveTo')!.y!).sort((a, b) => a - b);
    expect(ys1x[0]).toBeCloseTo(97.5, 5);
    expect(ys1x[1]).toBeCloseTo(102.5, 5);
    expect(strokes1x[0].lineDash).toEqual([12, 8]);

    // Also works via params.linePattern: 'double-dashed' at DPR 2
    const rec2x = createRecordingContext();
    createLineSymbolRenderer(
      'ShearLine',
      { linePattern: 'double-dashed' },
      DEFAULT_METEOROLOGICAL_THEME.ShearLine,
    )(coords2x, makeLineState(rec2x.ctx, new LineString(coords2x), 2));
    const strokes2x = rec2x.ops.filter((o) => o.op === 'stroke');
    expect(strokes2x).toHaveLength(2);
    const ys2x = strokes2x.map((s) => s.path.find((c) => c.type === 'moveTo')!.y!).sort((a, b) => a - b);
    expect(ys2x[0]).toBeCloseTo(195, 5);
    expect(ys2x[1]).toBeCloseTo(205, 5);
    expect(strokes2x[0].lineDash).toEqual([24, 16]);

    // Sharp bent polyline stays finite without miter explosion
    const bent: Coordinate[] = [
      [0, 0],
      [100, 0],
      [100, 100],
    ];
    const recBent = createRecordingContext();
    createLineSymbolRenderer('ShearLine', {}, doubleTheme)(bent, makeLineState(recBent.ctx, new LineString(bent), 1));
    expect(recBent.ops.filter((o) => o.op === 'stroke')).toHaveLength(2);
    recBent.ops.forEach((o) => {
      o.path.forEach((c) => {
        if (c.x !== undefined) expect(Number.isFinite(c.x)).toBe(true);
        if (c.y !== undefined) expect(Number.isFinite(c.y)).toBe(true);
      });
    });
  });

  test('renders ConvergenceLine paired inward arrows touching boundary centerline and degrades when cue is disabled', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const geom = new LineString(coords);

    const rec = createRecordingContext();
    createLineSymbolRenderer(
      'ConvergenceLine',
      { showConvergenceCue: true },
      DEFAULT_METEOROLOGICAL_THEME.ConvergenceLine,
    )(coords, makeLineState(rec.ctx, geom, 1));
    const fills = rec.ops.filter((o) => o.op === 'fill');
    expect(fills.length).toBeGreaterThanOrEqual(6);
    expect(fills.length % 2).toBe(0);

    let aboveCount = 0;
    let belowCount = 0;
    fills.forEach((fill) => {
      expect(fill.fillStyle).toBe('#16846b');
      const pts = trianglePoints(fill);
      expect(pts).toHaveLength(3);
      // Tip vertex touches y === 100 directly
      const touching = pts.filter((p) => Math.abs(p[1] - 100) < 1e-6);
      expect(touching).toHaveLength(1);
      const others = pts.filter((p) => Math.abs(p[1] - 100) >= 1e-6);
      expect(others).toHaveLength(2);
      if (others[0][1] < 100 && others[1][1] < 100) aboveCount += 1;
      else if (others[0][1] > 100 && others[1][1] > 100) belowCount += 1;
    });
    expect(aboveCount).toBe(belowCount);
    expect(aboveCount).toBe(fills.length / 2);

    // Disabled convergence cue degrades to base line only
    const recOff = createRecordingContext();
    createLineSymbolRenderer(
      'ConvergenceLine',
      { showConvergenceCue: false },
      DEFAULT_METEOROLOGICAL_THEME.ConvergenceLine,
    )(coords, makeLineState(recOff.ctx, geom, 1));
    expect(recOff.ops.filter((o) => o.op === 'stroke')).toHaveLength(1);
    expect(recOff.ops.filter((o) => o.op === 'fill')).toHaveLength(0);
  });

  test('renders JetAxis and Streamline inline tangent arrows respecting flowDirection without mutating geometry', () => {
    const diag: Coordinate[] = [
      [0, 0],
      [200, 150],
    ];
    const geom = new LineString(diag);
    const tx = 0.8;
    const ty = 0.6;

    (['JetAxis', 'Streamline'] as const).forEach((type) => {
      const recFwd = createRecordingContext();
      createLineSymbolRenderer(
        type,
        { flowDirection: 'forward' },
        DEFAULT_METEOROLOGICAL_THEME[type],
      )(diag, makeLineState(recFwd.ctx, geom, 1));
      const recRev = createRecordingContext();
      createLineSymbolRenderer(
        type,
        { flowDirection: 'reverse' },
        DEFAULT_METEOROLOGICAL_THEME[type],
      )(diag, makeLineState(recRev.ctx, geom, 1));

      const fwdFills = recFwd.ops.filter((o) => o.op === 'fill');
      const revFills = recRev.ops.filter((o) => o.op === 'fill');
      expect(fwdFills.length).toBeGreaterThanOrEqual(3);
      expect(revFills).toHaveLength(fwdFills.length);

      // Tip is first vertex (moveTo); centroid of back vertices lies behind tip along flow direction
      const checkDirection = (fill: RecordedDrawOp, expectedSign: number) => {
        const pts = trianglePoints(fill);
        expect(pts.length).toBeGreaterThanOrEqual(3);
        const tip = pts[0];
        let meanX = 0;
        let meanY = 0;
        for (let i = 1; i < pts.length; i += 1) {
          meanX += pts[i][0];
          meanY += pts[i][1];
        }
        meanX /= pts.length - 1;
        meanY /= pts.length - 1;
        const vx = tip[0] - meanX;
        const vy = tip[1] - meanY;
        const len = Math.hypot(vx, vy);
        expect((vx / len) * tx + (vy / len) * ty).toBeCloseTo(expectedSign, 5);
      };

      fwdFills.forEach((f) => checkDirection(f, 1));
      revFills.forEach((f) => checkDirection(f, -1));
    });
  });

  test('provides simplified wide-stroke hitDetectionRenderer scaled by pixelRatio without symbol rendering', () => {
    const coords: Coordinate[] = [
      [0, 100],
      [200, 100],
    ];
    const geom = new LineString(coords);

    const { hitDetectionRenderer: thinHit } = createMeteorologicalLineRenderers(
      'Streamline',
      {},
      DEFAULT_METEOROLOGICAL_THEME.Streamline,
    );
    // Streamline: lineWidth 3.2, symbolSizePx 12 -> Math.max(14, 13.2, 12*2 + 3.2) = 27.2 CSS px
    const expectedStreamlineHitCss = Math.max(
      14,
      DEFAULT_METEOROLOGICAL_THEME.Streamline.lineWidth + 10,
      (DEFAULT_METEOROLOGICAL_THEME.Streamline.symbolSizePx ?? 0) * 2 +
        DEFAULT_METEOROLOGICAL_THEME.Streamline.lineWidth,
    );
    const recThin1x = createRecordingContext();
    thinHit(coords, makeLineState(recThin1x.ctx, geom, 1));
    expect(recThin1x.saveCount).toBe(recThin1x.restoreCount);
    expect(recThin1x.ops).toHaveLength(1);
    expect(recThin1x.ops[0].op).toBe('stroke');
    expect(recThin1x.ops[0].lineWidth).toBeCloseTo(expectedStreamlineHitCss, 6);
    expect(recThin1x.ops[0].lineDash).toEqual([]);

    const recThin2x = createRecordingContext();
    thinHit(coords, makeLineState(recThin2x.ctx, geom, 2));
    expect(recThin2x.ops[0].lineWidth).toBeCloseTo(expectedStreamlineHitCss * 2, 6);

    const jetHit = createLineHitDetectionRenderer(8);
    const recJet = createRecordingContext();
    jetHit(coords, makeLineState(recJet.ctx, geom, 1));
    expect(recJet.ops).toHaveLength(1);
    expect(recJet.ops[0].lineWidth).toBe(18);

    // MultiLineString hit detection strokes each part with zero fills
    const multiCoords: Coordinate[][] = [
      [
        [0, 0],
        [50, 0],
      ],
      [
        [0, 50],
        [50, 50],
      ],
    ];
    const recMulti = createRecordingContext();
    jetHit(multiCoords, makeLineState(recMulti.ctx, new MultiLineString(multiCoords), 1));
    expect(recMulti.ops).toHaveLength(2);
    expect(recMulti.ops.every((o) => o.op === 'stroke')).toBe(true);
  });
});

function makeRectRings(x0: number, y0: number, w: number, h: number): Coordinate[][] {
  return [
    [
      [x0, y0],
      [x0 + w, y0],
      [x0 + w, y0 + h],
      [x0, y0 + h],
      [x0, y0],
    ],
  ];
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

describe('thunderstorm interior anchors, area tiering, and clipped lightning renderer', () => {
  test('tiers anchors by CSS bbox area (0 / 1 / up to 3) consistently across DPR 1 and DPR 2', () => {
    expect(THUNDERSTORM_HIDE_AREA_CSS_PX2).toBe(1800);
    expect(THUNDERSTORM_LARGE_AREA_CSS_PX2).toBeGreaterThan(THUNDERSTORM_HIDE_AREA_CSS_PX2);

    // Small: 30x40 = 1200 CSS px² (< 1800) -> hidden
    const small1x = makeRectRings(0, 0, 30, 40);
    const small2x = makeRectRings(0, 0, 60, 80);
    expect(computeThunderstormAnchors(small1x, 1)).toEqual({ tier: 'hidden', bboxAreaCss: 1200, anchors: [] });
    expect(computeThunderstormAnchors(small2x, 2)).toEqual({ tier: 'hidden', bboxAreaCss: 1200, anchors: [] });

    const { renderer } = createThunderstormDecorationRenderers({}, DEFAULT_METEOROLOGICAL_THEME.ThunderstormArea);
    const recSmall = createRecordingContext();
    renderer(small1x, makePolyState(recSmall.ctx, small1x, 1));
    expect(recSmall.ops).toHaveLength(0);

    // Medium: 80x80 = 6400 CSS px² -> 1 primary interior anchor + ctx.clip()
    const med1x = makeRectRings(0, 0, 80, 80);
    const med2x = makeRectRings(0, 0, 160, 160);
    const medRes1x = computeThunderstormAnchors(med1x, 1);
    const medRes2x = computeThunderstormAnchors(med2x, 2);
    expect(medRes1x.tier).toBe('medium');
    expect(medRes1x.anchors).toHaveLength(1);
    expect(medRes1x.anchors[0][0]).toBeCloseTo(40, 5);
    expect(medRes1x.anchors[0][1]).toBeCloseTo(40, 5);
    expect(medRes2x.tier).toBe('medium');
    expect(medRes2x.anchors).toHaveLength(1);
    expect(medRes2x.anchors[0][0]).toBeCloseTo(80, 5);
    expect(medRes2x.anchors[0][1]).toBeCloseTo(80, 5);

    const recMed = createRecordingContext();
    renderer(med1x, makePolyState(recMed.ctx, med1x, 1));
    expect(recMed.saveCount).toBeGreaterThan(0);
    expect(recMed.saveCount).toBe(recMed.restoreCount);
    expect(recMed.stackDepth).toBe(0);
    expect(recMed.ops[0].op).toBe('clip');
    expect(recMed.ops.filter((o) => o.op === 'fill')).toHaveLength(1);

    // Large: 300x200 = 60000 CSS px² -> up to 3 anchors scaled cleanly by DPR
    const large1x = makeRectRings(0, 0, 300, 200);
    const large2x = makeRectRings(0, 0, 600, 400);
    const largeRes1x = computeThunderstormAnchors(large1x, 1, 24);
    const largeRes2x = computeThunderstormAnchors(large2x, 2, 24);
    expect(largeRes1x.tier).toBe('large');
    expect(largeRes1x.anchors).toHaveLength(3);
    expect(largeRes2x.tier).toBe('large');
    expect(largeRes2x.anchors).toHaveLength(3);
    for (let i = 0; i < 3; i += 1) {
      expect(largeRes2x.anchors[i][0]).toBeCloseTo(largeRes1x.anchors[i][0] * 2, 5);
      expect(largeRes2x.anchors[i][1]).toBeCloseTo(largeRes1x.anchors[i][1] * 2, 5);
    }

    const recLarge = createRecordingContext();
    renderer(large1x, makePolyState(recLarge.ctx, large1x, 1));
    expect(recLarge.ops.filter((o) => o.op === 'clip')).toHaveLength(1);
    expect(recLarge.ops.filter((o) => o.op === 'fill')).toHaveLength(3);
  });

  test('keeps all anchors strictly inside concave polygons and translation-stable when panning', () => {
    // Large C-shaped concave polygon with an empty notch in the right-middle
    const concaveRing: Coordinate[] = [
      [0, 0],
      [260, 0],
      [260, 60],
      [70, 60],
      [70, 180],
      [260, 180],
      [260, 240],
      [0, 240],
      [0, 0],
    ];
    const poly = new Polygon([concaveRing]);
    const res = computeThunderstormAnchors([concaveRing], 1, 24);
    expect(res.tier).toBe('large');
    expect(res.anchors.length).toBeGreaterThanOrEqual(1);
    expect(res.anchors.length).toBeLessThanOrEqual(3);
    res.anchors.forEach((anchor) => {
      expect(poly.intersectsCoordinate(anchor)).toBe(true);
    });

    // Panning by (+137.5, -84.25) shifts every anchor by exact (+137.5, -84.25)
    const dx = 137.5;
    const dy = -84.25;
    const shiftedRing: Coordinate[] = concaveRing.map(([x, y]) => [x + dx, y + dy]);
    const shiftedRes = computeThunderstormAnchors([shiftedRing], 1, 24);
    expect(shiftedRes.anchors).toHaveLength(res.anchors.length);
    for (let i = 0; i < res.anchors.length; i += 1) {
      expect(shiftedRes.anchors[i][0]).toBeCloseTo(res.anchors[i][0] + dx, 6);
      expect(shiftedRes.anchors[i][1]).toBeCloseTo(res.anchors[i][1] + dy, 6);
    }
  });

  test('respects showDecorations: false, handles degenerate rings safely, and uses no-op hitDetectionRenderer', () => {
    const large = makeRectRings(0, 0, 300, 200);
    const { renderer: disabledRenderer } = createThunderstormDecorationRenderers(
      { showDecorations: false },
      DEFAULT_METEOROLOGICAL_THEME.ThunderstormArea,
    );
    const recOff = createRecordingContext();
    disabledRenderer(large, makePolyState(recOff.ctx, large, 1));
    expect(recOff.ops).toHaveLength(0);

    const { renderer, hitDetectionRenderer } = createThunderstormDecorationRenderers(
      {},
      DEFAULT_METEOROLOGICAL_THEME.ThunderstormArea,
    );
    // Degenerate zero-area collinear ring produces zero anchors and zero draw calls
    const degenerate: Coordinate[][] = [
      [
        [0, 0],
        [100, 0],
        [200, 0],
        [0, 0],
      ],
    ];
    expect(computeThunderstormAnchors(degenerate, 1).anchors).toEqual([]);
    const recDeg = createRecordingContext();
    renderer(degenerate, makePolyState(recDeg.ctx, degenerate, 1));
    expect(recDeg.ops).toHaveLength(0);

    // No-op hitDetectionRenderer avoids redundant work (native Fill+Stroke handles polygon hits)
    const recHit = createRecordingContext();
    hitDetectionRenderer(large, makePolyState(recHit.ctx, large, 1));
    expect(recHit.ops).toHaveLength(0);
  });
});
