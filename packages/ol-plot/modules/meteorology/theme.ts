import {
  METEOROLOGICAL_TYPES,
  type MeteorologicalLinePattern,
  type MeteorologicalSymbolTheme,
  type MeteorologicalTheme,
  type MeteorologicalThemeOverrides,
} from './types';

export const METEOROLOGICAL_AREA_Z_INDEX = 10;
export const METEOROLOGICAL_LINE_Z_INDEX = 100;
export const METEOROLOGICAL_LABEL_Z_INDEX = 200;

export const DEFAULT_METEOROLOGICAL_THEME: MeteorologicalTheme = {
  ColdFront: {
    color: '#2878c8',
    lineWidth: 4,
    symbolSpacingPx: 38,
    symbolSizePx: 14,
    endMarginPx: 14,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#1e40af',
    labelHaloColor: '#ffffff',
  },
  WarmFront: {
    color: '#d84b45',
    lineWidth: 4,
    symbolSpacingPx: 38,
    symbolSizePx: 14,
    endMarginPx: 14,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#991b1b',
    labelHaloColor: '#ffffff',
  },
  StationaryFront: {
    color: '#d84b45',
    secondaryColor: '#2878c8',
    lineWidth: 4,
    symbolSpacingPx: 38,
    symbolSizePx: 14,
    endMarginPx: 14,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#7f1d1d',
    labelHaloColor: '#ffffff',
  },
  OccludedFront: {
    color: '#8547a8',
    lineWidth: 4,
    symbolSpacingPx: 38,
    symbolSizePx: 14,
    endMarginPx: 14,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#581c87',
    labelHaloColor: '#ffffff',
  },
  RidgeAxis: {
    color: '#ad7b32',
    lineWidth: 4.5,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#785016',
    labelHaloColor: '#ffffff',
  },
  TroughAxis: {
    color: '#a66b35',
    lineWidth: 4.5,
    lineDash: [13, 9],
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#7c4a1d',
    labelHaloColor: '#ffffff',
  },
  ShearLine: {
    color: '#465b70',
    lineWidth: 4,
    lineDash: [12, 8],
    symbolSpacingPx: 28,
    symbolSizePx: 14,
    endMarginPx: 12,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    shearMode: 'ticks',
    doubleDashOffsetPx: 2.5,
    labelColor: '#2c3e50',
    labelHaloColor: '#ffffff',
  },
  ConvergenceLine: {
    color: '#16846b',
    lineWidth: 4.2,
    symbolSpacingPx: 40,
    symbolSizePx: 14,
    endMarginPx: 14,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#0f5c4a',
    labelHaloColor: '#ffffff',
  },
  SquallLine: {
    color: '#c83e45',
    lineWidth: 5,
    lineDash: [19, 9, 2, 9],
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#991b1b',
    labelHaloColor: '#ffffff',
  },
  JetAxis: {
    color: '#7652a5',
    lineWidth: 8,
    symbolSpacingPx: 56,
    symbolSizePx: 16,
    endMarginPx: 18,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#3b2460',
    labelHaloColor: '#ffffff',
    labelBackgroundColor: 'rgba(255, 255, 255, 0.92)',
    labelBorderColor: '#7652a5',
    labelOffsetY: -18,
  },
  Streamline: {
    color: '#2878c8',
    lineWidth: 3.2,
    symbolSpacingPx: 48,
    symbolSizePx: 12,
    endMarginPx: 16,
    zIndex: METEOROLOGICAL_LINE_Z_INDEX,
    labelColor: '#1e40af',
    labelHaloColor: '#ffffff',
  },
  ThunderstormArea: {
    color: '#c65348',
    secondaryColor: '#c65348',
    fillColor: 'rgba(239, 178, 168, 0.34)',
    lineWidth: 3,
    lineDash: [9, 5],
    symbolSizePx: 24,
    zIndex: METEOROLOGICAL_AREA_Z_INDEX,
    labelColor: '#7f1d1d',
    labelHaloColor: '#ffffff',
  },
  WeatherArea: {
    color: '#2d7d6f',
    secondaryColor: '#2d7d6f',
    fillColor: 'rgba(45, 125, 111, 0.22)',
    fillOpacity: 0.22,
    lineWidth: 2.5,
    symbolSizePx: 20,
    patternKind: 'hatch',
    borderStyle: 'solid',
    patternSpacingPx: 14,
    patternAngleDeg: 45,
    zIndex: METEOROLOGICAL_AREA_Z_INDEX,
    labelColor: '#115e59',
    labelHaloColor: '#ffffff',
  },
  PrecipitationArea: {
    color: '#1f8a4c',
    secondaryColor: '#1f8a4c',
    fillColor: 'rgba(31, 138, 76, 0.22)',
    fillOpacity: 0.22,
    lineWidth: 2.5,
    symbolSizePx: 20,
    patternKind: 'hatch',
    borderStyle: 'solid',
    patternSpacingPx: 12,
    patternAngleDeg: 45,
    symbolId: 'rain',
    zIndex: METEOROLOGICAL_AREA_Z_INDEX,
    labelColor: '#166534',
    labelHaloColor: '#ffffff',
  },
};

function cloneSymbolTheme(base: MeteorologicalSymbolTheme): MeteorologicalSymbolTheme {
  const cloned: MeteorologicalSymbolTheme = { ...base };
  if (Array.isArray(base.lineDash)) {
    cloned.lineDash = base.lineDash.slice();
  }
  return cloned;
}

export function mergeMeteorologicalTheme(overrides?: MeteorologicalThemeOverrides): MeteorologicalTheme {
  const result = {} as MeteorologicalTheme;
  for (let i = 0; i < METEOROLOGICAL_TYPES.length; i += 1) {
    const type = METEOROLOGICAL_TYPES[i];
    const base = cloneSymbolTheme(DEFAULT_METEOROLOGICAL_THEME[type]);
    const patch = overrides?.[type];
    if (patch) {
      const keys = Object.keys(patch) as Array<keyof MeteorologicalSymbolTheme>;
      for (let j = 0; j < keys.length; j += 1) {
        const key = keys[j];
        const value = patch[key];
        if (value !== undefined) {
          if (key === 'lineDash' && Array.isArray(value)) {
            base.lineDash = value.slice();
          } else {
            (base as unknown as Record<string, unknown>)[key] = value;
          }
        }
      }
    }
    result[type] = base;
  }
  return result;
}

export function resolveLineDash(pattern?: MeteorologicalLinePattern, fallback?: number[]): number[] | undefined {
  switch (pattern) {
    case 'solid':
      return undefined;
    case 'dashed':
      return [13, 9];
    case 'dash-dot':
      return [19, 9, 2, 9];
    case 'dash-dot-dot':
      return [19, 8, 2, 7, 2, 8];
    case 'double-dashed':
      return [12, 8];
    default:
      return Array.isArray(fallback) && fallback.length > 0 ? fallback.slice() : undefined;
  }
}
