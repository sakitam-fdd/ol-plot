import type { State as RenderState } from 'ol/render.js';
import type { RenderFunction } from 'ol/style/Style.js';
import type { Coordinate } from '../../src/types';
import { resolveLineDash } from './theme';
import type {
  MeteorologicalFrontActivity,
  MeteorologicalParams,
  MeteorologicalSymbolSide,
  MeteorologicalSymbolTheme,
} from './types';
import { positiveOr } from './utils';

export type LineSymbolType =
  | 'ColdFront'
  | 'WarmFront'
  | 'StationaryFront'
  | 'OccludedFront'
  | 'ShearLine'
  | 'ConvergenceLine'
  | 'JetAxis'
  | 'Streamline';

export interface LineRenderers {
  renderer: RenderFunction;
  hitDetectionRenderer: RenderFunction;
}

export interface LineSampleFrame {
  cx: number;
  cy: number;
  theta: number;
  tx: number;
  ty: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

interface FrontToothPlacement {
  s: number;
  kind: 'triangle' | 'semicircle';
  side: MeteorologicalSymbolSide;
  color: string;
  pStart: Coordinate;
  pEnd: Coordinate;
  midX: number;
  midY: number;
  chordLen: number;
  chordTheta: number;
  nx: number;
  ny: number;
  tipX: number;
  tipY: number;
}

const MIN_SEG_EPSILON = 1e-6;
const MIN_SPACING_WIDTH_FACTOR = 1.4;
const MAX_FRONT_TURN_RAD = (55 * Math.PI) / 180;
const MIN_TOOTH_TIP_DISTANCE_FACTOR = 0.85;

function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function sanitizePart(raw: unknown): Coordinate[] {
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
      if (Math.hypot(x - prev[0], y - prev[1]) <= MIN_SEG_EPSILON) continue;
    }
    pts.push([x, y]);
  }
  return pts.length >= 2 ? pts : [];
}

function unpackLineParts(pixelCoordinates: unknown, state: RenderState): Coordinate[][] {
  if (!Array.isArray(pixelCoordinates) || pixelCoordinates.length === 0) return [];
  const geomType = state.geometry && typeof state.geometry.getType === 'function' ? state.geometry.getType() : '';
  const parts: Coordinate[][] = [];

  if (geomType === 'MultiLineString') {
    for (let i = 0; i < pixelCoordinates.length; i += 1) {
      const part = sanitizePart(pixelCoordinates[i]);
      if (part.length >= 2) parts.push(part);
    }
    return parts;
  }

  if (geomType === 'LineString') {
    const part = sanitizePart(pixelCoordinates);
    if (part.length >= 2) parts.push(part);
    return parts;
  }

  // Defensive nesting fallback when geometry metadata is unavailable
  const first = pixelCoordinates[0];
  if (Array.isArray(first) && typeof first[0] === 'number') {
    const part = sanitizePart(pixelCoordinates);
    if (part.length >= 2) parts.push(part);
  } else if (Array.isArray(first) && Array.isArray(first[0])) {
    for (let i = 0; i < pixelCoordinates.length; i += 1) {
      const part = sanitizePart(pixelCoordinates[i]);
      if (part.length >= 2) parts.push(part);
    }
  }
  return parts;
}

export function buildCumulativeDistances(pts: readonly Coordinate[]): number[] {
  const cum: number[] = [0];
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    cum.push(total);
  }
  return cum;
}

function findSegmentIndex(cumDist: readonly number[], distance: number): number {
  let lo = 0;
  let hi = cumDist.length - 2;
  while (lo < hi) {
    const mid = Math.floor((lo + hi + 1) / 2);
    if (cumDist[mid] <= distance) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}

export function samplePointAtDistance(
  pts: readonly Coordinate[],
  cumDist: readonly number[],
  distance: number,
): Coordinate {
  const total = cumDist[cumDist.length - 1];
  if (distance <= 0) return [pts[0][0], pts[0][1]];
  if (distance >= total) {
    const last = pts[pts.length - 1];
    return [last[0], last[1]];
  }
  const idx = findSegmentIndex(cumDist, distance);
  const segStart = cumDist[idx];
  const segLen = cumDist[idx + 1] - segStart;
  if (segLen <= MIN_SEG_EPSILON) return [pts[idx][0], pts[idx][1]];
  const ratio = (distance - segStart) / segLen;
  const a = pts[idx];
  const b = pts[idx + 1];
  return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio];
}

/** Slice a polyline to the sub-path spanning [startDistance, endDistance] in polyline arc-length units. */
export function slicePolylineByArcLength(
  pts: readonly Coordinate[],
  startDistance: number,
  endDistance: number,
  cumDist?: readonly number[],
): Coordinate[] {
  if (!Array.isArray(pts) || pts.length < 2) return [];
  const distances = cumDist && cumDist.length === pts.length ? cumDist : buildCumulativeDistances(pts);
  const total = distances[distances.length - 1];
  const clampedStart = Math.max(0, startDistance);
  const clampedEnd = Math.min(total, endDistance);
  if (clampedEnd <= clampedStart + MIN_SEG_EPSILON) return [];

  const result: Coordinate[] = [samplePointAtDistance(pts, distances, clampedStart)];
  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = distances[i];
    if (d > clampedStart + MIN_SEG_EPSILON && d < clampedEnd - MIN_SEG_EPSILON) {
      result.push([pts[i][0], pts[i][1]]);
    }
  }
  result.push(samplePointAtDistance(pts, distances, clampedEnd));
  return result;
}

function sampleFrameAtDistance(
  pts: readonly Coordinate[],
  cumDist: readonly number[],
  distance: number,
  halfWindowPx: number,
): LineSampleFrame {
  const total = cumDist[cumDist.length - 1];
  const center = samplePointAtDistance(pts, cumDist, distance);
  const halfWin = Math.max(1, halfWindowPx);

  let pPrev = samplePointAtDistance(pts, cumDist, Math.max(0, distance - halfWin));
  let pNext = samplePointAtDistance(pts, cumDist, Math.min(total, distance + halfWin));
  let dx = pNext[0] - pPrev[0];
  let dy = pNext[1] - pPrev[1];

  if (Math.hypot(dx, dy) <= MIN_SEG_EPSILON) {
    const smallWin = Math.max(0.25, halfWin * 0.25);
    pPrev = samplePointAtDistance(pts, cumDist, Math.max(0, distance - smallWin));
    pNext = samplePointAtDistance(pts, cumDist, Math.min(total, distance + smallWin));
    dx = pNext[0] - pPrev[0];
    dy = pNext[1] - pPrev[1];
  }

  if (Math.hypot(dx, dy) <= MIN_SEG_EPSILON) {
    const segIdx = findSegmentIndex(cumDist, Math.min(Math.max(0, distance), total));
    dx = pts[segIdx + 1][0] - pts[segIdx][0];
    dy = pts[segIdx + 1][1] - pts[segIdx][1];
  }

  const theta = Math.atan2(dy, dx);
  const tx = Math.cos(theta);
  const ty = Math.sin(theta);
  const lx = Math.sin(theta);
  const ly = -Math.cos(theta);
  return {
    cx: center[0],
    cy: center[1],
    theta,
    tx,
    ty,
    lx,
    ly,
    rx: -lx,
    ry: -ly,
  };
}

/**
 * Sample the position, unit tangent, and screen left/right normals along a polyline at a given arc length.
 * Returns `null` when the polyline has fewer than 2 valid points or zero total length.
 */
export function sampleLineFrameAtDistance(
  pts: readonly Coordinate[],
  distance: number,
  halfWindowPx = 6,
  cumDist?: readonly number[],
): LineSampleFrame | null {
  if (!Array.isArray(pts) || pts.length < 2) return null;
  const distances = cumDist && cumDist.length === pts.length ? cumDist : buildCumulativeDistances(pts);
  if (distances[distances.length - 1] <= MIN_SEG_EPSILON) return null;
  return sampleFrameAtDistance(pts, distances, distance, halfWindowPx);
}

function computeSymbolCenters(
  totalLengthPx: number,
  endMarginPx: number,
  symbolWidthPx: number,
  spacingPx: number,
): number[] {
  const effectiveSpacing = Math.max(spacingPx, symbolWidthPx * MIN_SPACING_WIDTH_FACTOR);
  if (totalLengthPx < Math.max(2 * endMarginPx + symbolWidthPx, effectiveSpacing) - MIN_SEG_EPSILON) {
    return [];
  }

  const minCenter = endMarginPx + symbolWidthPx / 2;
  const maxCenter = totalLengthPx - endMarginPx - symbolWidthPx / 2;
  if (maxCenter < minCenter - MIN_SEG_EPSILON) return [];

  const usableSpan = Math.max(0, maxCenter - minCenter);
  const count = Math.floor(usableSpan / effectiveSpacing) + 1;
  if (count <= 1) {
    return [(minCenter + maxCenter) / 2];
  }

  const usedSpan = (count - 1) * effectiveSpacing;
  const startOffset = minCenter + (usableSpan - usedSpan) / 2;
  const centers: number[] = [];
  for (let i = 0; i < count; i += 1) {
    centers.push(startOffset + i * effectiveSpacing);
  }
  return centers;
}

function strokePolyline(
  ctx: CanvasRenderingContext2D,
  pts: readonly Coordinate[],
  color: string,
  lineWidthPx: number,
  lineCap: CanvasLineCap,
  lineJoin: CanvasLineJoin,
  dashPx?: readonly number[],
): void {
  if (pts.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i += 1) {
    ctx.lineTo(pts[i][0], pts[i][1]);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidthPx;
  ctx.lineCap = lineCap;
  ctx.lineJoin = lineJoin;
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(dashPx && dashPx.length > 0 ? dashPx.slice() : []);
  }
  ctx.stroke();
}

function resolveFrontSpineStyle(
  frontActivity: MeteorologicalFrontActivity,
  baseLineWidthPx: number,
  baseDashPx: readonly number[] | undefined,
  pixelRatio: number,
): { lineWidthPx: number; dashPx: number[] | undefined } {
  if (frontActivity === 'frontogenesis') {
    return {
      lineWidthPx: baseLineWidthPx * 1.15,
      dashPx: baseDashPx ? baseDashPx.slice() : [14 * pixelRatio, 6 * pixelRatio, 2.5 * pixelRatio, 6 * pixelRatio],
    };
  }
  if (frontActivity === 'frontolysis') {
    return {
      lineWidthPx: Math.max(1.5 * pixelRatio, baseLineWidthPx * 0.85),
      dashPx: baseDashPx ? baseDashPx.slice() : [10 * pixelRatio, 10 * pixelRatio],
    };
  }
  return {
    lineWidthPx: baseLineWidthPx,
    dashPx: baseDashPx ? baseDashPx.slice() : undefined,
  };
}

function planFrontTeeth(
  pts: readonly Coordinate[],
  cumDist: readonly number[],
  centers: readonly number[],
  symbolWidthPx: number,
  triangleHeightPx: number,
  specForIndex: (acceptedIdx: number) => {
    kind: 'triangle' | 'semicircle';
    side: MeteorologicalSymbolSide;
    color: string;
  },
): FrontToothPlacement[] {
  const totalLength = cumDist[cumDist.length - 1];
  const halfBase = symbolWidthPx / 2;
  const minTipDist = symbolWidthPx * MIN_TOOTH_TIP_DISTANCE_FACTOR;
  const accepted: FrontToothPlacement[] = [];
  const acceptedTipsBySide: Record<MeteorologicalSymbolSide, Coordinate[]> = {
    left: [],
    right: [],
  };

  for (let i = 0; i < centers.length; i += 1) {
    const s = centers[i];
    const sStart = Math.max(0, s - halfBase);
    const sEnd = Math.min(totalLength, s + halfBase);
    const pStart = samplePointAtDistance(pts, cumDist, sStart);
    const pEnd = samplePointAtDistance(pts, cumDist, sEnd);
    const cdx = pEnd[0] - pStart[0];
    const cdy = pEnd[1] - pStart[1];
    const chordLen = Math.hypot(cdx, cdy);
    if (chordLen <= MIN_SEG_EPSILON || chordLen < symbolWidthPx * 0.45) {
      continue;
    }

    const turnWindow = Math.max(1, halfBase * 0.5);
    const frameBefore = sampleFrameAtDistance(pts, cumDist, sStart, turnWindow);
    const frameAfter = sampleFrameAtDistance(pts, cumDist, sEnd, turnWindow);
    const deltaTheta = Math.abs(normalizeAngle(frameAfter.theta - frameBefore.theta));
    if (deltaTheta > MAX_FRONT_TURN_RAD) {
      continue;
    }

    const spec = specForIndex(accepted.length);
    const chordTheta = Math.atan2(cdy, cdx);
    const tx = cdx / chordLen;
    const ty = cdy / chordLen;
    const lx = ty;
    const ly = -tx;
    const nx = spec.side === 'left' ? lx : -lx;
    const ny = spec.side === 'left' ? ly : -ly;
    const midX = (pStart[0] + pEnd[0]) / 2;
    const midY = (pStart[1] + pEnd[1]) / 2;
    const protrusion = spec.kind === 'triangle' ? triangleHeightPx : chordLen / 2;
    const tipX = midX + nx * protrusion;
    const tipY = midY + ny * protrusion;

    const sideTips = acceptedTipsBySide[spec.side];
    let collides = false;
    const lookbackStart = Math.max(0, sideTips.length - 3);
    for (let j = lookbackStart; j < sideTips.length; j += 1) {
      if (Math.hypot(tipX - sideTips[j][0], tipY - sideTips[j][1]) < minTipDist) {
        collides = true;
        break;
      }
    }
    if (collides) {
      continue;
    }

    sideTips.push([tipX, tipY]);
    accepted.push({
      s,
      kind: spec.kind,
      side: spec.side,
      color: spec.color,
      pStart,
      pEnd,
      midX,
      midY,
      chordLen,
      chordTheta,
      nx,
      ny,
      tipX,
      tipY,
    });
  }

  return accepted;
}

function drawFrontTriangle(
  ctx: CanvasRenderingContext2D,
  tooth: FrontToothPlacement,
  hollow: boolean,
  hollowStrokeWidthPx: number,
): void {
  ctx.beginPath();
  ctx.moveTo(tooth.pStart[0], tooth.pStart[1]);
  ctx.lineTo(tooth.tipX, tooth.tipY);
  ctx.lineTo(tooth.pEnd[0], tooth.pEnd[1]);
  ctx.closePath();
  if (hollow) {
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = tooth.color;
    ctx.lineWidth = hollowStrokeWidthPx;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  } else {
    ctx.fillStyle = tooth.color;
    ctx.fill();
  }
}

function drawFrontSemicircle(
  ctx: CanvasRenderingContext2D,
  tooth: FrontToothPlacement,
  hollow: boolean,
  hollowStrokeWidthPx: number,
): void {
  const radius = tooth.chordLen / 2;
  const anticlockwise = tooth.side === 'left';
  ctx.beginPath();
  ctx.arc(tooth.midX, tooth.midY, radius, tooth.chordTheta, tooth.chordTheta + Math.PI, anticlockwise);
  ctx.closePath();
  if (hollow) {
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = tooth.color;
    ctx.lineWidth = hollowStrokeWidthPx;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  } else {
    ctx.fillStyle = tooth.color;
    ctx.fill();
  }
}

function drawCrossingTick(
  ctx: CanvasRenderingContext2D,
  frame: LineSampleFrame,
  halfLenPx: number,
  tickWidthPx: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.moveTo(frame.cx - frame.lx * halfLenPx, frame.cy - frame.ly * halfLenPx);
  ctx.lineTo(frame.cx + frame.lx * halfLenPx, frame.cy + frame.ly * halfLenPx);
  ctx.strokeStyle = color;
  ctx.lineWidth = tickWidthPx;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([]);
  }
  ctx.stroke();
}

function segmentIntersection(a: Coordinate, b: Coordinate, c: Coordinate, d: Coordinate): Coordinate | null {
  const rX = b[0] - a[0];
  const rY = b[1] - a[1];
  const sX = d[0] - c[0];
  const sY = d[1] - c[1];
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) <= 1e-9) return null;
  const qpX = c[0] - a[0];
  const qpY = c[1] - a[1];
  const t = (qpX * sY - qpY * sX) / denom;
  const u = (qpX * rY - qpY * rX) / denom;
  if (t > 1e-6 && t < 1 - 1e-6 && u > 1e-6 && u < 1 - 1e-6) {
    return [a[0] + t * rX, a[1] + t * rY];
  }
  return null;
}

function pruneRetrogradeLoops(rawOffset: readonly Coordinate[], sourcePts: readonly Coordinate[]): Coordinate[] {
  if (rawOffset.length < 3) {
    return rawOffset.map((p) => [p[0], p[1]]);
  }

  // First pass: splice local self-intersecting bow-tie loops produced on tight inner corners
  const pruned: Coordinate[] = rawOffset.map((p) => [p[0], p[1]]);
  let i = 0;
  while (i < pruned.length - 3) {
    const maxK = Math.min(pruned.length - 2, i + 24);
    let spliced = false;
    for (let k = maxK; k >= i + 2; k -= 1) {
      const hit = segmentIntersection(pruned[i], pruned[i + 1], pruned[k], pruned[k + 1]);
      if (hit) {
        pruned.splice(i + 1, k - i, hit);
        spliced = true;
        break;
      }
    }
    if (!spliced) {
      i += 1;
    }
  }

  // Second pass: collapse any remaining single-segment retrograde inversion if array lengths align
  if (pruned.length === sourcePts.length && pruned.length >= 3) {
    const cleaned: Coordinate[] = [pruned[0]];
    for (let idx = 1; idx < pruned.length; idx += 1) {
      const prev = cleaned[cleaned.length - 1];
      const curr = pruned[idx];
      const origDx = sourcePts[idx][0] - sourcePts[idx - 1][0];
      const origDy = sourcePts[idx][1] - sourcePts[idx - 1][1];
      const offDx = curr[0] - prev[0];
      const offDy = curr[1] - prev[1];
      if (Math.hypot(offDx, offDy) <= MIN_SEG_EPSILON) continue;
      if (offDx * origDx + offDy * origDy < -MIN_SEG_EPSILON && idx < pruned.length - 1) {
        // Replace retrograde step with midpoint collapse instead of folding backwards
        cleaned[cleaned.length - 1] = [(prev[0] + curr[0]) / 2, (prev[1] + curr[1]) / 2];
        continue;
      }
      cleaned.push(curr);
    }
    if (cleaned.length >= 2) return cleaned;
  }

  return pruned;
}

function offsetPolylineScreen(pts: readonly Coordinate[], offsetPx: number): Coordinate[] {
  const count = pts.length;
  if (count < 2) return [];
  const segNormals: Coordinate[] = [];
  for (let i = 0; i < count - 1; i += 1) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dy = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dy);
    if (len <= MIN_SEG_EPSILON) {
      segNormals.push([0, -1]);
    } else {
      segNormals.push([dy / len, -dx / len]);
    }
  }

  const result: Coordinate[] = [];
  for (let i = 0; i < count; i += 1) {
    let nx: number;
    let ny: number;
    let scale = 1;
    if (i === 0) {
      nx = segNormals[0][0];
      ny = segNormals[0][1];
    } else if (i === count - 1) {
      nx = segNormals[count - 2][0];
      ny = segNormals[count - 2][1];
    } else {
      const nPrev = segNormals[i - 1];
      const nNext = segNormals[i];
      const avgX = nPrev[0] + nNext[0];
      const avgY = nPrev[1] + nNext[1];
      const avgLen = Math.hypot(avgX, avgY);
      if (avgLen <= MIN_SEG_EPSILON) {
        nx = nNext[0];
        ny = nNext[1];
      } else {
        nx = avgX / avgLen;
        ny = avgY / avgLen;
        const dot = Math.max(0.5, nx * nPrev[0] + ny * nPrev[1]);
        scale = Math.min(1.6, 1 / dot);
      }
    }
    result.push([pts[i][0] + nx * offsetPx * scale, pts[i][1] + ny * offsetPx * scale]);
  }
  return pruneRetrogradeLoops(result, pts);
}

function drawConvergencePair(
  ctx: CanvasRenderingContext2D,
  frame: LineSampleFrame,
  arrowLenPx: number,
  shaftWidthPx: number,
  color: string,
): void {
  const headLen = arrowLenPx * 0.52;
  const headHalfW = arrowLenPx * 0.34;
  const signs = [1, -1];
  for (let i = 0; i < signs.length; i += 1) {
    const sign = signs[i];
    const ux = frame.lx * sign;
    const uy = frame.ly * sign;
    const tailX = frame.cx + ux * arrowLenPx;
    const tailY = frame.cy + uy * arrowLenPx;
    const baseX = frame.cx + ux * headLen;
    const baseY = frame.cy + uy * headLen;

    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(baseX, baseY);
    ctx.strokeStyle = color;
    ctx.lineWidth = shaftWidthPx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (typeof ctx.setLineDash === 'function') {
      ctx.setLineDash([]);
    }
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(frame.cx, frame.cy);
    ctx.lineTo(baseX + frame.tx * headHalfW, baseY + frame.ty * headHalfW);
    ctx.lineTo(baseX - frame.tx * headHalfW, baseY - frame.ty * headHalfW);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function drawInlineFlowArrow(
  ctx: CanvasRenderingContext2D,
  frame: LineSampleFrame,
  arrowLenPx: number,
  halfWidthPx: number,
  flowDir: 1 | -1,
  color: string,
): void {
  const dirX = frame.tx * flowDir;
  const dirY = frame.ty * flowDir;
  const tipX = frame.cx + dirX * (arrowLenPx * 0.55);
  const tipY = frame.cy + dirY * (arrowLenPx * 0.55);
  const backX = frame.cx - dirX * (arrowLenPx * 0.45);
  const backY = frame.cy - dirY * (arrowLenPx * 0.45);
  const notchX = frame.cx - dirX * (arrowLenPx * 0.2);
  const notchY = frame.cy - dirY * (arrowLenPx * 0.2);

  ctx.beginPath();
  ctx.moveTo(tipX, tipY);
  ctx.lineTo(backX + frame.lx * halfWidthPx, backY + frame.ly * halfWidthPx);
  ctx.lineTo(notchX, notchY);
  ctx.lineTo(backX - frame.lx * halfWidthPx, backY - frame.ly * halfWidthPx);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

export function createLineSymbolRenderer(
  type: LineSymbolType,
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): RenderFunction {
  const primaryColor = typeof params.color === 'string' && params.color.trim() ? params.color.trim() : theme.color;
  const secondaryColor = theme.secondaryColor || '#2878c8';
  const lineWidthCss = positiveOr(params.lineWidth, theme.lineWidth);
  const symbolSizeCss = positiveOr(params.symbolSizePx, theme.symbolSizePx ?? 14);
  const spacingCss = positiveOr(params.symbolSpacingPx, theme.symbolSpacingPx ?? 38);
  const endMarginCss = positiveOr(theme.endMarginPx, 14);
  const symbolSide: MeteorologicalSymbolSide = params.symbolSide === 'right' ? 'right' : 'left';
  const phase: 0 | 1 = params.phase === 1 ? 1 : 0;
  const hollow = params.hollow === true;
  const frontActivity: MeteorologicalFrontActivity =
    params.frontActivity === 'frontogenesis' || params.frontActivity === 'frontolysis'
      ? params.frontActivity
      : 'normal';
  const flowDir: 1 | -1 = params.flowDirection === 'reverse' ? -1 : 1;
  const showConvergenceCue = params.showConvergenceCue !== false;
  const isDoubleDashedShear =
    type === 'ShearLine' &&
    (params.linePattern === 'double-dashed' || (!params.linePattern && theme.shearMode === 'double-dashed'));
  const doubleDashOffsetCss = positiveOr(theme.doubleDashOffsetPx, 2.5);
  const doubleDashPatternCss =
    Array.isArray(theme.lineDash) && theme.lineDash.length > 0 ? theme.lineDash.slice() : [12, 8];
  const fallbackDash = type === 'ShearLine' ? undefined : theme.lineDash;
  const baseDashCss = resolveLineDash(params.linePattern, fallbackDash);

  return (pixelCoordinates, state) => {
    const ctx = state.context;
    if (!ctx) return;
    const parts = unpackLineParts(pixelCoordinates, state);
    if (parts.length === 0) return;

    const pixelRatio = Number.isFinite(state.pixelRatio) && state.pixelRatio > 0 ? state.pixelRatio : 1;
    const lineWidthPx = lineWidthCss * pixelRatio;
    const symbolWidthPx = symbolSizeCss * pixelRatio;
    const triangleHeightPx = symbolWidthPx * 0.8;
    const spacingPx = spacingCss * pixelRatio;
    const endMarginPx = endMarginCss * pixelRatio;
    const dashPx = baseDashCss ? baseDashCss.map((d) => d * pixelRatio) : undefined;
    const halfWindowPx = symbolWidthPx / 2;
    const hollowStrokeWidthPx = Math.max(1.5 * pixelRatio, lineWidthPx * 0.65);
    const frontSpine = resolveFrontSpineStyle(frontActivity, lineWidthPx, dashPx, pixelRatio);

    ctx.save();
    try {
      for (let p = 0; p < parts.length; p += 1) {
        const pts = parts[p];
        const cumDist = buildCumulativeDistances(pts);
        const totalLength = cumDist[cumDist.length - 1];
        if (totalLength <= MIN_SEG_EPSILON) continue;

        const centers = computeSymbolCenters(totalLength, endMarginPx, symbolWidthPx, spacingPx);

        switch (type) {
          case 'ColdFront': {
            strokePolyline(ctx, pts, primaryColor, frontSpine.lineWidthPx, 'round', 'round', frontSpine.dashPx);
            const teeth = planFrontTeeth(pts, cumDist, centers, symbolWidthPx, triangleHeightPx, () => ({
              kind: 'triangle',
              side: symbolSide,
              color: primaryColor,
            }));
            for (let i = 0; i < teeth.length; i += 1) {
              drawFrontTriangle(ctx, teeth[i], hollow, hollowStrokeWidthPx);
            }
            break;
          }
          case 'WarmFront': {
            strokePolyline(ctx, pts, primaryColor, frontSpine.lineWidthPx, 'round', 'round', frontSpine.dashPx);
            const teeth = planFrontTeeth(pts, cumDist, centers, symbolWidthPx, triangleHeightPx, () => ({
              kind: 'semicircle',
              side: symbolSide,
              color: primaryColor,
            }));
            for (let i = 0; i < teeth.length; i += 1) {
              drawFrontSemicircle(ctx, teeth[i], hollow, hollowStrokeWidthPx);
            }
            break;
          }
          case 'StationaryFront': {
            const warmSide = symbolSide;
            const coldSide: MeteorologicalSymbolSide = warmSide === 'left' ? 'right' : 'left';
            const teeth = planFrontTeeth(pts, cumDist, centers, symbolWidthPx, triangleHeightPx, (idx) => {
              const isWarm = (idx + phase) % 2 === 0;
              return {
                kind: isWarm ? 'semicircle' : 'triangle',
                side: isWarm ? warmSide : coldSide,
                color: isWarm ? primaryColor : secondaryColor,
              };
            });
            if (teeth.length === 0) {
              const fallbackColor = phase === 0 ? primaryColor : secondaryColor;
              strokePolyline(ctx, pts, fallbackColor, frontSpine.lineWidthPx, 'butt', 'round', frontSpine.dashPx);
              break;
            }
            for (let i = 0; i < teeth.length; i += 1) {
              const segStart = i === 0 ? 0 : (teeth[i - 1].s + teeth[i].s) / 2;
              const segEnd = i === teeth.length - 1 ? totalLength : (teeth[i].s + teeth[i + 1].s) / 2;
              const segPts = slicePolylineByArcLength(pts, segStart, segEnd, cumDist);
              strokePolyline(ctx, segPts, teeth[i].color, frontSpine.lineWidthPx, 'butt', 'round', frontSpine.dashPx);
            }
            for (let i = 0; i < teeth.length; i += 1) {
              if (teeth[i].kind === 'semicircle') {
                drawFrontSemicircle(ctx, teeth[i], hollow, hollowStrokeWidthPx);
              } else {
                drawFrontTriangle(ctx, teeth[i], hollow, hollowStrokeWidthPx);
              }
            }
            break;
          }
          case 'OccludedFront': {
            strokePolyline(ctx, pts, primaryColor, frontSpine.lineWidthPx, 'round', 'round', frontSpine.dashPx);
            const teeth = planFrontTeeth(pts, cumDist, centers, symbolWidthPx, triangleHeightPx, (idx) => ({
              kind: (idx + phase) % 2 === 0 ? 'semicircle' : 'triangle',
              side: symbolSide,
              color: primaryColor,
            }));
            for (let i = 0; i < teeth.length; i += 1) {
              if (teeth[i].kind === 'semicircle') {
                drawFrontSemicircle(ctx, teeth[i], hollow, hollowStrokeWidthPx);
              } else {
                drawFrontTriangle(ctx, teeth[i], hollow, hollowStrokeWidthPx);
              }
            }
            break;
          }
          case 'ShearLine': {
            if (isDoubleDashedShear) {
              const offsetPx = doubleDashOffsetCss * pixelRatio;
              const doubleWidthPx =
                Math.max(1.5, Math.min(lineWidthCss * 0.55, doubleDashOffsetCss * 1.1)) * pixelRatio;
              const doubleDashPx = doubleDashPatternCss.map((d) => d * pixelRatio);
              const leftPts = offsetPolylineScreen(pts, offsetPx);
              const rightPts = offsetPolylineScreen(pts, -offsetPx);
              strokePolyline(ctx, leftPts, primaryColor, doubleWidthPx, 'butt', 'round', doubleDashPx);
              strokePolyline(ctx, rightPts, primaryColor, doubleWidthPx, 'butt', 'round', doubleDashPx);
              break;
            }
            strokePolyline(ctx, pts, primaryColor, lineWidthPx, 'round', 'round', dashPx);
            const tickHalfLenPx = symbolWidthPx * 0.55;
            const tickWidthPx = Math.max(2, lineWidthCss * 0.75) * pixelRatio;
            for (let i = 0; i < centers.length; i += 1) {
              const frame = sampleFrameAtDistance(pts, cumDist, centers[i], halfWindowPx);
              drawCrossingTick(ctx, frame, tickHalfLenPx, tickWidthPx, primaryColor);
            }
            break;
          }
          case 'ConvergenceLine': {
            strokePolyline(ctx, pts, primaryColor, lineWidthPx, 'round', 'round', dashPx);
            if (!showConvergenceCue) break;
            const shaftWidthPx = Math.max(1.5, lineWidthCss * 0.5) * pixelRatio;
            for (let i = 0; i < centers.length; i += 1) {
              const frame = sampleFrameAtDistance(pts, cumDist, centers[i], halfWindowPx);
              drawConvergencePair(ctx, frame, symbolWidthPx, shaftWidthPx, primaryColor);
            }
            break;
          }
          case 'JetAxis':
          case 'Streamline': {
            strokePolyline(ctx, pts, primaryColor, lineWidthPx, 'round', 'round', dashPx);
            const arrowHalfW =
              type === 'JetAxis' ? Math.max(symbolWidthPx * 0.55, lineWidthPx * 0.95) : symbolWidthPx * 0.52;
            for (let i = 0; i < centers.length; i += 1) {
              const frame = sampleFrameAtDistance(pts, cumDist, centers[i], halfWindowPx);
              drawInlineFlowArrow(ctx, frame, symbolWidthPx, arrowHalfW, flowDir, primaryColor);
            }
            break;
          }
          default:
            strokePolyline(ctx, pts, primaryColor, lineWidthPx, 'round', 'round', dashPx);
            break;
        }
      }
    } finally {
      ctx.restore();
    }
  };
}

/**
 * Simplified wide-stroke hitDetectionRenderer avoiding symbol layout during pointermove/hit-testing.
 * Automatically widens the hit band to cover protruding front teeth and bilateral arrows when symbolSizeCss is given.
 */
export function createLineHitDetectionRenderer(lineWidthCss: number, symbolSizeCss = 0): RenderFunction {
  const safeWidthCss = positiveOr(lineWidthCss, 4);
  const safeSymbolCss = Number.isFinite(symbolSizeCss) && symbolSizeCss > 0 ? symbolSizeCss : 0;
  const hitWidthCss = Math.max(14, safeWidthCss + 10, safeSymbolCss * 2 + safeWidthCss);

  return (pixelCoordinates, state) => {
    const ctx = state.context;
    if (!ctx) return;
    const parts = unpackLineParts(pixelCoordinates, state);
    if (parts.length === 0) return;

    const pixelRatio = Number.isFinite(state.pixelRatio) && state.pixelRatio > 0 ? state.pixelRatio : 1;
    const hitWidthPx = hitWidthCss * pixelRatio;

    ctx.save();
    try {
      for (let p = 0; p < parts.length; p += 1) {
        strokePolyline(ctx, parts[p], '#000000', hitWidthPx, 'round', 'round');
      }
    } finally {
      ctx.restore();
    }
  };
}

export function createMeteorologicalLineRenderers(
  type: LineSymbolType,
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): LineRenderers {
  const effectiveWidthCss = positiveOr(params.lineWidth, theme.lineWidth);
  const effectiveSymbolSizeCss = positiveOr(params.symbolSizePx, theme.symbolSizePx ?? 0);
  return {
    renderer: createLineSymbolRenderer(type, params, theme),
    hitDetectionRenderer: createLineHitDetectionRenderer(effectiveWidthCss, effectiveSymbolSizeCss),
  };
}
