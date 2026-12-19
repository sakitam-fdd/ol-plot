export const METEOROLOGICAL_TYPES = [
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
] as const;

export const METEOROLOGICAL_FRONT_TYPES = ['ColdFront', 'WarmFront', 'StationaryFront', 'OccludedFront'] as const;

export const METEOROLOGICAL_DIRECTIONAL_TYPES = ['JetAxis', 'Streamline'] as const;

export const METEOROLOGICAL_AREA_TYPES = ['ThunderstormArea', 'WeatherArea', 'PrecipitationArea'] as const;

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

export interface MeteorologicalParams {
  // Rendering control parameters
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

  // WeatherArea / PrecipitationArea parameters
  areaKind?: WeatherAreaKind;
  patternKind?: WeatherAreaPatternKind;
  borderStyle?: WeatherAreaBorderStyle;
  patternSpacingPx?: number;
  patternAngleDeg?: number;
  symbolId?: string;
  fillOpacity?: number;

  // Meteorological business parameters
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
