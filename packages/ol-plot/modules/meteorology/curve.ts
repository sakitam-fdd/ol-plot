import { selfIntersections } from '../../src/core/gis';
import type { Coordinate } from '../../src/types';

export const DEFAULT_CURVE_STEPS_PER_SEGMENT = 20;
export const DEFAULT_MAX_CURVE_VERTICES = 2000;

const DUPLICATE_EPSILON = 1e-9;
const KNOT_EPSILON = 1e-12;
const CATMULL_ROM_ALPHA = 0.5;

export interface CatmullRomOptions {
  stepsPerSegment?: number;
  maxVertices?: number;
  /**
   * Unwrap consecutive longitudes across the ±180° antimeridian before spline interpolation.
   * Defaults to auto-detection for EPSG:4326 lon/lat inputs (`|lon| <= 180`, `|lat| <= 90`)
   * with a consecutive jump > 180°. Pass `true` to force or `false` to disable.
   */
  unwrapLongitude?: boolean;
}

export interface SelfIntersectionHit {
  first: number;
  second: number;
  point: Coordinate;
}

function isFiniteCoordinate(point: unknown): point is Coordinate {
  return Array.isArray(point) && point.length >= 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);
}

function sanitizeControlPoints(points: readonly Coordinate[], closed: boolean): Coordinate[] {
  const cleaned: Coordinate[] = [];
  for (let i = 0; i < points.length; i += 1) {
    const pt = points[i];
    if (!isFiniteCoordinate(pt)) continue;
    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) <= DUPLICATE_EPSILON) continue;
    }
    cleaned.push([pt[0], pt[1]]);
  }
  if (closed) {
    while (cleaned.length > 1) {
      const first = cleaned[0];
      const last = cleaned[cleaned.length - 1];
      if (Math.hypot(last[0] - first[0], last[1] - first[1]) <= DUPLICATE_EPSILON) {
        cleaned.pop();
      } else {
        break;
      }
    }
  }
  return cleaned;
}

function shouldAutoUnwrapLongitude(points: readonly Coordinate[]): boolean {
  if (points.length < 2) return false;
  let hasAntimeridianJump = false;
  for (let i = 0; i < points.length; i += 1) {
    const [x, y] = points[i];
    if (Math.abs(x) > 180 || Math.abs(y) > 90) {
      return false;
    }
    if (i > 0) {
      const prevX = points[i - 1][0];
      if (Math.abs(x - prevX) > 180 && prevX * x < 0) {
        hasAntimeridianJump = true;
      }
    }
  }
  return hasAntimeridianJump;
}

function unwrapConsecutiveLongitudes(points: readonly Coordinate[], mode?: boolean): Coordinate[] {
  if (points.length < 2 || mode === false) {
    return points.map((pt) => [pt[0], pt[1]]);
  }
  if (mode !== true && !shouldAutoUnwrapLongitude(points)) {
    return points.map((pt) => [pt[0], pt[1]]);
  }
  const unwrapped: Coordinate[] = [[points[0][0], points[0][1]]];
  let prevLon = points[0][0];
  for (let i = 1; i < points.length; i += 1) {
    let lon = points[i][0];
    lon += Math.round((prevLon - lon) / 360) * 360;
    prevLon = lon;
    unwrapped.push([lon, points[i][1]]);
  }
  return unwrapped;
}

function lerpPoint(a: Coordinate, b: Coordinate, t: number): Coordinate {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

function evalCentripetalSegment(
  p0: Coordinate,
  p1: Coordinate,
  p2: Coordinate,
  p3: Coordinate,
  ratio: number,
): Coordinate {
  const dt01 = Math.max(KNOT_EPSILON, Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) ** CATMULL_ROM_ALPHA);
  const dt12 = Math.max(KNOT_EPSILON, Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) ** CATMULL_ROM_ALPHA);
  const dt23 = Math.max(KNOT_EPSILON, Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) ** CATMULL_ROM_ALPHA);

  const t0 = 0;
  const t1 = dt01;
  const t2 = t1 + dt12;
  const t3 = t2 + dt23;
  const t = t1 + ratio * dt12;

  const a1 = lerpPoint(p0, p1, (t - t0) / (t1 - t0));
  const a2 = lerpPoint(p1, p2, (t - t1) / (t2 - t1));
  const a3 = lerpPoint(p2, p3, (t - t2) / (t3 - t2));

  const b1 = lerpPoint(a1, a2, (t - t0) / (t2 - t0));
  const b2 = lerpPoint(a2, a3, (t - t1) / (t3 - t1));

  return lerpPoint(b1, b2, (t - t1) / (t2 - t1));
}

function resolveSteps(segmentCount: number, options?: CatmullRomOptions): { steps: number; maxVertices: number } {
  const requestedSteps = Math.max(1, Math.floor(options?.stepsPerSegment ?? DEFAULT_CURVE_STEPS_PER_SEGMENT));
  const maxVertices = Math.max(4, Math.floor(options?.maxVertices ?? DEFAULT_MAX_CURVE_VERTICES));
  if (segmentCount <= 0) return { steps: 1, maxVertices };
  const cappedSteps = Math.max(1, Math.floor((maxVertices - 1) / segmentCount));
  return { steps: Math.min(requestedSteps, cappedSteps), maxVertices };
}

function clampVertexCount(points: Coordinate[], maxVertices: number, closed: boolean): Coordinate[] {
  if (points.length <= maxVertices) return points;
  if (closed) {
    const bodyCount = points.length - 1;
    const targetBody = Math.max(3, maxVertices - 1);
    const out: Coordinate[] = [];
    for (let i = 0; i < targetBody; i += 1) {
      const idx = Math.floor((i * bodyCount) / targetBody);
      out.push([points[idx][0], points[idx][1]]);
    }
    out.push([out[0][0], out[0][1]]);
    return out;
  }
  const out: Coordinate[] = [];
  const lastIdx = points.length - 1;
  for (let i = 0; i < maxVertices; i += 1) {
    const idx = i === maxVertices - 1 ? lastIdx : Math.round((i * lastIdx) / (maxVertices - 1));
    out.push([points[idx][0], points[idx][1]]);
  }
  return out;
}

/** Generate an open centripetal Catmull-Rom (alpha = 0.5) polyline passing through all control points. */
export function generateCentripetalCatmullRomOpen(
  points: readonly Coordinate[],
  options?: CatmullRomOptions,
): Coordinate[] {
  const sanitized = sanitizeControlPoints(points, false);
  const controls = unwrapConsecutiveLongitudes(sanitized, options?.unwrapLongitude);
  const count = controls.length;
  if (count < 2) return [];
  if (count === 2) {
    return [
      [controls[0][0], controls[0][1]],
      [controls[1][0], controls[1][1]],
    ];
  }

  const segmentCount = count - 1;
  const { steps, maxVertices } = resolveSteps(segmentCount, options);
  const startPhantom: Coordinate = [2 * controls[0][0] - controls[1][0], 2 * controls[0][1] - controls[1][1]];
  const endPhantom: Coordinate = [
    2 * controls[count - 1][0] - controls[count - 2][0],
    2 * controls[count - 1][1] - controls[count - 2][1],
  ];

  const output: Coordinate[] = [];
  for (let i = 0; i < segmentCount; i += 1) {
    const p0 = i === 0 ? startPhantom : controls[i - 1];
    const p1 = controls[i];
    const p2 = controls[i + 1];
    const p3 = i + 2 < count ? controls[i + 2] : endPhantom;

    output.push([p1[0], p1[1]]);
    for (let k = 1; k < steps; k += 1) {
      output.push(evalCentripetalSegment(p0, p1, p2, p3, k / steps));
    }
  }
  const last = controls[count - 1];
  output.push([last[0], last[1]]);

  return clampVertexCount(output, maxVertices, false);
}

/** Generate an explicitly closed C1-continuous centripetal Catmull-Rom (alpha = 0.5) ring. */
export function generateCentripetalCatmullRomClosed(
  points: readonly Coordinate[],
  options?: CatmullRomOptions,
): Coordinate[] {
  const sanitized = sanitizeControlPoints(points, true);
  const controls = unwrapConsecutiveLongitudes(sanitized, options?.unwrapLongitude);
  const count = controls.length;
  if (count < 2) return [];
  if (count === 2) {
    return [
      [controls[0][0], controls[0][1]],
      [controls[1][0], controls[1][1]],
      [controls[0][0], controls[0][1]],
    ];
  }

  const { steps, maxVertices } = resolveSteps(count, options);
  const output: Coordinate[] = [];
  for (let i = 0; i < count; i += 1) {
    const p0 = controls[(i - 1 + count) % count];
    const p1 = controls[i];
    const p2 = controls[(i + 1) % count];
    const p3 = controls[(i + 2) % count];

    output.push([p1[0], p1[1]]);
    for (let k = 1; k < steps; k += 1) {
      output.push(evalCentripetalSegment(p0, p1, p2, p3, k / steps));
    }
  }
  output.push([controls[0][0], controls[0][1]]);

  return clampVertexCount(output, maxVertices, true);
}

/** Soft self-intersection detection helper backed by core gis.selfIntersections. */
export function findCurveSelfIntersections(path: readonly Coordinate[], closed = false): SelfIntersectionHit[] {
  if (path.length < 3) return [];
  const working: Coordinate[] = [];
  for (let i = 0; i < path.length; i += 1) {
    const pt = path[i];
    if (isFiniteCoordinate(pt)) {
      working.push([pt[0], pt[1]]);
    }
  }
  if (working.length < 3) return [];
  if (closed) {
    const first = working[0];
    const last = working[working.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      working.push([first[0], first[1]]);
    }
  }
  if (working.length < 4) return [];
  return selfIntersections(working);
}

export function hasCurveSelfIntersection(path: readonly Coordinate[], closed = false): boolean {
  return findCurveSelfIntersections(path, closed).length > 0;
}
