import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import Feature from 'ol/Feature';
import Map from 'ol/Map';
import View from 'ol/View';
import LineString from 'ol/geom/LineString';
import { Fill, Stroke, Style, Text } from 'ol/style';
import Plot from '../base';

vi.mock('../utils/domUtils', () => ({
  create: vi.fn(),
  createHidden: vi.fn(),
  getElement: vi.fn(() => null),
  off: vi.fn(),
  on: vi.fn(),
  remove: vi.fn(),
}));

function createPlot() {
  vi.stubGlobal('window', {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('document', {
    getElementById: () => null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const layers = new Collection<any>();
  const map = Object.assign(Object.create(Map.prototype), {
    addInteraction: () => undefined,
    addLayer: (l: any) => layers.push(l),
    getInteractions: () => new Collection(),
    getLayers: () => layers,
    getOverlays: () => new Collection(),
    getOverlayById: () => null,
    getView: () => new View({ center: [0, 0], zoom: 4 }),
    getPixelFromCoordinate: (p: number[]) => p,
    getViewport: () => ({}) as HTMLElement,
    on: () => undefined,
    un: () => undefined,
    removeInteraction: () => undefined,
    removeLayer: (l: any) => layers.remove(l),
  }) as Map;
  return new Plot(map, { historyLimit: 20 });
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
});

describe('core single-part compound guard (capabilities.compound)', () => {
  test('rejects appendPart and drawHole when capabilities.compound is false without mutating feature or edit state', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    const offLine = plot.plotDraw.registry.register({
      type: 'SinglePartLine',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { side: 'left' },
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: true, compound: false },
      generate: (pts) => pts,
    });
    const offPoly = plot.plotDraw.registry.register({
      type: 'SinglePartArea',
      geometry: 'Polygon',
      minPoints: 3,
      defaultParams: { intensity: 'high' },
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: true, compound: false },
      generate: (pts) => pts,
    });
    cleanups.push(offLine, offPoly);

    expect(
      plot.plotDraw.drawCoordinates(
        'SinglePartLine',
        [
          [0, 0],
          [10, 0],
        ],
        { params: { side: 'right' } },
      ),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(
        'SinglePartArea',
        [
          [0, 0],
          [20, 0],
          [20, 20],
          [0, 20],
        ],
        { params: { intensity: 'severe' } },
      ),
    ).toBe(true);

    const [lineFeature, polyFeature] = plot.store.getAll();
    const deactivateSpy = vi.spyOn(plot.plotEdit, 'deactivate');

    expect(plot.plotDraw.appendPart(lineFeature)).toBe(false);
    expect(plot.plotDraw.drawHole(polyFeature)).toBe(false);
    expect(plot.plotDraw.appendPart(polyFeature)).toBe(false);
    expect(plot.plotDraw.isDrawing()).toBe(false);
    expect(deactivateSpy).not.toHaveBeenCalled();

    expect(lineFeature.get('plotType')).toBe('SinglePartLine');
    expect((lineFeature.getGeometry() as any).getPoints()).toEqual([
      [0, 0],
      [10, 0],
    ]);
    expect(polyFeature.get('plotType')).toBe('SinglePartArea');
    expect((polyFeature.getGeometry() as any).getPoints()).toEqual([
      [0, 0],
      [20, 0],
      [20, 20],
      [0, 20],
    ]);
  });
});

describe('ShapeRegistry live params and deep-clone isolation', () => {
  test('regenerates geometry from latest shape params and isolates merged params from caller/defaults', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    const defaults: Record<string, unknown> = { offset: 2, nested: { tag: 'base' } };
    const off = plot.plotDraw.registry.register({
      type: 'OffsetLine',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: defaults,
      generate: (pts, featureParams) => {
        const dy = Number(featureParams?.params?.offset ?? 0);
        return pts.map(([x, y]): [number, number] => [x, y + dy]);
      },
    });
    cleanups.push(off);

    const callerParams = { nested: { tag: 'caller' } };
    const shape = plot.plotDraw.registry.create(
      'OffsetLine',
      [
        [0, 0],
        [10, 0],
      ],
      { params: callerParams },
    )!;

    expect(shape.getCoordinates()).toEqual([
      [0, 2],
      [10, 2],
    ]);

    // Mutating caller input must not mutate shape params
    callerParams.nested.tag = 'mutated-caller';
    expect((shape.get('params').params.nested as { tag: string }).tag).toBe('caller');

    // Mutating shape params must not mutate registered defaultParams
    const shape2 = plot.plotDraw.registry.create(
      'OffsetLine',
      [
        [0, 0],
        [10, 0],
      ],
      {},
    )!;
    (shape2.get('params').params.nested as { tag: string }).tag = 'mutated-shape';
    expect((defaults.nested as { tag: string }).tag).toBe('base');

    // Updating geometry params and regenerating must read latest params instead of stale closure
    shape.set('params', { ...(shape.get('params') || {}), params: { offset: 7, nested: { tag: 'updated' } } });
    shape.setPoints(shape.getPoints());
    expect(shape.getCoordinates()).toEqual([
      [0, 7],
      [10, 7],
    ]);
  });
});

describe('PlotDraw params synchronization and managedStyle lifecycle', () => {
  test('syncs deep-cloned merged params to feature and geometry, sets managedStyle, and honors explicit static style', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    const off = plot.plotDraw.registry.register({
      type: 'ManagedLine',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { side: 'left', spacing: 24, meta: { level: 500 } },
      style: () => (feature) => {
        const p = feature.get('params') as Record<string, unknown> | undefined;
        return new Style({ stroke: new Stroke({ color: String(p?.color || '#2878c8'), width: 3 }) });
      },
      generate: (pts) => pts,
    });
    cleanups.push(off);

    const inputParams = { spacing: 32, meta: { level: 850 } };
    expect(
      plot.plotDraw.drawCoordinates(
        'ManagedLine',
        [
          [0, 0],
          [20, 0],
        ],
        { params: inputParams },
      ),
    ).toBe(true);

    const explicitStyle = new Style({ stroke: new Stroke({ color: '#111111', width: 2 }) });
    expect(
      plot.plotDraw.drawCoordinates(
        'ManagedLine',
        [
          [0, 10],
          [20, 10],
        ],
        { style: explicitStyle, params: { spacing: 18 } },
      ),
    ).toBe(true);

    const [managedFeat, staticFeat] = plot.store.getAll();
    inputParams.meta.level = 999;

    expect(managedFeat.get('managedStyle')).toBe(true);
    expect(typeof managedFeat.getStyle()).toBe('function');
    expect(managedFeat.get('params')).toEqual({ side: 'left', spacing: 32, meta: { level: 850 } });
    expect(managedFeat.getGeometry()!.get('params').params).toEqual({
      side: 'left',
      spacing: 32,
      meta: { level: 850 },
    });
    expect(managedFeat.get('params')).not.toBe(managedFeat.getGeometry()!.get('params').params);

    expect(staticFeat.get('managedStyle')).toBeFalsy();
    expect(staticFeat.get('markerManagedStyle')).toBeFalsy();
    expect(staticFeat.getStyle()).toBe(explicitStyle);
    expect(staticFeat.get('params')).toEqual({ side: 'left', spacing: 18, meta: { level: 500 } });
  });
});

describe('PlotStore managed-style protection', () => {
  test('rejects setStyle on managedStyle and legacy markerManagedStyle features while allowing explicit static style', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    const off = plot.plotDraw.registry.register({
      type: 'ProtectedLine',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { color: '#2878c8' },
      style: () => () => new Style({ stroke: new Stroke({ color: '#2878c8', width: 4 }) }),
      generate: (pts) => pts,
    });
    cleanups.push(off);

    const staticInitial = new Style({ stroke: new Stroke({ color: '#333333', width: 2 }) });
    const overrideStyle = new Style({ stroke: new Stroke({ color: '#ff0000', width: 6 }) });

    plot.plotDraw.drawCoordinates('ProtectedLine', [
      [0, 0],
      [10, 0],
    ]);
    plot.plotDraw.drawCoordinates(
      'ProtectedLine',
      [
        [0, 5],
        [10, 5],
      ],
      { style: staticInitial },
    );
    plot.plotDraw.drawCoordinates(
      'ProtectedLine',
      [
        [0, 10],
        [10, 10],
      ],
      { style: staticInitial },
    );

    const [managedFeat, staticFeat, legacyFeat] = plot.store.getAll();
    legacyFeat.set('markerManagedStyle', true);
    const managedStyleBefore = managedFeat.getStyle();
    plot.history.clear();

    expect(plot.store.setStyle(managedFeat, overrideStyle)).toBe(false);
    expect(managedFeat.getStyle()).toBe(managedStyleBefore);
    expect(plot.history.canUndo()).toBe(false);

    expect(plot.store.setStyle(legacyFeat, overrideStyle)).toBe(false);
    expect(legacyFeat.getStyle()).toBe(staticInitial);
    expect(plot.history.canUndo()).toBe(false);

    expect(plot.store.setStyle(staticFeat, overrideStyle)).toBe(true);
    expect(staticFeat.getStyle()).toBe(overrideStyle);
    expect(plot.history.undo()).toBe(true);
    expect(staticFeat.getStyle()).toBe(staticInitial);
  });
});

describe('PlotStore params update, no-op commit guard, and undo/redo', () => {
  test('syncs params to geometry, regenerates coords, refreshes managed style, ignores no-ops, and restores on undo/redo', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    const offDynamic = plot.plotDraw.registry.register({
      type: 'DynamicFront',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { shift: 1, side: 'left', meta: { level: 500 } },
      style: () => (feature) => {
        const p = feature.get('params') as Record<string, unknown> | undefined;
        return new Style({ stroke: new Stroke({ color: p?.side === 'right' ? '#d84b45' : '#2878c8', width: 4 }) });
      },
      generate: (pts, featureParams) => {
        const dy = Number(featureParams?.params?.shift ?? 0);
        return pts.map(([x, y]): [number, number] => [x, y + dy]);
      },
    });
    const offStatic = plot.plotDraw.registry.register({
      type: 'StaticBadge',
      geometry: 'Point',
      minPoints: 1,
      maxPoints: 1,
      defaultParams: { color: '#ef4444', label: 'A' },
      style: (merged) =>
        new Style({
          text: new Text({ text: String(merged.params?.label ?? '') }),
        }),
      generate: ([pt]) => pt,
    });
    cleanups.push(offDynamic, offStatic);

    expect(
      plot.plotDraw.drawCoordinates('DynamicFront', [
        [0, 0],
        [10, 0],
      ]),
    ).toBe(true);
    expect(plot.plotDraw.drawCoordinates('StaticBadge', [[5, 5]])).toBe(true);

    const [frontFeat, badgeFeat] = plot.store.getAll();
    const frontId = frontFeat.getId()!;
    const badgeId = badgeFeat.getId()!;
    const initialBadgeStyle = badgeFeat.getStyle();
    plot.history.clear();

    const changeSpy = vi.fn();
    plot.store.on('change', changeSpy);

    // No-op begin/commit and no-op deep-equal update must NOT push bogus history entries
    plot.store.begin(frontFeat);
    plot.store.commit(frontFeat);
    expect(plot.store.update(frontId, { params: { shift: 1, side: 'left', meta: { level: 500 } } })).toBe(true);
    expect(plot.store.update(badgeId, { params: { color: '#ef4444', label: 'A' } })).toBe(true);
    expect(plot.history.canUndo()).toBe(false);
    expect(changeSpy).not.toHaveBeenCalled();
    expect(badgeFeat.getStyle()).toBe(initialBadgeStyle);

    // Real params update on dynamic StyleFunction + param-dependent geometry
    const updatedPayload = { shift: 5, side: 'right', meta: { level: 850 } };
    expect(plot.store.update(frontId, { params: updatedPayload })).toBe(true);
    updatedPayload.meta.level = 1000;

    expect(frontFeat.get('params')).toEqual({ shift: 5, side: 'right', meta: { level: 850 } });
    expect(frontFeat.getGeometry()!.get('params').params).toEqual({ shift: 5, side: 'right', meta: { level: 850 } });
    expect((frontFeat.getGeometry() as any).getCoordinates()).toEqual([
      [0, 5],
      [10, 5],
    ]);
    expect(changeSpy).toHaveBeenCalledTimes(1);

    // Undo restores feature params, geometry params, and regenerated coordinates
    expect(plot.history.undo()).toBe(true);
    expect(frontFeat.get('params')).toEqual({ shift: 1, side: 'left', meta: { level: 500 } });
    expect(frontFeat.getGeometry()!.get('params').params).toEqual({ shift: 1, side: 'left', meta: { level: 500 } });
    expect((frontFeat.getGeometry() as any).getCoordinates()).toEqual([
      [0, 1],
      [10, 1],
    ]);

    // Redo re-applies params and regenerated coordinates
    expect(plot.history.redo()).toBe(true);
    expect(frontFeat.get('params')).toEqual({ shift: 5, side: 'right', meta: { level: 850 } });
    expect(frontFeat.getGeometry()!.get('params').params).toEqual({ shift: 5, side: 'right', meta: { level: 850 } });
    expect((frontFeat.getGeometry() as any).getCoordinates()).toEqual([
      [0, 5],
      [10, 5],
    ]);

    // Static managed style updates and restores on undo/redo
    expect(plot.store.update(badgeId, { params: { color: '#10b981', label: 'B' } })).toBe(true);
    expect((badgeFeat.getStyle() as Style).getText()?.getText()).toBe('B');
    expect(badgeFeat.get('params')).toEqual({ color: '#10b981', label: 'B' });
    expect(badgeFeat.getGeometry()!.get('params').params).toEqual({ color: '#10b981', label: 'B' });

    expect(plot.history.undo()).toBe(true);
    expect((badgeFeat.getStyle() as Style).getText()?.getText()).toBe('A');
    expect(badgeFeat.get('params')).toEqual({ color: '#ef4444', label: 'A' });
    expect(badgeFeat.getGeometry()!.get('params').params).toEqual({ color: '#ef4444', label: 'A' });

    expect(plot.history.redo()).toBe(true);
    expect((badgeFeat.getStyle() as Style).getText()?.getText()).toBe('B');
  });
});

describe('PlotStore.copy params isolation and managed-style re-resolution', () => {
  test('deep-clones params and resolves fresh independent managed style on copy', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    let dynamicResolveCount = 0;
    const offDynamic = plot.plotDraw.registry.register({
      type: 'CopyableLine',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { side: 'left', meta: { tags: ['init'] } },
      style: () => {
        dynamicResolveCount += 1;
        return (feature) => {
          const p = feature.get('params') as Record<string, unknown> | undefined;
          return new Style({ stroke: new Stroke({ color: p?.side === 'right' ? '#d84b45' : '#2878c8', width: 4 }) });
        };
      },
      generate: (pts) => pts,
    });
    const offStatic = plot.plotDraw.registry.register({
      type: 'CopyableBadge',
      geometry: 'Point',
      minPoints: 1,
      maxPoints: 1,
      defaultParams: { label: 'Orig', meta: { tags: ['x'] } },
      style: (merged) => new Style({ text: new Text({ text: String(merged.params?.label ?? '') }) }),
      generate: ([pt]) => pt,
    });
    cleanups.push(offDynamic, offStatic);

    plot.plotDraw.drawCoordinates(
      'CopyableLine',
      [
        [0, 0],
        [10, 0],
      ],
      { params: { side: 'left', meta: { tags: ['v1'] } } },
    );
    plot.plotDraw.drawCoordinates('CopyableBadge', [[0, 0]], { params: { label: 'First', meta: { tags: ['p1'] } } });
    const [origLine, origBadge] = plot.store.getAll();

    // Update origLine before copying so copy must inherit latest params
    plot.store.update(origLine.getId()!, { params: { side: 'right', meta: { tags: ['v2'] } } });
    const resolveBeforeCopy = dynamicResolveCount;

    const copiedLine = plot.store.copy(origLine.getId()!, [15, 0])!;
    const copiedBadge = plot.store.copy(origBadge.getId()!, [15, 0])!;

    expect(dynamicResolveCount).toBe(resolveBeforeCopy + 1);
    expect(copiedLine.getStyle()).not.toBe(origLine.getStyle());
    expect(copiedBadge.getStyle()).not.toBe(origBadge.getStyle());
    expect((copiedBadge.getStyle() as Style).getText()?.getText()).toBe('First');

    // Deep-cloned isolation on both feature params and geometry params
    expect(copiedLine.get('params')).toEqual({ side: 'right', meta: { tags: ['v2'] } });
    expect(copiedLine.get('params')).not.toBe(origLine.get('params'));
    expect(copiedLine.get('params').meta).not.toBe(origLine.get('params').meta);
    expect(copiedLine.get('params').meta.tags).not.toBe(origLine.get('params').meta.tags);
    expect(copiedLine.getGeometry()!.get('params').params).toEqual({ side: 'right', meta: { tags: ['v2'] } });
    expect(copiedLine.getGeometry()!.get('params').params).not.toBe(origLine.getGeometry()!.get('params').params);

    // Editing copy does not mutate original
    plot.store.update(copiedLine.getId()!, { params: { side: 'left', meta: { tags: ['copy-only'] } } });
    expect(origLine.get('params')).toEqual({ side: 'right', meta: { tags: ['v2'] } });
    expect(origLine.getGeometry()!.get('params').params).toEqual({ side: 'right', meta: { tags: ['v2'] } });

    // Copy remains protected against PlotStore.setStyle
    expect(plot.store.setStyle(copiedLine, new Style())).toBe(false);
    expect(plot.store.setStyle(copiedBadge, new Style())).toBe(false);
  });
});

describe('PlotUtils serialization round-trip and safe degradation', () => {
  test('round-trips managed-style latest params through getFeatures/addFeatures and exportScene/importScene', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());

    const off = plot.plotDraw.registry.register({
      type: 'RoundTripFront',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: { side: 'left', spacing: 24, meta: { level: 500 } },
      style: () => (feature) => {
        const p = feature.get('params') as Record<string, unknown> | undefined;
        return [
          new Style({
            renderer: () => undefined,
          }),
          new Style({
            text: new Text({ text: String(p?.label ?? '') }),
          }),
        ];
      },
      generate: (pts) => pts,
    });
    cleanups.push(off);

    const staticStyle = new Style({ stroke: new Stroke({ color: '#222222', width: 2 }) });
    plot.plotDraw.drawCoordinates(
      'RoundTripFront',
      [
        [0, 0],
        [20, 0],
      ],
      { name: '冷锋1', params: { side: 'left', label: 'Init', meta: { level: 500 } } },
    );
    plot.plotDraw.drawCoordinates(
      'RoundTripFront',
      [
        [0, 10],
        [20, 10],
      ],
      { style: staticStyle, params: { label: 'Static' } },
    );
    plot.plotDraw.drawCoordinates(
      'RoundTripFront',
      [
        [0, 20],
        [20, 20],
      ],
      { style: staticStyle },
    );

    const [managedFeat, staticFeat, legacyFeat] = plot.store.getAll();
    legacyFeat.set('markerManagedStyle', true);
    plot.store.update(managedFeat.getId()!, {
      params: { side: 'right', spacing: 36, label: 'Updated', meta: { level: 850 } },
    });

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const dumped = plot.plotUtils.getFeatures();
    expect(warn).not.toHaveBeenCalled();

    const dumpedManaged = dumped.find((f) => f.id === managedFeat.getId())!;
    const dumpedStatic = dumped.find((f) => f.id === staticFeat.getId())!;
    const dumpedLegacy = dumped.find((f) => f.id === legacyFeat.getId())!;

    expect(dumpedManaged.properties.style).toBeUndefined();
    expect(dumpedManaged.properties.params).toEqual({
      side: 'right',
      spacing: 36,
      label: 'Updated',
      meta: { level: 850 },
    });
    expect(dumpedLegacy.properties.style).toBeUndefined();
    expect(dumpedStatic.properties.style).toBeDefined();

    // Mutating dumped snapshot must not mutate live feature
    dumpedManaged.properties.params.meta.level = 100;
    expect(managedFeat.get('params').meta.level).toBe(850);
    dumpedManaged.properties.params.meta.level = 850;

    // Round-trip through addFeatures
    plot.plotUtils.removeAllFeatures();
    plot.plotUtils.addFeatures(dumped);
    const restoredManaged = plot.store.get(managedFeat.getId()!)!;
    const restoredStatic = plot.store.get(staticFeat.getId()!)!;

    expect(restoredManaged.get('managedStyle')).toBe(true);
    expect(typeof restoredManaged.getStyle()).toBe('function');
    expect(restoredManaged.get('params')).toEqual({
      side: 'right',
      spacing: 36,
      label: 'Updated',
      meta: { level: 850 },
    });
    expect(restoredManaged.getGeometry()!.get('params').params).toEqual({
      side: 'right',
      spacing: 36,
      label: 'Updated',
      meta: { level: 850 },
    });
    expect(plot.store.setStyle(restoredManaged, new Style())).toBe(false);

    expect(restoredStatic.get('managedStyle')).toBeFalsy();
    expect(plot.store.setStyle(restoredStatic, new Style({ stroke: new Stroke({ color: '#000', width: 5 }) }))).toBe(
      true,
    );

    // Round-trip through exportScene / importScene (excluding duplicate params in attributes)
    const scene = plot.exportScene(['name', 'params']);
    const sceneManaged = scene.features.find((f) => f.id === managedFeat.getId())!;
    expect(sceneManaged.properties.attributes).not.toHaveProperty('params');
    expect(sceneManaged.properties.style).toBeUndefined();
    expect(sceneManaged.properties.params).toEqual({
      side: 'right',
      spacing: 36,
      label: 'Updated',
      meta: { level: 850 },
    });

    plot.plotUtils.removeAllFeatures();
    plot.importScene(scene);
    const reimported = plot.store.get(managedFeat.getId()!)!;
    expect(reimported.get('managedStyle')).toBe(true);
    expect(reimported.get('params')).toEqual({
      side: 'right',
      spacing: 36,
      label: 'Updated',
      meta: { level: 850 },
    });
    expect(reimported.getGeometry()!.get('params').params).toEqual({
      side: 'right',
      spacing: 36,
      label: 'Updated',
      meta: { level: 850 },
    });
    warn.mockRestore();
  });

  test('safely degrades legacy PlotUtils style APIs on StyleFunction, custom renderer Style, Style[], and managed features without warning', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const makeLine = () =>
      new Feature(
        new LineString([
          [0, 0],
          [10, 0],
        ]),
      );

    const fnFeat = makeLine();
    const styleFn = () => new Style({ stroke: new Stroke({ color: '#2878c8', width: 4 }) });
    fnFeat.setStyle(styleFn);

    const rendererFeat = makeLine();
    const rendererStyle = new Style({ renderer: () => undefined });
    rendererFeat.setStyle(rendererStyle);

    const arrayRendererFeat = makeLine();
    const arrayStyles = [new Style({ renderer: () => undefined }), new Style({ text: new Text({ text: '70 kt' }) })];
    arrayRendererFeat.setStyle(arrayStyles);

    const hitOnlyRendererFeat = makeLine();
    const hitOnlyStyle = new Style({ hitDetectionRenderer: () => undefined });
    hitOnlyRendererFeat.setStyle(hitOnlyStyle);

    const managedStaticFeat = makeLine();
    const managedStaticStyle = new Style({
      fill: new Fill({ color: 'rgba(255, 0, 0, 0.5)' }),
      stroke: new Stroke({ color: '#ff0000', width: 2 }),
    });
    managedStaticFeat.set('managedStyle', true);
    managedStaticFeat.setStyle(managedStaticStyle);

    [fnFeat, rendererFeat, arrayRendererFeat, hitOnlyRendererFeat].forEach((feat) => {
      const before = feat.getStyle();
      expect(plot.plotUtils.getStyleCode(feat)).toBeUndefined();
      expect(() => plot.plotUtils.setBorderColor(feat, '#000000')).not.toThrow();
      expect(() => plot.plotUtils.setBorderWidth(feat, 8)).not.toThrow();
      expect(() => plot.plotUtils.setBackgroundColor(feat, '#00ff00')).not.toThrow();
      expect(() => plot.plotUtils.setOpacity(feat, 0.2)).not.toThrow();
      expect(feat.getStyle()).toBe(before);
    });

    // Managed static style feature is also protected from legacy mutators
    plot.plotUtils.setBorderColor(managedStaticFeat, '#000000');
    plot.plotUtils.setBorderWidth(managedStaticFeat, 9);
    plot.plotUtils.setBackgroundColor(managedStaticFeat, '#00ff00');
    plot.plotUtils.setOpacity(managedStaticFeat, 0.1);
    expect(managedStaticFeat.getStyle()).toBe(managedStaticStyle);

    // Non-managed partial styles safely skip missing fill/stroke while mutating existing ones
    const strokeOnly = makeLine();
    strokeOnly.setStyle(new Style({ stroke: new Stroke({ color: '#112233', width: 2 }) }));
    plot.plotUtils.setBackgroundColor(strokeOnly, '#ff0000');
    plot.plotUtils.setOpacity(strokeOnly, 0.5);
    plot.plotUtils.setBorderWidth(strokeOnly, 6);
    expect((strokeOnly.getStyle() as Style).getStroke()?.getWidth()).toBe(6);

    const fillOnly = makeLine();
    fillOnly.setStyle(new Style({ fill: new Fill({ color: 'rgba(10, 20, 30, 0.5)' }) }));
    plot.plotUtils.setBorderColor(fillOnly, '#ff0000');
    plot.plotUtils.setBorderWidth(fillOnly, 4);
    plot.plotUtils.setOpacity(fillOnly, 0.8);
    expect((fillOnly.getStyle() as Style).getFill()?.getColor()).toBe('rgba(10,20,30,0.8)');

    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  test('preserves standard Style[] serialization and keeps compound params synced across restore and drawHole', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    // Standard Style[] (no custom renderer) continues to serialize cleanly
    const multiStyleFeat = new Feature(
      new LineString([
        [0, 0],
        [10, 0],
      ]),
    );
    multiStyleFeat.setStyle([
      new Style({ stroke: new Stroke({ color: '#111111', width: 4 }) }),
      new Style({ stroke: new Stroke({ color: '#ffffff', width: 2 }) }),
    ]);
    const serializedArray = plot.plotUtils.getStyleCode(multiStyleFeat);
    expect(Array.isArray(serializedArray)).toBe(true);
    expect(serializedArray).toHaveLength(2);
    expect(warn).not.toHaveBeenCalled();

    // Compound MultiPolygon: draw -> scene round-trip -> drawHole -> getFeatures keeps updated parts
    const click = (x: number, y: number) => {
      const handler = plot.plotDraw.plot ? 'mapNextClickHandler' : 'mapFirstClickHandler';
      (plot.plotDraw as any)[handler]({ type: 'click', coordinate: [x, y], originalEvent: {} });
    };
    plot.plotDraw.activate('MultiPolygon');
    click(0, 0);
    click(20, 0);
    click(20, 20);
    click(0, 20);
    expect(plot.plotDraw.finish()).toBe(true);

    const scene1 = plot.exportScene([]);
    plot.plotUtils.removeAllFeatures();
    plot.importScene(scene1);
    const restoredPoly = plot.store.getAll()[0];
    expect(plot.plotDraw.drawHole(restoredPoly)).toBe(true);
    click(4, 4);
    click(10, 4);
    click(10, 10);
    expect(plot.plotDraw.finish()).toBe(true);

    const exportedAfterHole = plot.plotUtils.getFeatures();
    expect(exportedAfterHole[0].properties.params).toEqual({ parts: [[4, 3]] });

    // Undo restores parts to [[4]] on both feature and geometry
    expect(plot.history.undo()).toBe(true);
    expect(plot.plotUtils.getFeatures()[0].properties.params).toEqual({ parts: [[4]] });

    warn.mockRestore();
  });
});
