import { getDistance, offset } from 'ol/sphere';
import { Fill, Stroke, Style } from 'ol/style';
import type { Coordinate } from '../types';

/** Planar input is in map units. Spherical input is longitude/latitude and distances are metres. */
export function measurePath(points: Coordinate[], spherical = false) {
  return points.reduce((total, p, i) => {
    if (!i) return total;
    const a = points[i - 1];
    return total + (spherical ? getDistance(a, p) : Math.hypot(p[0] - a[0], p[1] - a[1]));
  }, 0);
}

export function pointBuffer(center: Coordinate, radius: number, spherical = false): Coordinate[] {
  if (!(radius > 0) || !Number.isFinite(radius)) throw new Error('Expected a positive radius');
  const ring = Array.from({ length: 96 }, (_, i): Coordinate => {
    const angle = (i * Math.PI) / 48;
    if (spherical) return offset(center, radius, Math.PI / 2 - angle) as Coordinate;
    return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
  });
  return [...ring, ring[0].slice() as Coordinate];
}

/** Sample by cumulative distance, including both endpoints. */
export function samplePath(points: Coordinate[], interval: number): Coordinate[] {
  if (!Number.isFinite(interval) || interval <= 0 || measurePath(points) / interval > 100000)
    throw new Error('Invalid sample interval or too many samples');
  if (points.length < 2) return points.slice();
  const samples = [points[0]];
  let total = 0;
  points.slice(1).forEach((b, i) => {
    const a = points[i];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const length = Math.hypot(dx, dy);
    if (!length) return;
    while (samples.length * interval < total + length) {
      const t = (samples.length * interval - total) / length;
      samples.push([a[0] + dx * t, a[1] + dy * t]);
    }
    total += length;
  });
  if (total) samples.push(points[points.length - 1]);
  return samples;
}

/** Unique point of intersection of two finite segments. Collinear overlaps have no unique point. */
export function segmentIntersection(
  a: Coordinate,
  b: Coordinate,
  c: Coordinate,
  d: Coordinate,
): Coordinate | undefined {
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  const u = d[0] - c[0];
  const v = d[1] - c[1];
  const det = x * v - y * u;
  if (!det) return undefined;
  const t = ((c[0] - a[0]) * v - (c[1] - a[1]) * u) / det;
  const s = ((c[0] - a[0]) * y - (c[1] - a[1]) * x) / det;
  if (s < 0 || s > 1 || t < 0 || t > 1) return undefined;
  return [a[0] + x * t, a[1] + y * t];
}

export function thematicFill(key: string, colors: Record<string, string>, fallback = '#ccc') {
  const cache = new Map<string, Style>();
  return (feature: { get: (name: string) => unknown }) => {
    const value = String(feature.get(key));
    const color = Object.prototype.hasOwnProperty.call(colors, value) ? colors[value] : fallback;
    if (!cache.has(color))
      cache.set(color, new Style({ fill: new Fill({ color }), stroke: new Stroke({ color: '#fff', width: 1 }) }));
    return cache.get(color)!;
  };
}

/** Index pairs for non-adjacent segments with a unique intersection. Close rings explicitly. */
export function selfIntersections(path: Coordinate[]) {
  const hits: { first: number; second: number; point: Coordinate }[] = [];
  const last = path.length - 1;
  if (last < 3) return hits;
  const closed = path[0][0] === path[last][0] && path[0][1] === path[last][1];
  for (let i = 0; i < last; i++) {
    for (let j = i + 2; j < last; j++) {
      if (closed && i === 0 && j === last - 1) continue;
      const point = segmentIntersection(path[i], path[i + 1], path[j], path[j + 1]);
      if (point) hits.push({ first: i, second: j, point });
    }
  }
  return hits;
}
