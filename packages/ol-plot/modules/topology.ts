import clipping, { type MultiPolygon as ClipMultiPolygon, type Polygon as ClipPolygon } from 'polygon-clipping';
import Feature from 'ol/Feature.js';
import { boundingExtent, containsExtent, getCenter, intersects as extentsIntersect } from 'ol/extent.js';
import LineString from 'ol/geom/LineString.js';
import MultiLineString from 'ol/geom/MultiLineString.js';
import MultiPolygon from 'ol/geom/MultiPolygon.js';
import Point from 'ol/geom/Point.js';
import Polygon from 'ol/geom/Polygon.js';
import { fromLonLat, getPointResolution, getUserProjection, toLonLat } from 'ol/proj.js';
import { getArea, getDistance, getLength, offset as sphereOffset } from 'ol/sphere.js';
import type Plot from '../src/base';
import type { Coordinate, PlotFeatureParams } from '../src/types';
import { compoundTypes } from '../src/core/compound';
import { cloneParamsRecord, mergeShapeParams, syncFeatureShapeParams } from '../src/core/managedParams';

export type Operation = 'union' | 'intersection' | 'difference' | 'xor' | 'repair';

export interface SpatialOpOptions {
  replace?: boolean;
  namePrefix?: string;
}

export interface SpatialMetricsReport {
  kind: 'empty' | 'point' | 'points' | 'line' | 'lines' | 'polygon' | 'polygons' | 'mixed';
  featureCount: number;
  counts: { points: number; lines: number; polygons: number };
  totalAreaM2: number;
  totalAreaKm2: number;
  totalAreaHa: number;
  holeAreaKm2: number;
  totalLengthM: number;
  totalLengthKm: number;
  straightDistanceM: number;
  sinuosity: number;
  bearingDeg: number | null;
  bearingLabel: string;
  perimeterM: number;
  perimeterKm: number;
  vertexCount: number;
  partCount: number;
  holeCount: number;
  selfIntersectionCount: number;
  centroid?: Coordinate;
  centroidLonLat?: Coordinate;
  midpoint?: Coordinate;
  midpointLonLat?: Coordinate;
  extent?: [number, number, number, number];
  extentLonLat?: [number, number, number, number];
  minPairDistanceM?: number;
  maxPairDistanceM?: number;
  convexHullAreaKm2?: number;
  convexHullRing?: Coordinate[];
  unionAreaKm2?: number;
  overlapAreaKm2?: number;
  overlapPercent?: number;
  relation?: 'contains' | 'within' | 'intersects' | 'disjoint';
  intersectionPoints: Coordinate[];
  nearestDistanceM?: number;
  nearestFootPoint?: Coordinate;
  pointInsidePolygon?: boolean;
}

function flattenParts(type: string, coordinates: Coordinate[][] | Coordinate[][][]) {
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

function countSelfIntersections(path: Coordinate[]): number {
  let count = 0;
  const last = path.length - 1;
  if (last < 3) return 0;
  const closed = path[0][0] === path[last][0] && path[0][1] === path[last][1];
  for (let i = 0; i < last; i++) {
    for (let j = i + 2; j < last; j++) {
      if (closed && i === 0 && j === last - 1) continue;
      if (segmentCross(path[i], path[i + 1], path[j], path[j + 1])) count += 1;
    }
  }
  return count;
}

function getProj(plot: Plot) {
  return getUserProjection() || plot.plotDraw.map.getView().getProjection();
}

function touches(a: ClipPolygon[0], b: ClipPolygon[0]) {
  return a.some(([x, y], i) => {
    if (!i) return false;
    const [u, v] = a[i - 1];
    return b.some(([p, q], j) => {
      if (!j) return false;
      const [r, s] = b[j - 1];
      if (
        Math.max(Math.min(x, u), Math.min(p, r)) > Math.min(Math.max(x, u), Math.max(p, r)) ||
        Math.max(Math.min(y, v), Math.min(q, s)) > Math.min(Math.max(y, v), Math.max(q, s))
      )
        return false;
      const side = (ax: number, ay: number, cx: number, cy: number, ex: number, ey: number) =>
        (cx - ax) * (ey - ay) - (cy - ay) * (ex - ax);
      return (
        side(x, y, u, v, p, q) * side(x, y, u, v, r, s) <= 0 &&
        side(p, q, r, s, x, y) * side(p, q, r, s, u, v) <= 0
      );
    });
  });
}

function ensureClosed(ring: Coordinate[]): Coordinate[] {
  if (!ring.length) return [];
  const last = ring[ring.length - 1];
  return last[0] === ring[0][0] && last[1] === ring[0][1] ? ring.map((p) => [p[0], p[1]]) : [...ring.map((p) => [p[0], p[1]] as Coordinate), [ring[0][0], ring[0][1]]];
}

function stripClose(ring: Coordinate[]): Coordinate[] {
  if (ring.length <= 1) return ring.map((p) => [p[0], p[1]]);
  const last = ring[ring.length - 1];
  return last[0] === ring[0][0] && last[1] === ring[0][1]
    ? ring.slice(0, -1).map((p) => [p[0], p[1]])
    : ring.map((p) => [p[0], p[1]]);
}

function ringArea2D(ring: number[][]): number {
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    sum += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
  }
  return Math.abs(sum) / 2;
}

function readPolygon(feature: Feature, validateHoles = true): ClipMultiPolygon {
  const geom = feature.getGeometry();
  if (!geom || !('getCoordinates' in geom) || !['Polygon', 'MultiPolygon'].includes(geom.getType())) {
    throw new Error('框选范围只能包含面');
  }
  const coordinates = (geom as Polygon | MultiPolygon).getCoordinates(true);
  const rawParts = (geom.getType() === 'Polygon' ? [coordinates] : coordinates) as Coordinate[][][];
  const parts = rawParts.map((poly) => poly.map((ring) => ensureClosed(ring))) as ClipMultiPolygon;
  if (validateHoles) {
    for (const [outer, ...holes] of parts) {
      const used: ClipPolygon[] = [];
      for (const hole of holes) {
        if (
          touches(outer, hole) ||
          clipping.difference([hole], [outer]).length ||
          used.some((other) => touches(other[0], hole) || clipping.intersection([hole], other).length)
        ) {
          throw new Error('孔洞越界、接触或重叠');
        }
        used.push([hole]);
      }
    }
  }
  return parts;
}

function area(f: Feature) {
  const g = f.getGeometry() as Polygon | MultiPolygon | undefined;
  return g?.getArea?.() || 0;
}

function assertUnlocked(features: Feature[]) {
  if (features.some((f) => f.get('locked'))) {
    throw new Error('所选要素包含已锁定对象，请先解锁');
  }
}

function copyMeta(source?: Feature): Record<string, unknown> {
  if (!source) return {};
  const attrs: Record<string, unknown> = {};
  const group = source.get('group');
  const name = source.get('name');
  if (group !== undefined) attrs.group = group;
  if (name !== undefined) attrs.name = name;
  return attrs;
}

function cloneFeatureStyle(source?: Feature) {
  const st = source?.getStyle();
  if (!st || typeof st === 'function') return undefined;
  if (Array.isArray(st)) return st.map((s) => s.clone());
  return st.clone();
}

function addVectorShape(
  plot: Plot,
  type: string,
  points: Coordinate[],
  params: PlotFeatureParams,
  template?: Feature,
  name?: string,
): Feature {
  const templateRawParams = cloneParamsRecord(
    template?.get('params') ?? (template?.getGeometry() as any)?.get?.('params')?.params,
  );
  if (templateRawParams && !compoundTypes.includes(type) && params?.params?.parts === undefined) {
    delete templateRawParams.parts;
  }
  const mergedParams = mergeShapeParams(templateRawParams, params?.params);
  const restoreParams: PlotFeatureParams =
    mergedParams !== undefined ? { ...params, params: mergedParams } : params;
  const shape = plot.plotDraw.registry.restore(type, points, restoreParams);
  if (!shape) throw new Error(`无法创建目标图形: ${type}`);
  const feat = new Feature(shape);
  feat.set('isPlot', true);
  feat.set('plotType', type);
  const syncedParams = syncFeatureShapeParams(feat, shape, mergedParams);
  const meta = copyMeta(template);
  if (meta.group !== undefined) feat.set('group', meta.group);
  if (name) feat.set('name', name);
  else if (meta.name !== undefined) feat.set('name', meta.name);
  const st = cloneFeatureStyle(template);
  if (st) feat.setStyle(st);
  else {
    const styleInput: PlotFeatureParams =
      syncedParams !== undefined ? { ...restoreParams, params: cloneParamsRecord(syncedParams) } : restoreParams;
    const resolved = plot.plotDraw.registry.resolveStyle(type, styleInput);
    if (resolved) {
      feat.set('managedStyle', true);
      feat.setStyle(resolved);
    }
  }
  plot.plotDraw.drawLayer.getSource()?.addFeature(feat);
  return feat;
}

function addClipPolygonFeature(
  plot: Plot,
  poly: ClipPolygon,
  template?: Feature,
  name?: string,
): Feature {
  const rings = poly.map((r) => ensureClosed(r as Coordinate[]));
  if (rings.length === 1) {
    const open = stripClose(rings[0]);
    return addVectorShape(plot, 'Polygon', open, {}, template, name);
  }
  const { points, parts } = flattenParts('PolygonWithHoles', rings);
  return addVectorShape(plot, 'PolygonWithHoles', points, { params: { parts } }, template, name);
}

function emitClipMultiPolygon(
  plot: Plot,
  result: ClipMultiPolygon,
  template?: Feature,
  namePrefix?: string,
  splitEach = false,
): Feature[] {
  const valid = result.filter((poly) => poly.length > 0 && poly[0].length >= 4 && ringArea2D(poly[0]) > 0);
  if (!valid.length) return [];
  if (splitEach || valid.length === 1) {
    return valid.map((poly, idx) =>
      addClipPolygonFeature(
        plot,
        poly,
        template,
        namePrefix ? (valid.length > 1 ? `${namePrefix} #${idx + 1}` : namePrefix) : undefined,
      ),
    );
  }
  const closedGroups = valid.map((poly) => poly.map((ring) => ensureClosed(ring as Coordinate[])));
  const { points, parts } = flattenParts('MultiPolygon', closedGroups);
  return [addVectorShape(plot, 'MultiPolygon', points, { params: { parts } }, template, namePrefix)];
}

export function combine(plot: Plot, features: Feature[], op: Operation, options: SpatialOpOptions = {}) {
  if (op === 'repair' && features.length !== 1) throw new Error('请框选一个面');
  if (op !== 'repair' && features.length < 2) throw new Error('请框选至少两个面');
  if (options.replace) assertUnlocked(features);
  // The largest input is the subject for subtraction. Spatial index order is not a user selection order.
  const sorted = features.slice().sort((a, b) => area(b) - area(a));
  const [first, ...rest] = sorted.map((f) => readPolygon(f, true));
  const result = op === 'repair' ? clipping.union(first) : clipping[op](first, ...rest);
  if (!result.length) return 0;

  if (!options.replace) {
    const projection = getProj(plot);
    const coordinates = result.map((poly) => poly.map((ring) => ring.map((p) => toLonLat(p, projection))));
    plot.importGeoJSON({
      type: 'FeatureCollection',
      features: [{ geometry: { type: 'MultiPolygon', coordinates } }],
    });
    return result.length;
  }

  let createdCount = 0;
  plot.history.transaction(() => {
    const created = emitClipMultiPolygon(
      plot,
      result,
      sorted[0],
      options.namePrefix || sorted[0].get('name'),
      false,
    );
    createdCount = created.length ? result.length : 0;
    features.forEach((f) => plot.store.remove(f.getId()!));
    if (created.length) plot.store.select(created);
  });
  return createdCount;
}

// ============================================================================
// Point Operations
// ============================================================================

function readPointCoords(features: Feature[]): Coordinate[] {
  return features.map((f) => {
    const g = f.getGeometry();
    if (!g || g.getType() !== 'Point') throw new Error('请选择点要素');
    return (g as Point).getCoordinates().slice(0, 2) as Coordinate;
  });
}

export function mergePointsToCentroid(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (features.length < 2) throw new Error('请至少选择 2 个点要素');
  if (options.replace) assertUnlocked(features);
  const pts = readPointCoords(features);
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = [
      addVectorShape(plot, 'Point', [[cx, cy]], {}, features[0], options.namePrefix || '合并中心点'),
    ];
    if (options.replace) features.forEach((f) => plot.store.remove(f.getId()!));
    plot.store.select(created);
  });
  return created;
}

export function mergePointsToLine(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (features.length < 2) throw new Error('请至少选择 2 个点要素');
  if (options.replace) assertUnlocked(features);
  const pts = readPointCoords(features);
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = [
      addVectorShape(plot, 'Polyline', pts, {}, features[0], options.namePrefix || '点连成线'),
    ];
    if (options.replace) features.forEach((f) => plot.store.remove(f.getId()!));
    plot.store.select(created);
  });
  return created;
}

function convexHull(points: Coordinate[]): Coordinate[] {
  const sorted = points
    .slice()
    .sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]))
    .filter((p, i, arr) => i === 0 || p[0] !== arr[i - 1][0] || p[1] !== arr[i - 1][1]);
  if (sorted.length < 3) return sorted;
  const cross = (o: Coordinate, a: Coordinate, b: Coordinate) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Coordinate[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Coordinate[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

export function mergePointsToPolygon(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (features.length < 3) throw new Error('生成凸包面至少需要 3 个点要素');
  if (options.replace) assertUnlocked(features);
  const hull = convexHull(readPointCoords(features));
  if (hull.length < 3 || ringArea2D(ensureClosed(hull)) <= 0) {
    throw new Error('所选点集共线或重合，无法生成多边形');
  }
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = [
      addVectorShape(plot, 'Polygon', hull, {}, features[0], options.namePrefix || '点集凸包面'),
    ];
    if (options.replace) features.forEach((f) => plot.store.remove(f.getId()!));
    plot.store.select(created);
  });
  return created;
}

export function interpolatePoints(
  plot: Plot,
  features: Feature[],
  segments = 3,
  options: SpatialOpOptions = {},
): Feature[] {
  if (features.length !== 2) throw new Error('等分插点需要选中恰好 2 个点要素');
  if (options.replace) assertUnlocked(features);
  const count = Math.max(2, Math.min(20, Math.round(segments)));
  const [a, b] = readPointCoords(features);
  if (a[0] === b[0] && a[1] === b[1]) throw new Error('两点坐标重合，无法插点');
  const created: Feature[] = [];
  plot.history.transaction(() => {
    for (let i = 1; i < count; i++) {
      const t = i / count;
      const pt: Coordinate = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      created.push(
        addVectorShape(
          plot,
          'Point',
          [pt],
          {},
          features[0],
          options.namePrefix ? `${options.namePrefix} ${i}` : `等分点 ${i}/${count}`,
        ),
      );
    }
    if (options.replace) features.forEach((f) => plot.store.remove(f.getId()!));
    plot.store.select(created);
  });
  return created;
}

function extractVerticesFromFeature(feature: Feature): Coordinate[] {
  const g = feature.getGeometry() as any;
  if (!g) return [];
  const type = g.getType();
  if (type === 'Point') return [g.getCoordinates().slice(0, 2) as Coordinate];
  if (typeof g.getPoints === 'function' && g.getPlotType?.() !== 'PolygonWithHoles') {
    const pts = g.getPoints() as Coordinate[];
    if (pts?.length) return pts.map((p) => [p[0], p[1]] as Coordinate);
  }
  const coords = g.getCoordinates();
  if (type === 'LineString') return (coords as Coordinate[]).map((p) => [p[0], p[1]] as Coordinate);
  if (type === 'Polygon') return (coords as Coordinate[][]).flatMap(stripClose);
  if (type === 'MultiLineString') return (coords as Coordinate[][]).flatMap((l) => l.map((p) => [p[0], p[1]] as Coordinate));
  if (type === 'MultiPolygon') return (coords as Coordinate[][][]).flatMap((p) => p.flatMap(stripClose));
  return [];
}

export function explodeToPoints(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (!features.length) throw new Error('请先选择至少一个线或面要素');
  if (options.replace) assertUnlocked(features);
  const points: Coordinate[] = [];
  features.forEach((f) => {
    const verts = extractVerticesFromFeature(f);
    verts.forEach((v) => {
      const prev = points[points.length - 1];
      if (!prev || Math.hypot(prev[0] - v[0], prev[1] - v[1]) > 1e-7) points.push(v);
    });
  });
  if (!points.length) throw new Error('未提取到有效顶点');
  const created: Feature[] = [];
  plot.history.transaction(() => {
    points.forEach((pt, idx) => {
      created.push(
        addVectorShape(
          plot,
          'Point',
          [pt],
          {},
          features[0],
          options.namePrefix ? `${options.namePrefix} #${idx + 1}` : `拆出顶点 #${idx + 1}`,
        ),
      );
    });
    if (options.replace) features.forEach((f) => plot.store.remove(f.getId()!));
    plot.store.select(created);
  });
  return created;
}

// ============================================================================
// Line Operations
// ============================================================================

function readLineParts(feature: Feature): Coordinate[][] {
  const g = feature.getGeometry();
  if (!g) throw new Error('无效几何');
  const type = g.getType();
  if (type === 'LineString') return [(g as LineString).getCoordinates().map((p) => [p[0], p[1]] as Coordinate)];
  if (type === 'MultiLineString') {
    return (g as MultiLineString).getCoordinates().map((line) => line.map((p) => [p[0], p[1]] as Coordinate));
  }
  throw new Error('请选择线要素');
}

function segmentCross(a: Coordinate, b: Coordinate, c: Coordinate, d: Coordinate) {
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  const u = d[0] - c[0];
  const v = d[1] - c[1];
  const det = x * v - y * u;
  if (Math.abs(det) < 1e-12) return undefined;
  const t = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / det;
  const s = ((c[0] - a[0]) * y - (c[1] - a[1]) * x) / det;
  if (t < -1e-9 || t > 1 + 1e-9 || s < -1e-9 || s > 1 + 1e-9) return undefined;
  const ct = Math.max(0, Math.min(1, t));
  return { t: ct, point: [a[0] + x * ct, a[1] + y * ct] as Coordinate };
}

function samePt(a: Coordinate, b: Coordinate, tol = 1e-7) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]) <= tol;
}

export function splitLineByLine(
  plot: Plot,
  feature: Feature,
  cutterPoints: Coordinate[],
  options: SpatialOpOptions = {},
): Feature[] {
  const replace = options.replace ?? true;
  if (replace) assertUnlocked([feature]);
  if (cutterPoints.length < 2) throw new Error('切割线至少需要 2 个点');
  const parts = readLineParts(feature);
  const pieces: Coordinate[][] = [];

  for (const line of parts) {
    if (line.length < 2) continue;
    let current: Coordinate[] = [line[0]];
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const hits: Array<{ t: number; point: Coordinate }> = [];
      for (let j = 0; j < cutterPoints.length - 1; j++) {
        const hit = segmentCross(a, b, cutterPoints[j], cutterPoints[j + 1]);
        if (hit) hits.push(hit);
      }
      hits.sort((u, v) => u.t - v.t);
      const deduped: Array<{ t: number; point: Coordinate }> = [];
      for (const h of hits) {
        if (!deduped.length || Math.abs(h.t - deduped[deduped.length - 1].t) > 1e-7) {
          deduped.push(h);
        }
      }
      for (const h of deduped) {
        if (h.t <= 1e-7 && i === 0) continue;
        if (h.t >= 1 - 1e-7 && i === line.length - 2) continue;
        if (!samePt(current[current.length - 1], h.point)) current.push(h.point);
        if (current.length >= 2) pieces.push(current);
        current = [h.point];
      }
      if (!samePt(current[current.length - 1], b)) current.push(b);
    }
    if (current.length >= 2) pieces.push(current);
  }

  if (pieces.length < 2) {
    throw new Error('切割线未有效穿切目标线，请横跨线条绘制切割线');
  }

  const created: Feature[] = [];
  const baseName = options.namePrefix || String(feature.get('name') || '拆分线段');
  plot.history.transaction(() => {
    pieces.forEach((pts, idx) => {
      created.push(addVectorShape(plot, 'Polyline', pts, {}, feature, `${baseName} #${idx + 1}`));
    });
    if (replace) plot.store.remove(feature.getId()!);
    plot.store.select(created);
  });
  return created;
}

export function splitLineAtRatio(
  plot: Plot,
  feature: Feature,
  ratio = 0.5,
  options: SpatialOpOptions = {},
): Feature[] {
  const replace = options.replace ?? true;
  if (replace) assertUnlocked([feature]);
  const r = Number(ratio);
  if (!(r > 0.01 && r < 0.99)) throw new Error('拆分比例必须在 0.01 到 0.99 之间');
  const g = feature.getGeometry();
  if (!g || g.getType() !== 'LineString') throw new Error('按比例拆分仅支持单折线要素');
  const coords = (g as LineString).getCoordinates().map((p) => [p[0], p[1]] as Coordinate);
  if (coords.length < 2) throw new Error('线要素顶点数不足');

  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const len = Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
    segLens.push(len);
    total += len;
  }
  if (!(total > 0)) throw new Error('线长度为 0，无法拆分');

  const target = total * r;
  let acc = 0;
  let first: Coordinate[] = [coords[0]];
  let second: Coordinate[] = [];

  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (acc + len >= target && !second.length) {
      const t = len > 0 ? (target - acc) / len : 0;
      const splitPt: Coordinate = [
        coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t,
        coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t,
      ];
      if (!samePt(first[first.length - 1], splitPt)) first.push(splitPt);
      second = [splitPt, ...coords.slice(i + 1)];
      break;
    }
    first.push(coords[i + 1]);
    acc += len;
  }

  if (first.length < 2 || second.length < 2) throw new Error('无法在该比例位置拆分');
  const baseName = options.namePrefix || String(feature.get('name') || '分段线');
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = [
      addVectorShape(plot, 'Polyline', first, {}, feature, `${baseName} (前段)`),
      addVectorShape(plot, 'Polyline', second, {}, feature, `${baseName} (后段)`),
    ];
    if (replace) plot.store.remove(feature.getId()!);
    plot.store.select(created);
  });
  return created;
}

export function splitLineToSegments(
  plot: Plot,
  feature: Feature,
  options: SpatialOpOptions = {},
): Feature[] {
  const replace = options.replace ?? true;
  if (replace) assertUnlocked([feature]);
  const g = feature.getGeometry();
  if (!g) throw new Error('无效几何');
  let parts: Coordinate[][] = [];
  if (g.getType() === 'MultiLineString') {
    parts = (g as MultiLineString).getCoordinates().map((l) => l.map((p) => [p[0], p[1]] as Coordinate));
  } else if (g.getType() === 'LineString') {
    const pts = (g as LineString).getCoordinates().map((p) => [p[0], p[1]] as Coordinate);
    if (pts.length < 3) throw new Error('该折线仅包含 1 条线段，无需打断');
    for (let i = 0; i < pts.length - 1; i++) parts.push([pts[i], pts[i + 1]]);
  } else {
    throw new Error('请选择线要素');
  }
  if (parts.length < 2) throw new Error('部件数量不足，无法打断');
  const baseName = options.namePrefix || String(feature.get('name') || '打断线段');
  const created: Feature[] = [];
  plot.history.transaction(() => {
    parts.forEach((pts, idx) => {
      created.push(addVectorShape(plot, 'Polyline', pts, {}, feature, `${baseName} #${idx + 1}`));
    });
    if (replace) plot.store.remove(feature.getId()!);
    plot.store.select(created);
  });
  return created;
}

export function mergeLines(
  plot: Plot,
  features: Feature[],
  mode: 'connect' | 'multi' = 'connect',
  options: SpatialOpOptions = {},
): Feature[] {
  if (features.length < 2) throw new Error('合并线至少需要选择 2 条线要素');
  const replace = options.replace ?? true;
  if (replace) assertUnlocked(features);
  const allParts = features.flatMap(readLineParts).filter((p) => p.length >= 2);
  if (allParts.length < 2) throw new Error('有效线段数量不足');

  let created: Feature[] = [];
  plot.history.transaction(() => {
    if (mode === 'multi') {
      const { points, parts } = flattenParts('MultiLineString', allParts);
      created = [
        addVectorShape(
          plot,
          'MultiLineString',
          points,
          { params: { parts } },
          features[0],
          options.namePrefix || '复合多线集',
        ),
      ];
    } else {
      const remaining = allParts.map((p) => p.slice());
      const merged = remaining.shift()!;
      while (remaining.length) {
        const head = merged[0];
        const tail = merged[merged.length - 1];
        let bestIdx = 0;
        let bestDist = Infinity;
        let action = 'append' as 'append' | 'appendRev' | 'prepend' | 'prependRev';
        remaining.forEach((cand, idx) => {
          const s = cand[0];
          const e = cand[cand.length - 1];
          const choices: Array<[number, typeof action]> = [
            [Math.hypot(tail[0] - s[0], tail[1] - s[1]), 'append'],
            [Math.hypot(tail[0] - e[0], tail[1] - e[1]), 'appendRev'],
            [Math.hypot(head[0] - e[0], head[1] - e[1]), 'prepend'],
            [Math.hypot(head[0] - s[0], head[1] - s[1]), 'prependRev'],
          ];
          choices.forEach(([d, act]) => {
            if (d < bestDist) {
              bestDist = d;
              bestIdx = idx;
              action = act;
            }
          });
        });
        const next = remaining.splice(bestIdx, 1)[0];
        if (action === 'append' || action === 'appendRev') {
          const seq = action === 'appendRev' ? next.slice().reverse() : next;
          if (samePt(merged[merged.length - 1], seq[0])) seq.shift();
          merged.push(...seq);
        } else {
          const seq = action === 'prependRev' ? next.slice().reverse() : next;
          if (samePt(seq[seq.length - 1], merged[0])) seq.pop();
          merged.unshift(...seq);
        }
      }
      created = [
        addVectorShape(plot, 'Polyline', merged, {}, features[0], options.namePrefix || '端接合并线'),
      ];
    }
    if (replace) features.forEach((f) => plot.store.remove(f.getId()!));
    plot.store.select(created);
  });
  return created;
}

function perpDist(p: Coordinate, a: Coordinate, b: Coordinate) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function douglasPeucker(pts: Coordinate[], eps: number): Coordinate[] {
  if (pts.length <= 2) return pts.slice();
  let maxD = 0;
  let idx = 0;
  const end = pts.length - 1;
  for (let i = 1; i < end; i++) {
    const d = perpDist(pts[i], pts[0], pts[end]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD > eps) {
    const left = douglasPeucker(pts.slice(0, idx + 1), eps);
    const right = douglasPeucker(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [pts[0], pts[end]];
}

function metersToMapUnits(plot: Plot, meters: number, coord: Coordinate): number {
  const proj = getProj(plot);
  const code = proj.getCode();
  if (code === 'EPSG:4326') {
    const latRad = (coord[1] * Math.PI) / 180;
    return meters / (111319.49 * Math.max(0.1, Math.cos(latRad)));
  }
  if (code === 'EPSG:3857') {
    const [, lat] = toLonLat(coord, proj);
    return meters / Math.max(0.1, Math.cos((lat * Math.PI) / 180));
  }
  const res = getPointResolution(proj, 1, coord, 'm');
  return res > 0 ? meters / res : meters;
}

export function simplifyLine(
  plot: Plot,
  feature: Feature,
  toleranceMeters = 50,
  options: SpatialOpOptions = {},
): Feature[] {
  const replace = options.replace ?? true;
  if (replace) assertUnlocked([feature]);
  if (!(toleranceMeters > 0)) throw new Error('抽稀容差必须大于 0 米');
  const parts = readLineParts(feature);
  const simplified = parts.map((pts) => {
    const eps = metersToMapUnits(plot, toleranceMeters, pts[0]);
    return douglasPeucker(pts, eps);
  });
  let created: Feature[] = [];
  plot.history.transaction(() => {
    if (simplified.length === 1) {
      created = [
        addVectorShape(
          plot,
          'Polyline',
          simplified[0],
          {},
          feature,
          options.namePrefix || String(feature.get('name') || '简化折线'),
        ),
      ];
    } else {
      const { points, parts: pLens } = flattenParts('MultiLineString', simplified);
      created = [
        addVectorShape(
          plot,
          'MultiLineString',
          points,
          { params: { parts: pLens } },
          feature,
          options.namePrefix || String(feature.get('name') || '简化复合线'),
        ),
      ];
    }
    if (replace) plot.store.remove(feature.getId()!);
    plot.store.select(created);
  });
  return created;
}

// ============================================================================
// Polygon Split / Explode / ToLine Operations
// ============================================================================

function buildCapsule(a: Coordinate, b: Coordinate, rx: number, ry: number): ClipPolygon {
  const dx = (b[0] - a[0]) / rx;
  const dy = (b[1] - a[1]) / ry;
  const len = Math.hypot(dx, dy);
  const ring: Coordinate[] = [];
  if (len < 1e-12) {
    for (let i = 0; i < 16; i++) {
      const ang = (i * Math.PI * 2) / 16;
      ring.push([a[0] + rx * Math.cos(ang), a[1] + ry * Math.sin(ang)]);
    }
  } else {
    const baseAngle = Math.atan2(dy, dx);
    for (let i = 0; i <= 8; i++) {
      const ang = baseAngle - Math.PI / 2 + (i * Math.PI) / 8;
      ring.push([b[0] + rx * Math.cos(ang), b[1] + ry * Math.sin(ang)]);
    }
    for (let i = 0; i <= 8; i++) {
      const ang = baseAngle + Math.PI / 2 + (i * Math.PI) / 8;
      ring.push([a[0] + rx * Math.cos(ang), a[1] + ry * Math.sin(ang)]);
    }
  }
  return [ensureClosed(ring)];
}

function buildSlitPolygon(line: Coordinate[], eps: number): ClipMultiPolygon {
  const capsules: ClipPolygon[] = [];
  for (let i = 0; i < line.length - 1; i++) {
    capsules.push(buildCapsule(line[i], line[i + 1], eps, eps));
  }
  if (!capsules.length) return [];
  const [first, ...rest] = capsules;
  return rest.length ? clipping.union(first, ...rest) : [first];
}

function closestPointOnPolyline(p: Coordinate, line: Coordinate[]): { point: Coordinate; dist: number } {
  let best = line[0];
  let bestDist = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i];
    const b = line[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const lenSq = dx * dx + dy * dy;
    const t = lenSq > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq)) : 0;
    const proj: Coordinate = [a[0] + t * dx, a[1] + t * dy];
    const d = Math.hypot(p[0] - proj[0], p[1] - proj[1]);
    if (d < bestDist) {
      bestDist = d;
      best = proj;
    }
  }
  return { point: best, dist: bestDist };
}

function cleanRing(ring: Coordinate[], minGap: number): Coordinate[] {
  const open = stripClose(ring);
  const out: Coordinate[] = [];
  for (const pt of open) {
    if (!out.length || Math.hypot(pt[0] - out[out.length - 1][0], pt[1] - out[out.length - 1][1]) > minGap) {
      out.push(pt);
    }
  }
  if (out.length >= 2 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= minGap) {
    out.pop();
  }
  return out.length >= 3 ? ensureClosed(out) : [];
}

export function splitPolygonByLine(
  plot: Plot,
  feature: Feature,
  cutterPoints: Coordinate[],
  options: SpatialOpOptions = {},
): Feature[] {
  const replace = options.replace ?? true;
  if (replace) assertUnlocked([feature]);
  if (cutterPoints.length < 2) throw new Error('切割线至少需要 2 个点');

  const rawPoly = readPolygon(feature, false);
  const allPts = rawPoly.flat(2) as Coordinate[];
  const [minX, minY, maxX, maxY] = boundingExtent(allPts);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const eps = Math.max(span * 1e-5, 1e-6);

  const shiftedPoly = rawPoly.map((poly) =>
    poly.map((ring) => ring.map(([x, y]) => [x - cx, y - cy] as [number, number])),
  ) as ClipMultiPolygon;
  const shiftedCutter = cutterPoints.map(([x, y]) => [x - cx, y - cy] as Coordinate);

  const slit = buildSlitPolygon(shiftedCutter, eps);
  if (!slit.length) throw new Error('无效切割线');
  const diff = clipping.difference(shiftedPoly, slit);
  const validParts = diff.filter((poly) => poly.length > 0 && ringArea2D(poly[0]) > eps * eps * 4);
  if (validParts.length < 2) {
    throw new Error('切割线未完整穿透多边形，请从外部起笔穿过至另一侧');
  }

  const snapped = validParts
    .map((poly) =>
      poly
        .map((ring) => {
          const restored = ring.map((pt) => {
            const c = [pt[0], pt[1]] as Coordinate;
            const nearest = closestPointOnPolyline(c, shiftedCutter);
            const p = nearest.dist <= eps * 1.8 ? nearest.point : c;
            return [p[0] + cx, p[1] + cy] as Coordinate;
          });
          return cleanRing(restored, eps * 0.1);
        })
        .filter((ring) => ring.length >= 4 && ringArea2D(ring) > 0),
    )
    .filter((poly) => poly.length > 0);

  if (snapped.length < 2) {
    throw new Error('切割线未完整穿透多边形，请重新绘制切割线');
  }

  const baseName = options.namePrefix || String(feature.get('name') || '拆分区域');
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = emitClipMultiPolygon(plot, snapped as ClipMultiPolygon, feature, baseName, true);
    if (replace) plot.store.remove(feature.getId()!);
    if (created.length) plot.store.select(created);
  });
  return created;
}

export function explodePolygonParts(
  plot: Plot,
  feature: Feature,
  options: SpatialOpOptions = {},
): Feature[] {
  const replace = options.replace ?? true;
  if (replace) assertUnlocked([feature]);
  const parts = readPolygon(feature, false);
  const items: ClipPolygon[] =
    parts.length > 1
      ? parts
      : parts[0]?.length > 1
        ? parts[0].map((ring) => [ring])
        : [];
  if (items.length < 2) throw new Error('当前要素仅包含单个闭合面，无需拆离');

  const baseName = options.namePrefix || String(feature.get('name') || '拆离面');
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = emitClipMultiPolygon(plot, items, feature, baseName, true);
    if (replace) plot.store.remove(feature.getId()!);
    if (created.length) plot.store.select(created);
  });
  return created;
}

export function polygonToLine(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (!features.length) throw new Error('请先选择至少一个面要素');
  if (options.replace) assertUnlocked(features);
  const created: Feature[] = [];
  plot.history.transaction(() => {
    features.forEach((f, idx) => {
      const polyParts = readPolygon(f, false);
      const rings = polyParts.flatMap((poly) => poly.map((r) => r.map((p) => [p[0], p[1]] as Coordinate)));
      const name = options.namePrefix
        ? `${options.namePrefix}${features.length > 1 ? ` #${idx + 1}` : ''}`
        : `${String(f.get('name') || '面边界')} 边界线`;
      if (rings.length === 1) {
        created.push(addVectorShape(plot, 'Polyline', rings[0], {}, f, name));
      } else {
        const { points, parts } = flattenParts('MultiLineString', rings);
        created.push(addVectorShape(plot, 'MultiLineString', points, { params: { parts } }, f, name));
      }
    });
    if (options.replace) features.forEach((f) => plot.store.remove(f.getId()!));
    if (created.length) plot.store.select(created);
  });
  return created;
}

// ============================================================================
// Buffer, BBox, Centroid & Spatial Metrics Calculation
// ============================================================================

function radiusInMapAxes(plot: Plot, meters: number, coord: Coordinate): [number, number] {
  const proj = getProj(plot);
  const code = proj.getCode();
  if (code === 'EPSG:4326') {
    const latRad = (coord[1] * Math.PI) / 180;
    return [meters / (111319.49 * Math.max(0.1, Math.cos(latRad))), meters / 111319.49];
  }
  const r = metersToMapUnits(plot, meters, coord);
  return [r, r];
}

function bufferLineRings(plot: Plot, lines: Coordinate[][], absMeters: number, cx: number, cy: number): ClipMultiPolygon {
  const capsules: ClipPolygon[] = [];
  for (const line of lines) {
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i];
      const b = line[i + 1];
      const mid: Coordinate = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const [rx, ry] = radiusInMapAxes(plot, absMeters, mid);
      capsules.push(buildCapsule([a[0] - cx, a[1] - cy], [b[0] - cx, b[1] - cy], rx, ry));
    }
  }
  if (!capsules.length) return [];
  const [first, ...rest] = capsules;
  return rest.length ? clipping.union(first, ...rest) : [first];
}

export function bufferGeometry(
  plot: Plot,
  features: Feature[],
  radiusMeters: number,
  options: SpatialOpOptions = {},
): Feature[] {
  if (!features.length) throw new Error('请先选择至少一个要素');
  if (!Number.isFinite(radiusMeters) || radiusMeters === 0) throw new Error('缓冲半径不能为 0');
  if (options.replace) assertUnlocked(features);

  const proj = getProj(plot);
  const created: Feature[] = [];

  plot.history.transaction(() => {
    features.forEach((f, idx) => {
      const g = f.getGeometry();
      if (!g) return;
      const gType = g.getType();
      const label =
        options.namePrefix ||
        `${String(f.get('name') || '要素')} 缓冲区 (${radiusMeters > 0 ? '+' : ''}${Math.round(radiusMeters)}m)`;

      if (gType === 'Point') {
        if (radiusMeters < 0) throw new Error('点要素仅支持正值缓冲半径');
        const ll = toLonLat((g as Point).getCoordinates(), proj) as Coordinate;
        const ring = Array.from({ length: 64 }, (_, i) =>
          fromLonLat(sphereOffset(ll, radiusMeters, (i * Math.PI * 2) / 64), proj),
        ) as Coordinate[];
        created.push(addVectorShape(plot, 'Polygon', ring, {}, f, label));
        return;
      }

      if (gType === 'LineString' || gType === 'MultiLineString') {
        if (radiusMeters < 0) throw new Error('线要素仅支持正值缓冲半径');
        const lines = readLineParts(f);
        const [minX, minY, maxX, maxY] = g.getExtent();
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const buf = bufferLineRings(plot, lines, radiusMeters, cx, cy);
        const unshifted = buf.map((poly) =>
          poly.map((ring) => ring.map(([x, y]) => [x + cx, y + cy] as [number, number])),
        ) as ClipMultiPolygon;
        created.push(...emitClipMultiPolygon(plot, unshifted, f, label, false));
        return;
      }

      if (gType === 'Polygon' || gType === 'MultiPolygon') {
        const poly = readPolygon(f, false);
        const [minX, minY, maxX, maxY] = g.getExtent();
        const cx = (minX + maxX) / 2;
        const cy = (minY + maxY) / 2;
        const shiftedPoly = poly.map((p) =>
          p.map((ring) => ring.map(([x, y]) => [x - cx, y - cy] as [number, number])),
        ) as ClipMultiPolygon;
        const boundaryLines = poly.flatMap((p) => p.map((r) => r.map((pt) => [pt[0], pt[1]] as Coordinate)));
        const band = bufferLineRings(plot, boundaryLines, Math.abs(radiusMeters), cx, cy);
        const res =
          radiusMeters > 0
            ? clipping.union(shiftedPoly, band)
            : clipping.difference(shiftedPoly, band);
        const unshifted = res.map((p) =>
          p.map((ring) => ring.map(([x, y]) => [x + cx, y + cy] as [number, number])),
        ) as ClipMultiPolygon;
        const emitted = emitClipMultiPolygon(plot, unshifted, f, label, false);
        if (!emitted.length && radiusMeters < 0) {
          throw new Error(`内缩缓冲失败：-${Math.abs(radiusMeters)}m 超出面宽度`);
        }
        created.push(...emitted);
        return;
      }

      throw new Error(`暂不支持对几何类型 ${gType} 生成缓冲区${idx ? '' : ''}`);
    });
    if (options.replace && created.length) features.forEach((f) => plot.store.remove(f.getId()!));
    if (created.length) plot.store.select(created);
  });
  return created;
}

export function createBoundingBox(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (!features.length) throw new Error('请先选择至少一个要素');
  const extents = features.map((f) => f.getGeometry()?.getExtent()).filter((e): e is number[] => Boolean(e));
  if (!extents.length) throw new Error('无法获取几何范围');
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const e of extents) {
    minX = Math.min(minX, e[0]);
    minY = Math.min(minY, e[1]);
    maxX = Math.max(maxX, e[2]);
    maxY = Math.max(maxY, e[3]);
  }
  if (maxX - minX <= 0 || maxY - minY <= 0) {
    const pad = metersToMapUnits(plot, 100, [(minX + maxX) / 2, (minY + maxY) / 2]);
    minX -= pad;
    maxX += pad;
    minY -= pad;
    maxY += pad;
  }
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = [
      addVectorShape(
        plot,
        'RectAngle',
        [
          [minX, minY],
          [maxX, maxY],
        ],
        {},
        features[0],
        options.namePrefix || '要素外接矩形',
      ),
    ];
    if (options.replace) {
      assertUnlocked(features);
      features.forEach((f) => plot.store.remove(f.getId()!));
    }
    plot.store.select(created);
  });
  return created;
}

export function createCentroidPoint(
  plot: Plot,
  features: Feature[],
  options: SpatialOpOptions = {},
): Feature[] {
  if (!features.length) throw new Error('请先选择至少一个要素');
  const metrics = computeSpatialMetrics(plot, features);
  if (!metrics.centroid) throw new Error('无法计算质心坐标');
  let created: Feature[] = [];
  plot.history.transaction(() => {
    created = [
      addVectorShape(
        plot,
        'Point',
        [metrics.centroid!],
        {},
        features[0],
        options.namePrefix || '几何质心',
      ),
    ];
    plot.store.select(created);
  });
  return created;
}

function bearingInfo(aLonLat: Coordinate, bLonLat: Coordinate): { deg: number; label: string } {
  const rad = Math.PI / 180;
  const lat1 = aLonLat[1] * rad;
  const lat2 = bLonLat[1] * rad;
  const dLon = (bLonLat[0] - aLonLat[0]) * rad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const deg = (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
  const dirs = ['正北 (N)', '东北 (NE)', '正东 (E)', '东南 (SE)', '正南 (S)', '西南 (SW)', '正西 (W)', '西北 (NW)'];
  const label = dirs[Math.round(deg / 45) % 8];
  return { deg, label };
}

function lineMidpoint(coords: Coordinate[]): Coordinate | undefined {
  if (!coords.length) return undefined;
  if (coords.length === 1) return coords[0];
  let total = 0;
  const segs: number[] = [];
  for (let i = 1; i < coords.length; i++) {
    const l = Math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1]);
    segs.push(l);
    total += l;
  }
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    if (acc + segs[i] >= half && segs[i] > 0) {
      const t = (half - acc) / segs[i];
      return [
        coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t,
        coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t,
      ];
    }
    acc += segs[i];
  }
  return coords[Math.floor(coords.length / 2)];
}

function polygonCentroid(ring: Coordinate[]): Coordinate | undefined {
  const closed = ensureClosed(ring);
  if (closed.length < 4) return ring[0];
  let areaSum = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < closed.length - 1; i++) {
    const [x0, y0] = closed[i];
    const [x1, y1] = closed[i + 1];
    const f = x0 * y1 - x1 * y0;
    areaSum += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (Math.abs(areaSum) < 1e-12) {
    const open = stripClose(closed);
    return [
      open.reduce((s, p) => s + p[0], 0) / open.length,
      open.reduce((s, p) => s + p[1], 0) / open.length,
    ];
  }
  return [cx / (3 * areaSum), cy / (3 * areaSum)];
}

function extractEdges(feature: Feature): Array<[Coordinate, Coordinate]> {
  const g = feature.getGeometry();
  if (!g) return [];
  const t = g.getType();
  const segs: Array<[Coordinate, Coordinate]> = [];
  const pushSeq = (seq: Coordinate[]) => {
    for (let i = 1; i < seq.length; i++) segs.push([seq[i - 1], seq[i]]);
  };
  if (t === 'LineString') pushSeq((g as LineString).getCoordinates() as Coordinate[]);
  else if (t === 'MultiLineString') ((g as MultiLineString).getCoordinates() as Coordinate[][]).forEach(pushSeq);
  else if (t === 'Polygon') ((g as Polygon).getCoordinates() as Coordinate[][]).forEach((r) => pushSeq(ensureClosed(r)));
  else if (t === 'MultiPolygon')
    ((g as MultiPolygon).getCoordinates() as Coordinate[][][]).forEach((p) => p.forEach((r) => pushSeq(ensureClosed(r))));
  return segs;
}

export function computeSpatialMetrics(plot: Plot, features: Feature[]): SpatialMetricsReport {
  const proj = getProj(plot);
  const empty: SpatialMetricsReport = {
    kind: 'empty',
    featureCount: 0,
    counts: { points: 0, lines: 0, polygons: 0 },
    totalAreaM2: 0,
    totalAreaKm2: 0,
    totalAreaHa: 0,
    holeAreaKm2: 0,
    totalLengthM: 0,
    totalLengthKm: 0,
    straightDistanceM: 0,
    sinuosity: 1,
    bearingDeg: null,
    bearingLabel: '—',
    perimeterM: 0,
    perimeterKm: 0,
    vertexCount: 0,
    partCount: 0,
    holeCount: 0,
    selfIntersectionCount: 0,
    intersectionPoints: [],
  };
  if (!features.length) return empty;

  const pointFeats: Feature[] = [];
  const lineFeats: Feature[] = [];
  const polyFeats: Feature[] = [];

  for (const f of features) {
    const t = f.getGeometry()?.getType();
    if (t === 'Point') pointFeats.push(f);
    else if (t === 'LineString' || t === 'MultiLineString') lineFeats.push(f);
    else if (t === 'Polygon' || t === 'MultiPolygon') polyFeats.push(f);
  }

  let kind: SpatialMetricsReport['kind'] = 'mixed';
  if (pointFeats.length === features.length) kind = features.length === 1 ? 'point' : 'points';
  else if (lineFeats.length === features.length) kind = features.length === 1 ? 'line' : 'lines';
  else if (polyFeats.length === features.length) kind = features.length === 1 ? 'polygon' : 'polygons';

  const extents = features.map((f) => f.getGeometry()?.getExtent()).filter((e): e is number[] => Boolean(e));
  let extent: [number, number, number, number] | undefined;
  let extentLonLat: [number, number, number, number] | undefined;
  if (extents.length) {
    let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const e of extents) {
      minX = Math.min(minX, e[0]);
      minY = Math.min(minY, e[1]);
      maxX = Math.max(maxX, e[2]);
      maxY = Math.max(maxY, e[3]);
    }
    extent = [minX, minY, maxX, maxY];
    const sw = toLonLat([minX, minY], proj);
    const ne = toLonLat([maxX, maxY], proj);
    extentLonLat = [sw[0], sw[1], ne[0], ne[1]];
  }

  let totalAreaM2 = 0;
  let holeAreaM2 = 0;
  let totalLengthM = 0;
  let perimeterM = 0;
  let vertexCount = 0;
  let partCount = 0;
  let holeCount = 0;
  let selfIntersectionCount = 0;
  let straightDistanceM = 0;
  let bearingDeg: number | null = null;
  let bearingLabel = '—';
  let midpoint: Coordinate | undefined;

  vertexCount += pointFeats.length;
  partCount += pointFeats.length;

  for (const f of lineFeats) {
    const g = f.getGeometry()!;
    if (g instanceof LineString) {
      const coords = g.getCoordinates() as Coordinate[];
      totalLengthM += getLength(g, { projection: proj });
      vertexCount += coords.length;
      partCount += 1;
      selfIntersectionCount += countSelfIntersections(coords);
      if (lineFeats.length === 1 && coords.length >= 2) {
        const aLL = toLonLat(coords[0], proj) as Coordinate;
        const bLL = toLonLat(coords[coords.length - 1], proj) as Coordinate;
        straightDistanceM = getDistance(aLL, bLL);
        const b = bearingInfo(aLL, bLL);
        bearingDeg = b.deg;
        bearingLabel = b.label;
        midpoint = lineMidpoint(coords);
      }
    } else if (g instanceof MultiLineString) {
      const lines = g.getCoordinates() as Coordinate[][];
      partCount += lines.length;
      lines.forEach((l) => {
        const ls = new LineString(l);
        totalLengthM += getLength(ls, { projection: proj });
        vertexCount += l.length;
        selfIntersectionCount += countSelfIntersections(l);
      });
    }
  }

  for (const f of polyFeats) {
    const g = f.getGeometry()!;
    totalAreaM2 += Math.abs(getArea(g, { projection: proj }));
    const polys =
      g instanceof Polygon ? [g.getCoordinates() as Coordinate[][]] : (g as MultiPolygon).getCoordinates() as Coordinate[][][];
    partCount += polys.length;
    polys.forEach((poly) => {
      poly.forEach((ring, rIdx) => {
        const closed = ensureClosed(ring);
        vertexCount += stripClose(closed).length;
        perimeterM += getLength(new LineString(closed), { projection: proj });
        selfIntersectionCount += countSelfIntersections(closed);
        if (rIdx > 0) {
          holeCount += 1;
          holeAreaM2 += Math.abs(getArea(new Polygon([closed]), { projection: proj }));
        }
      });
    });
  }

  // Centroid
  let centroid: Coordinate | undefined;
  if (features.length === 1) {
    if (pointFeats.length === 1) {
      centroid = (pointFeats[0].getGeometry() as Point).getCoordinates().slice(0, 2) as Coordinate;
    } else if (lineFeats.length === 1) {
      centroid = midpoint || (extent ? (getCenter(extent) as Coordinate) : undefined);
    } else if (polyFeats.length === 1) {
      const g = polyFeats[0].getGeometry()!;
      const outer = g instanceof Polygon ? g.getCoordinates()[0] : (g as MultiPolygon).getCoordinates()[0]?.[0];
      if (outer) centroid = polygonCentroid(outer as Coordinate[]);
    }
  } else if (pointFeats.length === features.length) {
    const pts = readPointCoords(pointFeats);
    centroid = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
  } else if (extent) {
    centroid = getCenter(extent) as Coordinate;
  }

  // Multi-point metrics (pairwise distance, bearing if 2 points, convex hull if >= 3)
  let minPairDistanceM: number | undefined;
  let maxPairDistanceM: number | undefined;
  let convexHullAreaKm2: number | undefined;
  let convexHullRing: Coordinate[] | undefined;

  if (pointFeats.length >= 2) {
    const pts = readPointCoords(pointFeats);
    const lls = pts.map((p) => toLonLat(p, proj) as Coordinate);
    minPairDistanceM = Infinity;
    maxPairDistanceM = 0;
    for (let i = 0; i < lls.length; i++) {
      for (let j = i + 1; j < lls.length; j++) {
        const d = getDistance(lls[i], lls[j]);
        if (d < minPairDistanceM) minPairDistanceM = d;
        if (d > maxPairDistanceM) maxPairDistanceM = d;
      }
    }
    if (pointFeats.length === 2 && features.length === 2) {
      straightDistanceM = maxPairDistanceM;
      totalLengthM = maxPairDistanceM;
      const b = bearingInfo(lls[0], lls[1]);
      bearingDeg = b.deg;
      bearingLabel = b.label;
      midpoint = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2];
    }
    if (pointFeats.length >= 3) {
      const hull = convexHull(pts);
      if (hull.length >= 3) {
        const closedHull = ensureClosed(hull);
        convexHullRing = closedHull;
        convexHullAreaKm2 = Math.abs(getArea(new Polygon([closedHull]), { projection: proj })) / 1_000_000;
      }
    }
  }

  // Multi-polygon overlap, union & relation
  let unionAreaKm2: number | undefined;
  let overlapAreaKm2: number | undefined;
  let overlapPercent: number | undefined;
  let relation: SpatialMetricsReport['relation'];

  if (polyFeats.length >= 2) {
    try {
      const polys = polyFeats.map((f) => readPolygon(f, false));
      const [first, ...rest] = polys;
      const unionRes = clipping.union(first, ...rest);
      const unionCoords = unionRes.map((p) => p.map((r) => ensureClosed(r as Coordinate[])));
      if (unionCoords.length) {
        unionAreaKm2 = Math.abs(getArea(new MultiPolygon(unionCoords), { projection: proj })) / 1_000_000;
      }
      if (polyFeats.length === 2) {
        const interRes = clipping.intersection(polys[0], polys[1]);
        const interCoords = interRes.map((p) => p.map((r) => ensureClosed(r as Coordinate[])));
        const interAreaM2 = interCoords.length
          ? Math.abs(getArea(new MultiPolygon(interCoords), { projection: proj }))
          : 0;
        overlapAreaKm2 = interAreaM2 / 1_000_000;
        const a0 = Math.abs(getArea(polyFeats[0].getGeometry()!, { projection: proj }));
        const a1 = Math.abs(getArea(polyFeats[1].getGeometry()!, { projection: proj }));
        const minA = Math.min(a0, a1);
        overlapPercent = minA > 0 ? Math.min(100, (interAreaM2 / minA) * 100) : 0;

        const e0 = polyFeats[0].getGeometry()!.getExtent();
        const e1 = polyFeats[1].getGeometry()!.getExtent();
        if (interAreaM2 <= 1e-6) {
          relation = 'disjoint';
        } else if (a0 > 0 && a1 > 0 && Math.abs(interAreaM2 - a1) / a1 < 1e-3 && containsExtent(e0, e1)) {
          relation = 'contains';
        } else if (a0 > 0 && a1 > 0 && Math.abs(interAreaM2 - a0) / a0 < 1e-3 && containsExtent(e1, e0)) {
          relation = 'within';
        } else {
          relation = 'intersects';
        }
      }
    } catch {
      // Ignore degenerate clipping errors during read-only metric inspection
    }
  }

  // Crossings between pairs of non-point features (line-line, line-polygon, polygon-polygon)
  const intersectionPoints: Coordinate[] = [];
  if (features.length >= 2) {
    const segGroups = features.map(extractEdges);
    for (let i = 0; i < segGroups.length; i++) {
      if (!segGroups[i].length) continue;
      for (let j = i + 1; j < segGroups.length; j++) {
        if (!segGroups[j].length) continue;
        const extA = features[i].getGeometry()!.getExtent();
        const extB = features[j].getGeometry()!.getExtent();
        if (!extentsIntersect(extA, extB)) continue;
        for (const [a, b] of segGroups[i]) {
          for (const [c, d] of segGroups[j]) {
            const hit = segmentCross(a, b, c, d);
            if (hit && !intersectionPoints.some((p) => samePt(p, hit.point, 1e-5))) {
              intersectionPoints.push(hit.point);
            }
            if (intersectionPoints.length >= 64) break;
          }
          if (intersectionPoints.length >= 64) break;
        }
      }
    }
  }

  // Point-to-Line or Point-to-Polygon nearest distance & containment
  let nearestDistanceM: number | undefined;
  let nearestFootPoint: Coordinate | undefined;
  let pointInsidePolygon: boolean | undefined;

  if (pointFeats.length === 1 && features.length === 2 && (lineFeats.length === 1 || polyFeats.length === 1)) {
    const pt = (pointFeats[0].getGeometry() as Point).getCoordinates().slice(0, 2) as Coordinate;
    const other = lineFeats[0] || polyFeats[0];
    const g = other.getGeometry()!;
    const closest = g.getClosestPoint(pt).slice(0, 2) as Coordinate;
    nearestFootPoint = closest;
    nearestDistanceM = getDistance(toLonLat(pt, proj), toLonLat(closest, proj));
    if (polyFeats.length === 1) {
      pointInsidePolygon = (g as Polygon | MultiPolygon).intersectsCoordinate(pt);
    }
  }

  const sinuosity = straightDistanceM > 0 ? totalLengthM / straightDistanceM : 1;

  return {
    kind,
    featureCount: features.length,
    counts: { points: pointFeats.length, lines: lineFeats.length, polygons: polyFeats.length },
    totalAreaM2,
    totalAreaKm2: totalAreaM2 / 1_000_000,
    totalAreaHa: totalAreaM2 / 10_000,
    holeAreaKm2: holeAreaM2 / 1_000_000,
    totalLengthM,
    totalLengthKm: totalLengthM / 1000,
    straightDistanceM,
    sinuosity,
    bearingDeg,
    bearingLabel,
    perimeterM,
    perimeterKm: perimeterM / 1000,
    vertexCount,
    partCount,
    holeCount,
    selfIntersectionCount,
    centroid,
    centroidLonLat: centroid ? (toLonLat(centroid, proj) as Coordinate) : undefined,
    midpoint,
    midpointLonLat: midpoint ? (toLonLat(midpoint, proj) as Coordinate) : undefined,
    extent,
    extentLonLat,
    minPairDistanceM: Number.isFinite(minPairDistanceM) ? minPairDistanceM : undefined,
    maxPairDistanceM,
    convexHullAreaKm2,
    convexHullRing,
    unionAreaKm2,
    overlapAreaKm2,
    overlapPercent,
    relation,
    intersectionPoints,
    nearestDistanceM,
    nearestFootPoint,
    pointInsidePolygon,
  };
}
