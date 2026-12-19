import { transform } from 'ol/proj';
import type { PlotShapeDefinition, Coordinate } from '../types';
import { getBezierPoints } from '../utils/utils';
import { createOrientedFrame, readShapeRotation } from '../geometry/oriented';
import type { ShapeRegistry } from './shapes';

const full = Math.PI * 2;
const rad = Math.PI / 180;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function arc(center: Coordinate, radius: number, start: number, sweep: number, steps: number): Coordinate[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = start + sweep * (i / steps);
    return [center[0] + radius * Math.cos(a), center[1] + radius * Math.sin(a)];
  });
}

function radial(type: string): PlotShapeDefinition {
  const sector = type === 'AnnularSector';
  return {
    type,
    name: type === 'RegularPolygon' ? '正多边形' : sector ? '环形扇区' : '圆环',
    category: 'polygon',
    geometry: 'Polygon',
    minPoints: sector ? 3 : 2,
    maxPoints: sector ? 3 : 2,
    defaultParams: type === 'RegularPolygon' ? { sides: 6 } : { innerRatio: 0.5 },
    capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
    generate: ([center, edge, end], { params = {} }) => {
      if (!edge) return [];
      const angle = (p: Coordinate) => Math.atan2(p[1] - center[1], p[0] - center[0]);
      const start = angle(edge);
      const radius = Math.hypot(edge[0] - center[0], edge[1] - center[1]);
      if (type === 'RegularPolygon') {
        const sides = clamp(Math.floor(Number(params.sides) || 6), 3, 360);
        return arc(center, radius, start, full, sides).slice(0, -1);
      }
      const sweep = sector && end ? (angle(end) - start + full) % full : full;
      const ratio = clamp(Number(params.innerRatio) || 0.5, 0.01, 0.99);
      const outer = arc(center, radius, start, sweep, 96);
      const inner = arc(center, radius * ratio, start, sweep, 96).reverse();
      if (sector) return [...outer, ...inner];
      return [outer.slice(0, -1), inner.slice(0, -1)];
    },
  };
}

function toVec([lon, lat]: Coordinate) {
  const phi = lat * rad;
  const lam = lon * rad;
  return [Math.cos(phi) * Math.cos(lam), Math.cos(phi) * Math.sin(lam), Math.sin(phi)];
}

function greatCircle([start, end]: Coordinate[], steps: number, projection?: string): Coordinate[] {
  if (!end) return start ? [start] : [];
  const proj =
    projection ||
    (Math.abs(start[0]) <= 180 && Math.abs(start[1]) <= 90 && Math.abs(end[0]) <= 180 && Math.abs(end[1]) <= 90
      ? 'EPSG:4326'
      : 'EPSG:3857');
  let p1: Coordinate;
  let p2: Coordinate;
  try {
    p1 = (proj === 'EPSG:4326' ? start : transform(start, proj, 'EPSG:4326')) as Coordinate;
    p2 = (proj === 'EPSG:4326' ? end : transform(end, proj, 'EPSG:4326')) as Coordinate;
  } catch {
    return [start, end];
  }
  if (!p1.every(Number.isFinite) || !p2.every(Number.isFinite) || Math.abs(p1[1]) > 90 || Math.abs(p2[1]) > 90)
    return [start, end];
  const u = toVec(p1);
  const v = toVec(p2);
  const omega = Math.acos(clamp(u[0] * v[0] + u[1] * v[1] + u[2] * v[2], -1, 1));
  if (omega < 1e-6 || Math.abs(Math.PI - omega) < 1e-6) return [start, end];
  const sinOmega = Math.sin(omega);
  const unwrappedEnd = Math.abs(p1[0] - p2[0]) <= 180;
  let prevLon = p1[0];
  return Array.from({ length: steps + 1 }, (_, i): Coordinate => {
    if (i === 0) return start.slice() as Coordinate;
    if (i === steps && unwrappedEnd) return end.slice() as Coordinate;
    const t = i / steps;
    const a = Math.sin((1 - t) * omega) / sinOmega;
    const b = Math.sin(t * omega) / sinOmega;
    const x = a * u[0] + b * v[0];
    const y = a * u[1] + b * v[1];
    const z = a * u[2] + b * v[2];
    let lon = Math.atan2(y, x) / rad;
    lon += Math.round((prevLon - lon) / 360) * 360;
    prevLon = lon;
    let lat = Math.atan2(z, Math.hypot(x, y)) / rad;
    if (proj === 'EPSG:3857') lat = clamp(lat, -85.05112878, 85.05112878);
    return (proj === 'EPSG:4326' ? [lon, lat] : transform([lon, lat], 'EPSG:4326', proj)) as Coordinate;
  });
}

/** Optional shapes. Register before importing any scene that references them. */
export function registerDrawingShapes(registry: ShapeRegistry) {
  const definitions: PlotShapeDefinition[] = [
    radial('RegularPolygon'),
    radial('Annulus'),
    radial('AnnularSector'),
    {
      type: 'BezierCurve',
      name: '贝塞尔曲线',
      category: 'line',
      geometry: 'LineString',
      minPoints: 3,
      maxPoints: 4,
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
      generate: getBezierPoints,
    },
    {
      type: 'RoundedRectangle',
      name: '圆角矩形',
      category: 'polygon',
      geometry: 'Polygon',
      minPoints: 2,
      maxPoints: 2,
      defaultParams: { cornerRatio: 0.18 },
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
      generate: ([a, b], shapeParams = {}) => {
        if (!b) return [];
        const params = shapeParams.params || {};
        const rotation = readShapeRotation(shapeParams);
        const { du, dv, toWorld } = createOrientedFrame(a, b, rotation);
        const [minU, maxU] = du >= 0 ? [0, du] : [du, 0];
        const [minV, maxV] = dv >= 0 ? [0, dv] : [dv, 0];
        const w = maxU - minU;
        const h = maxV - minV;
        if (!w || !h) return [];
        const r = Math.min(w, h) * clamp(Number(params.cornerRatio ?? 0.18), 0, 0.5);
        if (!r) {
          return [toWorld(minU, minV), toWorld(maxU, minV), toWorld(maxU, maxV), toWorld(minU, maxV)];
        }
        const half = Math.PI / 2;
        return [
          ...arc([maxU - r, maxV - r], r, 0, half, 8),
          ...arc([minU + r, maxV - r], r, half, half, 8),
          ...arc([minU + r, minV + r], r, Math.PI, half, 8),
          ...arc([maxU - r, minV + r], r, Math.PI * 1.5, half, 8),
        ].map(([u, v]) => toWorld(u, v));
      },
    },
    {
      type: 'Star',
      name: '星形',
      category: 'polygon',
      geometry: 'Polygon',
      minPoints: 2,
      maxPoints: 2,
      defaultParams: { points: 5, innerRatio: 0.45 },
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
      generate: ([center, edge], { params = {} }) => {
        if (!edge) return [];
        const radius = Math.hypot(edge[0] - center[0], edge[1] - center[1]);
        if (!(radius > 0)) return [];
        const spikes = clamp(Math.floor(Number(params.points) || 5), 3, 64);
        const innerRatio = clamp(Number(params.innerRatio) || 0.45, 0.05, 0.95);
        const start = Math.atan2(edge[1] - center[1], edge[0] - center[0]);
        return Array.from({ length: spikes * 2 }, (_, i): Coordinate => {
          const angle = start + (i * Math.PI) / spikes;
          const r = i % 2 ? radius * innerRatio : radius;
          return [center[0] + r * Math.cos(angle), center[1] + r * Math.sin(angle)];
        });
      },
    },
    {
      type: 'GreatCircle',
      name: '大圆弧线',
      category: 'line',
      geometry: 'LineString',
      minPoints: 2,
      maxPoints: 2,
      defaultParams: { steps: 64 },
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
      generate: (points, { params = {} }, context) =>
        greatCircle(points, clamp(Math.floor(Number(params.steps) || 64), 4, 256), context?.projection),
    },
  ];
  if (definitions.some((def) => registry.has(def.type))) throw new Error('Drawing shapes already registered');
  const releases = definitions.map((def) => registry.register(def));
  return () => releases.forEach((release) => release());
}
