import type Plot from 'ol-plot';

// Installation returns the instance-specific unregister function.
export function installGrid(plot: Plot, step: number) {
  if (!Number.isFinite(step) || step <= 0) throw new RangeError('Invalid grid size');
  return plot.plotDraw.registry.registerBehavior('grid', ([x, y]) => [
    Math.round(x / step) * step,
    Math.round(y / step) * step,
  ]);
}

export const manifest = {
  api: 1,
  requires: ['registerBehavior', 'register'],
  shapes: ['GridDiamond'],
} as const;

export function installExample(plot: Plot, step: number) {
  const registry = plot.plotDraw.registry;
  if (registry.apiVersion !== manifest.api || manifest.requires.some((key) => typeof registry[key] !== 'function')) {
    throw new Error('Incompatible ol-plot registry API');
  }
  const offGrid = installGrid(plot, step);
  try {
    const offShape = registry.register({
      type: 'GridDiamond',
      geometry: 'Polygon',
      minPoints: 2,
      maxPoints: 2,
      generate([[x, y], end]) {
        if (!end) return [[x, y]];
        const dx = end[0] - x,
          dy = end[1] - y;
        return [
          [x + dx, y + dy],
          [x - dy, y + dx],
          [x - dx, y - dy],
          [x + dy, y - dx],
          [x + dx, y + dy],
        ];
      },
    });
    return () => {
      offShape();
      offGrid();
    };
  } catch (error) {
    offGrid();
    throw error;
  }
}
