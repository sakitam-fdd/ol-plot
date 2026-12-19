import type Feature from 'ol/Feature';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function cloneJsonValue<T>(value: T, seen = new WeakSet<object>()): T {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value as unknown as object)) return value;
  if (Array.isArray(value)) {
    seen.add(value);
    return value.map((item) => cloneJsonValue(item, seen)) as unknown as T;
  }
  if (isPlainObject(value)) {
    seen.add(value);
    const out: Record<string, unknown> = {};
    Object.keys(value).forEach((key) => {
      const entry = value[key];
      if (entry !== undefined) out[key] = cloneJsonValue(entry, seen);
    });
    return out as T;
  }
  return value;
}

export function cloneParamsRecord(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(value)) return undefined;
  return cloneJsonValue(value);
}

export function mergeShapeParams(
  defaults?: Record<string, unknown>,
  overrides?: Record<string, unknown>,
): Record<string, unknown> | undefined {
  if (!defaults && !overrides) return undefined;
  return cloneParamsRecord({ ...(defaults || {}), ...(overrides || {}) });
}

export function isManagedStyle(feature: Feature | null | undefined): boolean {
  return Boolean(feature?.get('managedStyle') || feature?.get('markerManagedStyle'));
}

interface ParamHolder {
  get: (key: string) => unknown;
  set: (key: string, value: unknown) => void;
}

/**
 * Synchronize shape params between a feature and its geometry envelope.
 * When `override` is true, writes `params` (including `undefined` to unset) to both sides;
 * otherwise resolves `geometry.get('params')?.params ?? params`.
 */
export function syncFeatureShapeParams(
  feature: Feature,
  geometry: ParamHolder | null | undefined,
  params?: unknown,
  override = false,
): Record<string, unknown> | undefined {
  const geomEnvelope = geometry?.get('params');
  const envelopeObj =
    geomEnvelope && typeof geomEnvelope === 'object' && !Array.isArray(geomEnvelope)
      ? (geomEnvelope as Record<string, unknown>)
      : undefined;
  const resolved = override ? cloneJsonValue(params) : cloneParamsRecord(envelopeObj?.params ?? params);

  if (resolved !== undefined) {
    feature.set('params', cloneJsonValue(resolved));
    if (geometry) {
      geometry.set('params', { ...(envelopeObj || {}), params: cloneJsonValue(resolved) });
    }
  } else if (override) {
    feature.unset('params');
    if (geometry) {
      const nextEnvelope = { ...(envelopeObj || {}) };
      delete nextEnvelope.params;
      geometry.set('params', nextEnvelope);
    }
  }

  return isPlainObject(resolved) ? cloneParamsRecord(resolved) : undefined;
}

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, idx) => valuesEqual(item, b[idx]));
  }
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => Object.prototype.hasOwnProperty.call(b, key) && valuesEqual(a[key], b[key]));
}

export function cloneGeomEnvelope(envelope: unknown): unknown {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return envelope;
  const record = envelope as Record<string, unknown>;
  const cloned: Record<string, unknown> = { ...record };
  if (Object.prototype.hasOwnProperty.call(record, 'params')) {
    cloned.params = cloneJsonValue(record.params);
  }
  return cloned;
}

export function geomEnvelopesEqual(a: unknown, b: unknown): boolean {
  if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) {
    return false;
  }
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const keysA = Object.keys(recA);
  const keysB = Object.keys(recB);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((key) => {
    if (!Object.prototype.hasOwnProperty.call(recB, key)) return false;
    if (key === 'params') return valuesEqual(recA[key], recB[key]);
    return recA[key] === recB[key] || (Number.isNaN(recA[key]) && Number.isNaN(recB[key]));
  });
}
