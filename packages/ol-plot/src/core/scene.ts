import { getUserProjection, transform } from 'ol/proj';
import { flattenParts } from './compound';
import type Plot from '../base';
import type { Coordinate, PlotGeoJSONOptions, PlotScene, PlotSerializedFeature } from '../types';
import { PlotTypes } from '../utils/PlotTypes';
import { minimumPoints, validGeometry } from './shapes';

function projection(plot: Plot): string {
  return (getUserProjection() || plot.plotDraw.map.getView().getProjection()).getCode();
}

function convert(value: unknown, from: string, to: string): any {
  if (!Array.isArray(value) || !value.length) throw new Error('Missing coordinates');
  if (Array.isArray(value[0])) return value.map((p) => convert(p, from, to));
  if (value.length < 2 || !value.every(Number.isFinite)) throw new Error('Invalid coordinate');
  const result = from === to ? value.slice() : transform(value, from, to);
  if (!result.every(Number.isFinite)) throw new Error('Projection failed');
  return result;
}

export function exportScene(plot: Plot, propertyKeys: string[]): PlotScene {
  const features = plot.plotUtils.getFeatures();
  features.forEach((item) => {
    if (item.geometry.type === 'PlotText') return;
    const f = plot.store.get(item.id);
    if (!f) return;
    item.properties.attributes = Object.fromEntries(
      propertyKeys
        .filter((key) => !['geometry', '__proto__', 'isPlot', 'plotType', 'params'].includes(key))
        .map((key) => [key, f.get(key)]),
    );
  });
  return JSON.parse(JSON.stringify({ schemaVersion: 1, projection: projection(plot), features }));
}

export function importScene(plot: Plot, data: PlotScene | PlotSerializedFeature[]) {
  const target = projection(plot);
  const scene = Array.isArray(data) ? { schemaVersion: 1, projection: target, features: data } : data;
  if (scene.schemaVersion !== 1 || !Array.isArray(scene.features) || !scene.projection)
    throw new Error('Unsupported scene');
  const seen = new Set<string>();
  const features = scene.features.map((item) => {
    const props = { ...item.properties };
    const text = item.geometry.type === 'PlotText';
    const id = text ? props.id : item.id;
    if (id !== undefined) {
      if (seen.has(String(id)) || plot.store.get(String(id)) || plot.plotDraw.map.getOverlayById(id))
        throw new Error('Duplicate feature id');
      seen.add(String(id));
    }
    if (!text) {
      if (!props.type || !Array.isArray(props.points)) throw new Error('Missing plot control points');
      props.points = props.points.map((p) => convert(p, scene.projection, target));
      const shape = plot.plotDraw.registry.restore(props.type, props.points, props);
      const def = plot.plotDraw.registry.get(props.type);
      if (
        !shape ||
        props.points.length < minimumPoints(shape) ||
        !validGeometry(shape) ||
        def?.validate?.(props.points, props) === false
      )
        throw new Error('Invalid plot geometry');
    }
    const coordinates = convert(item.geometry.coordinates, scene.projection, target);
    return { ...item, geometry: { ...item.geometry, coordinates }, properties: props };
  });
  plot.history.transaction(() => plot.plotUtils.addFeatures(features));
}

export function exportGeoJSON(
  plot: Plot,
  propertyKeysOrOptions?: string[] | PlotGeoJSONOptions,
  options?: { preservePlotMeta?: boolean },
) {
  const input = propertyKeysOrOptions ?? [];
  const hasExplicitKeys = Array.isArray(input) ? input.length > 0 : Array.isArray(input.propertyKeys);
  const propertyKeys = Array.isArray(input) ? input : (input.propertyKeys ?? []);
  const preservePlotMeta = Array.isArray(input) ? Boolean(options?.preservePlotMeta) : Boolean(input.preservePlotMeta);

  const rawFeatures = plot.plotUtils.getFeatures();
  const srcProj = projection(plot);
  const data: PlotScene = JSON.parse(
    JSON.stringify({
      schemaVersion: 1,
      projection: srcProj,
      features: rawFeatures.map((item) => {
        if (item.geometry.type === 'PlotText') return item;
        const f = plot.store.get(item.id);
        if (!f) return item;
        const attrs =
          preservePlotMeta && !hasExplicitKeys
            ? { ...(item.properties.attributes || {}) }
            : Object.fromEntries(
                propertyKeys
                  .filter((key) => !['geometry', '__proto__', 'isPlot', 'plotType', 'params'].includes(key))
                  .map((key) => [key, f.get(key)]),
              );
        return {
          ...item,
          properties: {
            ...item.properties,
            attributes: attrs,
          },
        };
      }),
    }),
  );

  const features = data.features.map(({ geometry, properties, id }) => {
    const text = geometry.type === 'PlotText';
    const coordinates = convert(geometry.coordinates, data.projection, 'EPSG:4326');
    if (geometry.type === 'Polygon')
      coordinates.forEach((ring: Coordinate[]) => {
        const last = ring[ring.length - 1];
        if (last[0] !== ring[0][0] || last[1] !== ring[0][1]) ring.push([ring[0][0], ring[0][1]]);
      });
    let outProps: Record<string, unknown> = text
      ? { label: properties.value }
      : ((properties.attributes as Record<string, unknown>) ?? {});
    if (preservePlotMeta && text) {
      const meta: Record<string, unknown> = {
        plotType: PlotTypes.TEXTAREA,
        value: properties.value ?? '',
      };
      if (typeof properties.width === 'number' && Number.isFinite(properties.width)) meta.width = properties.width;
      if (typeof properties.height === 'number' && Number.isFinite(properties.height)) meta.height = properties.height;
      if (properties.style && typeof properties.style === 'object' && !Array.isArray(properties.style)) {
        meta.style = properties.style;
      }
      outProps = {
        ...outProps,
        plotType: PlotTypes.TEXTAREA,
        _olPlot: meta,
      };
    } else if (preservePlotMeta && !text && Array.isArray(properties.points)) {
      const meta: Record<string, unknown> = {
        plotType: properties.type,
        points: convert(properties.points, data.projection, 'EPSG:4326'),
      };
      if (properties.params !== undefined) meta.params = properties.params;
      if (properties.version !== undefined) meta.version = properties.version;
      if (properties.annotation !== undefined) meta.annotation = properties.annotation;
      outProps = {
        ...outProps,
        plotType: properties.type,
        _olPlot: meta,
      };
    }
    return {
      type: 'Feature' as const,
      id: text ? (properties.id as string) : id,
      geometry: { type: text ? 'Point' : geometry.type, coordinates },
      properties: outProps,
    };
  });
  return { type: 'FeatureCollection' as const, features };
}

export function importGeoJSON(
  plot: Plot,
  data: {
    type: string;
    features: Array<{ id?: number | string; geometry: { type: string; coordinates: unknown }; properties?: unknown }>;
  },
  options?: { preservePlotMeta?: boolean },
) {
  if (data.type !== 'FeatureCollection') throw new Error('Expected FeatureCollection');
  const preservePlotMeta = Boolean(options?.preservePlotMeta);
  const features = data.features.map(({ geometry, properties, id }): PlotSerializedFeature => {
    const propsObj =
      properties && typeof properties === 'object' && !Array.isArray(properties)
        ? (properties as Record<string, unknown>)
        : undefined;
    const plotMeta =
      preservePlotMeta &&
      propsObj &&
      propsObj._olPlot &&
      typeof propsObj._olPlot === 'object' &&
      !Array.isArray(propsObj._olPlot)
        ? (propsObj._olPlot as Record<string, unknown>)
        : undefined;

    if (plotMeta && plotMeta.plotType === PlotTypes.TEXTAREA && geometry.type === 'Point') {
      const coordinates = convert(geometry.coordinates, 'EPSG:4326', 'EPSG:4326');
      const value =
        typeof plotMeta.value === 'string' ? plotMeta.value : typeof propsObj?.label === 'string' ? propsObj.label : '';
      return {
        type: 'Feature',
        geometry: { type: 'PlotText', coordinates },
        properties: {
          id,
          width: typeof plotMeta.width === 'number' && Number.isFinite(plotMeta.width) ? plotMeta.width : undefined,
          height: typeof plotMeta.height === 'number' && Number.isFinite(plotMeta.height) ? plotMeta.height : undefined,
          style:
            plotMeta.style && typeof plotMeta.style === 'object' && !Array.isArray(plotMeta.style)
              ? plotMeta.style
              : undefined,
          value,
        },
      };
    }

    if (plotMeta && typeof plotMeta.plotType === 'string' && Array.isArray(plotMeta.points)) {
      const metaPoints = plotMeta.points.map((pt) => convert(pt, 'EPSG:4326', 'EPSG:4326')) as Coordinate[];
      const coordinates = convert(geometry.coordinates, 'EPSG:4326', 'EPSG:4326');
      const cleanedAttrs: Record<string, unknown> = {};
      if (propsObj) {
        Object.keys(propsObj).forEach((key) => {
          if (key !== '_olPlot' && key !== 'plotType') {
            cleanedAttrs[key] = propsObj[key];
          }
        });
      }
      const restoredProps: PlotSerializedFeature['properties'] = {
        type: plotMeta.plotType,
        points: metaPoints,
        attributes: cleanedAttrs,
      };
      if (plotMeta.params !== undefined) restoredProps.params = plotMeta.params;
      if (typeof plotMeta.version === 'number') restoredProps.version = plotMeta.version;
      if (plotMeta.annotation !== undefined) restoredProps.annotation = plotMeta.annotation;
      return {
        type: 'Feature',
        id,
        geometry: { type: geometry.type, coordinates },
        properties: restoredProps,
      };
    }

    let type: PlotTypes;
    const coordinates = convert(geometry.coordinates, 'EPSG:4326', 'EPSG:4326');
    let points: Coordinate[];
    if (geometry.type === 'Point') {
      type = PlotTypes.POINT;
      points = [coordinates];
    } else if (geometry.type === 'LineString') {
      type = PlotTypes.POLYLINE;
      points = coordinates;
    } else if (
      geometry.type === 'MultiPolygon' ||
      geometry.type === 'MultiLineString' ||
      (geometry.type === 'Polygon' && coordinates.length > 1)
    ) {
      const { parts, points: flat } = flattenParts(geometry.type, coordinates);
      return {
        type: 'Feature',
        id,
        geometry,
        properties: {
          type: geometry.type === 'Polygon' ? 'PolygonWithHoles' : geometry.type,
          points: flat,
          params: { parts },
          attributes: properties,
        },
      };
    } else if (geometry.type === 'Polygon' && coordinates.length === 1) {
      type = PlotTypes.POLYGON;
      const ring = coordinates[0];
      const last = ring[ring.length - 1];
      if (last[0] !== ring[0][0] || last[1] !== ring[0][1]) throw new Error('Unclosed polygon');
      points = ring.slice(0, -1);
    } else throw new Error('Unsupported GeoJSON geometry');
    return { type: 'Feature', id, geometry, properties: { type, points, attributes: properties } };
  });
  importScene(plot, { schemaVersion: 1, projection: 'EPSG:4326', features });
}
