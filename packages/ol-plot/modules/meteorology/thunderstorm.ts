import Polygon from 'ol/geom/Polygon.js';
import type { State as RenderState } from 'ol/render.js';
import type { RenderFunction } from 'ol/style/Style.js';
import type { Coordinate } from '../../src/types';
import type { MeteorologicalParams, MeteorologicalSymbolTheme } from './types';

export const THUNDERSTORM_HIDE_AREA_CSS_PX2 = 1800;
export const THUNDERSTORM_LARGE_AREA_CSS_PX2 = 14400;

export type ThunderstormAreaTier = 'hidden' | 'medium' | 'large';

export interface ThunderstormAnchorResult {
  tier: ThunderstormAreaTier;
  bboxAreaCss: number;
  anchors: Coordinate[];
}

export interface ThunderstormRenderers {
  renderer: RenderFunction;
  hitDetectionRenderer: RenderFunction;
}

const LIGHTNING_BOLT_PATH: ReadonlyArray<readonly [number, number]> = [
  [0.1, -0.5],
  [-0.26, 0.06],
  [-0.02, 0.06],
  [-0.12, 0.5],
  [0.26, -0.06],
  [0.02, -0.06],
];

const WIDE_RATIO_CANDIDATES: ReadonlyArray<readonly [number, number]> = [
  [0.28, 0.48],
  [0.72, 0.52],
  [0.32, 0.34],
  [0.68, 0.66],
  [0.32, 0.66],
  [0.68, 0.34],
  [0.22, 0.25],
  [0.78, 0.75],
];

const TALL_RATIO_CANDIDATES: ReadonlyArray<readonly [number, number]> = [
  [0.48, 0.28],
  [0.52, 0.72],
  [0.34, 0.32],
  [0.66, 0.68],
  [0.66, 0.32],
  [0.34, 0.68],
  [0.25, 0.22],
  [0.75, 0.78],
];

const MIN_AREA_EPSILON = 1e-3;
const POINT_EPSILON = 1e-6;

function positiveOr(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function sanitizeRing(raw: unknown): Coordinate[] {
  if (!Array.isArray(raw)) return [];
  const pts: Coordinate[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!Array.isArray(item) || item.length < 2) continue;
    const x = Number(item[0]);
    const y = Number(item[1]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (pts.length > 0) {
      const prev = pts[pts.length - 1];
      if (Math.hypot(x - prev[0], y - prev[1]) <= POINT_EPSILON) continue;
    }
    pts.push([x, y]);
  }
  if (pts.length < 3) return [];
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (Math.hypot(last[0] - first[0], last[1] - first[1]) > POINT_EPSILON) {
    pts.push([first[0], first[1]]);
  }
  return pts.length >= 4 ? pts : [];
}

function sanitizePolygonRings(rawRings: unknown): Coordinate[][] {
  if (!Array.isArray(rawRings) || rawRings.length === 0) return [];
  const rings: Coordinate[][] = [];
  for (let i = 0; i < rawRings.length; i += 1) {
    const ring = sanitizeRing(rawRings[i]);
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}

function unpackPolygons(pixelCoordinates: unknown, state: RenderState): Coordinate[][][] {
  if (!Array.isArray(pixelCoordinates) || pixelCoordinates.length === 0) return [];
  const geomType = state.geometry && typeof state.geometry.getType === 'function' ? state.geometry.getType() : '';
  const polygons: Coordinate[][][] = [];

  if (geomType === 'MultiPolygon') {
    for (let i = 0; i < pixelCoordinates.length; i += 1) {
      const rings = sanitizePolygonRings(pixelCoordinates[i]);
      if (rings.length > 0) polygons.push(rings);
    }
    return polygons;
  }

  if (geomType === 'Polygon') {
    const rings = sanitizePolygonRings(pixelCoordinates);
    if (rings.length > 0) polygons.push(rings);
    return polygons;
  }

  // Defensive nesting check when geometry metadata is unavailable
  const firstRing = pixelCoordinates[0];
  if (Array.isArray(firstRing) && Array.isArray(firstRing[0]) && typeof firstRing[0][0] === 'number') {
    const rings = sanitizePolygonRings(pixelCoordinates);
    if (rings.length > 0) polygons.push(rings);
  } else if (Array.isArray(firstRing) && Array.isArray(firstRing[0]) && Array.isArray(firstRing[0][0])) {
    for (let i = 0; i < pixelCoordinates.length; i += 1) {
      const rings = sanitizePolygonRings(pixelCoordinates[i]);
      if (rings.length > 0) polygons.push(rings);
    }
  }
  return polygons;
}

function pointToSegmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= POINT_EPSILON * POINT_EPSILON) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function distanceToRings(pt: Coordinate, rings: readonly Coordinate[][]): number {
  let minDist = Number.POSITIVE_INFINITY;
  for (let r = 0; r < rings.length; r += 1) {
    const ring = rings[r];
    for (let i = 0; i < ring.length - 1; i += 1) {
      const d = pointToSegmentDistance(pt[0], pt[1], ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]);
      if (d < minDist) minDist = d;
    }
  }
  return minDist;
}

/**
 * Compute deterministic screen-space interior anchors for ThunderstormArea lightning decorations
 * tiered by screen bounding-box area in CSS px²:
 * - < 1800 CSS px²: 0 anchors ('hidden')
 * - 1800..14400 CSS px²: 1 primary interior point ('medium')
 * - >= 14400 CSS px²: up to 3 interior anchors with edge and pair clearance ('large')
 */
export function computeThunderstormAnchors(
  rawRings: readonly Coordinate[][],
  pixelRatio = 1,
  iconSizeCss = 24,
): ThunderstormAnchorResult {
  const rings = sanitizePolygonRings(rawRings);
  if (rings.length === 0) {
    return { tier: 'hidden', bboxAreaCss: 0, anchors: [] };
  }

  const exterior = rings[0];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < exterior.length; i += 1) {
    const [x, y] = exterior[i];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }

  const pr = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  const widthPx = Math.max(0, maxX - minX);
  const heightPx = Math.max(0, maxY - minY);
  const bboxAreaCss = (widthPx / pr) * (heightPx / pr);
  if (!Number.isFinite(bboxAreaCss) || bboxAreaCss < THUNDERSTORM_HIDE_AREA_CSS_PX2) {
    return {
      tier: 'hidden',
      bboxAreaCss: Number.isFinite(bboxAreaCss) ? bboxAreaCss : 0,
      anchors: [],
    };
  }

  const pxPoly = new Polygon(rings);
  if (!(pxPoly.getArea() > MIN_AREA_EPSILON)) {
    return { tier: 'hidden', bboxAreaCss, anchors: [] };
  }

  const interior = pxPoly.getInteriorPoint().getCoordinates();
  if (
    !Array.isArray(interior) ||
    interior.length < 2 ||
    !Number.isFinite(interior[0]) ||
    !Number.isFinite(interior[1])
  ) {
    return { tier: 'hidden', bboxAreaCss, anchors: [] };
  }

  const primary: Coordinate = [interior[0], interior[1]];
  if (!pxPoly.intersectsCoordinate(primary)) {
    return { tier: 'hidden', bboxAreaCss, anchors: [] };
  }

  const anchors: Coordinate[] = [primary];
  if (bboxAreaCss < THUNDERSTORM_LARGE_AREA_CSS_PX2) {
    return { tier: 'medium', bboxAreaCss, anchors };
  }

  const sizePx = positiveOr(iconSizeCss, 24) * pr;
  const edgeMarginPx = sizePx * 0.45;
  const minPairDistPx = sizePx * 1.35;
  const candidates = widthPx >= heightPx ? WIDE_RATIO_CANDIDATES : TALL_RATIO_CANDIDATES;

  for (let i = 0; i < candidates.length && anchors.length < 3; i += 1) {
    const [rx, ry] = candidates[i];
    const candidate: Coordinate = [minX + rx * widthPx, minY + ry * heightPx];
    if (!pxPoly.intersectsCoordinate(candidate)) continue;
    if (distanceToRings(candidate, rings) < edgeMarginPx) continue;

    let tooClose = false;
    for (let j = 0; j < anchors.length; j += 1) {
      if (Math.hypot(candidate[0] - anchors[j][0], candidate[1] - anchors[j][1]) < minPairDistPx) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      anchors.push(candidate);
    }
  }

  return { tier: 'large', bboxAreaCss, anchors };
}

function drawClipPath(ctx: CanvasRenderingContext2D, rings: readonly Coordinate[][]): void {
  ctx.beginPath();
  for (let r = 0; r < rings.length; r += 1) {
    const ring = rings[r];
    if (ring.length < 3) continue;
    ctx.moveTo(ring[0][0], ring[0][1]);
    for (let i = 1; i < ring.length; i += 1) {
      ctx.lineTo(ring[i][0], ring[i][1]);
    }
    ctx.closePath();
  }
  ctx.clip();
}

function drawLightningBolt(
  ctx: CanvasRenderingContext2D,
  center: Coordinate,
  sizePx: number,
  color: string,
  pixelRatio: number,
): void {
  ctx.beginPath();
  for (let i = 0; i < LIGHTNING_BOLT_PATH.length; i += 1) {
    const [nx, ny] = LIGHTNING_BOLT_PATH[i];
    const x = center[0] + nx * sizePx;
    const y = center[1] + ny * sizePx;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();

  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, 1.5 * pixelRatio);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fill();
}

const noopHitDetectionRenderer: RenderFunction = () => undefined;

export function createThunderstormDecorationRenderer(
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): RenderFunction {
  if (params.showDecorations === false) {
    return noopHitDetectionRenderer;
  }

  const boltColor =
    typeof params.color === 'string' && params.color.trim() ? params.color.trim() : theme.secondaryColor || theme.color;
  const iconSizeCss = positiveOr(params.symbolSizePx, theme.symbolSizePx ?? 24);

  return (pixelCoordinates, state) => {
    const ctx = state.context;
    if (!ctx) return;
    const polygons = unpackPolygons(pixelCoordinates, state);
    if (polygons.length === 0) return;

    const pixelRatio = Number.isFinite(state.pixelRatio) && state.pixelRatio > 0 ? state.pixelRatio : 1;
    const sizePx = iconSizeCss * pixelRatio;

    for (let p = 0; p < polygons.length; p += 1) {
      const rings = polygons[p];
      const { anchors } = computeThunderstormAnchors(rings, pixelRatio, iconSizeCss);
      if (anchors.length === 0) continue;

      ctx.save();
      try {
        drawClipPath(ctx, rings);
        for (let i = 0; i < anchors.length; i += 1) {
          drawLightningBolt(ctx, anchors[i], sizePx, boltColor, pixelRatio);
        }
      } finally {
        ctx.restore();
      }
    }
  };
}

export function createThunderstormDecorationRenderers(
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): ThunderstormRenderers {
  return {
    renderer: createThunderstormDecorationRenderer(params, theme),
    hitDetectionRenderer: noopHitDetectionRenderer,
  };
}
