import { describe, expect, test, vi } from 'vitest';
import Feature from 'ol/Feature';
import Map from 'ol/Map';
import LineString from 'ol/geom/LineString';
import { Circle, Stroke, Style } from 'ol/style';
import PlotUtils from '../core/PlotUtils';
import StyleFactory from '../utils/factory';

describe('style serialization', () => {
  test('omits an empty fill for line-only styles', () => {
    const map = Object.create(Map.prototype) as Map;
    const utils = new PlotUtils(map, {}, {} as any);
    const feature = new Feature(
      new LineString([
        [0, 0],
        [1, 1],
      ]),
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    feature.setStyle(new Style({ stroke: new Stroke({ color: '#4338ca', width: 3 }) }));

    const serialized = utils.getStyleCode(feature)!;
    const restored = new StyleFactory(serialized).style;

    expect(serialized.fill).toBeUndefined();
    expect(serialized.stroke).toMatchObject({ strokeColor: 'rgba(67,56,202,1)', strokeWidth: 3 });
    expect(restored.getFill()).toBeNull();
    expect(restored.getStroke()?.getWidth()).toBe(3);
    expect(warn).not.toHaveBeenCalled();
  });
});

test('round-trips the legacy #30 circle through JSON without changing explicit regular shapes', () => {
  const legacy = { image: { type: '', image: { points: null, radius: 7, angle: 0 } } };
  const style = new StyleFactory(legacy).style;
  expect(style.getImage()).toBeInstanceOf(Circle);
  const utils = new PlotUtils(Object.create(Map.prototype), {}, {} as any);
  const image = JSON.parse(JSON.stringify(utils.getImage_(style)));
  expect(image.type).toBe('circle');
  const restored = new StyleFactory({ image }).style.getImage() as Circle;
  expect(restored.getRadius()).toBe(7);
  expect(
    new StyleFactory({ image: { type: 'regularShape', image: { points: 5, radius: 7 } } }).style.getImage(),
  ).not.toBeInstanceOf(Circle);
});
