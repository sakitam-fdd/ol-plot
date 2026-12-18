import './less/edit-control.less';
import BasePlot from './base';
import { mountEditControl, type EditControlOptions } from './core/editControl';

export * from './base';

export default class Plot extends BasePlot {
  attachEditControl(options: EditControlOptions = {}) {
    return this.useEditControl(mountEditControl, options);
  }
}
