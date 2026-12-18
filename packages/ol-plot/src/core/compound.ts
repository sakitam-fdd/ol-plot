import { MultiLineString, MultiPolygon, Polygon } from 'ol/geom';
import { segmentIntersection, selfIntersections } from './gis';
import type { Coordinate, PlotFeatureParams } from '../types';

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

export function compoundShape(type: string, points: Coordinate[], props: PlotFeatureParams) {
  const parts = props.params?.parts as number[][];
  const line = type === 'MultiLineString';
  if (
    !Array.isArray(parts) ||
    !parts.length ||
    (type !== 'MultiPolygon' && parts.length !== 1) ||
    !parts.every(
      (group) => Array.isArray(group) && group.length && group.every((n) => Number.isInteger(n) && n >= (line ? 2 : 3)),
    ) ||
    parts.flat().reduce((n, m) => n + m, 0) !== points.length
  )
    throw new Error('Invalid part lengths');
  const geometry = line ? new MultiLineString([]) : type === 'MultiPolygon' ? new MultiPolygon([]) : new Polygon([]);
  let controls: Coordinate[] = [];
  const setPoints = (values: Coordinate[]) => {
    if (values.length !== points.length) throw new Error('Cannot change part lengths');
    controls = values.slice();
    let start = 0;
    const groups = parts.map((group) =>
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
  setPoints(points);
  geometry.set('params', props);
  geometry.set('minimumPoints', points.length);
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
  const plotType = geomType === 'MultiPolygon' ? 'MultiPolygon' : 'PolygonWithHoles';
  const { points, parts } = flattenParts(plotType, geomType === 'MultiPolygon' ? nextGroups : nextGroups[0]);
  return { plotType, geometry: compoundShape(plotType, points, { params: { parts } }) };
}

export function appendPartToGeometry(
  geometry: { getType: () => string; getCoordinates?: () => any },
  partPoints: Coordinate[],
) {
  if (!partPoints.every((p) => p.length >= 2 && p.every(Number.isFinite))) return null;
  const geomType = geometry.getType();
  const raw = geometry.getCoordinates?.();
  if (!Array.isArray(raw) || !raw.length) return null;
  if (geomType === 'LineString' || geomType === 'MultiLineString') {
    if (partPoints.length < 2) return null;
    const lines = [...(geomType === 'LineString' ? [raw] : raw), partPoints.slice()];
    const { points, parts } = flattenParts('MultiLineString', lines);
    return { plotType: 'MultiLineString', geometry: compoundShape('MultiLineString', points, { params: { parts } }) };
  }
  if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
    const open = stripClose(partPoints);
    if (open.length < 3) return null;
    const closed = closeRing(open);
    if (ringArea(closed) <= 0) return null;
    const polys = [...(geomType === 'Polygon' ? [raw] : raw).map((p: Coordinate[][]) => p.map(closeRing)), [closed]];
    const { points, parts } = flattenParts('MultiPolygon', polys);
    return { plotType: 'MultiPolygon', geometry: compoundShape('MultiPolygon', points, { params: { parts } }) };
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
