import { Feature, Observable } from 'ol';
import { PlotHistory } from './PlotHistory';
import type Plot from '../base';
import type { Coordinate } from '../types';
import type { PlotTypesSource } from '../utils/PlotTypes';
import { getuuid } from '../utils/utils';
import PlotEvent from './PlotEvent';

interface Snapshot {
  feature: Feature;
  geometry: any;
  points: Coordinate[];
  properties: Record<string, unknown>;
  style: ReturnType<Feature['getStyle']>;
}

function snapshot(feature: Feature): Snapshot {
  const properties = feature.getProperties();
  delete properties[feature.getGeometryName()];
  const geometry = feature.getGeometry() as PlotTypesSource;
  return {
    feature,
    geometry,
    properties,
    points: geometry.getPoints().map(([x, y]) => [x, y]),
    style: feature.getStyle(),
  };
}

/** A view of the SDK vector source. History stores only touched features. */
export class PlotStore extends Observable {
  private selected = new Set<Feature>();

  private pending = new Map<Feature, Snapshot>();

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
    if (feature.get('locked') || !this.source.hasFeature(feature) || this.pending.has(feature)) return false;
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
    const { feature, geometry, properties, points, style } = data;
    if (feature.getGeometry() !== geometry) feature.setGeometry(geometry);
    feature.getKeys().forEach((key) => {
      if (key !== feature.getGeometryName() && !Object.prototype.hasOwnProperty.call(properties, key))
        feature.unset(key);
    });
    feature.setProperties(properties);
    geometry.setPoints(points.slice());
    feature.setStyle(style);
    this.notify(feature, 'update');
  }

  commit(feature: Feature) {
    const before = this.pending.get(feature);
    if (!before) return;
    this.pending.delete(feature);
    const after = snapshot(feature);
    if (
      before.geometry === after.geometry &&
      before.style === after.style &&
      before.points.length === after.points.length &&
      before.points.every(([x, y], i) => after.points[i][0] === x && after.points[i][1] === y) &&
      Object.keys(before.properties).length === Object.keys(after.properties).length &&
      Object.keys(before.properties).every((k) => before.properties[k] === after.properties[k])
    )
      return;
    this.history.record({ undo: () => this.restore(before), redo: () => this.restore(after) });
    this.notify(feature, 'update');
  }

  update(id: string | number, properties: Record<string, unknown>) {
    const f = this.get(id);
    if (!f || (f.get('locked') && properties.locked !== false)) return false;
    if (Object.keys(properties).some((k) => ['geometry', 'isPlot', 'plotType', '__proto__'].includes(k))) return false;
    if (properties.locked && this.ctx.plotEdit.activePlot === f) this.ctx.plotEdit.deactivate();
    this.begin(f);
    f.setProperties(properties);
    this.commit(f);
    return true;
  }

  copy(id: string | number, offset: Coordinate = [0, 0]) {
    const f = this.get(id);
    if (!f) return undefined;
    const { properties, points, style } = snapshot(f);
    const g = f.getGeometry() as PlotTypesSource;
    const shape = this.ctx.plotDraw.registry.restore(
      g.getPlotType(),
      points.map(([x, y]) => [x + offset[0], y + offset[1]]),
      g.get('params'),
    );
    if (!shape) return undefined;
    const copy = new Feature(shape);
    copy.setProperties(properties);
    copy.setStyle(style);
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
