import type Feature from 'ol/Feature.js';
import type { FeatureLike } from 'ol/Feature.js';
import type LineString from 'ol/geom/LineString.js';
import type MultiLineString from 'ol/geom/MultiLineString.js';
import type MultiPolygon from 'ol/geom/MultiPolygon.js';
import Point from 'ol/geom/Point.js';
import type Polygon from 'ol/geom/Polygon.js';
import { getUserProjection, transform } from 'ol/proj.js';
import { Fill, Stroke, Style, Text } from 'ol/style.js';
import type { StyleFunction } from 'ol/style/Style.js';
import type Plot from '../src/base';
import type { ShapeRegistry } from '../src/core/shapes';
import type { Coordinate, PlotSerializedFeature, PlotShapeCapabilities, PlotShapeDefinition } from '../src/types';
import {
  generateCentripetalCatmullRomClosed,
  generateCentripetalCatmullRomOpen,
  hasCurveSelfIntersection,
} from './meteorology/curve';
import { createMeteorologicalLineRenderers, type LineSymbolType } from './meteorology/lineEngine';
import {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_AREA_Z_INDEX,
  METEOROLOGICAL_LABEL_Z_INDEX,
  METEOROLOGICAL_LINE_Z_INDEX,
  mergeMeteorologicalTheme,
  resolveLineDash,
} from './meteorology/theme';
import { createThunderstormDecorationRenderers } from './meteorology/thunderstorm';
import {
  METEOROLOGICAL_DIRECTIONAL_TYPES,
  METEOROLOGICAL_FRONT_TYPES,
  METEOROLOGICAL_TYPES,
  type MeteorologicalDirectionalType,
  type MeteorologicalFlowDirection,
  type MeteorologicalFrontType,
  type MeteorologicalGeoJSONOptions,
  type MeteorologicalLevelType,
  type MeteorologicalLinePattern,
  type MeteorologicalParams,
  type MeteorologicalPhase,
  type MeteorologicalShearMode,
  type MeteorologicalStatus,
  type MeteorologicalSymbolSide,
  type MeteorologicalSymbolTheme,
  type MeteorologicalTheme,
  type MeteorologicalThemeOverrides,
  type MeteorologicalType,
  type RegisterMeteorologyOptions,
} from './meteorology/types';

export {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_AREA_Z_INDEX,
  METEOROLOGICAL_DIRECTIONAL_TYPES,
  METEOROLOGICAL_FRONT_TYPES,
  METEOROLOGICAL_LABEL_Z_INDEX,
  METEOROLOGICAL_LINE_Z_INDEX,
  METEOROLOGICAL_TYPES,
  mergeMeteorologicalTheme,
};

export type {
  MeteorologicalDirectionalType,
  MeteorologicalFlowDirection,
  MeteorologicalFrontType,
  MeteorologicalGeoJSONOptions,
  MeteorologicalLevelType,
  MeteorologicalLinePattern,
  MeteorologicalParams,
  MeteorologicalPhase,
  MeteorologicalShearMode,
  MeteorologicalStatus,
  MeteorologicalSymbolSide,
  MeteorologicalSymbolTheme,
  MeteorologicalTheme,
  MeteorologicalThemeOverrides,
  MeteorologicalType,
  RegisterMeteorologyOptions,
};

const METEOROLOGICAL_TYPE_SET = new Set<string>(METEOROLOGICAL_TYPES);
const METEOROLOGICAL_FRONT_SET = new Set<string>(METEOROLOGICAL_FRONT_TYPES);
const METEOROLOGICAL_DIRECTIONAL_SET = new Set<string>(METEOROLOGICAL_DIRECTIONAL_TYPES);

const BUILTIN_TYPE_ALIASES: Record<string, MeteorologicalType> = {
  cold_front: 'ColdFront',
  warm_front: 'WarmFront',
  stationary_front: 'StationaryFront',
  occluded_front: 'OccludedFront',
  ridge_axis: 'RidgeAxis',
  trough_axis: 'TroughAxis',
  shear_line: 'ShearLine',
  convergence_line: 'ConvergenceLine',
  squall_line: 'SquallLine',
  jet_axis: 'JetAxis',
  streamline: 'Streamline',
  thunderstorm_area: 'ThunderstormArea',
};

const METEOROLOGICAL_PARAM_KEYS: ReadonlyArray<keyof MeteorologicalParams> = [
  'symbolSide',
  'flowDirection',
  'phase',
  'symbolSpacingPx',
  'symbolSizePx',
  'linePattern',
  'showConvergenceCue',
  'showDecorations',
  'label',
  'showLabel',
  'color',
  'lineWidth',
  'analysisTime',
  'validTime',
  'status',
  'level',
  'levelType',
  'intensity',
  'value',
  'unit',
  'movementDirection',
  'movementSpeed',
  'sourceType',
  'metadata',
];

export interface MeteorologicalGeoJSONGeometry {
  type: 'LineString' | 'Polygon' | string;
  coordinates: unknown;
}

export interface MeteorologicalGeoJSONProperties extends MeteorologicalParams {
  type: string;
  controlPoints?: Coordinate[];
  [key: string]: unknown;
}

export interface MeteorologicalGeoJSONFeature {
  type: 'Feature';
  id?: string | number;
  geometry: MeteorologicalGeoJSONGeometry;
  properties: MeteorologicalGeoJSONProperties;
}

export interface MeteorologicalGeoJSONFeatureCollection {
  type: 'FeatureCollection';
  features: MeteorologicalGeoJSONFeature[];
}

export interface MeteorologicalGeoJSONInputFeature {
  type?: 'Feature' | string;
  id?: string | number;
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties?: Record<string, unknown> | null;
}

export interface MeteorologicalGeoJSONInputCollection {
  type: string;
  features: MeteorologicalGeoJSONInputFeature[];
}

const METEOROLOGICAL_CAPABILITIES: PlotShapeCapabilities = {
  draggable: true,
  rotatable: true,
  scalable: true,
  editableVertices: true,
  compound: false,
};

interface ShapeMetadata {
  type: MeteorologicalType;
  name: string;
  geometry: 'LineString' | 'Polygon';
  minPoints: number;
  defaultParams: Partial<MeteorologicalParams>;
}

const SHAPE_METADATA: readonly ShapeMetadata[] = [
  { type: 'ColdFront', name: '冷锋', geometry: 'LineString', minPoints: 2, defaultParams: { symbolSide: 'left' } },
  { type: 'WarmFront', name: '暖锋', geometry: 'LineString', minPoints: 2, defaultParams: { symbolSide: 'left' } },
  {
    type: 'StationaryFront',
    name: '静止锋',
    geometry: 'LineString',
    minPoints: 2,
    defaultParams: { symbolSide: 'left', phase: 0 },
  },
  {
    type: 'OccludedFront',
    name: '锢囚锋',
    geometry: 'LineString',
    minPoints: 2,
    defaultParams: { symbolSide: 'left', phase: 0 },
  },
  { type: 'RidgeAxis', name: '高压脊', geometry: 'LineString', minPoints: 2, defaultParams: {} },
  { type: 'TroughAxis', name: '低压槽', geometry: 'LineString', minPoints: 2, defaultParams: {} },
  { type: 'ShearLine', name: '切变线', geometry: 'LineString', minPoints: 2, defaultParams: {} },
  {
    type: 'ConvergenceLine',
    name: '辐合线',
    geometry: 'LineString',
    minPoints: 2,
    defaultParams: { showConvergenceCue: true },
  },
  { type: 'SquallLine', name: '飑线', geometry: 'LineString', minPoints: 2, defaultParams: {} },
  {
    type: 'JetAxis',
    name: '急流轴',
    geometry: 'LineString',
    minPoints: 2,
    defaultParams: { flowDirection: 'forward' },
  },
  {
    type: 'Streamline',
    name: '流线',
    geometry: 'LineString',
    minPoints: 2,
    defaultParams: { flowDirection: 'forward' },
  },
  {
    type: 'ThunderstormArea',
    name: '雷暴区',
    geometry: 'Polygon',
    minPoints: 3,
    defaultParams: { showDecorations: true },
  },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function positiveOr(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function readEffectiveParams(
  feature: FeatureLike,
  defaultParams: Partial<MeteorologicalParams>,
  initialParams?: Record<string, unknown>,
): MeteorologicalParams {
  const featureParams = feature.get('params');
  if (isPlainRecord(featureParams)) {
    return { ...defaultParams, ...(featureParams as MeteorologicalParams) };
  }
  const geom = feature.getGeometry() as { get?: (key: string) => unknown } | undefined;
  const geomEnvelope = geom && typeof geom.get === 'function' ? geom.get('params') : undefined;
  if (isPlainRecord(geomEnvelope) && isPlainRecord(geomEnvelope.params)) {
    return { ...defaultParams, ...(geomEnvelope.params as MeteorologicalParams) };
  }
  if (isPlainRecord(initialParams)) {
    return { ...defaultParams, ...(initialParams as MeteorologicalParams) };
  }
  return { ...defaultParams };
}

function formatLevel(level?: number, levelType?: MeteorologicalLevelType): string {
  if (typeof level !== 'number' || !Number.isFinite(level)) return '';
  if (levelType === 'altitude') return `${level} m`;
  if (levelType === 'surface') return `${level}`;
  return `${level} hPa`;
}

function formatValue(value?: number, unit?: string): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  const unitText = nonEmptyString(unit);
  return unitText ? `${value} ${unitText}` : `${value}`;
}

function formatMeteorologicalLabel(type: MeteorologicalType, params: MeteorologicalParams): string {
  if (params.showLabel === false) return '';
  const explicit = nonEmptyString(params.label);
  if (explicit) return explicit;

  if (
    type === 'JetAxis' ||
    type === 'RidgeAxis' ||
    type === 'TroughAxis' ||
    type === 'ShearLine' ||
    type === 'ConvergenceLine'
  ) {
    const parts: string[] = [];
    const valPart = formatValue(params.value, params.unit);
    const levelPart = formatLevel(params.level, params.levelType);
    if (valPart) parts.push(valPart);
    if (levelPart) parts.push(levelPart);
    return parts.join(' / ');
  }

  if (type === 'ThunderstormArea') {
    const parts: string[] = [];
    if (params.intensity !== undefined && params.intensity !== null) {
      const intensityText = String(params.intensity).trim();
      if (intensityText) parts.push(intensityText);
    }
    const validTimeText = nonEmptyString(params.validTime);
    if (validTimeText) parts.push(validTimeText);
    return parts.join(' / ');
  }

  return '';
}

function resolveLabelAnchor(feature: FeatureLike): Point | undefined {
  const geom = feature.getGeometry();
  if (!geom || typeof (geom as { getType?: () => string }).getType !== 'function') return undefined;
  const geomType = (geom as { getType: () => string }).getType();

  if (geomType === 'LineString') {
    const line = geom as LineString;
    const coords = line.getCoordinates();
    if (!Array.isArray(coords) || coords.length < 2) return undefined;
    const mid = line.getCoordinateAt(0.5);
    if (Array.isArray(mid) && mid.length >= 2 && Number.isFinite(mid[0]) && Number.isFinite(mid[1])) {
      return new Point([mid[0], mid[1]]);
    }
    return undefined;
  }

  if (geomType === 'MultiLineString') {
    const lines = (geom as MultiLineString).getLineStrings();
    let best: LineString | undefined;
    let bestLen = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const len = lines[i].getLength();
      if (Number.isFinite(len) && len > bestLen) {
        bestLen = len;
        best = lines[i];
      }
    }
    if (!best) return undefined;
    const mid = best.getCoordinateAt(0.5);
    if (Array.isArray(mid) && mid.length >= 2 && Number.isFinite(mid[0]) && Number.isFinite(mid[1])) {
      return new Point([mid[0], mid[1]]);
    }
    return undefined;
  }

  if (geomType === 'Polygon') {
    const poly = geom as Polygon;
    if (!(poly.getArea() > 0)) return undefined;
    const interior = poly.getInteriorPoint();
    const coords = interior.getCoordinates();
    if (Array.isArray(coords) && coords.length >= 2 && Number.isFinite(coords[0]) && Number.isFinite(coords[1])) {
      return new Point([coords[0], coords[1]]);
    }
    return undefined;
  }

  return undefined;
}

function createLabelStyle(
  type: MeteorologicalType,
  labelText: string,
  anchor: Point,
  symbolTheme: MeteorologicalSymbolTheme,
): Style {
  const hasBox = Boolean(symbolTheme.labelBackgroundColor || symbolTheme.labelBorderColor);
  const offsetY =
    typeof symbolTheme.labelOffsetY === 'number' && Number.isFinite(symbolTheme.labelOffsetY)
      ? symbolTheme.labelOffsetY
      : 0;

  return new Style({
    geometry: anchor,
    zIndex: METEOROLOGICAL_LABEL_Z_INDEX,
    text: new Text({
      text: labelText,
      font: type === 'JetAxis' ? '700 13px sans-serif' : '600 12px sans-serif',
      placement: 'point',
      rotateWithView: false,
      overflow: true,
      offsetY,
      fill: new Fill({ color: symbolTheme.labelColor || '#1e293b' }),
      stroke: new Stroke({ color: symbolTheme.labelHaloColor || '#ffffff', width: 3 }),
      backgroundFill: symbolTheme.labelBackgroundColor
        ? new Fill({ color: symbolTheme.labelBackgroundColor })
        : undefined,
      backgroundStroke: symbolTheme.labelBorderColor
        ? new Stroke({ color: symbolTheme.labelBorderColor, width: 1.5 })
        : undefined,
      padding: hasBox ? [3, 6, 3, 6] : undefined,
    }),
  });
}

function createMeteorologicalStyleFunction(
  type: MeteorologicalType,
  symbolTheme: MeteorologicalSymbolTheme,
  defaultParams: Partial<MeteorologicalParams>,
  initialParams?: Record<string, unknown>,
): StyleFunction {
  return (feature) => {
    const params = readEffectiveParams(feature, defaultParams, initialParams);
    const styles: Style[] = [];

    if (type === 'ThunderstormArea') {
      const strokeColor = nonEmptyString(params.color) || symbolTheme.color;
      const strokeWidth = positiveOr(params.lineWidth, symbolTheme.lineWidth);
      const lineDash = resolveLineDash(params.linePattern, symbolTheme.lineDash);
      const fillColor = symbolTheme.fillColor || 'rgba(239, 178, 168, 0.34)';

      styles.push(
        new Style({
          fill: new Fill({ color: fillColor }),
          stroke: new Stroke({
            color: strokeColor,
            width: strokeWidth,
            lineDash,
            lineCap: 'round',
            lineJoin: 'round',
          }),
          zIndex: symbolTheme.zIndex,
        }),
      );

      if (params.showDecorations !== false) {
        const { renderer, hitDetectionRenderer } = createThunderstormDecorationRenderers(params, symbolTheme);
        styles.push(
          new Style({
            renderer,
            hitDetectionRenderer,
            zIndex: symbolTheme.zIndex,
          }),
        );
      }
    } else if (
      type === 'RidgeAxis' ||
      type === 'TroughAxis' ||
      type === 'SquallLine' ||
      (type === 'ConvergenceLine' && params.showConvergenceCue === false)
    ) {
      const strokeColor = nonEmptyString(params.color) || symbolTheme.color;
      const strokeWidth = positiveOr(params.lineWidth, symbolTheme.lineWidth);
      const lineDash = resolveLineDash(params.linePattern, symbolTheme.lineDash);

      styles.push(
        new Style({
          stroke: new Stroke({
            color: strokeColor,
            width: strokeWidth,
            lineDash,
            lineCap: 'round',
            lineJoin: 'round',
          }),
          zIndex: symbolTheme.zIndex,
        }),
      );
    } else {
      const { renderer, hitDetectionRenderer } = createMeteorologicalLineRenderers(
        type as LineSymbolType,
        params,
        symbolTheme,
      );
      styles.push(
        new Style({
          renderer,
          hitDetectionRenderer,
          zIndex: symbolTheme.zIndex,
        }),
      );
    }

    const labelText = formatMeteorologicalLabel(type, params);
    if (labelText) {
      const anchor = resolveLabelAnchor(feature);
      if (anchor) {
        styles.push(createLabelStyle(type, labelText, anchor, symbolTheme));
      }
    }

    return styles;
  };
}

export function isMeteorologicalType(type: unknown): type is MeteorologicalType {
  return typeof type === 'string' && METEOROLOGICAL_TYPE_SET.has(type);
}

function getFeaturePlotType(feature: Feature): string {
  const fromProp = feature.get('plotType');
  if (typeof fromProp === 'string' && fromProp) return fromProp;
  const geom = feature.getGeometry() as { getPlotType?: () => string } | undefined;
  return geom && typeof geom.getPlotType === 'function' ? geom.getPlotType() : '';
}

function readRawFeatureParams(feature: Feature): MeteorologicalParams {
  const fromFeature = feature.get('params');
  if (isPlainRecord(fromFeature)) {
    return { ...(fromFeature as MeteorologicalParams) };
  }
  const geom = feature.getGeometry() as { get?: (key: string) => unknown } | undefined;
  const envelope = geom && typeof geom.get === 'function' ? geom.get('params') : undefined;
  if (isPlainRecord(envelope) && isPlainRecord(envelope.params)) {
    return { ...(envelope.params as MeteorologicalParams) };
  }
  return {};
}

export function updateMeteorologicalParams(
  plot: Plot,
  id: string | number,
  patch: Partial<MeteorologicalParams>,
): boolean {
  const feature = plot.store.get(id);
  if (!feature || feature.get('locked')) return false;
  if (!isMeteorologicalType(getFeaturePlotType(feature))) return false;
  if (!isPlainRecord(patch)) return false;

  const merged: Record<string, unknown> = { ...readRawFeatureParams(feature), ...patch };
  const cleaned: Record<string, unknown> = {};
  const keys = Object.keys(merged);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (merged[key] !== undefined) {
      cleaned[key] = merged[key];
    }
  }
  return plot.store.update(id, { params: cleaned });
}

export function flipMeteorologicalSide(plot: Plot, id: string | number): boolean {
  const feature = plot.store.get(id);
  if (!feature || feature.get('locked')) return false;
  const plotType = getFeaturePlotType(feature);
  if (!METEOROLOGICAL_FRONT_SET.has(plotType)) return false;
  const current = readRawFeatureParams(feature);
  const nextSide: MeteorologicalSymbolSide = current.symbolSide === 'right' ? 'left' : 'right';
  return updateMeteorologicalParams(plot, id, { symbolSide: nextSide });
}

export function reverseMeteorologicalDirection(plot: Plot, id: string | number): boolean {
  const feature = plot.store.get(id);
  if (!feature || feature.get('locked')) return false;
  const plotType = getFeaturePlotType(feature);
  if (!METEOROLOGICAL_DIRECTIONAL_SET.has(plotType)) return false;
  const current = readRawFeatureParams(feature);
  const nextDirection: MeteorologicalFlowDirection = current.flowDirection === 'reverse' ? 'forward' : 'reverse';
  return updateMeteorologicalParams(plot, id, { flowDirection: nextDirection });
}

export function hasMeteorologicalSelfIntersection(feature: Feature): boolean {
  if (!feature || typeof feature.getGeometry !== 'function') return false;
  const geom = feature.getGeometry();
  if (!geom || typeof geom.getType !== 'function') return false;
  const geomType = geom.getType();

  if (geomType === 'Polygon') {
    const rings = (geom as Polygon).getCoordinates() as Coordinate[][];
    return Array.isArray(rings[0]) && rings[0].length >= 4 ? hasCurveSelfIntersection(rings[0], true) : false;
  }
  if (geomType === 'LineString') {
    const coords = (geom as LineString).getCoordinates() as Coordinate[];
    return Array.isArray(coords) && coords.length >= 4 ? hasCurveSelfIntersection(coords, false) : false;
  }
  if (geomType === 'MultiPolygon') {
    const polys = (geom as MultiPolygon).getCoordinates() as Coordinate[][][];
    for (let i = 0; i < polys.length; i += 1) {
      const ring = polys[i]?.[0];
      if (Array.isArray(ring) && ring.length >= 4 && hasCurveSelfIntersection(ring, true)) return true;
    }
    return false;
  }
  if (geomType === 'MultiLineString') {
    const lines = (geom as MultiLineString).getCoordinates() as Coordinate[][];
    for (let i = 0; i < lines.length; i += 1) {
      const coords = lines[i];
      if (Array.isArray(coords) && coords.length >= 4 && hasCurveSelfIntersection(coords, false)) return true;
    }
    return false;
  }
  return false;
}

function cloneJson<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => cloneJson(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    if (record[key] !== undefined) {
      out[key] = cloneJson(record[key]);
    }
  }
  return out as T;
}

function resolveFeatureProjection(plot: Plot, override?: string): string {
  if (override) return override;
  const proj = getUserProjection() || plot.plotDraw.map.getView().getProjection();
  return proj ? proj.getCode() : 'EPSG:3857';
}

function convertCoordinate(raw: unknown, from: string, to: string): Coordinate {
  if (!Array.isArray(raw) || raw.length < 2 || !Number.isFinite(raw[0]) || !Number.isFinite(raw[1])) {
    throw new Error('Invalid coordinate');
  }
  const result = from === to ? [raw[0], raw[1]] : transform([raw[0], raw[1]], from, to);
  if (!Number.isFinite(result[0]) || !Number.isFinite(result[1])) {
    throw new Error('Projection failed');
  }
  return [result[0], result[1]];
}

function convertCoordinatesDeep(value: unknown, from: string, to: string): unknown {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error('Missing coordinates');
  }
  if (Array.isArray(value[0])) {
    return value.map((item) => convertCoordinatesDeep(item, from, to));
  }
  return convertCoordinate(value, from, to);
}

function resolveIncomingMeteorologicalType(
  rawType: unknown,
  customAliases?: Record<string, MeteorologicalType>,
): { rawType: string; canonical: MeteorologicalType } {
  const trimmed = typeof rawType === 'string' ? rawType.trim() : '';
  if (!trimmed) {
    throw new Error('Missing meteorological type');
  }
  if (customAliases && Object.prototype.hasOwnProperty.call(customAliases, trimmed)) {
    const mapped = customAliases[trimmed];
    if (isMeteorologicalType(mapped)) {
      return { rawType: trimmed, canonical: mapped };
    }
  }
  if (isMeteorologicalType(trimmed)) {
    return { rawType: trimmed, canonical: trimmed };
  }
  const lower = trimmed.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(BUILTIN_TYPE_ALIASES, trimmed)) {
    return { rawType: trimmed, canonical: BUILTIN_TYPE_ALIASES[trimmed] };
  }
  if (Object.prototype.hasOwnProperty.call(BUILTIN_TYPE_ALIASES, lower)) {
    return { rawType: trimmed, canonical: BUILTIN_TYPE_ALIASES[lower] };
  }
  throw new Error(`Unsupported meteorological type: ${trimmed}`);
}

function extractIncomingParams(
  properties: Record<string, unknown>,
  rawType: string,
  canonical: MeteorologicalType,
  defaultParams?: Partial<MeteorologicalParams>,
): MeteorologicalParams {
  const merged: Record<string, unknown> = {};
  if (isPlainRecord(defaultParams)) {
    const keys = Object.keys(defaultParams);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (defaultParams[k as keyof MeteorologicalParams] !== undefined) {
        merged[k] = cloneJson(defaultParams[k as keyof MeteorologicalParams]);
      }
    }
  }
  if (isPlainRecord(properties.params)) {
    const nested = properties.params as Record<string, unknown>;
    const keys = Object.keys(nested);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (nested[k] !== undefined) {
        merged[k] = cloneJson(nested[k]);
      }
    }
  }
  for (let i = 0; i < METEOROLOGICAL_PARAM_KEYS.length; i += 1) {
    const key = METEOROLOGICAL_PARAM_KEYS[i];
    if (Object.prototype.hasOwnProperty.call(properties, key) && properties[key] !== undefined) {
      merged[key] = cloneJson(properties[key]);
    }
  }
  if (!nonEmptyString(merged.sourceType) && rawType !== canonical) {
    merged.sourceType = rawType;
  }
  return merged as MeteorologicalParams;
}

function stripClosingRingPoint(coords: Coordinate[]): Coordinate[] {
  if (coords.length < 2) return coords.slice();
  const first = coords[0];
  const last = coords[coords.length - 1];
  if (Math.hypot(last[0] - first[0], last[1] - first[1]) <= 1e-9) {
    return coords.slice(0, -1);
  }
  return coords.slice();
}

function isShapeGeometryValid(shape: unknown, isPolygon: boolean): boolean {
  const geom = shape as {
    getFlatCoordinates?: () => number[];
    getArea?: () => number;
    getLength?: () => number;
  };
  const flat = geom?.getFlatCoordinates?.();
  if (!Array.isArray(flat) || flat.length === 0 || !flat.every(Number.isFinite)) return false;
  if (isPolygon) {
    const area = geom.getArea?.();
    return typeof area === 'number' && Number.isFinite(area) && Math.abs(area) > 0;
  }
  const len = geom.getLength?.();
  return typeof len === 'number' && Number.isFinite(len) && len > 0;
}

export function exportMeteorologicalGeoJSON(
  plot: Plot,
  options?: MeteorologicalGeoJSONOptions,
): MeteorologicalGeoJSONFeatureCollection {
  const includeControlPoints = options?.includeControlPoints !== false;
  const meteorologyOnly = options?.meteorologyOnly !== false;
  const preserveSourceType = options?.preserveSourceType === true;
  const typeMap = options?.typeMap;
  const featureProjection = resolveFeatureProjection(plot, options?.featureProjection);
  const dataProjection = options?.dataProjection || 'EPSG:4326';

  const allFeatures = plot.store.getAll();
  const exported: MeteorologicalGeoJSONFeature[] = [];

  for (let i = 0; i < allFeatures.length; i += 1) {
    const feature = allFeatures[i];
    const plotType = getFeaturePlotType(feature);
    const isMeteo = isMeteorologicalType(plotType);
    if (meteorologyOnly && !isMeteo) continue;

    const geom = feature.getGeometry() as
      | {
          getType?: () => string;
          getCoordinates?: () => unknown;
          getPoints?: () => Coordinate[];
        }
      | undefined;
    if (!geom || typeof geom.getType !== 'function' || typeof geom.getCoordinates !== 'function') continue;

    const geomType = geom.getType();
    const convertedCoords = convertCoordinatesDeep(geom.getCoordinates(), featureProjection, dataProjection);
    if (geomType === 'Polygon' && Array.isArray(convertedCoords)) {
      const rings = convertedCoords as Coordinate[][];
      for (let r = 0; r < rings.length; r += 1) {
        const ring = rings[r];
        if (ring.length >= 2) {
          const first = ring[0];
          const last = ring[ring.length - 1];
          if (last[0] !== first[0] || last[1] !== first[1]) {
            ring.push([first[0], first[1]]);
          }
        }
      }
    }

    const params = cloneJson(readRawFeatureParams(feature));
    let exportedType = plotType;
    if (preserveSourceType && nonEmptyString(params.sourceType)) {
      exportedType = nonEmptyString(params.sourceType)!;
    } else if (isMeteo && typeMap && nonEmptyString(typeMap[plotType])) {
      exportedType = nonEmptyString(typeMap[plotType])!;
    }

    const properties: MeteorologicalGeoJSONProperties = { type: exportedType };
    const propsRecord = properties as Record<string, unknown>;
    const paramRecord = params as Record<string, unknown>;
    const paramKeys = Object.keys(paramRecord);
    for (let k = 0; k < paramKeys.length; k += 1) {
      const key = paramKeys[k];
      if (key === 'type' || key === 'controlPoints') continue;
      if (paramRecord[key] !== undefined) {
        propsRecord[key] = paramRecord[key];
      }
    }

    if (includeControlPoints && typeof geom.getPoints === 'function') {
      const rawPoints = geom.getPoints();
      if (Array.isArray(rawPoints) && rawPoints.length > 0) {
        properties.controlPoints = rawPoints.map((pt) => convertCoordinate(pt, featureProjection, dataProjection));
      }
    }

    const entry: MeteorologicalGeoJSONFeature = {
      type: 'Feature',
      geometry: {
        type: geomType,
        coordinates: convertedCoords,
      },
      properties,
    };
    const id = feature.getId();
    if (id !== undefined) {
      entry.id = id;
    }
    exported.push(entry);
  }

  return {
    type: 'FeatureCollection',
    features: exported,
  };
}

export function importMeteorologicalGeoJSON(
  plot: Plot,
  fc: MeteorologicalGeoJSONInputCollection,
  options?: MeteorologicalGeoJSONOptions,
): Feature[] {
  if (!fc || fc.type !== 'FeatureCollection' || !Array.isArray(fc.features)) {
    throw new Error('Expected FeatureCollection');
  }
  if (fc.features.length === 0) return [];

  const featureProjection = resolveFeatureProjection(plot, options?.featureProjection);
  const dataProjection = options?.dataProjection || 'EPSG:4326';
  const seenIds = new Set<string>();
  const serialized: PlotSerializedFeature[] = [];

  for (let i = 0; i < fc.features.length; i += 1) {
    const item = fc.features[i];
    if (!item || !item.geometry) {
      throw new Error('Missing feature geometry');
    }
    const rawProps = isPlainRecord(item.properties) ? item.properties : {};
    const { rawType, canonical } = resolveIncomingMeteorologicalType(rawProps.type, options?.typeAliases);

    if (!plot.plotDraw.registry.get(canonical)) {
      throw new Error(`Meteorological type "${canonical}" is not registered`);
    }

    if (item.id !== undefined) {
      const idStr = String(item.id);
      if (seenIds.has(idStr) || plot.store.get(idStr) || plot.plotDraw.map.getOverlayById(item.id)) {
        throw new Error('Duplicate feature id');
      }
      seenIds.add(idStr);
    }

    const isPolygon = canonical === 'ThunderstormArea';
    const minPts = isPolygon ? 3 : 2;
    let controlPoints: Coordinate[];

    if (Array.isArray(rawProps.controlPoints) && rawProps.controlPoints.length > 0) {
      controlPoints = rawProps.controlPoints.map((pt) => convertCoordinate(pt, dataProjection, featureProjection));
      if (isPolygon) {
        controlPoints = stripClosingRingPoint(controlPoints);
      }
    } else if (isPolygon) {
      if (item.geometry.type !== 'Polygon' || !Array.isArray(item.geometry.coordinates)) {
        throw new Error('ThunderstormArea requires Polygon geometry or controlPoints');
      }
      const rawRing = (item.geometry.coordinates as unknown[])[0];
      if (!Array.isArray(rawRing) || rawRing.length < 3) {
        throw new Error('Invalid ThunderstormArea polygon coordinates');
      }
      const convertedRing = rawRing.map((pt) => convertCoordinate(pt, dataProjection, featureProjection));
      controlPoints = stripClosingRingPoint(convertedRing);
    } else {
      if (item.geometry.type !== 'LineString' || !Array.isArray(item.geometry.coordinates)) {
        throw new Error(`${canonical} requires LineString geometry or controlPoints`);
      }
      controlPoints = (item.geometry.coordinates as unknown[]).map((pt) =>
        convertCoordinate(pt, dataProjection, featureProjection),
      );
    }

    if (controlPoints.length < minPts) {
      throw new Error(`Insufficient control points for ${canonical}`);
    }

    const params = extractIncomingParams(rawProps, rawType, canonical, options?.defaultParams);
    const shape = plot.plotDraw.registry.restore(canonical, controlPoints, {
      params: params as Record<string, unknown>,
    });
    if (!shape || !isShapeGeometryValid(shape, isPolygon)) {
      throw new Error(`Invalid meteorological plot geometry for ${canonical}`);
    }

    serialized.push({
      type: 'Feature',
      id: item.id,
      geometry: {
        type: shape.getType(),
        coordinates: shape.getCoordinates(),
      },
      properties: {
        type: canonical,
        points: controlPoints,
        params: params as Record<string, unknown>,
      },
    });
  }

  const imported: Feature[] = [];
  const onStoreChange = (event: unknown) => {
    const payload = event as { action?: string; feature?: Feature };
    if (payload && payload.action === 'create' && payload.feature) {
      imported.push(payload.feature);
    }
  };
  plot.store.on('change', onStoreChange as any);
  try {
    plot.history.transaction(() => {
      plot.plotUtils.addFeatures(serialized);
    });
  } finally {
    plot.store.un('change', onStoreChange as any);
  }
  return imported;
}

export function registerMeteorologicalShapes(
  registry: ShapeRegistry,
  options?: RegisterMeteorologyOptions,
): () => void {
  const theme = mergeMeteorologicalTheme(options?.theme);
  const releases: Array<() => void> = [];

  for (let i = 0; i < SHAPE_METADATA.length; i += 1) {
    const meta = SHAPE_METADATA[i];
    const symbolTheme = theme[meta.type];
    const def: PlotShapeDefinition = {
      type: meta.type,
      name: meta.name,
      category: 'meteorology',
      geometry: meta.geometry,
      minPoints: meta.minPoints,
      defaultParams: { ...meta.defaultParams },
      capabilities: { ...METEOROLOGICAL_CAPABILITIES },
      style: (merged) => createMeteorologicalStyleFunction(meta.type, symbolTheme, meta.defaultParams, merged?.params),
      generate:
        meta.geometry === 'Polygon'
          ? (points) => {
              const ring = generateCentripetalCatmullRomClosed(points);
              return ring.length >= 3 ? [ring] : [];
            }
          : (points) => generateCentripetalCatmullRomOpen(points),
    };
    releases.push(registry.register(def));
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (let i = 0; i < releases.length; i += 1) {
      releases[i]();
    }
  };
}
