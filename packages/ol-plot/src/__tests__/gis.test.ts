import { expect, test } from 'vitest';
import { measurePath, pointBuffer, samplePath, segmentIntersection, thematicFill } from '../core/gis';

test('supports planar and spherical measurement and point buffers', () => {
  expect(
    measurePath([
      [0, 0],
      [3, 4],
    ]),
  ).toBe(5);
  expect(
    measurePath(
      [
        [0, 0],
        [0, 1],
      ],
      true,
    ),
  ).toBeCloseTo(111195, 0);
  const ring = pointBuffer([120, 65], 1000, true);
  expect(ring[0]).toEqual(ring[96]);
  expect(measurePath([[120, 65], ring[0]], true)).toBeCloseTo(1000, 5);
  expect(pointBuffer([1, 1], 2)[0]).toEqual([3, 1]);
});

test('samples across segments, checks crossings and maps categories to cached styles', () => {
  expect(
    samplePath(
      [
        [0, 0],
        [3, 0],
        [3, 4],
      ],
      2,
    ),
  ).toEqual([
    [0, 0],
    [2, 0],
    [3, 1],
    [3, 3],
    [3, 4],
  ]);
  expect(segmentIntersection([0, 0], [2, 2], [0, 2], [2, 0])).toEqual([1, 1]);
  expect(segmentIntersection([0, 0], [1, 0], [2, 0], [3, 0])).toBeUndefined();
  const style = thematicFill('class', { park: '#339944' });
  expect(
    style({ get: () => 'park' })
      .getFill()
      ?.getColor(),
  ).toBe('#339944');
});
