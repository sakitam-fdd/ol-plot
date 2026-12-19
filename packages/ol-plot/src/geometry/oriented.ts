import type { Point } from '@/utils/utils';

export const ORIENTED_TWO_POINT_TYPES = new Set<string>([
  'RectFlag',
  'TriangleFlag',
  'CurveFlag',
  'RectAngle',
  'Ellipse',
  'RoundedRectangle',
]);

export const UNIFORM_SCALE_PLOT_TYPES = new Set<string>([
  'Circle',
  'RegularPolygon',
  'Star',
  'Annulus',
  'Sector',
  'AnnularSector',
  'Arc',
  'Lune',
]);

export function normalizeRadians(rad: number): number {
  if (!Number.isFinite(rad)) return 0;
  const twoPi = Math.PI * 2;
  const normalized = ((((rad + Math.PI) % twoPi) + twoPi) % twoPi) - Math.PI;
  if (Math.abs(normalized) < 1e-12) return 0;
  if (Math.abs(normalized + Math.PI) < 1e-12) return Math.PI;
  return normalized;
}

/**
 * Read orientation angle (radians, CCW in world coordinates) from either a
 * PlotDraw/syncFeatureShapeParams envelope (`{ params: { rotation } }`) or a
 * direct params object (`{ rotation }`).
 */
export function readShapeRotation(rawParams: unknown): number {
  if (!rawParams || typeof rawParams !== 'object') return 0;
  const record = rawParams as Record<string, unknown>;
  const nested =
    record.params && typeof record.params === 'object'
      ? (record.params as Record<string, unknown>).rotation
      : undefined;
  const candidate = nested !== undefined ? nested : record.rotation;
  const value = Number(candidate);
  return Number.isFinite(value) ? value : 0;
}

export interface LocalFrame {
  origin: Point;
  ux: number;
  uy: number;
  vx: number;
  vy: number;
  du: number;
  dv: number;
  toWorld: (u: number, v: number) => Point;
}

export function createOrientedFrame(start: Point, end: Point, rotation = 0): LocalFrame {
  const theta = Number.isFinite(rotation) ? rotation : 0;
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  const vx = -uy;
  const vy = ux;
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const du = dx * ux + dy * uy;
  const dv = dx * vx + dy * vy;
  return {
    origin: start,
    ux,
    uy,
    vx,
    vy,
    du,
    dv,
    toWorld: (u: number, v: number): Point => [start[0] + u * ux + v * vx, start[1] + u * uy + v * vy],
  };
}
