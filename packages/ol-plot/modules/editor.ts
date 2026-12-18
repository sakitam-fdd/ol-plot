import '../src/less/edit-control.less';
import { mountEditControl, type EditControlOptions } from '../src/core/editControl';
import type BasePlot from '../src/base';
export function attachEditControl(plot: BasePlot, options?: EditControlOptions) {
  return plot.useEditControl(mountEditControl, options);
}
