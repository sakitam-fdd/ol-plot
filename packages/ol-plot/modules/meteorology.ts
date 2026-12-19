import type Feature from 'ol/Feature.js';
import type { FeatureLike } from 'ol/Feature.js';
import type LineString from 'ol/geom/LineString.js';
import type MultiLineString from 'ol/geom/MultiLineString.js';
import type MultiPolygon from 'ol/geom/MultiPolygon.js';
import Point from 'ol/geom/Point.js';
import type Polygon from 'ol/geom/Polygon.js';
import { Fill, Stroke, Style, Text } from 'ol/style.js';
import type { StyleFunction } from 'ol/style/Style.js';
import type Plot from '../src/base';
import type { ShapeRegistry } from '../src/core/shapes';
import type { Coordinate, PlotShapeCapabilities, PlotShapeDefinition } from '../src/types';
import {
  generateCentripetalCatmullRomClosed,
  generateCentripetalCatmullRomOpen,
  hasCurveSelfIntersection,
} from './meteorology/curve';
import {
  exportMeteorologicalGeoJSON,
  importMeteorologicalGeoJSON,
  isMeteorologicalGeoJSON,
  type MeteorologicalGeoJSONFeature,
  type MeteorologicalGeoJSONFeatureCollection,
  type MeteorologicalGeoJSONGeometry,
  type MeteorologicalGeoJSONInputCollection,
  type MeteorologicalGeoJSONInputFeature,
  type MeteorologicalGeoJSONProperties,
} from './meteorology/geojson';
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
import {
  getFeaturePlotType,
  isMeteorologicalType,
  isPlainRecord,
  nonEmptyString,
  positiveOr,
  readRawFeatureParams,
} from './meteorology/utils';

export {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_AREA_Z_INDEX,
  METEOROLOGICAL_DIRECTIONAL_TYPES,
  METEOROLOGICAL_FRONT_TYPES,
  METEOROLOGICAL_LABEL_Z_INDEX,
  METEOROLOGICAL_LINE_Z_INDEX,
  METEOROLOGICAL_TYPES,
  exportMeteorologicalGeoJSON,
  importMeteorologicalGeoJSON,
  isMeteorologicalGeoJSON,
  isMeteorologicalType,
  mergeMeteorologicalTheme,
};

export type {
  MeteorologicalDirectionalType,
  MeteorologicalFlowDirection,
  MeteorologicalFrontType,
  MeteorologicalGeoJSONFeature,
  MeteorologicalGeoJSONFeatureCollection,
  MeteorologicalGeoJSONGeometry,
  MeteorologicalGeoJSONInputCollection,
  MeteorologicalGeoJSONInputFeature,
  MeteorologicalGeoJSONOptions,
  MeteorologicalGeoJSONProperties,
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

const METEOROLOGICAL_FRONT_SET = new Set<string>(METEOROLOGICAL_FRONT_TYPES);
const METEOROLOGICAL_DIRECTIONAL_SET = new Set<string>(METEOROLOGICAL_DIRECTIONAL_TYPES);

const METEOROLOGICAL_CAPABILITIES: PlotShapeCapabilities = {
  draggable: true,
  rotatable: true,
  scalable: true,
  editableVertices: true,
  compound: false,
};

type MeteorologicalRenderKind = 'lineSymbol' | 'nativeStroke' | 'thunderstormArea';
type MeteorologicalLabelFormat = 'none' | 'valueLevel' | 'intensityValidTime';

interface ShapeMetadata {
  type: MeteorologicalType;
  name: string;
  geometry: 'LineString' | 'Polygon';
  minPoints: number;
  renderKind: MeteorologicalRenderKind;
  labelFormat: MeteorologicalLabelFormat;
  defaultParams: Partial<MeteorologicalParams>;
}

const SHAPE_METADATA: readonly ShapeMetadata[] = [
  {
    type: 'ColdFront',
    name: '冷锋',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'none',
    defaultParams: { symbolSide: 'left' },
  },
  {
    type: 'WarmFront',
    name: '暖锋',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'none',
    defaultParams: { symbolSide: 'left' },
  },
  {
    type: 'StationaryFront',
    name: '静止锋',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'none',
    defaultParams: { symbolSide: 'left', phase: 0 },
  },
  {
    type: 'OccludedFront',
    name: '锢囚锋',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'none',
    defaultParams: { symbolSide: 'left', phase: 0 },
  },
  {
    type: 'RidgeAxis',
    name: '高压脊',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'nativeStroke',
    labelFormat: 'valueLevel',
    defaultParams: {},
  },
  {
    type: 'TroughAxis',
    name: '低压槽',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'nativeStroke',
    labelFormat: 'valueLevel',
    defaultParams: {},
  },
  {
    type: 'ShearLine',
    name: '切变线',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'valueLevel',
    defaultParams: {},
  },
  {
    type: 'ConvergenceLine',
    name: '辐合线',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'valueLevel',
    defaultParams: { showConvergenceCue: true },
  },
  {
    type: 'SquallLine',
    name: '飑线',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'nativeStroke',
    labelFormat: 'none',
    defaultParams: {},
  },
  {
    type: 'JetAxis',
    name: '急流轴',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'valueLevel',
    defaultParams: { flowDirection: 'forward' },
  },
  {
    type: 'Streamline',
    name: '流线',
    geometry: 'LineString',
    minPoints: 2,
    renderKind: 'lineSymbol',
    labelFormat: 'none',
    defaultParams: { flowDirection: 'forward' },
  },
  {
    type: 'ThunderstormArea',
    name: '雷暴区',
    geometry: 'Polygon',
    minPoints: 3,
    renderKind: 'thunderstormArea',
    labelFormat: 'intensityValidTime',
    defaultParams: { showDecorations: true },
  },
];

function readEffectiveParams(
  feature: FeatureLike | null | undefined,
  defaultParams: Partial<MeteorologicalParams>,
  initialParams?: Record<string, unknown>,
): MeteorologicalParams {
  if (!feature) {
    return isPlainRecord(initialParams)
      ? { ...defaultParams, ...(initialParams as MeteorologicalParams) }
      : { ...defaultParams };
  }
  const featureParams = feature.get('params');
  if (isPlainRecord(featureParams)) {
    return { ...defaultParams, ...(featureParams as MeteorologicalParams) };
  }
  const geom = feature.getGeometry() as { get?: (key: string) => unknown } | undefined;
  const geomEnvelope = geom && typeof geom.get === 'function' ? geom.get('params') : undefined;
  if (isPlainRecord(geomEnvelope) && isPlainRecord(geomEnvelope.params)) {
    return { ...defaultParams, ...(geomEnvelope.params as MeteorologicalParams) };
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

function formatMeteorologicalLabel(labelFormat: MeteorologicalLabelFormat, params: MeteorologicalParams): string {
  if (params.showLabel === false) return '';
  const explicit = nonEmptyString(params.label);
  if (explicit) return explicit;

  if (labelFormat === 'valueLevel') {
    const parts: string[] = [];
    const valPart = formatValue(params.value, params.unit);
    const levelPart = formatLevel(params.level, params.levelType);
    if (valPart) parts.push(valPart);
    if (levelPart) parts.push(levelPart);
    return parts.join(' / ');
  }

  if (labelFormat === 'intensityValidTime') {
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
  meta: ShapeMetadata,
  symbolTheme: MeteorologicalSymbolTheme,
  initialParams?: Record<string, unknown>,
): StyleFunction {
  return (feature) => {
    const params = readEffectiveParams(feature, meta.defaultParams, initialParams);
    const styles: Style[] = [];

    if (meta.renderKind === 'thunderstormArea') {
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
      meta.renderKind === 'nativeStroke' ||
      (meta.type === 'ConvergenceLine' && params.showConvergenceCue === false)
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
        meta.type as LineSymbolType,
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

    const labelText = formatMeteorologicalLabel(meta.labelFormat, params);
    if (labelText) {
      const anchor = resolveLabelAnchor(feature);
      if (anchor) {
        styles.push(createLabelStyle(meta.type, labelText, anchor, symbolTheme));
      }
    }

    return styles;
  };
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
      style: (merged) => createMeteorologicalStyleFunction(meta, symbolTheme, merged?.params),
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
