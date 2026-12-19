export type WeatherSymbolPainter = (
  ctx: CanvasRenderingContext2D,
  sizePx: number,
  color: string,
  pixelRatio: number,
) => void;

export interface WeatherSymbolSvgDefinition {
  /** Inline SVG markup or lazy loader returning SVG markup (rendered into an offscreen DPR canvas cache). */
  svg: string | (() => string);
  /** Optional intrinsic viewBox size in CSS pixels (default: 24). */
  viewBoxSize?: number;
}

export type WeatherSymbolDefinition =
  | WeatherSymbolPainter
  | {
      paint: WeatherSymbolPainter;
    }
  | WeatherSymbolSvgDefinition;

const LIGHTNING_BOLT_PATH: ReadonlyArray<readonly [number, number]> = [
  [0.1, -0.5],
  [-0.26, 0.06],
  [-0.02, 0.06],
  [-0.12, 0.5],
  [0.26, -0.06],
  [0.02, -0.06],
];

function resetDash(ctx: CanvasRenderingContext2D): void {
  if (typeof ctx.setLineDash === 'function') {
    ctx.setLineDash([]);
  }
}

function paintRain(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.2, 1.8 * pixelRatio);
  const half = sizePx * 0.38;
  const offsets = [-sizePx * 0.24, 0, sizePx * 0.24];
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < offsets.length; i += 1) {
    const ox = offsets[i];
    ctx.moveTo(ox + sizePx * 0.1, -half);
    ctx.lineTo(ox - sizePx * 0.1, half);
  }
  ctx.stroke();
}

function paintSnow(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.1, 1.5 * pixelRatio);
  const r = sizePx * 0.42;
  const branchR = r * 0.58;
  const branchLen = r * 0.28;
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const angle = (i * Math.PI) / 3;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    ctx.moveTo(0, 0);
    ctx.lineTo(cos * r, sin * r);
    const bx = cos * branchR;
    const by = sin * branchR;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(angle + Math.PI / 4) * branchLen, by + Math.sin(angle + Math.PI / 4) * branchLen);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(angle - Math.PI / 4) * branchLen, by + Math.sin(angle - Math.PI / 4) * branchLen);
  }
  ctx.stroke();
}

function paintFreezingRain(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.2, 1.7 * pixelRatio);
  const r = sizePx * 0.36;
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Curved freezing-precipitation arc
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI * 0.72, Math.PI * 0.72, false);
  ctx.stroke();

  // Raindrop dot inside
  ctx.beginPath();
  ctx.arc(-r * 0.08, 0, Math.max(1.6, sizePx * 0.12), 0, Math.PI * 2);
  ctx.fill();
}

function paintFog(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.2, 1.8 * pixelRatio);
  const halfW = sizePx * 0.42;
  const dy = sizePx * 0.24;
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-halfW, -dy);
  ctx.lineTo(halfW, -dy);
  ctx.moveTo(-halfW, 0);
  ctx.lineTo(halfW, 0);
  ctx.moveTo(-halfW, dy);
  ctx.lineTo(halfW, dy);
  ctx.stroke();
}

function paintDust(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.2, 1.6 * pixelRatio);
  const r = sizePx * 0.2;
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';

  // S-like blowing dust emblem + sand dots
  ctx.beginPath();
  ctx.moveTo(-sizePx * 0.34, -sizePx * 0.12);
  ctx.bezierCurveTo(-sizePx * 0.1, -sizePx * 0.4, sizePx * 0.1, sizePx * 0.4, sizePx * 0.34, sizePx * 0.12);
  ctx.stroke();

  const dotR = Math.max(1.2, sizePx * 0.075);
  const dots: ReadonlyArray<readonly [number, number]> = [
    [-r * 1.4, r * 1.1],
    [0, -r * 1.3],
    [r * 1.4, -r * 1.1],
  ];
  for (let i = 0; i < dots.length; i += 1) {
    ctx.beginPath();
    ctx.arc(dots[i][0], dots[i][1], dotR, 0, Math.PI * 2);
    ctx.fill();
  }
}

function paintIcing(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.2, 1.8 * pixelRatio);
  const halfW = sizePx * 0.38;
  const halfH = sizePx * 0.36;
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Geometric psi/fork icing emblem
  ctx.beginPath();
  ctx.moveTo(0, -halfH);
  ctx.lineTo(0, halfH);
  ctx.moveTo(-halfW, -halfH * 0.2);
  ctx.lineTo(-halfW, halfH * 0.35);
  ctx.lineTo(halfW, halfH * 0.35);
  ctx.lineTo(halfW, -halfH * 0.2);
  ctx.stroke();
}

function paintTurbulence(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  const strokeW = Math.max(1.3, 1.9 * pixelRatio);
  const halfW = sizePx * 0.42;
  const halfH = sizePx * 0.34;
  resetDash(ctx);
  ctx.strokeStyle = color;
  ctx.lineWidth = strokeW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Classic chevron caret with horizontal wing bars
  ctx.beginPath();
  ctx.moveTo(-halfW, halfH * 0.55);
  ctx.lineTo(-halfW * 0.45, halfH * 0.55);
  ctx.lineTo(0, -halfH);
  ctx.lineTo(halfW * 0.45, halfH * 0.55);
  ctx.lineTo(halfW, halfH * 0.55);
  ctx.stroke();
}

function paintLightning(ctx: CanvasRenderingContext2D, sizePx: number, color: string, pixelRatio: number): void {
  resetDash(ctx);
  ctx.beginPath();
  for (let i = 0; i < LIGHTNING_BOLT_PATH.length; i += 1) {
    const [nx, ny] = LIGHTNING_BOLT_PATH[i];
    const x = nx * sizePx;
    const y = ny * sizePx;
    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.closePath();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1, 1.5 * pixelRatio);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.fill();
}

const BUILTIN_WEATHER_SYMBOLS: Record<string, WeatherSymbolPainter> = {
  rain: paintRain,
  snow: paintSnow,
  'freezing-rain': paintFreezingRain,
  fog: paintFog,
  dust: paintDust,
  icing: paintIcing,
  turbulence: paintTurbulence,
  lightning: paintLightning,
};

export const BUILTIN_WEATHER_SYMBOL_IDS: readonly string[] = Object.freeze(Object.keys(BUILTIN_WEATHER_SYMBOLS));

const customWeatherSymbols = new Map<string, WeatherSymbolDefinition>();

interface SvgCacheEntry {
  canvas: HTMLCanvasElement;
  ready: boolean;
}

const MAX_SVG_CACHE_ENTRIES = 128;
const svgCanvasCache = new Map<string, SvgCacheEntry>();

function clearSvgCacheForId(id: string): void {
  const prefix = `${id}|`;
  const keys = Array.from(svgCanvasCache.keys());
  for (let i = 0; i < keys.length; i += 1) {
    if (keys[i].startsWith(prefix)) {
      svgCanvasCache.delete(keys[i]);
    }
  }
}

function isSvgDefinition(def: WeatherSymbolDefinition): def is WeatherSymbolSvgDefinition {
  return typeof def === 'object' && def !== null && 'svg' in def;
}

function isValidDefinition(def: unknown): def is WeatherSymbolDefinition {
  if (typeof def === 'function') return true;
  if (!def || typeof def !== 'object') return false;
  const record = def as Record<string, unknown>;
  if (typeof record.paint === 'function') return true;
  if (typeof record.svg === 'string' || typeof record.svg === 'function') return true;
  return false;
}

function resolveSvgMarkup(def: WeatherSymbolSvgDefinition, color: string): string {
  const raw = typeof def.svg === 'function' ? def.svg() : def.svg;
  if (typeof raw !== 'string') return '';
  return raw.replace(/currentColor/g, color);
}

function drawCachedSvgSymbol(
  ctx: CanvasRenderingContext2D,
  id: string,
  def: WeatherSymbolSvgDefinition,
  sizePx: number,
  color: string,
  pixelRatio: number,
): boolean {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return false;
  }
  const roundedSize = Math.max(4, Math.ceil(sizePx));
  const key = `${id}|${roundedSize}|${color}|${Math.round(pixelRatio * 100)}`;
  let entry = svgCanvasCache.get(key);

  if (!entry) {
    const markup = resolveSvgMarkup(def, color);
    if (!markup.trim()) return false;
    const offscreen = document.createElement('canvas');
    offscreen.width = roundedSize;
    offscreen.height = roundedSize;
    entry = { canvas: offscreen, ready: false };

    if (svgCanvasCache.size >= MAX_SVG_CACHE_ENTRIES) {
      const oldestKey = svgCanvasCache.keys().next().value;
      if (oldestKey !== undefined) svgCanvasCache.delete(oldestKey);
    }
    svgCanvasCache.set(key, entry);

    const targetEntry = entry;
    const img = new Image();
    img.onload = () => {
      const offCtx = targetEntry.canvas.getContext('2d');
      if (!offCtx) return;
      offCtx.clearRect(0, 0, roundedSize, roundedSize);
      offCtx.drawImage(img, 0, 0, roundedSize, roundedSize);
      targetEntry.ready = true;
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  }

  if (entry.ready && typeof ctx.drawImage === 'function') {
    ctx.drawImage(entry.canvas, -sizePx / 2, -sizePx / 2, sizePx, sizePx);
    return true;
  }
  return false;
}

/**
 * Register a custom Canvas2D or SVG weather symbol for use in WeatherArea / PrecipitationArea
 * and custom screen-space renderers. Returns an idempotent unregister function.
 */
export function registerWeatherSymbol(id: string, definition: WeatherSymbolDefinition): () => void {
  const normalized = typeof id === 'string' ? id.trim() : '';
  if (!normalized) {
    throw new Error('Weather symbol id must be a non-empty string');
  }
  if (!isValidDefinition(definition)) {
    throw new Error(`Invalid weather symbol definition for "${normalized}"`);
  }

  clearSvgCacheForId(normalized);
  customWeatherSymbols.set(normalized, definition);

  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (customWeatherSymbols.get(normalized) === definition) {
      customWeatherSymbols.delete(normalized);
      clearSvgCacheForId(normalized);
    }
  };
}

/** Remove a previously registered custom weather symbol by id. Built-in symbols remain available. */
export function unregisterWeatherSymbol(id: string): void {
  const normalized = typeof id === 'string' ? id.trim() : '';
  if (!normalized) return;
  customWeatherSymbols.delete(normalized);
  clearSvgCacheForId(normalized);
}

/** Look up a weather symbol definition by id (custom registrations take precedence over built-ins). */
export function getWeatherSymbol(id: string): WeatherSymbolDefinition | undefined {
  const normalized = typeof id === 'string' ? id.trim() : '';
  if (!normalized) return undefined;
  const custom = customWeatherSymbols.get(normalized);
  if (custom) return custom;
  return BUILTIN_WEATHER_SYMBOLS[normalized];
}

/** List all registered weather symbol ids (built-in MIT emblems plus custom registrations). */
export function listWeatherSymbols(): string[] {
  const seen = new Set<string>(BUILTIN_WEATHER_SYMBOL_IDS);
  customWeatherSymbols.forEach((_val, key) => {
    seen.add(key);
  });
  return Array.from(seen);
}

/** Render a registered weather symbol centered at (centerX, centerY) within sizePx. */
export function drawWeatherSymbol(
  ctx: CanvasRenderingContext2D,
  id: string,
  centerX: number,
  centerY: number,
  sizePx: number,
  color: string,
  pixelRatio: number,
): boolean {
  const def = getWeatherSymbol(id);
  if (!def) return false;

  ctx.save();
  try {
    ctx.translate(centerX, centerY);
    if (typeof def === 'function') {
      def(ctx, sizePx, color, pixelRatio);
      return true;
    }
    if (isSvgDefinition(def)) {
      return drawCachedSvgSymbol(ctx, id.trim(), def, sizePx, color, pixelRatio);
    }
    def.paint(ctx, sizePx, color, pixelRatio);
    return true;
  } finally {
    ctx.restore();
  }
}
