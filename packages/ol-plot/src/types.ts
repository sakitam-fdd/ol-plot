import type Feature from 'ol/Feature';
import type Map from 'ol/Map';
import type { StyleLike } from 'ol/style/Style';
import type { PlotTypes } from './utils/PlotTypes';

export type Coordinate = [number, number];

export interface PlotOptions {
  /** Name used to find or create the SDK vector layer. */
  layerName?: string;
  /** Opt in to vector operation history. */
  historyLimit?: number;
  /** Z-index assigned when the SDK creates its vector layer. */
  zIndex?: number;
  /** Remove a feature from the layer as soon as drawing finishes. */
  isClear?: boolean;
  /** Fit the map view after restoring serialized features. */
  zoomToExtent?: boolean;
  /** Minimum pointer movement, in CSS pixels, accepted as a new control point. */
  pointTolerance?: number;
}

export interface PlotFeatureParams {
  plotType?: PlotTypes;
  style?: StyleLike;
  continuous?: boolean;
  annotation?: PlotAnnotation;
  drawMethod?: 'click' | 'drag' | 'auto';
  showAnchor?: boolean;
  mode?: string;
  behaviors?: string[];
  snap?: PlotSnapOptions;
  angleStep?: number;
  showVertices?: boolean;
  params?: Record<string, unknown>;
  validate?: (points: Coordinate[], type: PlotTypes) => boolean;
  [key: string]: unknown;
}

export interface PlotScene {
  schemaVersion: 1;
  projection: string;
  features: PlotSerializedFeature[];
}

export interface PlotSerializedFeature {
  id?: string | number;
  type: 'Feature';
  geometry: {
    type: string;
    coordinates: unknown;
  };
  properties: Record<string, unknown> & {
    type?: PlotTypes | string;
    points?: Coordinate[];
  };
}

export interface PlotDrawEvent {
  type: 'drawStart' | 'drawEnd' | 'drawCancel';
  feature: Feature | import('./geometry/Text/PlotTextBox').default | null;
  plotType: PlotTypes | string;
  originalEvent?: unknown;
}

export type OpenLayersMap = Map;

export interface PlotSnapOptions {
  sources?: import('ol/source/Vector').default<any>[];
  pixelTolerance?: number;
  vertex?: boolean;
  edge?: boolean;
  midpoint?: boolean;
  intersection?: boolean;
  axis?: boolean;
  extension?: boolean;
  closure?: boolean;
}

export interface PlotShapeCapabilities {
  draggable?: boolean;
  rotatable?: boolean;
  scalable?: boolean;
  editableVertices?: boolean;
}

export interface PlotGeometryContext {
  projection?: string;
}

export interface PlotShapeDefinition {
  type: string;
  name?: string;
  category?: string;
  geometry: 'Point' | 'LineString' | 'Polygon';
  minPoints: number;
  maxPoints?: number;
  defaultParams?: Record<string, unknown>;
  capabilities?: PlotShapeCapabilities;
  style?: (params: PlotFeatureParams) => StyleLike;
  /** Generate a point coordinate, line, exterior ring or polygon rings in map coordinates. */
  generate: (
    points: Coordinate[],
    params: PlotFeatureParams,
    context?: PlotGeometryContext,
  ) => Coordinate | Coordinate[] | Coordinate[][];
  validate?: (points: Coordinate[], params: PlotFeatureParams) => boolean;
}

export type PlotMode = (context: {
  map: Map;
  add: (point: Coordinate) => void;
  preview: (point: Coordinate) => void;
  finish: () => boolean;
  cancel: () => void;
}) => () => void;

export type PlotBehavior = (point: Coordinate, confirmed: readonly Coordinate[]) => Coordinate;

export interface PlotAnnotation {
  kind: 'label' | 'number' | 'callout' | 'dimension';
  text?: string | number;
  color?: string;
}
