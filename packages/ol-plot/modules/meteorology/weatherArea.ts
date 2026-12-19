import type { RenderFunction } from 'ol/style/Style.js';
import type { Coordinate } from '../../src/types';
import { buildCumulativeDistances, samplePointAtDistance } from './lineEngine';
import { drawWeatherSymbol } from './symbolRegistry';
import { computeThunderstormAnchors, unpackPolygons } from './thunderstorm';
import type {
  MeteorologicalParams,
  MeteorologicalSymbolTheme,
  WeatherAreaBorderStyle,
  WeatherAreaKind,
  WeatherAreaPatternKind,
} from './types';
import { nonEmptyString, positiveOr } from './utils';

export interface WeatherAreaKindPreset {
  color: string;
  fillOpacity: number;
  patternKind: WeatherAreaPatternKind;
  borderStyle: WeatherAreaBorderStyle;
  patternSpacingPx: number;
  patternAngleDeg: number;
  symbolId: string;
  labelColor: string;
}

export const WEATHER_AREA_KIND_PRESETS: Record<WeatherAreaKind, WeatherAreaKindPreset> = {
  precipitation: {
    color: '#1f8a4c',
    fillOpacity: 0.22,
    patternKind: 'hatch',
    borderStyle: 'solid',
    patternSpacingPx: 12,
    patternAngleDeg: 45,
    symbolId: 'rain',
    labelColor: '#166534',
  },
  fog: {
    color: '#ca8a04',
    fillOpacity: 0.24,
    patternKind: 'horizontal-bars',
    borderStyle: 'dashed',
    patternSpacingPx: 10,
    patternAngleDeg: 0,
    symbolId: 'fog',
    labelColor: '#854d0e',
  },
  dust: {
    color: '#b45309',
    fillOpacity: 0.22,
    patternKind: 'dots',
    borderStyle: 'dashed',
    patternSpacingPx: 12,
    patternAngleDeg: 0,
    symbolId: 'dust',
    labelColor: '#78350f',
  },
  icing: {
    color: '#0284c7',
    fillOpacity: 0.2,
    patternKind: 'crosshatch',
    borderStyle: 'solid',
    patternSpacingPx: 14,
    patternAngleDeg: 45,
    symbolId: 'icing',
    labelColor: '#075985',
  },
  turbulence: {
    color: '#d97706',
    fillOpacity: 0.2,
    patternKind: 'hatch',
    borderStyle: 'dashed',
    patternSpacingPx: 14,
    patternAngleDeg: -45,
    symbolId: 'turbulence',
    labelColor: '#92400e',
  },
  convective: {
    color: '#dc2626',
    fillOpacity: 0.22,
    patternKind: 'anchored-symbol',
    borderStyle: 'scalloped',
    patternSpacingPx: 18,
    patternAngleDeg: 45,
    symbolId: 'lightning',
    labelColor: '#991b1b',
  },
};

export interface AreaPatternRendererOptions {
  color: string;
  fillColor?: string;
  fillOpacity?: number;
  lineWidth?: number;
  patternKind?: WeatherAreaPatternKind;
  borderStyle?: WeatherAreaBorderStyle;
  patternSpacingPx?: number;
  patternAngleDeg?: number;
  symbolId?: string;
  symbolSizePx?: number;
  showDecorations?: boolean;
}

export interface WeatherAreaRenderers {
  renderer: RenderFunction;
  hitDetectionRenderer: RenderFunction;
}

const MAX_TILE_CACHE_ENTRIES = 96;
const patternTileCache = new Map<string, HTMLCanvasElement>();
const MAX_PROCEDURAL_LINES = 400;
const MAX_PROCEDURAL_DOTS = 600;
const MIN_SEG_EPSILON = 1e-6;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function colorWithAlpha(color: string, alpha: number): string {
  const safeAlpha = clamp(Number.isFinite(alpha) ? alpha : 0.22, 0, 1);
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const raw = hexMatch[1];
    const hex = raw.length === 3 ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}` : raw;
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${Number(safeAlpha.toFixed(3))})`;
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${Number(safeAlpha.toFixed(3))})`;
  }
  return trimmed;
}

function tracePolygonRings(ctx: CanvasRenderingContext2D, rings: readonly Coordinate[][]): void {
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
}

function clipPolygonEvenOdd(ctx: CanvasRenderingContext2D, rings: readonly Coordinate[][]): void {
  tracePolygonRings(ctx, rings);
  ctx.clip('evenodd');
}

function getRingBounds(ring: readonly Coordinate[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < ring.length; i += 1) {
    const [x, y] = ring[i];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function ringSignedArea(ring: readonly Coordinate[]): number {
  let area2 = 0;
  for (let i = 0; i < ring.length - 1; i += 1) {
    area2 += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return area2 / 2;
}

function getOrCreatePatternTile(
  patternKind: 'hatch' | 'crosshatch' | 'dots' | 'horizontal-bars',
  spacingPx: number,
  color: string,
  strokeWidthPx: number,
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const tileSize = Math.max(4, Math.round(spacingPx));
  const strokeKey = Math.max(1, Math.round(strokeWidthPx * 10) / 10);
  const key = `${patternKind}|${tileSize}|${color}|${strokeKey}`;
  const cached = patternTileCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement('canvas');
  canvas.width = tileSize;
  canvas.height = tileSize;
  const tctx = canvas.getContext('2d');
  if (!tctx) return null;

  tctx.clearRect(0, 0, tileSize, tileSize);
  const mid = tileSize / 2;

  if (patternKind === 'dots') {
    tctx.fillStyle = color;
    tctx.beginPath();
    tctx.arc(mid, mid, Math.max(1.2, strokeWidthPx * 1.1), 0, Math.PI * 2);
    tctx.fill();
  } else {
    tctx.strokeStyle = color;
    tctx.lineWidth = strokeWidthPx;
    tctx.lineCap = 'butt';
    if (patternKind === 'horizontal-bars') {
      if (typeof tctx.setLineDash === 'function') {
        tctx.setLineDash([Math.max(3, tileSize * 0.68), Math.max(2, tileSize * 0.32)]);
      }
      tctx.beginPath();
      tctx.moveTo(0, mid);
      tctx.lineTo(tileSize, mid);
      tctx.stroke();
    } else {
      tctx.beginPath();
      tctx.moveTo(0, mid);
      tctx.lineTo(tileSize, mid);
      if (patternKind === 'crosshatch') {
        tctx.moveTo(mid, 0);
        tctx.lineTo(mid, tileSize);
      }
      tctx.stroke();
    }
  }

  if (patternTileCache.size >= MAX_TILE_CACHE_ENTRIES) {
    const oldest = patternTileCache.keys().next().value;
    if (oldest !== undefined) patternTileCache.delete(oldest);
  }
  patternTileCache.set(key, canvas);
  return canvas;
}

function tryFillWithCachedPattern(
  ctx: CanvasRenderingContext2D,
  patternKind: 'hatch' | 'crosshatch' | 'dots' | 'horizontal-bars',
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacingPx: number,
  angleDeg: number,
  color: string,
  strokeWidthPx: number,
): boolean {
  if (typeof ctx.createPattern !== 'function' || typeof ctx.fillRect !== 'function') return false;
  const tile = getOrCreatePatternTile(patternKind, spacingPx, color, strokeWidthPx);
  if (!tile) return false;
  const pattern = ctx.createPattern(tile, 'repeat');
  if (!pattern) return false;

  const effectiveAngle = patternKind === 'horizontal-bars' ? 0 : angleDeg;
  if (effectiveAngle !== 0 && typeof pattern.setTransform === 'function' && typeof DOMMatrix !== 'undefined') {
    const matrix = new DOMMatrix().rotate(effectiveAngle);
    pattern.setTransform(matrix);
  } else if (effectiveAngle !== 0 && typeof DOMMatrix === 'undefined') {
    return false;
  }

  ctx.fillStyle = pattern;
  ctx.fillRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  return true;
}

function drawProceduralHatchLines(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacingPx: number,
  angleDeg: number,
  color: string,
  strokeWidthPx: number,
  dashPx?: readonly number[],
): void {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (width <= MIN_SEG_EPSILON || height <= MIN_SEG_EPSILON) return;

  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const diag = Math.hypot(width, height);
  const halfSpan = diag / 2 + spacingPx;
  const rad = (angleDeg * Math.PI) / 180;
  const tx = Math.cos(rad);
  const ty = Math.sin(rad);
  const nx = -ty;
  const ny = tx;

  const step = Math.max(spacingPx, (2 * halfSpan) / MAX_PROCEDURAL_LINES);

  ctx.beginPath();
  for (let offset = -halfSpan; offset <= halfSpan; offset += step) {
    const ox = cx + nx * offset;
    const oy = cy + ny * offset;
    ctx.moveTo(ox - tx * halfSpan, oy - ty * halfSpan);
    ctx.lineTo(ox + tx * halfSpan, oy + ty * halfSpan);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeWidthPx;
  ctx.lineCap = 'butt';
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(dashPx && dashPx.length > 0 ? dashPx.slice() : []);
  }
  ctx.stroke();
}

function drawProceduralDots(
  ctx: CanvasRenderingContext2D,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  spacingPx: number,
  color: string,
  dotRadiusPx: number,
): void {
  const width = bounds.maxX - bounds.minX;
  const height = bounds.maxY - bounds.minY;
  if (width <= MIN_SEG_EPSILON || height <= MIN_SEG_EPSILON) return;

  const area = width * height;
  const minStep = Math.sqrt(area / MAX_PROCEDURAL_DOTS);
  const step = Math.max(spacingPx, minStep);

  ctx.fillStyle = color;
  const startX = Math.floor(bounds.minX / step) * step + step / 2;
  const startY = Math.floor(bounds.minY / step) * step + step / 2;
  for (let y = startY; y <= bounds.maxY + step * 0.5; y += step) {
    for (let x = startX; x <= bounds.maxX + step * 0.5; x += step) {
      ctx.beginPath();
      ctx.arc(x, y, dotRadiusPx, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawScallopedRingBorder(
  ctx: CanvasRenderingContext2D,
  ring: readonly Coordinate[],
  scallopDiameterPx: number,
  color: string,
  lineWidthPx: number,
  isHole: boolean,
): void {
  if (ring.length < 4) return;
  const cum = buildCumulativeDistances(ring);
  const perimeter = cum[cum.length - 1];
  if (perimeter <= MIN_SEG_EPSILON) return;

  const scallopCount = Math.max(3, Math.round(perimeter / Math.max(4, scallopDiameterPx)));
  const step = perimeter / scallopCount;
  const signedArea = ringSignedArea(ring);
  // In Canvas2D (Y down): CW ring has signedArea > 0 -> outward arc goes clockwise (anticlockwise=false)
  const anticlockwise = isHole ? signedArea > 0 : signedArea < 0;

  ctx.beginPath();
  for (let i = 0; i < scallopCount; i += 1) {
    const p0 = samplePointAtDistance(ring, cum, i * step);
    const p1 = samplePointAtDistance(ring, cum, (i + 1) * step);
    const dx = p1[0] - p0[0];
    const dy = p1[1] - p0[1];
    const chord = Math.hypot(dx, dy);
    if (chord <= MIN_SEG_EPSILON) continue;
    const mx = (p0[0] + p1[0]) / 2;
    const my = (p0[1] + p1[1]) / 2;
    const radius = chord / 2;
    const theta = Math.atan2(dy, dx);
    if (i === 0) {
      ctx.moveTo(p0[0], p0[1]);
    }
    ctx.arc(mx, my, radius, theta + Math.PI, theta, anticlockwise);
  }
  ctx.closePath();
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([]);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidthPx;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

function drawAreaBorder(
  ctx: CanvasRenderingContext2D,
  rings: readonly Coordinate[][],
  borderStyle: WeatherAreaBorderStyle,
  color: string,
  lineWidthPx: number,
  scallopDiameterPx: number,
  pixelRatio: number,
): void {
  if (borderStyle === 'scalloped') {
    for (let r = 0; r < rings.length; r += 1) {
      drawScallopedRingBorder(ctx, rings[r], scallopDiameterPx, color, lineWidthPx, r > 0);
    }
    return;
  }

  tracePolygonRings(ctx, rings);
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash(borderStyle === 'dashed' ? [10 * pixelRatio, 6 * pixelRatio] : []);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidthPx;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

/**
 * Create an OpenLayers 6.15–10 safe polygon pattern & border renderer using `ctx.clip('evenodd')`
 * with DPR-cached offscreen `<canvas>` tiles + `DOMMatrix` (and automatic procedural Canvas2D fallback),
 * optional screen-space scalloped cloud outlines, and anchored weather emblems.
 */
export function createAreaPatternRenderer(options: AreaPatternRendererOptions): RenderFunction {
  const strokeColor = nonEmptyString(options.color) || '#2d7d6f';
  const fillOpacity = clamp(
    typeof options.fillOpacity === 'number' && Number.isFinite(options.fillOpacity) ? options.fillOpacity : 0.22,
    0,
    1,
  );
  const baseFillColor = options.fillColor || colorWithAlpha(strokeColor, fillOpacity);
  const patternStrokeColor = colorWithAlpha(strokeColor, Math.min(0.82, Math.max(0.45, fillOpacity + 0.35)));
  const lineWidthCss = positiveOr(options.lineWidth, 2.5);
  const patternKind: WeatherAreaPatternKind = options.patternKind || 'hatch';
  const borderStyle: WeatherAreaBorderStyle = options.borderStyle || 'solid';
  const spacingCss = positiveOr(options.patternSpacingPx, 14);
  const angleDeg =
    typeof options.patternAngleDeg === 'number' && Number.isFinite(options.patternAngleDeg)
      ? options.patternAngleDeg
      : 45;
  const symbolSizeCss = positiveOr(options.symbolSizePx, 20);
  const symbolId = nonEmptyString(options.symbolId);
  const showDecorations = options.showDecorations !== false;

  return (pixelCoordinates, state) => {
    const ctx = state.context;
    if (!ctx) return;
    const polygons = unpackPolygons(pixelCoordinates, state);
    if (polygons.length === 0) return;

    const pixelRatio = Number.isFinite(state.pixelRatio) && state.pixelRatio > 0 ? state.pixelRatio : 1;
    const lineWidthPx = lineWidthCss * pixelRatio;
    const spacingPx = spacingCss * pixelRatio;
    const patternStrokePx = Math.max(1, 1.35 * pixelRatio);
    const symbolSizePx = symbolSizeCss * pixelRatio;
    const scallopDiameterPx = Math.max(10, Math.min(28, symbolSizeCss * 0.9)) * pixelRatio;

    for (let p = 0; p < polygons.length; p += 1) {
      const rings = polygons[p];
      const bounds = getRingBounds(rings[0]);

      // 1. Clipped interior fill, pattern, and anchored weather emblems
      ctx.save();
      try {
        clipPolygonEvenOdd(ctx, rings);

        // Base translucent fill (respects interior holes via evenodd clip)
        if (fillOpacity > 0) {
          tracePolygonRings(ctx, rings);
          ctx.fillStyle = baseFillColor;
          ctx.fill('evenodd');
        }

        if (
          patternKind === 'hatch' ||
          patternKind === 'crosshatch' ||
          patternKind === 'dots' ||
          patternKind === 'horizontal-bars'
        ) {
          const tiled = tryFillWithCachedPattern(
            ctx,
            patternKind,
            bounds,
            spacingPx,
            angleDeg,
            patternStrokeColor,
            patternStrokePx,
          );
          if (!tiled) {
            if (patternKind === 'dots') {
              drawProceduralDots(ctx, bounds, spacingPx, patternStrokeColor, Math.max(1.2, patternStrokePx * 1.1));
            } else if (patternKind === 'horizontal-bars') {
              drawProceduralHatchLines(ctx, bounds, spacingPx, 0, patternStrokeColor, patternStrokePx, [
                Math.max(3, spacingPx * 0.68),
                Math.max(2, spacingPx * 0.32),
              ]);
            } else if (patternKind === 'crosshatch') {
              drawProceduralHatchLines(ctx, bounds, spacingPx, angleDeg, patternStrokeColor, patternStrokePx);
              drawProceduralHatchLines(ctx, bounds, spacingPx, angleDeg + 90, patternStrokeColor, patternStrokePx);
            } else {
              drawProceduralHatchLines(ctx, bounds, spacingPx, angleDeg, patternStrokeColor, patternStrokePx);
            }
          }
        }

        // Anchored weather emblems inside the clipped polygon
        if (showDecorations) {
          const resolvedSymbolId = symbolId || (patternKind === 'anchored-symbol' ? 'rain' : undefined);
          if (resolvedSymbolId) {
            const { anchors } = computeThunderstormAnchors(rings, pixelRatio, symbolSizeCss);
            const drawCount = patternKind === 'anchored-symbol' ? anchors.length : Math.min(1, anchors.length);
            for (let i = 0; i < drawCount; i += 1) {
              drawWeatherSymbol(ctx, resolvedSymbolId, anchors[i][0], anchors[i][1], symbolSizePx, strokeColor, pixelRatio);
            }
          }
        }
      } finally {
        ctx.restore();
      }

      // 2. Unclipped crisp border (solid / dashed / scalloped cloud outline)
      ctx.save();
      try {
        drawAreaBorder(ctx, rings, borderStyle, strokeColor, lineWidthPx, scallopDiameterPx, pixelRatio);
      } finally {
        ctx.restore();
      }
    }
  };
}

/** Lightweight hitDetectionRenderer for WeatherArea / patterned polygons respecting interior holes via evenodd. */
export function createAreaHitDetectionRenderer(lineWidthCss = 4): RenderFunction {
  const safeWidthCss = positiveOr(lineWidthCss, 4);
  const hitWidthCss = Math.max(10, safeWidthCss + 6);

  return (pixelCoordinates, state) => {
    const ctx = state.context;
    if (!ctx) return;
    const polygons = unpackPolygons(pixelCoordinates, state);
    if (polygons.length === 0) return;

    const pixelRatio = Number.isFinite(state.pixelRatio) && state.pixelRatio > 0 ? state.pixelRatio : 1;
    const hitWidthPx = hitWidthCss * pixelRatio;

    ctx.save();
    try {
      if (typeof ctx.setLineDash === 'function') {
        ctx.setLineDash([]);
      }
      ctx.fillStyle = '#000000';
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = hitWidthPx;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let p = 0; p < polygons.length; p += 1) {
        tracePolygonRings(ctx, polygons[p]);
        ctx.fill('evenodd');
        ctx.stroke();
      }
    } finally {
      ctx.restore();
    }
  };
}

export function resolveWeatherAreaOptions(
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): AreaPatternRendererOptions {
  const kind: WeatherAreaKind | undefined =
    params.areaKind && Object.prototype.hasOwnProperty.call(WEATHER_AREA_KIND_PRESETS, params.areaKind)
      ? params.areaKind
      : undefined;
  const preset = kind ? WEATHER_AREA_KIND_PRESETS[kind] : undefined;

  const color = nonEmptyString(params.color) || preset?.color || theme.color;
  const fillOpacity =
    typeof params.fillOpacity === 'number' && Number.isFinite(params.fillOpacity)
      ? clamp(params.fillOpacity, 0, 1)
      : (preset?.fillOpacity ?? theme.fillOpacity ?? 0.22);
  const patternKind: WeatherAreaPatternKind = params.patternKind || preset?.patternKind || theme.patternKind || 'hatch';
  const borderStyle: WeatherAreaBorderStyle = params.borderStyle || preset?.borderStyle || theme.borderStyle || 'solid';
  const patternSpacingPx = positiveOr(params.patternSpacingPx, preset?.patternSpacingPx ?? theme.patternSpacingPx ?? 14);
  const patternAngleDeg =
    typeof params.patternAngleDeg === 'number' && Number.isFinite(params.patternAngleDeg)
      ? params.patternAngleDeg
      : (preset?.patternAngleDeg ?? theme.patternAngleDeg ?? 45);
  const symbolId = nonEmptyString(params.symbolId) || (patternKind === 'anchored-symbol' ? preset?.symbolId : undefined) || theme.symbolId || preset?.symbolId;
  const lineWidth = positiveOr(params.lineWidth, theme.lineWidth);
  const symbolSizePx = positiveOr(params.symbolSizePx, theme.symbolSizePx ?? 20);

  return {
    color,
    fillOpacity,
    lineWidth,
    patternKind,
    borderStyle,
    patternSpacingPx,
    patternAngleDeg,
    symbolId,
    symbolSizePx,
    showDecorations: params.showDecorations !== false,
  };
}

export function createWeatherAreaRenderers(
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): WeatherAreaRenderers {
  const opts = resolveWeatherAreaOptions(params, theme);
  return {
    renderer: createAreaPatternRenderer(opts),
    hitDetectionRenderer: createAreaHitDetectionRenderer(opts.lineWidth),
  };
}
