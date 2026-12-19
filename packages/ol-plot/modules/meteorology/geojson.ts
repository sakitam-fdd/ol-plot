import type Feature from 'ol/Feature.js';
import { getUserProjection, transform } from 'ol/proj.js';
import type Plot from '../../src/base';
import { cloneJsonValue } from '../../src/core/managedParams';
import type { Coordinate, PlotSerializedFeature } from '../../src/types';
import type { MeteorologicalGeoJSONOptions, MeteorologicalParams, MeteorologicalType } from './types';
import { getFeaturePlotType, isMeteorologicalType, isPlainRecord, nonEmptyString, readRawFeatureParams } from './utils';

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

function tryResolveIncomingMeteorologicalType(
  rawType: unknown,
  customAliases?: Record<string, MeteorologicalType>,
): { rawType: string; canonical: MeteorologicalType } | null {
  const trimmed = typeof rawType === 'string' ? rawType.trim() : '';
  if (!trimmed) return null;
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
  return null;
}

function resolveIncomingMeteorologicalType(
  rawType: unknown,
  customAliases?: Record<string, MeteorologicalType>,
): { rawType: string; canonical: MeteorologicalType } {
  const trimmed = typeof rawType === 'string' ? rawType.trim() : '';
  if (!trimmed) {
    throw new Error('Missing meteorological type');
  }
  const resolved = tryResolveIncomingMeteorologicalType(trimmed, customAliases);
  if (!resolved) {
    throw new Error(`Unsupported meteorological type: ${trimmed}`);
  }
  return resolved;
}

export function isMeteorologicalGeoJSON(
  data: unknown,
  options?: { typeAliases?: Record<string, MeteorologicalType> },
): boolean {
  if (!isPlainRecord(data) || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    return false;
  }
  if (data.features.length === 0) return false;
  return data.features.every((item) => {
    if (!isPlainRecord(item) || !isPlainRecord(item.properties)) return false;
    return tryResolveIncomingMeteorologicalType(item.properties.type, options?.typeAliases) !== null;
  });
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
        merged[k] = cloneJsonValue(defaultParams[k as keyof MeteorologicalParams]);
      }
    }
  }
  if (isPlainRecord(properties.params)) {
    const nested = properties.params as Record<string, unknown>;
    const keys = Object.keys(nested);
    for (let i = 0; i < keys.length; i += 1) {
      const k = keys[i];
      if (nested[k] !== undefined) {
        merged[k] = cloneJsonValue(nested[k]);
      }
    }
  }
  for (let i = 0; i < METEOROLOGICAL_PARAM_KEYS.length; i += 1) {
    const key = METEOROLOGICAL_PARAM_KEYS[i];
    if (Object.prototype.hasOwnProperty.call(properties, key) && properties[key] !== undefined) {
      merged[key] = cloneJsonValue(properties[key]);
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

    const params = cloneJsonValue(readRawFeatureParams(feature));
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
