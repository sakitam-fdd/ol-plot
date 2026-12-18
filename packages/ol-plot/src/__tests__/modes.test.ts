import { expect, test } from 'vitest';
import { Feature } from 'ol';
import { Vector } from 'ol/source';
import { LineString } from 'ol/geom';
import {
  compoundShape,
  flattenParts,
  addHoleToGeometry,
  appendPartToGeometry,
  createCompoundFromDraft,
} from '../core/compound';
import { registerDrawingShapes } from '../core/extensions';
import { PlotTypes } from '../utils/PlotTypes';
import { resolveCoordinate } from '../core/input';
import { ShapeRegistry, minimumPoints, editableVertices } from '../core/shapes';

test('all vector types can be created and restored by their original type', () => {
  const registry = new ShapeRegistry();
  Object.values(PlotTypes)
    .filter((type) => type !== PlotTypes.TEXTAREA)
    .forEach((type) => {
      const shape = registry.create(type, [[0, 0]], {})!;
      expect(shape.getPlotType()).toBe(type);
      expect(minimumPoints(shape)).toBeGreaterThanOrEqual(1);
    });
  expect(registry.create('constructor', [], {})).toBeNull();
});

test('registers an editable polygon per instance and closes the generated ring', () => {
  const registry = new ShapeRegistry();
  const unregister = registry.register({
    type: 'Triangle',
    geometry: 'Polygon',
    minPoints: 2,
    maxPoints: 2,
    generate: ([a, b]) => (b ? [a, b, [a[0], b[1]]] : []),
  });
  const triangle = registry.create(
    'Triangle',
    [
      [0, 0],
      [10, 10],
    ],
    {},
  )!;
  triangle.updatePoint([20, 20], 1);
  expect(triangle.getCoordinates()).toEqual([
    [
      [0, 0],
      [20, 20],
      [0, 20],
      [0, 0],
    ],
  ]);
  expect(new ShapeRegistry().has('Triangle')).toBe(false);
  unregister();
  expect(registry.has('Triangle')).toBe(false);
});

test('snaps to external vertices, midpoints, edges and start within pixel tolerance', () => {
  const map: any = { getPixelFromCoordinate: (p) => p, getCoordinateFromPixel: (p) => p };
  const line = new Feature(
    new LineString([
      [0, 0],
      [100, 0],
    ]),
  );
  const sources = [new Vector({ features: [line] })];
  expect(resolveCoordinate(map, [4, 3], [], { sources })).toEqual([0, 0]);
  expect(resolveCoordinate(map, [4, 3], [], { sources, edge: true }, undefined, undefined, line)).toEqual([4, 3]);
  expect(resolveCoordinate(map, [51, 2], [], { sources, midpoint: true })).toEqual([50, 0]);
  expect(resolveCoordinate(map, [61, 3], [], { sources, edge: true })).toEqual([61, 0]);
  expect(resolveCoordinate(map, [61, 16], [], { sources, edge: true })).toEqual([61, 16]);
  expect(
    resolveCoordinate(
      map,
      [1, 1],
      [
        [0, 0],
        [10, 10],
        [20, 0],
      ],
      { closure: true },
    ),
  ).toEqual([0, 0]);
  expect(resolveCoordinate(map, [9, 2], [[0, 0]], undefined, 90)[1]).toBe(0);
});

test('parameterized drawing kit and compound geometries preserve topology', () => {
  const registry = new ShapeRegistry();
  const release = registerDrawingShapes(registry);
  const hex = registry.create(
    'RegularPolygon',
    [
      [0, 0],
      [10, 0],
    ],
    { params: { sides: 6 } },
  )!;
  expect(hex.getCoordinates()[0]).toHaveLength(7);
  const annulus = registry.create(
    'Annulus',
    [
      [0, 0],
      [10, 0],
    ],
    {},
  )!;
  expect(annulus.getCoordinates()).toHaveLength(2);
  const sector = registry.create(
    'AnnularSector',
    [
      [0, 0],
      [10, 0],
      [0, 10],
    ],
    {},
  )!;
  expect(sector.getCoordinates()[0]).toHaveLength(195);
  const curve = registry.create(
    'BezierCurve',
    [
      [0, 0],
      [1, 2],
      [2, 0],
    ],
    {},
  )!;
  expect(curve.getCoordinates()[50]).toEqual([1, 1]);
  const rings = annulus.getCoordinates() as [number, number][][];
  const { parts, points } = flattenParts('MultiPolygon', [rings, rings]);
  const multi = registry.restore('MultiPolygon', points, { params: { parts } })!;
  expect(multi.getCoordinates()).toEqual([rings, rings]);
  multi.updatePoint([-11, 0], 0);
  expect(multi.getCoordinates()[0][0][0]).toEqual([-11, 0]);
  const lines = registry.restore(
    'MultiLineString',
    [
      [0, 1],
      [2, 3],
      [3, 4],
      [4, 5],
    ],
    { params: { parts: [[2, 2]] } },
  )!;
  expect(lines.getCoordinates()).toHaveLength(2);
  release();
  expect(registry.has('Annulus')).toBe(false);
});

test('self intersections skip adjacent edges including the closing pair', async () => {
  const { selfIntersections } = await import('../core/gis');
  expect(
    selfIntersections([
      [0, 0],
      [2, 2],
      [0, 2],
      [2, 0],
      [0, 0],
    ]),
  ).toEqual([{ first: 0, second: 2, point: [1, 1] }]);
  expect(
    selfIntersections([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ]),
  ).toEqual([]);
  expect(selfIntersections([])).toEqual([]);
});

test('optional screen axes, forward extension and local intersections', () => {
  const map: any = { getPixelFromCoordinate: (p) => p, getCoordinateFromPixel: (p) => p };
  expect(resolveCoordinate(map, [21, 2], [[0, 0]], { axis: true })).toEqual([21, 0]);
  expect(
    resolveCoordinate(
      map,
      [21, 19],
      [
        [0, 0],
        [10, 10],
      ],
      { extension: true },
    ),
  ).toEqual([20, 20]);
  expect(
    resolveCoordinate(
      map,
      [-5, -6],
      [
        [0, 0],
        [10, 10],
      ],
      { extension: true },
    ),
  ).toEqual([-5, -6]);
  const sources = [
    new Vector({
      features: [
        new Feature(
          new LineString([
            [0, 0],
            [100, 100],
          ]),
        ),
        new Feature(
          new LineString([
            [0, 100],
            [100, 0],
          ]),
        ),
      ],
    }),
  ];
  expect(resolveCoordinate(map, [53, 52], [], { intersection: true, sources })).toEqual([50, 50]);
});

test('disconnected lines do not create a phantom segment for snapping', () => {
  const map: any = { getPixelFromCoordinate: (p) => p, getCoordinateFromPixel: (p) => p };
  const parts = compoundShape(
    'MultiLineString',
    [
      [0, 0],
      [0, 20],
      [100, 20],
      [100, 0],
    ],
    { params: { parts: [[2, 2]] } },
  )!;
  const sources = [
    new Vector({ features: [new Feature(parts)] }),
    new Vector({
      features: [
        new Feature(
          new LineString([
            [50, 0],
            [50, 80],
          ]),
        ),
      ],
    }),
  ];
  expect(resolveCoordinate(map, [51, 21], [], { intersection: true, midpoint: true, sources })).toEqual([51, 21]);
});

test('snap index follows geometry revisions and prioritizes coincident vertices', () => {
  const map: any = { getPixelFromCoordinate: (p) => p, getCoordinateFromPixel: (p) => p };
  const line = new LineString(Array.from({ length: 10001 }, (_, i) => [i * 100, 0]));
  const sources = [new Vector({ features: [new Feature(line)] })];
  expect(resolveCoordinate(map, [501, 1], [], { sources })).toEqual([500, 0]);
  line.translate(10, 0);
  expect(resolveCoordinate(map, [501, 1], [], { sources })).toEqual([510, 0]);
  line.setCoordinates([
    [0, 0],
    [100, 0],
    [50, 0],
  ]);
  let kind = '';
  resolveCoordinate(map, [50, 0], [], { sources, midpoint: true }, undefined, (k) => {
    kind = k;
  });
  expect(kind).toBe('顶点');
});

test('supports Point shape registration, defaultParams, metadata and capability overrides', () => {
  const registry = new ShapeRegistry();
  const offPoint = registry.register({
    type: 'MarkerPin',
    name: '自定义点',
    category: 'point',
    geometry: 'Point',
    minPoints: 1,
    maxPoints: 1,
    defaultParams: { scale: 2 },
    capabilities: { draggable: true, rotatable: true, editableVertices: true },
    generate: ([pt]) => pt,
  });
  const offPoly = registry.register({
    type: 'LockedBox',
    geometry: 'Polygon',
    minPoints: 2,
    maxPoints: 2,
    defaultParams: { inset: 1 },
    capabilities: { editableVertices: false },
    generate: ([a, b], { params }) =>
      b ? [a, [b[0], a[1]], [b[0], b[1] + Number(params?.inset || 0)], [a[0], b[1]]] : [],
  });
  expect(registry.get('MarkerPin')?.name).toBe('自定义点');
  expect(registry.list().map((d) => d.type)).toEqual(['MarkerPin', 'LockedBox']);

  const pin = registry.create('MarkerPin', [[10, 20]], {})!;
  expect(pin.getCoordinates()).toEqual([10, 20]);
  expect(pin.get('params')?.params).toEqual({ scale: 2 });
  expect(editableVertices(pin)).toBe(true);

  const box = registry.create(
    'LockedBox',
    [
      [0, 0],
      [10, 10],
    ],
    {},
  )!;
  expect(box.getCoordinates()[0][2]).toEqual([10, 11]);
  expect(editableVertices(box)).toBe(false);

  offPoint();
  offPoly();
  expect(registry.get('MarkerPin')).toBeUndefined();
});

test('registers RoundedRectangle, Star and GreatCircle across EPSG:4326 and EPSG:3857', () => {
  let projection = 'EPSG:4326';
  const registry = new ShapeRegistry(() => projection);
  const release = registerDrawingShapes(registry);

  const rounded = registry.create(
    'RoundedRectangle',
    [
      [10, 10],
      [0, 0],
    ],
    {},
  )!;
  expect((rounded.getCoordinates() as [number, number][][])[0].length).toBeGreaterThan(5);
  const sharp = registry.create(
    'RoundedRectangle',
    [
      [0, 0],
      [10, 10],
    ],
    { params: { cornerRatio: 0 } },
  )!;
  expect(sharp.getCoordinates()[0]).toHaveLength(5);
  const flat = registry.create(
    'RoundedRectangle',
    [
      [0, 0],
      [0, 10],
    ],
    {},
  )!;
  expect(flat.getCoordinates()).toEqual([]);

  const star = registry.create(
    'Star',
    [
      [0, 0],
      [10, 0],
    ],
    { params: { points: 5, innerRatio: 0.4 } },
  )!;
  expect(star.getCoordinates()[0]).toHaveLength(11);

  const gc4326 = registry.create(
    'GreatCircle',
    [
      [-74, 40.7],
      [2.35, 48.85],
    ],
    {},
  )!;
  const coords4326 = gc4326.getCoordinates() as [number, number][];
  expect(coords4326).toHaveLength(65);
  expect(coords4326[32][1]).toBeGreaterThan((40.7 + 48.85) / 2);

  projection = 'EPSG:3857';
  const gc3857 = registry.create(
    'GreatCircle',
    [
      [-8237642, 4968191],
      [261601, 6249435],
    ],
    {},
  )!;
  const coords3857 = gc3857.getCoordinates() as [number, number][];
  expect(coords3857).toHaveLength(65);
  expect(coords3857.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);

  const coincident = registry.create(
    'GreatCircle',
    [
      [10, 20],
      [10, 20],
    ],
    {},
  )!;
  expect(coincident.getCoordinates()).toEqual([
    [10, 20],
    [10, 20],
  ]);

  const antipodal = registry.create(
    'GreatCircle',
    [
      [0, 0],
      [180, 0],
    ],
    {},
  )!;
  expect(antipodal.getCoordinates().every(([x, y]: number[]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
  release();
});

test('adds validated holes and parts to built-in and compound geometries', () => {
  const registry = new ShapeRegistry();
  const poly = registry.create(
    PlotTypes.POLYGON,
    [
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ],
    {},
  )!;
  expect(
    addHoleToGeometry(poly, [
      [25, 25],
      [30, 25],
      [30, 30],
    ]),
  ).toBeNull();
  expect(
    addHoleToGeometry(poly, [
      [10, 10],
      [25, 10],
      [25, 15],
    ]),
  ).toBeNull();
  expect(
    addHoleToGeometry(poly, [
      [2, 2],
      [18, 18],
      [2, 18],
      [18, 2],
    ]),
  ).toBeNull();

  const withHole = addHoleToGeometry(poly, [
    [4, 4],
    [10, 4],
    [10, 10],
    [4, 10],
  ])!;
  expect(withHole.plotType).toBe('PolygonWithHoles');
  expect(withHole.geometry.getCoordinates()).toHaveLength(2);
  expect(
    addHoleToGeometry(withHole.geometry, [
      [5, 5],
      [9, 5],
      [9, 9],
    ]),
  ).toBeNull();

  const multiPoly = appendPartToGeometry(withHole.geometry, [
    [30, 0],
    [40, 0],
    [40, 10],
    [30, 10],
  ])!;
  expect(multiPoly.plotType).toBe('MultiPolygon');
  expect(multiPoly.geometry.getCoordinates()).toHaveLength(2);
  const secondHole = addHoleToGeometry(multiPoly.geometry, [
    [32, 2],
    [38, 2],
    [38, 6],
  ])!;
  expect(secondHole.geometry.getCoordinates()[1]).toHaveLength(2);

  const line = registry.create(
    PlotTypes.POLYLINE,
    [
      [0, 0],
      [10, 0],
    ],
    {},
  )!;
  const multiLine = appendPartToGeometry(line, [
    [20, 0],
    [30, 5],
  ])!;
  expect(multiLine.plotType).toBe('MultiLineString');
  expect(multiLine.geometry.getCoordinates()).toHaveLength(2);

  const draftPoly = createCompoundFromDraft('MultiPolygon', [
    [0, 0],
    [5, 0],
    [5, 5],
  ])!;
  expect(draftPoly.getPlotType()).toBe('MultiPolygon');
});
