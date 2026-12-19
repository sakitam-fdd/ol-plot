import type Feature from 'ol/Feature';
import type Map from 'ol/Map';
import type { StyleLike } from 'ol/style/Style';
import type { PlotTypes } from './utils/PlotTypes';

export type Coordinate = [number, number];

export type PlotControlPointRenderer = 'dom' | 'canvas';

export interface PlotControlPointStyle {
  /** Control point circle radius in CSS px. Default: 5. */
  radius?: number;
  /** Control point fill color. Default: 'rgba(255, 255, 255, 0.6)'. */
  fill?: string;
  /** Control point stroke color. Default: '#000000'. */
  stroke?: string;
  /** Control point stroke width in CSS px. Default: 1. */
  strokeWidth?: number;
  /** Control point hovered fill color. Default: '#1b9de8'. */
  hoverFill?: string;
  /** Locked vertex fill color. Default: '#94a3b8'. */
  lockedFill?: string;
  /** Midpoint '+' handle radius in CSS px. Default: 11. */
  midpointRadius?: number;
  /** Midpoint '+' handle fill color. Default: '#ffffff'. */
  midpointFill?: string;
  /** Midpoint '+' handle stroke and '+' color. Default: '#143ca3'. */
  midpointStroke?: string;
  /** Vertex index label text color. Default: '#143ca3'. */
  labelColor?: string;
  /** Vertex index label background color. Default: '#ffffff'. */
  labelBackground?: string;
  /** Vertex index label font (Canvas font syntax). Default: '12px sans-serif'. */
  labelFont?: string;
}

export interface PlotEditOptions {
  /** Control point renderer mode ('dom' | 'canvas'). Default: 'dom'. */
  controlPointRenderer?: PlotControlPointRenderer;
  /** Optional style overrides for canvas control points. */
  controlPointStyle?: PlotControlPointStyle;
}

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
  /** Suppress map click, singleclick and dblclick events during drawing. Default: true. */
  stopClick?: boolean;
  /** Douglas-Peucker simplification tolerance in CSS pixels for FreeHandLine/FreePolygon commits (0 disables). Default: 2.5. */
  simplifyTolerancePx?: number;
  /** Wrap vector features horizontally across the antimeridian. Default: false. */
  wrapX?: boolean;
  /** Control point renderer mode for PlotEdit ('dom' | 'canvas'). Default: 'dom'. */
  editRenderer?: PlotControlPointRenderer;
  /** Optional style overrides for canvas control points. */
  controlPointStyle?: PlotControlPointStyle;
}

export interface PlotFeatureParams {
  plotType?: PlotTypes;
  style?: StyleLike;
  continuous?: boolean;
  annotation?: PlotAnnotation;
  drawMethod?: 'click' | 'drag' | 'auto';
  /** Override PlotOptions.stopClick for this drawing session. Default: true. */
  stopClick?: boolean;
  /** Override freehand Douglas-Peucker simplification tolerance in CSS px (0 disables). */
  simplifyTolerancePx?: number;
  showAnchor?: boolean;
  mode?: string;
  behaviors?: string[];
  snap?: PlotSnapOptions;
  angleStep?: number;
  showVertices?: boolean;
  /** Schema version of serialized shape params (used with PlotShapeDefinition.migrate). */
  version?: number;
  params?: Record<string, unknown>;
  validate?: (points: Coordinate[], type: PlotTypes) => boolean;
  [key: string]: unknown;
}

export interface PlotGeoJSONOptions {
  /** Custom feature property keys to include in GeoJSON feature properties. */
  propertyKeys?: string[];
  /** Preserve plotType, control points, params, and attributes for lossless GeoJSON round-trips. */
  preservePlotMeta?: boolean;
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
    version?: number;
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
  compound?: boolean;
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
  /** Schema version for shape params migration (defaults to 1). */
  version?: number;
  /** Migrate persisted shape params from an older schema version before restoration. */
  migrate?: (params: Record<string, unknown>, fromVersion: number) => Record<string, unknown>;
  /** Synchronize custom per-vertex params when PlotEdit inserts or removes a vertex. */
  onVertexSplice?: (
    op: 'insert' | 'remove',
    index: number,
    point: Coordinate,
    params: Record<string, unknown>,
  ) => Record<string, unknown> | void;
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
  add: (point: Coordinate, originalEvent?: object) => void;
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
