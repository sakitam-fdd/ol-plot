import { Feature } from 'ol';
import type olPlot from '../base';
import { cloneJsonValue, cloneParamsRecord } from './managedParams';

/** Return the registered or built-in plot type for a feature, if present. */
export function getPlotType(feature: Feature): string | undefined {
  if (!(feature instanceof Feature)) return undefined;
  const geom = feature.getGeometry() as { getPlotType?: () => string } | undefined;
  const raw = geom?.getPlotType?.() ?? feature.get('plotType');
  return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
}

/**
 * Read cloned shape params from a plot feature, merged with optional defaults.
 * Calling this inside a StyleFunction ensures live params are always read after updates.
 */
export function getPlotParams<T extends Record<string, unknown> = Record<string, unknown>>(
  feature: Feature,
  defaults?: Partial<T>,
): T {
  const base = defaults ? (cloneJsonValue(defaults) as Record<string, unknown>) : {};
  if (!(feature instanceof Feature)) return base as T;
  const geom = feature.getGeometry() as { get?: (key: string) => unknown } | undefined;
  const geomEnvelope = geom?.get?.('params');
  const envelopeParams =
    geomEnvelope && typeof geomEnvelope === 'object' && !Array.isArray(geomEnvelope)
      ? (geomEnvelope as Record<string, unknown>).params
      : undefined;
  const raw = cloneParamsRecord(feature.get('params')) ?? cloneParamsRecord(envelopeParams);
  return { ...base, ...(raw || {}) } as T;
}

/**
 * Incrementally merge a partial parameter patch into a feature via PlotStore,
 * preserving existing keys (such as compound `parts`), triggering undo history,
 * optional `mergeMs` coalescing, and automatic managedStyle re-resolution.
 */
export function patchPlotParams<T extends Record<string, unknown> = Record<string, unknown>>(
  plot: Pick<olPlot, 'store' | 'plotDraw'>,
  idOrFeature: string | number | Feature,
  patch: Partial<T>,
  options?: { mergeMs?: number },
): boolean {
  const feature = idOrFeature instanceof Feature ? idOrFeature : plot.store.get(idOrFeature);
  if (!feature) return false;
  const id = feature.getId();
  if (id === undefined || plot.store.get(id) !== feature) return false;
  const current = getPlotParams<Record<string, unknown>>(feature);
  const next: Record<string, unknown> = { ...current };
  if (patch && typeof patch === 'object') {
    Object.keys(patch).forEach((key) => {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') return;
      const value = (patch as Record<string, unknown>)[key];
      if (value === undefined) {
        delete next[key];
      } else {
        next[key] = cloneJsonValue(value);
      }
    });
  }
  return plot.store.update(id, { params: next }, options?.mergeMs);
}
