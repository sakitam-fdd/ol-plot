import { editing } from 'ol-plot/workflow';
import Core, { type PlotControlPointStyle } from 'ol-plot/core';
import type Map from 'ol/Map.js';
import { combine } from 'ol-plot/topology';
import { exportMap } from 'ol-plot/export-map';
import {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_TYPES,
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  hasMeteorologicalSelfIntersection,
  importMeteorologicalGeoJSON,
  isMeteorologicalGeoJSON,
  isMeteorologicalType,
  registerMeteorologicalShapes,
  reverseMeteorologicalDirection,
  updateMeteorologicalParams,
  type MeteorologicalGeoJSONOptions,
  type MeteorologicalParams,
  type MeteorologicalType,
  type RegisterMeteorologyOptions,
} from 'ol-plot/meteorology';

export async function check(map: Map) {
  const style: PlotControlPointStyle = { radius: 6, hoverFill: '#1b9de8' };
  const plot = new Core(map, { editRenderer: 'canvas', controlPointStyle: style });
  plot.plotEdit.controlPointRenderer = 'dom';
  plot.plotEdit.controlPointStyle = style;
  const meteoOptions: RegisterMeteorologyOptions = {
    theme: {
      ColdFront: { color: DEFAULT_METEOROLOGICAL_THEME.ColdFront.color },
      ShearLine: { shearMode: 'double-dashed' },
    },
  };
  const releaseMeteo = registerMeteorologicalShapes(plot.plotDraw.registry, meteoOptions);
  const firstType: MeteorologicalType = METEOROLOGICAL_TYPES[0];
  if (isMeteorologicalType(firstType)) {
    const patch: Partial<MeteorologicalParams> = { symbolSide: 'right', level: 850, status: 'forecast' };
    updateMeteorologicalParams(plot, 'meteo-id', patch);
    flipMeteorologicalSide(plot, 'meteo-id');
    reverseMeteorologicalDirection(plot, 'meteo-id');
  }
  const geoOptions: MeteorologicalGeoJSONOptions = {
    includeControlPoints: true,
    typeAliases: { 低压脊: 'TroughAxis' },
  };
  const meteoFc = exportMeteorologicalGeoJSON(plot, geoOptions);
  const imported = isMeteorologicalGeoJSON(meteoFc, { typeAliases: geoOptions.typeAliases })
    ? importMeteorologicalGeoJSON(plot, meteoFc, geoOptions)
    : [];
  if (imported[0]) hasMeteorologicalSelfIntersection(imported[0]);
  releaseMeteo();
  const { attachEditControl } = await import('ol-plot/editor');
  const control = attachEditControl(plot, { selectionMode: 'contains', onEvent: (event) => console.log(event.type) });
  editing(plot).select('all');
  control.destroy();
  combine(plot, plot.store.getAll(), 'union');
  await exportMap(map);
  plot.destroy();
}
