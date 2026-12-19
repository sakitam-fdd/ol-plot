import type Feature from 'ol/Feature';
import type { RenderFunction } from 'ol/style/Style';
import type Plot from './core';
import type { Coordinate } from './core';

export declare const METEOROLOGICAL_TYPES: readonly [
  'ColdFront',
  'WarmFront',
  'StationaryFront',
  'OccludedFront',
  'RidgeAxis',
  'TroughAxis',
  'ShearLine',
  'ConvergenceLine',
  'SquallLine',
  'JetAxis',
  'Streamline',
  'ThunderstormArea',
  'WeatherArea',
  'PrecipitationArea',
];

export declare const METEOROLOGICAL_FRONT_TYPES: readonly [
  'ColdFront',
  'WarmFront',
  'StationaryFront',
  'OccludedFront',
];

export declare const METEOROLOGICAL_DIRECTIONAL_TYPES: readonly ['JetAxis', 'Streamline'];

export declare const METEOROLOGICAL_AREA_TYPES: readonly [
  'ThunderstormArea',
  'WeatherArea',
  'PrecipitationArea',
];

export declare const BUILTIN_WEATHER_SYMBOL_IDS: readonly string[];

export declare const METEOROLOGICAL_AREA_Z_INDEX: 10;
export declare const METEOROLOGICAL_LINE_Z_INDEX: 100;
export declare const METEOROLOGICAL_LABEL_Z_INDEX: 200;

export type MeteorologicalType = (typeof METEOROLOGICAL_TYPES)[number];
export type MeteorologicalFrontType = (typeof METEOROLOGICAL_FRONT_TYPES)[number];
export type MeteorologicalDirectionalType = (typeof METEOROLOGICAL_DIRECTIONAL_TYPES)[number];
export type MeteorologicalAreaType = (typeof METEOROLOGICAL_AREA_TYPES)[number];
export type MeteorologicalStatus = 'history' | 'live' | 'forecast' | 'amended';
export type MeteorologicalLevelType = 'surface' | 'isobaric' | 'altitude';
export type MeteorologicalLinePattern = 'solid' | 'dashed' | 'dash-dot' | 'dash-dot-dot' | 'double-dashed';
export type MeteorologicalSymbolSide = 'left' | 'right';
export type MeteorologicalFlowDirection = 'forward' | 'reverse';
export type MeteorologicalPhase = 0 | 1;
export type MeteorologicalShearMode = 'ticks' | 'double-dashed';
export type MeteorologicalFrontActivity = 'normal' | 'frontogenesis' | 'frontolysis';
export type WeatherAreaKind = 'precipitation' | 'fog' | 'dust' | 'icing' | 'turbulence' | 'convective';
export type WeatherAreaPatternKind = 'solid' | 'hatch' | 'crosshatch' | 'dots' | 'horizontal-bars' | 'anchored-symbol';
export type WeatherAreaBorderStyle = 'solid' | 'dashed' | 'scalloped';

export type LineSymbolType =
  | 'ColdFront'
  | 'WarmFront'
  | 'StationaryFront'
  | 'OccludedFront'
  | 'ShearLine'
  | 'ConvergenceLine'
  | 'JetAxis'
  | 'Streamline';

export interface LineSampleFrame {
  cx: number;
  cy: number;
  theta: number;
  tx: number;
  ty: number;
  lx: number;
  ly: number;
  rx: number;
  ry: number;
}

export interface LineRenderers {
  renderer: RenderFunction;
  hitDetectionRenderer: RenderFunction;
}

export interface CatmullRomOptions {
  stepsPerSegment?: number;
  maxVertices?: number;
  /** Unwrap consecutive longitudes across ±180° before interpolation (default: auto for EPSG:4326 lon/lat). */
  unwrapLongitude?: boolean;
}

export type WeatherSymbolPainter = (
  ctx: CanvasRenderingContext2D,
  sizePx: number,
  color: string,
  pixelRatio: number,
) => void;

export interface WeatherSymbolSvgDefinition {
  /** Inline SVG markup or lazy loader returning SVG markup (rendered into an offscreen DPR canvas cache). */
  svg: string | (() => string);
  /** Optional intrinsic viewBox size in CSS pixels (default: 24). */
  viewBoxSize?: number;
}

export type WeatherSymbolDefinition =
  | WeatherSymbolPainter
  | {
      paint: WeatherSymbolPainter;
    }
  | WeatherSymbolSvgDefinition;

export interface WeatherAreaKindPreset {
  color: string;
  fillOpacity: number;
  patternKind: WeatherAreaPatternKind;
  borderStyle: WeatherAreaBorderStyle;
  patternSpacingPx: number;
  patternAngleDeg: number;
  symbolId: string;
  labelColor: string;
}

export interface AreaPatternRendererOptions {
  color: string;
  fillColor?: string;
  fillOpacity?: number;
  lineWidth?: number;
  patternKind?: WeatherAreaPatternKind;
  borderStyle?: WeatherAreaBorderStyle;
  patternSpacingPx?: number;
  patternAngleDeg?: number;
  symbolId?: string;
  symbolSizePx?: number;
  showDecorations?: boolean;
}

export interface MeteorologicalParams {
  /** Only for 4 fronts; in StationaryFront anchored to warm semicircle side */
  symbolSide?: MeteorologicalSymbolSide;
  /** Only for JetAxis / Streamline; toggling does not reverse control point order */
  flowDirection?: MeteorologicalFlowDirection;
  /** Only for StationaryFront / OccludedFront: 0 = semicircle first, 1 = triangle first */
  phase?: MeteorologicalPhase;
  /** Only for 4 fronts: unfilled stroked triangles/semicircles for upper-air fronts */
  hollow?: boolean;
  /** Only for 4 fronts: strengthening (frontogenesis) or weakening (frontolysis) spine style */
  frontActivity?: MeteorologicalFrontActivity;
  symbolSpacingPx?: number;
  symbolSizePx?: number;
  linePattern?: MeteorologicalLinePattern;
  showConvergenceCue?: boolean;
  showDecorations?: boolean;
  /** Explicit non-empty string overrides auto-formatted structured label */
  label?: string;
  showLabel?: boolean;
  color?: string;
  lineWidth?: number;

  /** WeatherArea / PrecipitationArea parameters */
  areaKind?: WeatherAreaKind;
  patternKind?: WeatherAreaPatternKind;
  borderStyle?: WeatherAreaBorderStyle;
  patternSpacingPx?: number;
  patternAngleDeg?: number;
  symbolId?: string;
  fillOpacity?: number;

  analysisTime?: string;
  validTime?: string;
  /** Pure business metadata; does not implicitly alter line pattern or opacity */
  status?: MeteorologicalStatus;
  level?: number;
  levelType?: MeteorologicalLevelType;
  intensity?: string | number;
  value?: number;
  unit?: string;
  /** Weather system movement bearing: true north 0 deg, clockwise 0-360 deg (independent of symbolSide) */
  movementDirection?: number;
  movementSpeed?: number;
  /** Preserves upstream legacy source type name (e.g. "低压脊" or snake_case) */
  sourceType?: string;
  metadata?: Record<string, unknown>;
}

export interface MeteorologicalSymbolTheme {
  color: string;
  secondaryColor?: string;
  fillColor?: string;
  fillOpacity?: number;
  lineWidth: number;
  lineDash?: number[];
  symbolSpacingPx?: number;
  symbolSizePx?: number;
  endMarginPx?: number;
  zIndex: number;
  /** ShearLine mode: symmetric crossing ticks or screen-offset parallel double-dashed */
  shearMode?: MeteorologicalShearMode;
  /** Half-offset in CSS px from centerline in double-dashed mode (default 2.5) */
  doubleDashOffsetPx?: number;
  /** WeatherArea default pattern & border styling */
  patternKind?: WeatherAreaPatternKind;
  borderStyle?: WeatherAreaBorderStyle;
  patternSpacingPx?: number;
  patternAngleDeg?: number;
  symbolId?: string;
  labelColor?: string;
  labelHaloColor?: string;
  labelBackgroundColor?: string;
  labelBorderColor?: string;
  labelOffsetY?: number;
}

export type MeteorologicalTheme = Record<MeteorologicalType, MeteorologicalSymbolTheme>;
export type MeteorologicalThemeOverrides = Partial<Record<MeteorologicalType, Partial<MeteorologicalSymbolTheme>>>;

export interface RegisterMeteorologyOptions {
  theme?: MeteorologicalThemeOverrides;
}

export interface MeteorologicalGeoJSONOptions {
  /** Include controlPoints in exported properties (default: true) */
  includeControlPoints?: boolean;
  /** Only export meteorological features (default: true) */
  meteorologyOnly?: boolean;
  /** Export sourceType as properties.type when present (default: false) */
  preserveSourceType?: boolean;
  /** Custom outgoing type mapping on export */
  typeMap?: Partial<Record<MeteorologicalType, string>>;
  /** Custom incoming alias mapping on import (e.g. { '低压脊': 'TroughAxis' }) */
  typeAliases?: Record<string, MeteorologicalType>;
  /** Target GeoJSON projection (default: 'EPSG:4326') */
  dataProjection?: string;
  /** Map / feature projection override (defaults to map view projection) */
  featureProjection?: string;
  /** Default params merged onto imported features */
  defaultParams?: Partial<MeteorologicalParams>;
}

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

export declare const DEFAULT_METEOROLOGICAL_THEME: MeteorologicalTheme;
export declare const WEATHER_AREA_KIND_PRESETS: Record<WeatherAreaKind, WeatherAreaKindPreset>;

export declare function mergeMeteorologicalTheme(overrides?: MeteorologicalThemeOverrides): MeteorologicalTheme;

export declare function isMeteorologicalType(type: unknown): type is MeteorologicalType;

export declare function isMeteorologicalGeoJSON(
  data: unknown,
  options?: { typeAliases?: Record<string, MeteorologicalType> },
): boolean;

export declare function registerMeteorologicalShapes(
  registry: Plot['plotDraw']['registry'],
  options?: RegisterMeteorologyOptions,
): () => void;

export declare function updateMeteorologicalParams(
  plot: Plot,
  id: string | number,
  patch: Partial<MeteorologicalParams>,
): boolean;

export declare function flipMeteorologicalSide(plot: Plot, id: string | number): boolean;

export declare function reverseMeteorologicalDirection(plot: Plot, id: string | number): boolean;

export declare function hasMeteorologicalSelfIntersection(feature: Feature): boolean;

export declare function exportMeteorologicalGeoJSON(
  plot: Plot,
  options?: MeteorologicalGeoJSONOptions,
): MeteorologicalGeoJSONFeatureCollection;

export declare function importMeteorologicalGeoJSON(
  plot: Plot,
  fc: MeteorologicalGeoJSONInputCollection,
  options?: MeteorologicalGeoJSONOptions,
): Feature[];

// Symbol registry exports
export declare function registerWeatherSymbol(id: string, definition: WeatherSymbolDefinition): () => void;
export declare function unregisterWeatherSymbol(id: string): void;
export declare function getWeatherSymbol(id: string): WeatherSymbolDefinition | undefined;
export declare function listWeatherSymbols(): string[];

// Reusable curve & screen-space renderer primitives
export declare function generateCentripetalCatmullRomOpen(
  points: readonly Coordinate[],
  options?: CatmullRomOptions,
): Coordinate[];

export declare function generateCentripetalCatmullRomClosed(
  points: readonly Coordinate[],
  options?: CatmullRomOptions,
): Coordinate[];

export declare function createLineSymbolRenderer(
  type: LineSymbolType,
  params: MeteorologicalParams,
  theme: MeteorologicalSymbolTheme,
): RenderFunction;

export declare function createLineHitDetectionRenderer(lineWidthCss: number, symbolSizeCss?: number): RenderFunction;

export declare function sampleLineFrameAtDistance(
  pts: readonly Coordinate[],
  distance: number,
  halfWindowPx?: number,
  cumDist?: readonly number[],
): LineSampleFrame | null;

export declare function slicePolylineByArcLength(
  pts: readonly Coordinate[],
  startDistance: number,
  endDistance: number,
  cumDist?: readonly number[],
): Coordinate[];

export declare function createAreaPatternRenderer(options: AreaPatternRendererOptions): RenderFunction;

export declare function createAreaHitDetectionRenderer(lineWidthCss?: number): RenderFunction;
