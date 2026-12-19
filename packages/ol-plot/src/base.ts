import './less/base.less';
import { Observable } from 'ol';
import type Map from 'ol/Map';
import * as scene from './core/scene';
import type { mountEditControl, EditControlOptions, PlotEditControl } from './core/editControl';
import PlotDraw from './core/PlotDraw';
import type { PlotHistory } from './core/PlotHistory';
import { PlotStore, type PlotStoreChangeEvent, type PlotStoreSelectionChangeEvent } from './core/PlotStore';
import PlotEdit from './core/PlotEdit';
import PlotUtils from './core/PlotUtils';
import { ShapeRegistry } from './core/shapes';
import { getPlotParams, getPlotType, patchPlotParams } from './core/helpers';
import { PlotTypes } from './utils/PlotTypes';
import * as Geometry from './geometry';

import StyleFactory from './utils/factory';
import type { PlotGeoJSONOptions, PlotOptions } from './types';

export type { EditControlOptions, PlotEditControl, EditControlEvent } from './core/editControl';
export type { PlotStoreChangeEvent, PlotStoreSelectionChangeEvent };

class olPlot extends Observable {
  static PlotTypes = PlotTypes;

  static Geometry = Geometry;

  static StyleFactory = StyleFactory;

  public plotDraw: PlotDraw;

  public plotEdit: PlotEdit;

  public plotUtils: PlotUtils;

  readonly store: PlotStore;

  readonly history: PlotHistory;

  readonly registry: ShapeRegistry;

  constructor(map: Map, options: PlotOptions = {}) {
    super();
    this.plotDraw = new PlotDraw(map, options, this);
    this.registry = this.plotDraw.registry;
    this.plotEdit = new PlotEdit(map, this, {
      controlPointRenderer: options.editRenderer,
      controlPointStyle: options.controlPointStyle,
    });
    this.plotUtils = new PlotUtils(map, options, this);
    this.store = new PlotStore(this, options.historyLimit);
    this.history = this.store.history;
  }

  private editControl?: PlotEditControl;

  useEditControl(factory: typeof mountEditControl, options: EditControlOptions = {}): PlotEditControl {
    if (this.disposed) throw new Error('Plot destroyed');
    if (!this.editControl)
      this.editControl = factory(this, options, () => {
        this.editControl = undefined;
      });
    return this.editControl;
  }

  exportScene(propertyKeys: string[] = ['group', 'locked']) {
    return scene.exportScene(this, propertyKeys);
  }

  importScene(data: Parameters<typeof scene.importScene>[1]) {
    scene.importScene(this, data);
  }

  exportGeoJSON(propertyKeysOrOptions?: string[] | PlotGeoJSONOptions, options?: { preservePlotMeta?: boolean }) {
    return scene.exportGeoJSON(this, propertyKeysOrOptions, options);
  }

  importGeoJSON(data: Parameters<typeof scene.importGeoJSON>[1], options?: { preservePlotMeta?: boolean }) {
    scene.importGeoJSON(this, data, options);
  }

  public shouldIgnoreMapEvent(event: { originalEvent?: object }): boolean {
    return this.plotDraw.shouldIgnoreMapEvent(event) || this.plotEdit.shouldIgnoreMapEvent(event);
  }

  /** Release map interactions, overlays and event listeners owned by this instance. */
  public destroy(): void {
    this.editControl?.destroy();
    this.plotDraw.deactivate();
    this.plotEdit.deactivate();
    this.plotUtils.destroy();
    this.store.dispose();
    this.plotDraw.dispose();
    this.plotEdit.dispose();
    this.dispose();
  }
}

export {
  PlotDraw,
  PlotEdit,
  PlotUtils,
  PlotTypes,
  Geometry,
  StyleFactory,
  ShapeRegistry,
  getPlotType,
  getPlotParams,
  patchPlotParams,
};
export type {
  Coordinate,
  OpenLayersMap,
  PlotDrawEvent,
  PlotFeatureParams,
  PlotGeoJSONOptions,
  PlotShapeCapabilities,
  PlotGeometryContext,
  PlotShapeDefinition,
  PlotSnapOptions,
  PlotControlPointRenderer,
  PlotControlPointStyle,
  PlotEditOptions,
  PlotOptions,
  PlotSerializedFeature,
  PlotScene,
} from './types';
export { registerDrawingShapes } from './core/extensions';
export type { PlotMode, PlotBehavior } from './types';
export { measurePath, pointBuffer, samplePath, selfIntersections, segmentIntersection, thematicFill } from './core/gis';
export type { PlotAnnotation } from './types';
export default olPlot;
