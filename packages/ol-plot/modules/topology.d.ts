import type Core from './core';
import type { Coordinate } from './core';
import type Feature from 'ol/Feature';

export type Operation = 'union' | 'intersection' | 'difference' | 'xor' | 'repair';

export interface SpatialOpOptions {
  replace?: boolean;
  namePrefix?: string;
}

export interface SpatialMetricsReport {
  kind: 'empty' | 'point' | 'points' | 'line' | 'lines' | 'polygon' | 'polygons' | 'mixed';
  featureCount: number;
  counts: { points: number; lines: number; polygons: number };
  totalAreaM2: number;
  totalAreaKm2: number;
  totalAreaHa: number;
  holeAreaKm2: number;
  totalLengthM: number;
  totalLengthKm: number;
  straightDistanceM: number;
  sinuosity: number;
  bearingDeg: number | null;
  bearingLabel: string;
  perimeterM: number;
  perimeterKm: number;
  vertexCount: number;
  partCount: number;
  holeCount: number;
  selfIntersectionCount: number;
  centroid?: Coordinate;
  centroidLonLat?: Coordinate;
  midpoint?: Coordinate;
  midpointLonLat?: Coordinate;
  extent?: [number, number, number, number];
  extentLonLat?: [number, number, number, number];
  minPairDistanceM?: number;
  maxPairDistanceM?: number;
  convexHullAreaKm2?: number;
  convexHullRing?: Coordinate[];
  unionAreaKm2?: number;
  overlapAreaKm2?: number;
  overlapPercent?: number;
  relation?: 'contains' | 'within' | 'intersects' | 'disjoint';
  intersectionPoints: Coordinate[];
  nearestDistanceM?: number;
  nearestFootPoint?: Coordinate;
  pointInsidePolygon?: boolean;
}

export declare function combine(plot: Core, features: Feature[], op: Operation, options?: SpatialOpOptions): number;

export declare function mergePointsToCentroid(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];
export declare function mergePointsToLine(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];
export declare function mergePointsToPolygon(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];
export declare function interpolatePoints(
  plot: Core,
  features: Feature[],
  segments?: number,
  options?: SpatialOpOptions,
): Feature[];
export declare function explodeToPoints(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];

export declare function splitLineByLine(
  plot: Core,
  feature: Feature,
  cutterPoints: Coordinate[],
  options?: SpatialOpOptions,
): Feature[];
export declare function splitLineAtRatio(
  plot: Core,
  feature: Feature,
  ratio?: number,
  options?: SpatialOpOptions,
): Feature[];
export declare function splitLineToSegments(plot: Core, feature: Feature, options?: SpatialOpOptions): Feature[];
export declare function mergeLines(
  plot: Core,
  features: Feature[],
  mode?: 'connect' | 'multi',
  options?: SpatialOpOptions,
): Feature[];
export declare function simplifyLine(
  plot: Core,
  feature: Feature,
  toleranceMeters?: number,
  options?: SpatialOpOptions,
): Feature[];

export declare function splitPolygonByLine(
  plot: Core,
  feature: Feature,
  cutterPoints: Coordinate[],
  options?: SpatialOpOptions,
): Feature[];
export declare function explodePolygonParts(plot: Core, feature: Feature, options?: SpatialOpOptions): Feature[];
export declare function polygonToLine(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];

export declare function bufferGeometry(
  plot: Core,
  features: Feature[],
  radiusMeters: number,
  options?: SpatialOpOptions,
): Feature[];
export declare function createBoundingBox(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];
export declare function createCentroidPoint(plot: Core, features: Feature[], options?: SpatialOpOptions): Feature[];
export declare function computeSpatialMetrics(plot: Core, features: Feature[]): SpatialMetricsReport;
