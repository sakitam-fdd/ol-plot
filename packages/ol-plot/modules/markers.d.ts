import type Style from 'ol/style/Style';
import type Plot from './core';

export declare const SPECIAL_MARKER_TYPES: readonly ['Marker', 'Favorite', 'WarningMarker', 'TargetMarker', 'FlagMarker'];

export interface MarkerStyleParams {
  color?: string;
  scale?: number;
  rotation?: number;
  label?: string;
  variant?: 'star' | 'heart';
}

export declare function createMarkerStyle(
  kind: string,
  params?: MarkerStyleParams & Record<string, unknown>,
): Style;

export declare function registerMarkerShapes(registry: Plot['plotDraw']['registry']): () => void;
