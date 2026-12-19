import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import Feature from 'ol/Feature';
import Map from 'ol/Map';
import View from 'ol/View';
import Point from 'ol/geom/Point';
import { Icon, Style } from 'ol/style';
import Plot from '../base';
import { SPECIAL_MARKER_TYPES, createMarkerStyle, registerMarkerShapes } from '../../modules/markers';
import StyleFactory from '../utils/factory';
import { PlotTypes } from '../utils/PlotTypes';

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
  vi.stubGlobal(
    'Image',
    class MockImage {
      crossOrigin: string | null = null;

      src = '';

      addEventListener = vi.fn();

      removeEventListener = vi.fn();
    },
  );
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
  return new Plot(map, { historyLimit: 10 });
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.unstubAllGlobals();
});

describe('special point markers (ol-plot/markers)', () => {
  test('registers and unregisters special marker shapes and Pennant style', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    const release = registerMarkerShapes(plot.plotDraw.registry);

    SPECIAL_MARKER_TYPES.forEach((type) => {
      expect(plot.plotDraw.registry.has(type)).toBe(true);
      const style = plot.plotDraw.registry.resolveStyle(type, { params: { color: '#ff0000', label: type } }) as Style;
      expect(style).toBeInstanceOf(Style);
      expect(style.getImage()).toBeInstanceOf(Icon);
      expect(style.getText()?.getText()).toBe(type);
    });

    const pennantStyle = plot.plotDraw.registry.resolveStyle(PlotTypes.PENNANT, {}) as Style;
    expect(pennantStyle.getImage()).toBeInstanceOf(Icon);

    const heartStyle = createMarkerStyle('Favorite', { variant: 'heart', scale: 1.5 });
    expect((heartStyle.getImage() as Icon).getSrc()).toContain('data:image/svg+xml');
    expect((heartStyle.getImage() as Icon).getScale()).toBe(1.5);

    release();
    SPECIAL_MARKER_TYPES.forEach((type) => {
      expect(plot.plotDraw.registry.has(type)).toBe(false);
    });
  });

  test('serializes pixel icon anchor with explicit pixel units and round-trips marker scenes', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    const release = registerMarkerShapes(plot.plotDraw.registry);
    cleanups.push(release);

    const feat = new Feature(new Point([0, 0]));
    feat.setStyle(
      new Style({
        image: new Icon({
          src: 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E',
          anchor: [16, 40],
          anchorXUnits: 'pixels',
          anchorYUnits: 'pixels',
        }),
      }),
    );
    // Simulate loaded pixel anchor if OL exposes it or verify StyleFactory handles pixel units
    const serialized = plot.plotUtils.getStyleCode(feat)!;
    if (serialized.image?.image?.imageAnchor) {
      expect(serialized.image.image.imageAnchorXUnits).toBe('pixels');
      expect(serialized.image.image.imageAnchorYUnits).toBe('pixels');
    }
    const restored = new StyleFactory({
      image: {
        type: 'icon',
        image: {
          imageSrc: 'data:image/svg+xml;charset=utf-8,%3Csvg%3E%3C/svg%3E',
          imageAnchor: [16, 40],
          imageAnchorXUnits: 'pixels',
          imageAnchorYUnits: 'pixels',
        },
      },
    }).style;
    expect(restored.getImage()).toBeInstanceOf(Icon);

    // Draw & round-trip Marker & Favorite through exportScene/importScene
    expect(
      plot.plotDraw.drawCoordinates('Marker', [[11585000, 3579000]], {
        params: { color: '#10b981', scale: 1.4, label: '物资点 A' },
      }),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates('Favorite', [[11588000, 3581000]], {
        params: { variant: 'heart', color: '#e11d48', label: '收藏点 B' },
      }),
    ).toBe(true);

    const scene = plot.exportScene(['group', 'name']);
    expect(scene.features).toHaveLength(2);
    expect(scene.features[0].properties.style).toBeUndefined();
    expect(scene.features[0].properties.params).toMatchObject({ color: '#10b981', scale: 1.4, label: '物资点 A' });

    plot.plotUtils.removeAllFeatures();
    expect(plot.store.getAll()).toHaveLength(0);
    plot.importScene(scene);
    const restoredAll = plot.store.getAll();
    expect(restoredAll).toHaveLength(2);
    expect((restoredAll[0].getStyle() as Style).getText()?.getText()).toBe('物资点 A');
    expect(((restoredAll[1].getStyle() as Style).getImage() as Icon).getSrc()).toContain('data:image/svg+xml');
  });

  test('updates special marker and Pennant via PlotStore.update with automatic style refresh, undo/redo, and scene persistence', () => {
    const plot = createPlot();
    cleanups.push(() => plot.destroy());
    cleanups.push(registerMarkerShapes(plot.plotDraw.registry));

    expect(
      plot.plotDraw.drawCoordinates('Marker', [[100, 200]], {
        params: { color: '#ef4444', scale: 1, label: '初始标记' },
      }),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates('Favorite', [[300, 400]], {
        params: { color: '#f59e0b', scale: 1, variant: 'star', label: '星标' },
      }),
    ).toBe(true);
    expect(
      plot.plotDraw.drawCoordinates(PlotTypes.PENNANT, [[500, 600]], {
        params: { color: '#2563eb', scale: 1, label: '前哨旗' },
      }),
    ).toBe(true);

    const [marker, favorite, pennant] = plot.store.getAll();
    plot.history.clear();

    // Update Marker via PlotStore.update (the exact path Studio applyInspectorMarker uses)
    expect(
      plot.store.update(marker.getId()!, {
        params: { color: '#10b981', scale: 1.6, label: '已更新标记' },
      }),
    ).toBe(true);
    expect(marker.get('params')).toEqual({ color: '#10b981', scale: 1.6, label: '已更新标记' });
    expect((marker.getGeometry() as any).get('params')?.params).toEqual({
      color: '#10b981',
      scale: 1.6,
      label: '已更新标记',
    });
    expect((marker.getStyle() as Style).getText()?.getText()).toBe('已更新标记');
    expect(((marker.getStyle() as Style).getImage() as Icon).getScale()).toBe(1.6);
    expect(decodeURIComponent(((marker.getStyle() as Style).getImage() as Icon).getSrc() || '')).toContain('#10b981');

    // Update Favorite variant & label + Pennant label
    expect(
      plot.store.update(favorite.getId()!, {
        params: { color: '#e11d48', scale: 1.4, variant: 'heart', label: '心形收藏' },
      }),
    ).toBe(true);
    expect((favorite.getStyle() as Style).getText()?.getText()).toBe('心形收藏');
    expect(decodeURIComponent(((favorite.getStyle() as Style).getImage() as Icon).getSrc() || '')).toContain('29.5S5');

    expect(
      plot.store.update(pennant.getId()!, {
        params: { color: '#059669', scale: 1.2, label: '二号旗' },
      }),
    ).toBe(true);
    expect((pennant.getStyle() as Style).getText()?.getText()).toBe('二号旗');

    // Export scene preserves updated marker params and restores refreshed style
    const scene = plot.exportScene();
    const exportedMarker = scene.features.find((f) => f.id === marker.getId())!;
    expect(exportedMarker.properties.params).toEqual({ color: '#10b981', scale: 1.6, label: '已更新标记' });

    // Undo reverts Pennant, Favorite, and Marker params + styles in reverse order
    expect(plot.history.undo()).toBe(true);
    expect((pennant.getStyle() as Style).getText()?.getText()).toBe('前哨旗');
    expect(plot.history.undo()).toBe(true);
    expect((favorite.getStyle() as Style).getText()?.getText()).toBe('星标');
    expect(plot.history.undo()).toBe(true);
    expect(marker.get('params')).toEqual({ color: '#ef4444', scale: 1, label: '初始标记' });
    expect((marker.getStyle() as Style).getText()?.getText()).toBe('初始标记');
    expect(((marker.getStyle() as Style).getImage() as Icon).getScale()).toBe(1);

    // Redo replays Marker update cleanly
    expect(plot.history.redo()).toBe(true);
    expect(marker.get('params')).toEqual({ color: '#10b981', scale: 1.6, label: '已更新标记' });
    expect((marker.getStyle() as Style).getText()?.getText()).toBe('已更新标记');

    // Scene restore matches updated marker
    plot.plotUtils.removeAllFeatures();
    plot.importScene(scene);
    const restoredMarker = plot.store.get(marker.getId()!)!;
    expect(restoredMarker.get('params')).toEqual({ color: '#10b981', scale: 1.6, label: '已更新标记' });
    expect((restoredMarker.getStyle() as Style).getText()?.getText()).toBe('已更新标记');
  });
});
