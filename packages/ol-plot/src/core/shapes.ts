import { compoundShape, compoundTypes, isValidPartsMatrix } from './compound';
import { cloneParamsRecord, mergeShapeParams } from './managedParams';
import * as Geometry from '../geometry';
import { PlotTypes, type PlotTypesSource } from '../utils/PlotTypes';
import type {
  Coordinate,
  PlotBehavior,
  PlotFeatureParams,
  PlotMode,
  PlotShapeCapabilities,
  PlotShapeDefinition,
} from '../types';

type VectorType = Exclude<PlotTypes, PlotTypes.TEXTAREA>;
type Constructor = new (coordinates: number[], points: Coordinate[], params: PlotFeatureParams) => PlotTypesSource;

// Only registered geometry constructors may be used when reading external snapshots.
const builtins: Record<VectorType, Constructor> = Geometry;

export function createShape(type: PlotTypes, points: Coordinate[], params: PlotFeatureParams) {
  if (type === PlotTypes.TEXTAREA || !Object.values(PlotTypes).includes(type)) return null;
  const Shape = builtins[type];
  return new Shape([], points.slice(), params);
}

export function minimumPoints(shape: PlotTypesSource | ReturnType<typeof compoundShape>) {
  if (shape.get('minimumPoints')) return shape.get('minimumPoints') as number;
  switch (shape.getPlotType()) {
    case PlotTypes.GATHERING_PLACE:
      return 2;
    case PlotTypes.DOUBLE_ARROW:
    case PlotTypes.ATTACK_ARROW:
    case PlotTypes.TAILED_ATTACK_ARROW:
    case PlotTypes.POLYGON:
    case PlotTypes.FREE_POLYGON:
    case PlotTypes.CLOSED_CURVE:
      return 3;
    default:
      return 'fixPointCount' in shape ? (shape.fixPointCount ?? 2) : shape.getPointCount();
  }
}

export function validGeometry(shape: PlotTypesSource | ReturnType<typeof compoundShape>) {
  const coordinates = shape.getFlatCoordinates();
  if (!coordinates?.length || !coordinates.every(Number.isFinite)) return false;
  if ('getArea' in shape) return Number.isFinite(shape.getArea()) && Math.abs(shape.getArea()) > 0;
  if ('getLength' in shape) return Number.isFinite(shape.getLength()) && shape.getLength() > 0;
  return true;
}

export function editableVertices(shape: PlotTypesSource) {
  const capabilities = shape.get('capabilities') as PlotShapeCapabilities | undefined;
  if (typeof capabilities?.editableVertices === 'boolean') return capabilities.editableVertices;
  return [PlotTypes.POLYGON, PlotTypes.POLYLINE, PlotTypes.CURVE, PlotTypes.CLOSED_CURVE].includes(shape.getPlotType());
}

/** An extension belongs to one Plot instance, never the entire module. */
export class ShapeRegistry {
  readonly apiVersion = 1;

  private getProjection?: () => string | undefined;

  constructor(getProjection?: () => string | undefined) {
    this.getProjection = getProjection;
  }

  private definitions = new Map<string, PlotShapeDefinition>();

  private styles = new Map<string, (params: PlotFeatureParams) => import('ol/style/Style').StyleLike>();

  private modes = new Map<string, PlotMode>();

  private behaviors = new Map<string, PlotBehavior>();

  private install<T>(items: Map<string, T>, name: string, value: T) {
    if (!name || items.has(name)) throw new Error('Duplicate extension');
    items.set(name, value);
    return () => items.get(name) === value && items.delete(name);
  }

  registerMode(name: string, mode: PlotMode) {
    return this.install(this.modes, name, mode);
  }

  registerBehavior(name: string, behavior: PlotBehavior) {
    return this.install(this.behaviors, name, behavior);
  }

  registerStyle(type: string, style: (params: PlotFeatureParams) => import('ol/style/Style').StyleLike) {
    return this.install(this.styles, type, style);
  }

  resolve(params: PlotFeatureParams) {
    const mode = params.mode ? this.modes.get(params.mode) : undefined;
    if (params.mode && !mode) throw new Error('Unknown drawing mode');
    const behaviors = (params.behaviors || []).map((name) => {
      const behavior = this.behaviors.get(name);
      if (!behavior) throw new Error('Unknown drawing behavior');
      return behavior;
    });
    return { mode, behaviors };
  }

  register(definition: PlotShapeDefinition) {
    const { type, geometry, minPoints, maxPoints } = definition;
    const floor = geometry === 'Point' ? 1 : 2;
    if (
      !type ||
      !['Point', 'LineString', 'Polygon'].includes(geometry) ||
      compoundTypes.includes(type) ||
      this.has(type) ||
      !Number.isInteger(minPoints) ||
      minPoints < floor ||
      (maxPoints !== undefined && (!Number.isInteger(maxPoints) || maxPoints < minPoints))
    ) {
      throw new Error('Invalid or duplicate plot definition');
    }
    return this.install(this.definitions, type, { ...definition });
  }

  get(type: string) {
    return this.definitions.get(type);
  }

  resolveStyle(type: string, params: PlotFeatureParams = {}) {
    const def = this.definitions.get(type);
    if (def?.style) {
      const mergedParams = mergeShapeParams(def.defaultParams, params.params);
      const merged: PlotFeatureParams =
        mergedParams !== undefined ? { ...params, params: mergedParams } : { ...params };
      return def.style(merged);
    }
    const styleFactory = this.styles.get(type);
    if (!styleFactory) return undefined;
    const clonedParams = cloneParamsRecord(params.params);
    return styleFactory(clonedParams !== undefined ? { ...params, params: clonedParams } : { ...params });
  }

  list() {
    return Array.from(this.definitions.values());
  }

  has(type: string) {
    return (
      this.definitions.has(type) ||
      type === 'MultiPolygon' ||
      type === 'MultiLineString' ||
      Object.values(PlotTypes).includes(type as PlotTypes)
    );
  }

  restore(type: string, points: Coordinate[], params: PlotFeatureParams) {
    if (compoundTypes.includes(type)) {
      return compoundShape(type, points, params);
    }
    const definition = this.definitions.get(type);
    if (definition) {
      let nextParams: PlotFeatureParams = params ? { ...params } : {};
      const targetVersion = definition.version ?? 1;
      const fromVersion =
        typeof nextParams.version === 'number' && Number.isFinite(nextParams.version) ? nextParams.version : 1;
      if (definition.migrate && fromVersion < targetVersion) {
        const migrated = definition.migrate(cloneParamsRecord(nextParams.params) ?? {}, fromVersion);
        nextParams = {
          ...nextParams,
          version: targetVersion,
          params: cloneParamsRecord(migrated) ?? {},
        };
      }
      const rawParts = nextParams.params?.parts;
      const isLine = definition.geometry === 'LineString';
      if (
        definition.capabilities?.compound === true &&
        definition.geometry !== 'Point' &&
        isValidPartsMatrix(rawParts, points.length, isLine)
      ) {
        const mergedParams = mergeShapeParams(definition.defaultParams, nextParams.params);
        const merged: PlotFeatureParams =
          mergedParams !== undefined ? { ...nextParams, params: mergedParams } : { ...nextParams };
        const geometryKind = isLine ? 'MultiLineString' : rawParts.length > 1 ? 'MultiPolygon' : 'Polygon';
        const shape = compoundShape(type, points, merged, {
          geometryKind,
          capabilities: definition.capabilities,
        });
        if (definition.version !== undefined) shape.set('shapeVersion', definition.version);
        return shape;
      }
      return this.create(type, points, nextParams);
    }
    return this.create(type, points, params);
  }

  create(type: string, points: Coordinate[], params: PlotFeatureParams) {
    const definition = this.definitions.get(type);
    if (!definition) {
      const clonedParams = cloneParamsRecord(params?.params);
      const safeParams = clonedParams !== undefined ? { ...params, params: clonedParams } : params;
      return createShape(type as PlotTypes, points, safeParams);
    }
    const mergedParams = mergeShapeParams(definition.defaultParams, params?.params);
    const merged: PlotFeatureParams = mergedParams !== undefined ? { ...params, params: mergedParams } : { ...params };
    const shape =
      definition.geometry === 'Point'
        ? new Geometry.Point([], [], merged)
        : definition.geometry === 'Polygon'
          ? new Geometry.Polygon([], [], merged)
          : new Geometry.Polyline([], [], merged);
    shape.type = type as PlotTypes;
    if (definition.maxPoints !== undefined) shape.fixPointCount = definition.maxPoints;
    else if (definition.geometry === 'Point' && definition.minPoints > 1)
      (shape as { fixPointCount?: number }).fixPointCount = undefined;
    shape.set('minimumPoints', definition.minPoints);
    if (definition.capabilities) shape.set('capabilities', definition.capabilities);
    if (definition.version !== undefined) shape.set('shapeVersion', definition.version);
    shape.generate = () => {
      const currentParams = (shape.get('params') as PlotFeatureParams | undefined) || merged;
      const coords = definition.generate(shape.getPoints(), currentParams, { projection: this.getProjection?.() });
      if (shape instanceof Geometry.Point) {
        shape.setCoordinates(Array.isArray(coords) && typeof coords[0] === 'number' ? (coords as Coordinate) : []);
      } else if (shape instanceof Geometry.Polygon) {
        const rings = (Array.isArray(coords[0]?.[0]) ? coords : [coords]) as Coordinate[][];
        shape.setCoordinates(
          rings
            .filter((r) => r.length)
            .map((r) => {
              const ring = r.slice();
              const end = ring[ring.length - 1];
              if (end[0] !== ring[0][0] || end[1] !== ring[0][1]) ring.push(ring[0]);
              return ring;
            }),
        );
      } else shape.setCoordinates(coords as Coordinate[]);
    };
    shape.setPoints(points.slice());
    return shape;
  }
}
