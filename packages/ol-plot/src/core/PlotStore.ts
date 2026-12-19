import { Feature, Observable } from 'ol';
import { PlotHistory } from './PlotHistory';
import type Plot from '../base';
import type { Coordinate, PlotAnnotation, PlotFeatureParams } from '../types';
import { PlotTypes, type PlotTypesSource } from '../utils/PlotTypes';
import { getuuid } from '../utils/utils';
import PlotEvent from './PlotEvent';
import { annotationStyle } from './annotations';
import { minimumPoints, validGeometry } from './shapes';
import {
  cloneGeomEnvelope,
  cloneJsonValue,
  cloneParamsRecord,
  geomEnvelopesEqual,
  isManagedStyle,
  syncFeatureShapeParams,
  valuesEqual,
} from './managedParams';

export interface PlotStoreChangeEvent extends PlotEvent {
  action: 'create' | 'update' | 'delete';
  feature: Feature;
  ids: Array<string | number | undefined>;
}

export interface PlotStoreSelectionChangeEvent extends PlotEvent {
  features: Feature[];
}

function geometryFamily(geomType: string | undefined): 'point' | 'line' | 'polygon' | null {
  if (geomType === 'Point') return 'point';
  if (geomType === 'LineString' || geomType === 'MultiLineString') return 'line';
  if (geomType === 'Polygon' || geomType === 'MultiPolygon') return 'polygon';
  return null;
}

interface Snapshot {
  feature: Feature;
  geometry: any;
  points: Coordinate[];
  properties: Record<string, unknown>;
  geomParams: unknown;
  style: ReturnType<Feature['getStyle']>;
}

function snapshot(feature: Feature): Snapshot {
  const rawProps = feature.getProperties();
  delete rawProps[feature.getGeometryName()];
  const properties: Record<string, unknown> = {};
  Object.keys(rawProps).forEach((key) => {
    properties[key] = cloneJsonValue(rawProps[key]);
  });
  const geometry = feature.getGeometry() as PlotTypesSource;
  return {
    feature,
    geometry,
    properties,
    geomParams: cloneGeomEnvelope(geometry.get('params')),
    points: geometry.getPoints().map(([x, y]) => [x, y]),
    style: feature.getStyle(),
  };
}

/** A view of the SDK vector source. History stores only touched features. */
export class PlotStore extends Observable {
  declare on: Observable['on'] &
    ((type: 'change', listener: (event: PlotStoreChangeEvent) => void) => import('ol/events').EventsKey) &
    ((
      type: 'selectionChange',
      listener: (event: PlotStoreSelectionChangeEvent) => void,
    ) => import('ol/events').EventsKey);

  declare once: Observable['once'] &
    ((type: 'change', listener: (event: PlotStoreChangeEvent) => void) => import('ol/events').EventsKey) &
    ((
      type: 'selectionChange',
      listener: (event: PlotStoreSelectionChangeEvent) => void,
    ) => import('ol/events').EventsKey);

  declare un: Observable['un'] &
    ((type: 'change', listener: (event: PlotStoreChangeEvent) => void) => void) &
    ((type: 'selectionChange', listener: (event: PlotStoreSelectionChangeEvent) => void) => void);

  private selected = new Set<Feature>();

  private pending = new Map<Feature, Snapshot>();

  private updateMergeKeys = new WeakMap<Feature, object>();

  readonly history: PlotHistory;

  constructor(
    private ctx: Plot,
    limit = 0,
  ) {
    super();
    this.history = new PlotHistory(limit, () => {
      ctx.plotDraw.cancel();
      ctx.plotEdit.deactivate();
    });
    this.source.on('addfeature', this.added);
    this.source.on('removefeature', this.removed);
    this.getAll().forEach((f) => this.identify(f));
  }

  private get source() {
    return this.ctx.plotDraw.drawLayer.getSource()!;
  }

  private identify(feature: Feature) {
    if (feature.getId() === undefined) feature.setId(getuuid());
  }

  private notify(feature: Feature, action: string) {
    this.dispatchEvent(new PlotEvent('change', { action, feature, ids: [feature.getId()] }));
  }

  private added = ({ feature }: any) => {
    if (!feature?.get('isPlot')) return;
    this.identify(feature);
    this.history.record({
      undo: () => this.source.removeFeature(feature),
      redo: () => this.source.addFeature(feature),
    });
    this.notify(feature, 'create');
  };

  private removed = ({ feature }: any) => {
    if (!feature?.get('isPlot')) return;
    this.pending.delete(feature);
    this.selected.delete(feature);
    if (this.ctx.plotEdit.activePlot === feature) this.ctx.plotEdit.deactivate();
    this.history.record({
      undo: () => this.source.addFeature(feature),
      redo: () => this.source.removeFeature(feature),
    });
    this.notify(feature, 'delete');
  };

  get(id: string | number): Feature | undefined {
    const feature = this.source.getFeatureById(id);
    return feature instanceof Feature && feature.get('isPlot') ? feature : undefined;
  }

  getAll(): Feature[] {
    return this.source.getFeatures().filter((f) => f.get('isPlot'));
  }

  getByExtent(extent: number[]): Feature[] {
    return this.source.getFeaturesInExtent(extent).filter((f) => f.get('isPlot'));
  }

  select(features: Feature[]) {
    this.selected = new Set(features.filter((feature) => this.source.hasFeature(feature) && feature.get('isPlot')));
    this.dispatchEvent(new PlotEvent('selectionChange', { features: this.getSelected() }));
  }

  getSelected() {
    return Array.from(this.selected);
  }

  remove(id: string | number) {
    const f = this.get(id);
    if (!f || f.get('locked')) return false;
    this.source.removeFeature(f);
    return true;
  }

  setStyle(feature: Feature, style: ReturnType<Feature['getStyle']>, mergeMs = 0) {
    if (
      feature.get('locked') ||
      isManagedStyle(feature) ||
      !this.source.hasFeature(feature) ||
      this.pending.has(feature)
    )
      return false;
    const before = feature.getStyle();
    if (before === style) return false;
    const apply = (value: typeof before) => {
      feature.setStyle(value);
      this.notify(feature, 'update');
    };
    this.history.record({ undo: () => apply(before), redo: () => apply(style) }, feature, mergeMs);
    apply(style);
    return true;
  }

  begin(feature: Feature) {
    if (!this.pending.has(feature) && this.source.hasFeature(feature)) this.pending.set(feature, snapshot(feature));
  }

  private restore(data: Snapshot) {
    const { feature, geometry, properties, geomParams, points, style } = data;
    if (feature.getGeometry() !== geometry) feature.setGeometry(geometry);
    feature.getKeys().forEach((key) => {
      if (key !== feature.getGeometryName() && !Object.prototype.hasOwnProperty.call(properties, key))
        feature.unset(key);
    });
    const restoredProps: Record<string, unknown> = {};
    Object.keys(properties).forEach((key) => {
      restoredProps[key] = cloneJsonValue(properties[key]);
    });
    feature.setProperties(restoredProps);
    if (geomParams !== undefined) {
      geometry.set('params', cloneGeomEnvelope(geomParams));
    } else if (geometry.get('params') !== undefined) {
      geometry.unset('params');
    }
    geometry.setPoints(points.map(([x, y]) => [x, y]));
    feature.setStyle(style);
    this.notify(feature, 'update');
  }

  private getUpdateMergeKey(feature: Feature): object {
    let key = this.updateMergeKeys.get(feature);
    if (!key) {
      key = {};
      this.updateMergeKeys.set(feature, key);
    }
    return key;
  }

  commit(feature: Feature, mergeMs = 0) {
    const before = this.pending.get(feature);
    if (!before) return;
    this.pending.delete(feature);
    const after = snapshot(feature);
    if (
      before.geometry === after.geometry &&
      before.style === after.style &&
      geomEnvelopesEqual(before.geomParams, after.geomParams) &&
      before.points.length === after.points.length &&
      before.points.every(([x, y], i) => after.points[i][0] === x && after.points[i][1] === y) &&
      Object.keys(before.properties).length === Object.keys(after.properties).length &&
      Object.keys(before.properties).every((k) => valuesEqual(before.properties[k], after.properties[k]))
    )
      return;
    this.history.record(
      { undo: () => this.restore(before), redo: () => this.restore(after) },
      mergeMs > 0 ? this.getUpdateMergeKey(feature) : undefined,
      mergeMs,
    );
    this.notify(feature, 'update');
  }

  update(id: string | number, properties: Record<string, unknown>, mergeMs = 0) {
    const f = this.get(id);
    if (!f || (f.get('locked') && properties.locked !== false)) return false;
    if (Object.keys(properties).some((k) => ['geometry', 'isPlot', 'plotType', '__proto__'].includes(k))) return false;
    if (properties.locked && this.ctx.plotEdit.activePlot === f) this.ctx.plotEdit.deactivate();
    const hasParams = Object.prototype.hasOwnProperty.call(properties, 'params');
    const hasAnnotation = Object.prototype.hasOwnProperty.call(properties, 'annotation');
    const nextProps: Record<string, unknown> = {};
    Object.keys(properties).forEach((key) => {
      if (key !== 'params') {
        nextProps[key] = cloneJsonValue(properties[key]);
      }
    });
    const nextParams = hasParams ? cloneJsonValue(properties.params) : undefined;
    const g = f.getGeometry() as PlotTypesSource | undefined;
    const paramsChanged =
      hasParams && (!valuesEqual(f.get('params'), nextParams) || !valuesEqual(g?.get('params')?.params, nextParams));
    this.begin(f);
    if (hasAnnotation) {
      const nextAnnotation = nextProps.annotation as PlotAnnotation | null | undefined;
      delete nextProps.annotation;
      if (nextAnnotation && typeof nextAnnotation === 'object') {
        f.set('annotation', cloneJsonValue(nextAnnotation));
        f.setStyle(annotationStyle(nextAnnotation));
      } else {
        f.unset('annotation');
        f.setStyle(undefined);
      }
    }
    if (Object.keys(nextProps).length > 0) f.setProperties(nextProps);
    if (paramsChanged) {
      syncFeatureShapeParams(f, g, nextParams, true);
      if (g) {
        if (typeof g.getPoints === 'function' && typeof g.setPoints === 'function') {
          const pts = g.getPoints();
          if (pts.length >= 1) g.setPoints(pts.slice());
        }
        if (isManagedStyle(f) && typeof f.getStyle() !== 'function') {
          const plotType = String(g.getPlotType?.() ?? f.get('plotType') ?? '');
          const resolved = this.ctx.plotDraw.registry.resolveStyle(plotType, {
            params: cloneParamsRecord(nextParams),
          });
          if (resolved) f.setStyle(resolved);
        }
        f.changed();
      }
    }
    this.commit(f, mergeMs);
    return true;
  }

  /** Atomically switch a feature in place to a compatible built-in or registered plot type. */
  changeType(id: string | number, nextType: string, paramPatch?: Record<string, unknown>): boolean {
    const f = this.get(id);
    if (!f || f.get('locked')) return false;
    if (!nextType || nextType === PlotTypes.TEXTAREA || !this.ctx.plotDraw.registry.has(nextType)) return false;
    const prevGeom = f.getGeometry() as PlotTypesSource | undefined;
    if (!prevGeom || typeof prevGeom.getPoints !== 'function') return false;
    const prevType = String(prevGeom.getPlotType?.() ?? f.get('plotType') ?? '');
    const curParams = cloneParamsRecord(f.get('params') ?? prevGeom.get('params')?.params) ?? {};
    const nextParams = paramPatch
      ? { ...curParams, ...(cloneJsonValue(paramPatch) as Record<string, unknown>) }
      : curParams;

    if (nextType === prevType) {
      if (!paramPatch) return true;
      return this.update(id, { params: nextParams });
    }

    const points = prevGeom.getPoints().map(([x, y]): Coordinate => [x, y]);
    const prevFamily = geometryFamily(prevGeom.getType?.());
    let nextShape: PlotTypesSource | ReturnType<typeof this.ctx.plotDraw.registry.restore>;
    try {
      nextShape = this.ctx.plotDraw.registry.restore(nextType, points, {
        params: Object.keys(nextParams).length ? nextParams : undefined,
      });
    } catch {
      return false;
    }
    if (!nextShape) return false;
    const nextFamily = geometryFamily(nextShape.getType?.());
    if (!prevFamily || prevFamily !== nextFamily) return false;
    if (points.length < minimumPoints(nextShape)) return false;
    if ('fixPointCount' in nextShape && nextShape.fixPointCount && points.length > nextShape.fixPointCount) {
      return false;
    }
    if (!validGeometry(nextShape)) return false;
    const def = this.ctx.plotDraw.registry.get(nextType);
    if (def?.validate?.(points, { params: nextParams }) === false) return false;

    this.begin(f);
    f.setGeometry(nextShape as any);
    f.set('plotType', nextType);
    const shapeMerged = syncFeatureShapeParams(
      f,
      nextShape,
      Object.keys(nextParams).length ? nextParams : undefined,
      true,
    );
    const resolvedStyle = this.ctx.plotDraw.registry.resolveStyle(nextType, {
      params: cloneParamsRecord(shapeMerged),
    });
    if (resolvedStyle) {
      f.set('managedStyle', true);
      f.unset('markerManagedStyle');
      f.setStyle(resolvedStyle);
    } else if (isManagedStyle(f)) {
      f.unset('managedStyle');
      f.unset('markerManagedStyle');
      f.setStyle(undefined);
    }
    f.changed();
    this.commit(f);
    return true;
  }

  copy(id: string | number, offset: Coordinate = [0, 0]) {
    const f = this.get(id);
    if (!f) return undefined;
    const { properties, points, style, geomParams } = snapshot(f);
    const g = f.getGeometry() as PlotTypesSource;
    const plotType = g.getPlotType();
    const rawParams = cloneParamsRecord(properties.params ?? (geomParams as PlotFeatureParams | undefined)?.params);
    const restoreEnvelope: PlotFeatureParams =
      geomParams && typeof geomParams === 'object' ? { ...(geomParams as PlotFeatureParams) } : {};
    if (rawParams !== undefined) restoreEnvelope.params = cloneParamsRecord(rawParams);
    const shape = this.ctx.plotDraw.registry.restore(
      plotType,
      points.map(([x, y]) => [x + offset[0], y + offset[1]]),
      restoreEnvelope,
    );
    if (!shape) return undefined;
    const copy = new Feature(shape);
    const copyProps: Record<string, unknown> = {};
    Object.keys(properties).forEach((key) => {
      if (key !== 'params') {
        copyProps[key] = cloneJsonValue(properties[key]);
      }
    });
    copy.setProperties(copyProps);
    const shapeMergedParams = syncFeatureShapeParams(copy, shape, rawParams);
    const annotation = copy.get('annotation') as PlotAnnotation | undefined;
    if (annotation && typeof annotation === 'object') {
      copy.setStyle(annotationStyle(cloneJsonValue(annotation)));
    } else if (isManagedStyle(copy)) {
      const resolved = this.ctx.plotDraw.registry.resolveStyle(plotType, {
        params: cloneParamsRecord(shapeMergedParams),
      });
      copy.setStyle(resolved ?? style);
    } else {
      copy.setStyle(style);
    }
    this.source.addFeature(copy);
    return copy;
  }

  protected disposeInternal() {
    this.source.un('addfeature', this.added);
    this.source.un('removefeature', this.removed);
    this.history.clear();
    this.pending.clear();
    this.selected.clear();
    super.disposeInternal();
  }
}
