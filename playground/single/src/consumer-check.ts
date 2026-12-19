import { editing } from 'ol-plot/workflow';
import Core, { type PlotControlPointStyle } from 'ol-plot/core';
import type Map from 'ol/Map.js';
import { combine } from 'ol-plot/topology';
import { exportMap } from 'ol-plot/export-map';

export async function check(map: Map) {
  const style: PlotControlPointStyle = { radius: 6, hoverFill: '#1b9de8' };
  const plot = new Core(map, { editRenderer: 'canvas', controlPointStyle: style });
  plot.plotEdit.controlPointRenderer = 'dom';
  plot.plotEdit.controlPointStyle = style;
  const { attachEditControl } = await import('ol-plot/editor');
  const control = attachEditControl(plot, { selectionMode: 'contains', onEvent: (event) => console.log(event.type) });
  editing(plot).select('all');
  control.destroy();
  combine(plot, plot.store.getAll(), 'union');
  await exportMap(map);
  plot.destroy();
}
