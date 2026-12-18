import Plot, { type PlotOptions } from './index';
import type Map from 'ol/Map';
export * from './index';
type Core = Omit<Plot, 'attachEditControl'>;
declare const Core: Pick<typeof Plot, 'Geometry' | 'PlotTypes' | 'StyleFactory'> & {
  new (map: Map, options?: PlotOptions): Core;
};
export default Core;
