import type Feature from 'ol/Feature.js';
import { METEOROLOGICAL_TYPES, type MeteorologicalParams, type MeteorologicalType } from './types';

const METEOROLOGICAL_TYPE_SET = new Set<string>(METEOROLOGICAL_TYPES);

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function positiveOr(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

export function isMeteorologicalType(type: unknown): type is MeteorologicalType {
  return typeof type === 'string' && METEOROLOGICAL_TYPE_SET.has(type);
}

export function getFeaturePlotType(feature: Feature): string {
  const fromProp = feature.get('plotType');
  if (typeof fromProp === 'string' && fromProp) return fromProp;
  const geom = feature.getGeometry() as { getPlotType?: () => string } | undefined;
  return geom && typeof geom.getPlotType === 'function' ? geom.getPlotType() : '';
}

export function readRawFeatureParams(feature: Feature): MeteorologicalParams {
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
