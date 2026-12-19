import { MultiLineString, MultiPolygon, Polygon } from 'ol/geom';
import { segmentIntersection, selfIntersections } from './gis';
import type { Coordinate, PlotFeatureParams, PlotShapeCapabilities } from '../types';

export interface CompoundShapeOptions {
  geometryKind?: 'Polygon' | 'MultiPolygon' | 'MultiLineString';
  capabilities?: PlotShapeCapabilities;
}

export interface CompoundPreserveOptions {
  plotType?: string;
  params?: Record<string, unknown>;
  capabilities?: PlotShapeCapabilities;
}

export interface ControlPointMidpoint {
  index: number;
  insertIndex: number;
  coordinate: Coordinate;
}

export function isValidPartsMatrix(parts: unknown, pointCount: number, isLine: boolean): parts is number[][] {
  return (
    Array.isArray(parts) &&
    parts.length > 0 &&
    parts.every(
      (group) =>
        Array.isArray(group) && group.length > 0 && group.every((n) => Number.isInteger(n) && n >= (isLine ? 2 : 3)),
    ) &&
    parts.flat().reduce((n, m) => n + m, 0) === pointCount
  );
}

/** Compute editable edge midpoints while respecting ring/part boundaries in compound geometries. */
export function getControlPointMidpoints(points: Coordinate[], geometry: any): ControlPointMidpoint[] {
  if (!geometry || points.length < 2) return [];
  const geomType = geometry.getType?.();
  const closed = geomType === 'Polygon' || geomType === 'MultiPolygon';
  const isLine = !closed;
  const parts = geometry.get?.('params')?.params?.parts;
  const result: ControlPointMidpoint[] = [];

  if (isValidPartsMatrix(parts, points.length, isLine)) {
    let offset = 0;
    for (let g = 0; g < parts.length; g += 1) {
      const group = parts[g];
      for (let r = 0; r < group.length; r += 1) {
        const size = group[r];
        for (let k = 0; k < size; k += 1) {
          if (!closed && k === size - 1) break;
          const aIdx = offset + k;
          const bIdx = offset + ((k + 1) % size);
          const a = points[aIdx];
          const b = points[bIdx];
          if (a && b) {
            result.push({
              index: aIdx,
              insertIndex: offset + k + 1,
              coordinate: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
            });
          }
        }
        offset += size;
      }
    }
    return result;
  }

  for (let i = 0; i < points.length; i += 1) {
    if (!closed && i === points.length - 1) break;
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (a && b) {
      result.push({
        index: i,
        insertIndex: i + 1,
        coordinate: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
      });
    }
  }
  return result;
}

/** Adjust compound ring/part lengths when a vertex is inserted or removed. */
export function spliceCompoundParts(
  parts: number[][],
  op: 'insert' | 'remove',
  index: number,
  isLine: boolean,
): number[][] | null {
  const minRing = isLine ? 2 : 3;
  const next = parts.map((group) => group.slice());
  let offset = 0;
  for (let g = 0; g < next.length; g += 1) {
    const group = next[g];
    for (let r = 0; r < group.length; r += 1) {
      const size = group[r];
      if (op === 'insert') {
        if (index >= offset && index <= offset + size) {
          group[r] = size + 1;
          return next;
        }
      } else if (index >= offset && index < offset + size) {
        if (size - 1 < minRing) return null;
        group[r] = size - 1;
        return next;
      }
      offset += size;
    }
  }
  return null;
}

/** Each part lists its ring lengths, excluding duplicate closing points. */
export function flattenParts(type: string, coordinates: Coordinate[][] | Coordinate[][][]) {
  const groups = (type === 'MultiPolygon' ? coordinates : [coordinates]) as Coordinate[][][];
  const points: Coordinate[] = [];
  const parts = groups.map((group) =>
    group.map((ring) => {
      const line = type === 'MultiLineString';
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (ring.length < (line ? 2 : 4) || (!line && (last[0] !== first[0] || last[1] !== first[1])))
        throw new Error('Invalid part');
      const open = line ? ring : ring.slice(0, -1);
      points.push(...open);
      return open.length;
    }),
  );
  return { points, parts };
}

export const compoundTypes = ['MultiPolygon', 'MultiLineString', 'PolygonWithHoles'];

export function compoundShape(
  type: string,
  points: Coordinate[],
  props: PlotFeatureParams,
  options?: CompoundShapeOptions,
) {
  const initialParts = props.params?.parts as number[][];
  const geometryKind =
    options?.geometryKind ??
    (type === 'MultiLineString'
      ? 'MultiLineString'
      : type === 'MultiPolygon' || (Array.isArray(initialParts) && initialParts.length > 1)
        ? 'MultiPolygon'
        : 'Polygon');
  const line = geometryKind === 'MultiLineString';
  if (
    !Array.isArray(initialParts) ||
    !initialParts.length ||
    (geometryKind !== 'MultiPolygon' && initialParts.length !== 1) ||
    !initialParts.every(
      (group) => Array.isArray(group) && group.length && group.every((n) => Number.isInteger(n) && n >= (line ? 2 : 3)),
    ) ||
    initialParts.flat().reduce((n, m) => n + m, 0) !== points.length
  )
    throw new Error('Invalid part lengths');
  const geometry = line
    ? new MultiLineString([])
    : geometryKind === 'MultiPolygon'
      ? new MultiPolygon([])
      : new Polygon([]);
  let controls: Coordinate[] = [];
  const readActiveParts = (): number[][] => {
    const current = (geometry.get('params') as PlotFeatureParams | undefined)?.params?.parts;
    return Array.isArray(current) && current.length ? (current as number[][]) : initialParts;
  };
  const setPoints = (values: Coordinate[]) => {
    const activeParts = readActiveParts();
    const expectedLen = activeParts.flat().reduce((n, m) => n + m, 0);
    if (values.length !== expectedLen) throw new Error('Cannot change part lengths');
    controls = values.slice();
    let start = 0;
    const groups = activeParts.map((group) =>
      group.map((size) => {
        const ring = controls.slice(start, start + size);
        start += size;
        if (!line) ring.push(ring[0]);
        return ring;
      }),
    );
    if (geometry instanceof MultiPolygon) geometry.setCoordinates(groups);
    else geometry.setCoordinates(groups[0]);
  };
  geometry.set('params', props);
  if (options?.capabilities) {
    geometry.set('capabilities', options.capabilities);
  }
  setPoints(points);
  const minPoints = options?.capabilities?.editableVertices
    ? initialParts.flat().reduce((sum) => sum + (line ? 2 : 3), 0)
    : points.length;
  geometry.set('minimumPoints', minPoints);
  return Object.assign(geometry, {
    isPlot: () => true,
    getPlotType: () => type,
    getPoints: () => controls.slice(),
    getPointCount: () => controls.length,
    setPoints,
    updatePoint: (point: Coordinate, index: number) => {
      if (index >= 0 && index < controls.length) {
        controls[index] = point;
        setPoints(controls);
      }
    },
  });
}

function samePoint(a: Coordinate, b: Coordinate) {
  return a[0] === b[0] && a[1] === b[1];
}

function closeRing(ring: Coordinate[]): Coordinate[] {
  if (!ring.length) return [];
  return samePoint(ring[0], ring[ring.length - 1]) ? ring.slice() : [...ring, ring[0]];
}

function stripClose(ring: Coordinate[]): Coordinate[] {
  return ring.length > 1 && samePoint(ring[0], ring[ring.length - 1]) ? ring.slice(0, -1) : ring.slice();
}

function ringArea(ring: Coordinate[]) {
  let area = 0;
  for (let i = 1; i < ring.length; i++) area += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  return Math.abs(area) / 2;
}

function pointInRing([x, y]: Coordinate, ring: Coordinate[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function ringsCross(a: Coordinate[], b: Coordinate[]) {
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (segmentIntersection(a[i - 1], a[i], b[j - 1], b[j])) return true;
    }
  }
  return false;
}

export function addHoleToGeometry(
  geometry: { getType: () => string; getCoordinates?: () => any },
  holePoints: Coordinate[],
  options?: CompoundPreserveOptions,
) {
  if (!holePoints.every((p) => p.length >= 2 && p.every(Number.isFinite))) return null;
  const open = stripClose(holePoints);
  if (open.length < 3) return null;
  const closed = [...open, open[0]];
  if (ringArea(closed) <= 0 || selfIntersections(closed).length) return null;
  const geomType = geometry.getType();
  if (geomType !== 'Polygon' && geomType !== 'MultiPolygon') return null;
  const raw = geometry.getCoordinates?.();
  if (!Array.isArray(raw) || !raw.length) return null;
  const groups = (geomType === 'Polygon' ? [raw] : raw).map((poly: Coordinate[][]) => poly.map(closeRing));
  const index = groups.findIndex(([outer, ...holes]) => {
    if (!outer?.length || !open.every((p) => pointInRing(p, outer)) || ringsCross(closed, outer)) return false;
    return holes.every(
      (h) =>
        !ringsCross(closed, h) &&
        !open.some((p) => pointInRing(p, h)) &&
        !stripClose(h).some((p) => pointInRing(p, closed)),
    );
  });
  if (index < 0) return null;
  const nextGroups = groups.map((poly, i) => (i === index ? [...poly, closed] : poly));
  const defaultType = geomType === 'MultiPolygon' ? 'MultiPolygon' : 'PolygonWithHoles';
  const plotType = options?.plotType || defaultType;
  const geometryKind = geomType === 'MultiPolygon' ? 'MultiPolygon' : 'Polygon';
  const { points, parts } = flattenParts(defaultType, geomType === 'MultiPolygon' ? nextGroups : nextGroups[0]);
  const mergedParams = options?.params ? { ...options.params, parts } : { parts };
  return {
    plotType,
    geometry: compoundShape(
      plotType,
      points,
      { params: mergedParams },
      { geometryKind, capabilities: options?.capabilities },
    ),
  };
}

export function appendPartToGeometry(
  geometry: { getType: () => string; getCoordinates?: () => any },
  partPoints: Coordinate[],
  options?: CompoundPreserveOptions,
) {
  if (!partPoints.every((p) => p.length >= 2 && p.every(Number.isFinite))) return null;
  const geomType = geometry.getType();
  const raw = geometry.getCoordinates?.();
  if (!Array.isArray(raw) || !raw.length) return null;
  if (geomType === 'LineString' || geomType === 'MultiLineString') {
    if (partPoints.length < 2) return null;
    const lines = [...(geomType === 'LineString' ? [raw] : raw), partPoints.slice()];
    const { points, parts } = flattenParts('MultiLineString', lines);
    const plotType = options?.plotType || 'MultiLineString';
    const mergedParams = options?.params ? { ...options.params, parts } : { parts };
    return {
      plotType,
      geometry: compoundShape(
        plotType,
        points,
        { params: mergedParams },
        { geometryKind: 'MultiLineString', capabilities: options?.capabilities },
      ),
    };
  }
  if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
    const open = stripClose(partPoints);
    if (open.length < 3) return null;
    const closed = closeRing(open);
    if (ringArea(closed) <= 0) return null;
    const polys = [...(geomType === 'Polygon' ? [raw] : raw).map((p: Coordinate[][]) => p.map(closeRing)), [closed]];
    const { points, parts } = flattenParts('MultiPolygon', polys);
    const plotType = options?.plotType || 'MultiPolygon';
    const mergedParams = options?.params ? { ...options.params, parts } : { parts };
    return {
      plotType,
      geometry: compoundShape(
        plotType,
        points,
        { params: mergedParams },
        { geometryKind: 'MultiPolygon', capabilities: options?.capabilities },
      ),
    };
  }
  return null;
}

export function createCompoundFromDraft(type: 'MultiPolygon' | 'MultiLineString', draftPoints: Coordinate[]) {
  if (type === 'MultiLineString') {
    if (draftPoints.length < 2) return null;
    return compoundShape('MultiLineString', draftPoints.slice(), { params: { parts: [[draftPoints.length]] } });
  }
  const open = stripClose(draftPoints);
  if (open.length < 3) return null;
  return compoundShape('MultiPolygon', open, { params: { parts: [[open.length]] } });
}
