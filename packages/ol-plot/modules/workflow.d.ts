import type Plot from './core';
import type Feature from 'ol/Feature';
export declare function editing(plot: Plot): {
  select(mode: 'all' | 'invert' | 'type', type?: string): number;
  click(feature: Feature | undefined, event: MouseEvent): boolean;
  arrange(mode: 'left' | 'right' | 'top' | 'bottom' | 'centerX' | 'centerY' | 'spaceX' | 'spaceY'): number;
  targets(): Feature[];
  copy(): number;
  paste(): number;
  duplicate(): number;
  remove(): number;
  nudge(dx: number, dy: number): number;
};
