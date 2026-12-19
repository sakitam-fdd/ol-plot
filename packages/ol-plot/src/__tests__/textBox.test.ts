import { afterEach, describe, expect, test, vi } from 'vitest';
import Collection from 'ol/Collection';
import OlMap from 'ol/Map';
import View from 'ol/View';
import DragPan from 'ol/interaction/DragPan';
import Plot, { PlotTypes } from '../index';
import PlotTextBox from '../geometry/Text/PlotTextBox';
import { getStyle } from '../utils/domUtils';

function createMockElement(tagName = 'div', dims: { width?: number; height?: number } = {}) {
  const listeners = new Map<string, Set<(...args: any[]) => void>>();
  const attrs = new Map<string, string>();
  const children: any[] = [];
  const el: any = {
    nodeType: 1,
    nodeName: tagName.toUpperCase(),
    tagName: tagName.toUpperCase(),
    type: '',
    id: '',
    className: '',
    title: '',
    value: '',
    textContent: '',
    selectionStart: 0,
    selectionEnd: 0,
    offsetWidth: dims.width ?? 0,
    offsetHeight: dims.height ?? 0,
    style: {
      setProperty(k: string, v: string) {
        (this as any)[k] = v;
      },
      getPropertyValue(k: string) {
        return (this as any)[k] || '';
      },
    } as Record<string, any>,
    children,
    get childNodes() {
      return children;
    },
    parentNode: null as any,
    getBoundingClientRect() {
      const w = el.offsetWidth || parseFloat(el.style.width) || 120;
      const h = el.offsetHeight || parseFloat(el.style.height) || 80;
      return { left: 100, top: 100, right: 100 + w, bottom: 100 + h, width: w, height: h };
    },
    appendChild(child: any) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild?.(child);
      }
      child.parentNode = el;
      children.push(child);
      return child;
    },
    insertBefore(child: any, ref: any) {
      if (child.parentNode && child.parentNode !== el) {
        child.parentNode.removeChild?.(child);
      }
      child.parentNode = el;
      const idx = ref ? children.indexOf(ref) : -1;
      if (idx >= 0) children.splice(idx, 0, child);
      else children.push(child);
      return child;
    },
    removeChild(child: any) {
      const idx = children.indexOf(child);
      if (idx >= 0) {
        children.splice(idx, 1);
        child.parentNode = null;
      }
      return child;
    },
    append(...nodes: any[]) {
      nodes.forEach((n) => this.appendChild(n));
    },
    remove() {
      el.parentNode?.removeChild?.(el);
    },
    setAttribute(name: string, val: string) {
      attrs.set(name, String(val));
      if (name === 'id') el.id = String(val);
    },
    getAttribute(name: string) {
      return attrs.get(name) ?? null;
    },
    addEventListener(type: string, fn: (...args: any[]) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(fn);
    },
    removeEventListener(type: string, fn: (...args: any[]) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, event: any = {}) {
      const ev = {
        type,
        button: 0,
        target: el,
        currentTarget: el,
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
        stopImmediatePropagation: vi.fn(),
        ...event,
      };
      Array.from(listeners.get(type) ?? []).forEach((fn) => fn(ev));
      return ev;
    },
    querySelectorAll(selector: string) {
      const out: any[] = [];
      const cls = selector.startsWith('.') ? selector.slice(1) : '';
      const walk = (node: any) => {
        (node.children || []).forEach((child: any) => {
          if (
            cls &&
            String(child.className || '')
              .split(/\s+/)
              .includes(cls)
          )
            out.push(child);
          walk(child);
        });
      };
      walk(el);
      return out;
    },
  };
  return el;
}

const cleanups: Array<() => void> = [];

function createHarness(options: { offsetWidth?: number; offsetHeight?: number; selectionRangeCount?: number } = {}) {
  const windowListeners = new Map<string, Set<(...args: any[]) => void>>();
  const mapListeners = new Map<string, Set<(...args: any[]) => void>>();

  const stubDocument: any = {
    body: createMockElement('body'),
    createElement: (tag: string) =>
      createMockElement(
        tag,
        tag.toLowerCase() === 'textarea' ? { width: options.offsetWidth ?? 0, height: options.offsetHeight ?? 0 } : {},
      ),
    getElementById: () => null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    defaultView: {
      getComputedStyle: () => ({}),
    },
  };

  const stubWindow: any = {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    getComputedStyle: () => ({}),
    getSelection: () => ({
      rangeCount: options.selectionRangeCount ?? 0,
      getRangeAt: () => ({ collapsed: true }),
    }),
    addEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      if (!windowListeners.has(type)) windowListeners.set(type, new Set());
      windowListeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      windowListeners.get(type)?.delete(fn);
    }),
    dispatch(type: string, event: any = {}) {
      const ev = { type, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...event };
      Array.from(windowListeners.get(type) ?? []).forEach((fn) => fn(ev));
      return ev;
    },
  };

  vi.stubGlobal('document', stubDocument);
  vi.stubGlobal('window', stubWindow);
  vi.stubGlobal('navigator', { maxTouchPoints: 0 });

  const dragPan = new DragPan();
  const interactions = new Collection<any>([dragPan]);
  const layers = new Collection<any>();
  const overlays = new Collection<any>();
  const overlayContainer = createMockElement('div');
  const overlayContainerStopEvent = createMockElement('div');
  const viewport = createMockElement('div');
  const target = createMockElement('div');
  const view = new View({ projection: 'EPSG:3857', center: [0, 0], zoom: 4 });

  const map = Object.assign(Object.create(OlMap.prototype), {
    addInteraction: vi.fn((i) => interactions.push(i)),
    removeInteraction: vi.fn((i) => interactions.remove(i)),
    getInteractions: vi.fn(() => interactions),
    addLayer: vi.fn((l) => layers.push(l)),
    removeLayer: vi.fn((l) => layers.remove(l)),
    getLayers: vi.fn(() => layers),
    addOverlay: vi.fn((ov: any) => {
      overlays.push(ov);
      ov.setMap(map);
    }),
    removeOverlay: vi.fn((ov: any) => {
      overlays.remove(ov);
      ov.setMap(null);
    }),
    getOverlays: vi.fn(() => overlays),
    getOverlayById: vi.fn((id: any) => overlays.getArray().find((ov: any) => ov.getId?.() === id) || null),
    getOverlayContainer: vi.fn(() => overlayContainer),
    getOverlayContainerStopEvent: vi.fn(() => overlayContainerStopEvent),
    getViewport: vi.fn(() => viewport),
    getTargetElement: vi.fn(() => target),
    getView: vi.fn(() => view),
    getSize: vi.fn(() => [800, 600]),
    render: vi.fn(),
    getEventPixel: vi.fn((e: any) => [e?.clientX ?? 0, e?.clientY ?? 0]),
    getEventCoordinate: vi.fn((e: any) => [(e?.clientX ?? 0) * 100, (e?.clientY ?? 0) * 100]),
    getPixelFromCoordinate: vi.fn((coord: number[]) => [coord[0] / 100, coord[1] / 100]),
    getCoordinateFromPixel: vi.fn((px: number[]) => [px[0] * 100, px[1] * 100]),
    on: vi.fn((type: string, fn: (...args: any[]) => void) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    }),
    un: vi.fn((type: string, fn: (...args: any[]) => void) => {
      mapListeners.get(type)?.delete(fn);
    }),
    addEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      if (!mapListeners.has(type)) mapListeners.set(type, new Set());
      mapListeners.get(type)!.add(fn);
    }),
    removeEventListener: vi.fn((type: string, fn: (...args: any[]) => void) => {
      mapListeners.get(type)?.delete(fn);
    }),
    dispatchMap(type: string, event: any = {}) {
      Array.from(mapListeners.get(type) ?? []).forEach((fn) => fn(event));
    },
  }) as OlMap & { dispatchMap: (type: string, event?: any) => void };

  const plot = new Plot(map, { historyLimit: 20 });
  cleanups.push(() => plot.destroy());

  return { plot, map, dragPan, stubWindow };
}

afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('domUtils.getStyle & PlotTextBox sizing, dragging, and serialization', () => {
  test('domUtils.getStyle returns inline style before falling back to computed style', () => {
    const el = createMockElement('textarea');
    el.style.background = 'rgb(255, 255, 255)';
    el.style.width = '180px';
    vi.stubGlobal('document', {
      defaultView: {
        getComputedStyle: () => ({ background: '', width: '', color: 'rgb(1, 5, 0)' }),
      },
    });

    expect(getStyle(el, 'background')).toBe('rgb(255, 255, 255)');
    expect(getStyle(el, 'width')).toBe('180px');
    expect(getStyle(el, 'color')).toBe('rgb(1, 5, 0)');
  });

  test('PlotTextBox preserves drawn height via minHeight and clamps resize dimensions', () => {
    const { plot, map } = createHarness({ offsetWidth: 160, offsetHeight: 120 });
    const box = new PlotTextBox(
      {
        id: 'tb-height',
        position: [10000, 10000],
        width: 160,
        height: 120,
        value: '',
        style: { width: '160px', height: '120px' },
      },
      plot,
    );
    map.addOverlay(box);

    const textarea = box.getTextAreaFromContent_() as any;
    expect(textarea.style.width).toBe('160px');
    expect(textarea.style.height).toBe('120px');
    expect(textarea.style.minHeight).toBe('120px');

    // Explicit setStyle height updates minHeight too
    box.setStyle({ height: '150px' });
    expect(textarea.style.minHeight).toBe('150px');

    // Mouse resize updates width, height, and minHeight and clamps negative drag to >= 40x24
    const root = (box as any).element;
    const resizeBtn = root.querySelectorAll('.ol-plot-text-editor-resize')[0];
    resizeBtn.dispatch('mousedown', { clientX: 200, clientY: 200 });
    map.dispatchMap('pointermove', { pixel: [215, 210] });
    expect(textarea.style.width).toBe('190px');
    expect(textarea.style.height).toBe('140px');
    expect(textarea.style.minHeight).toBe('140px');

    // Aggressive negative drag clamps cleanly instead of going <= 0
    map.dispatchMap('pointermove', { pixel: [50, 50] });
    expect(textarea.style.width).toBe('40px');
    expect(textarea.style.height).toBe('24px');
    expect(textarea.style.minHeight).toBe('24px');

    // Keyboard resize also syncs minHeight
    textarea.offsetWidth = 80;
    textarea.offsetHeight = 50;
    resizeBtn.dispatch('keydown', { key: 'ArrowDown' });
    expect(textarea.style.height).toBe('60px');
    expect(textarea.style.minHeight).toBe('60px');
  });

  test('PlotTextBox desktop drag works when window.getSelection().rangeCount is 0 and respects text selection', () => {
    vi.useFakeTimers();
    const { plot, map, dragPan, stubWindow } = createHarness({
      offsetWidth: 160,
      offsetHeight: 120,
      selectionRangeCount: 0,
    });
    const box = new PlotTextBox(
      {
        id: 'tb-drag',
        position: [15000, 15000],
        width: 160,
        height: 120,
        value: 'Hello world',
        style: { width: '160px', height: '120px' },
      },
      plot,
    );
    map.addOverlay(box);
    const textarea = box.getTextAreaFromContent_() as any;

    // 1. No text selected inside textarea -> isMoveModel() is true even though window.getSelection().rangeCount === 0
    textarea.selectionStart = 2;
    textarea.selectionEnd = 2;
    expect(box.isMoveModel()).toBe(true);

    // 2. Prior click on textarea sets isClick_ = true, then subsequent mousedown resets it and allows 300ms hold drag
    textarea.dispatch('focus');
    textarea.dispatch('click', { target: textarea });
    textarea.dispatch('mousedown', { button: 0, clientX: 160, clientY: 160 });
    vi.advanceTimersByTime(300);

    expect(dragPan.getActive()).toBe(false);
    stubWindow.dispatch('mousemove', { clientX: 210, clientY: 190 });
    // Center started at pixel [150, 150]; down at [160, 160] -> offset [-10, -10]; move to [210, 190] -> pixel [200, 180]
    expect(box.getPosition()).toEqual([20000, 18000]);

    stubWindow.dispatch('mouseup', { clientX: 210, clientY: 190 });
    expect(dragPan.getActive()).toBe(true);

    // Undo restores previous position
    expect(plot.history.undo()).toBe(true);
    expect(box.getPosition()).toEqual([15000, 15000]);

    // 3. When text inside textarea is selected, isMoveModel() returns false so text selection is never hijacked
    textarea.selectionStart = 0;
    textarea.selectionEnd = 5;
    expect(box.isMoveModel()).toBe(false);
    textarea.dispatch('mousedown', { button: 0, clientX: 150, clientY: 150 });
    vi.advanceTimersByTime(350);
    stubWindow.dispatch('mousemove', { clientX: 240, clientY: 240 });
    expect(box.getPosition()).toEqual([15000, 15000]);
    expect(dragPan.getActive()).toBe(true);

    // 4. Edge drag near border starts immediately without waiting 300ms
    textarea.selectionStart = 0;
    textarea.selectionEnd = 0;
    // rect is left=100, top=100 -> clientY=102 is within 6px top edge band
    textarea.dispatch('mousedown', { button: 0, clientX: 140, clientY: 102 });
    stubWindow.dispatch('mousemove', { clientX: 160, clientY: 122 });
    expect(dragPan.getActive()).toBe(false);
    // Moved +20px X, +20px Y from initial pixel [150, 150] -> [170, 170] -> [17000, 17000]
    expect(box.getPosition()).toEqual([17000, 17000]);
    stubWindow.dispatch('mouseup', { clientX: 160, clientY: 122 });
    expect(dragPan.getActive()).toBe(true);
  });

  test('PlotTextBox offscreen getWidth/getHeight fallback and lossless preservePlotMeta GeoJSON round-trip', () => {
    const { plot, map } = createHarness({ offsetWidth: 0, offsetHeight: 0 });
    const box = new PlotTextBox(
      {
        id: 'tb-roundtrip',
        position: [120000, 240000],
        width: 185,
        height: 95,
        value: '前线指挥所',
        style: { width: '185px', height: '95px', background: 'rgb(255, 255, 255)' },
      },
      plot,
    );
    map.addOverlay(box);

    // Even with offsetWidth/offsetHeight === 0, dimensions and inline style survive getFeatures()
    expect(box.getWidth()).toBe(185);
    expect(box.getHeight()).toBe(95);
    const snapshot = plot.plotUtils.getFeatures();
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0].properties.width).toBe(185);
    expect(snapshot[0].properties.height).toBe(95);
    expect(snapshot[0].properties.style.width).toBe('185px');
    expect(snapshot[0].properties.style.height).toBe('95px');

    // Plain exportGeoJSON keeps standard Point without _olPlot
    const plainFc = plot.exportGeoJSON();
    expect(plainFc.features).toHaveLength(1);
    expect(plainFc.features[0].geometry.type).toBe('Point');
    expect((plainFc.features[0].properties as any)._olPlot).toBeUndefined();
    expect((plainFc.features[0].properties as any).label).toBe('前线指挥所');

    // preservePlotMeta: true exports _olPlot metadata and restores a real PlotTextBox overlay
    const metaFc = plot.exportGeoJSON({ preservePlotMeta: true });
    expect((metaFc.features[0].properties as any).plotType).toBe(PlotTypes.TEXTAREA);
    expect((metaFc.features[0].properties as any)._olPlot).toMatchObject({
      plotType: PlotTypes.TEXTAREA,
      width: 185,
      height: 95,
      value: '前线指挥所',
    });

    plot.plotUtils.removeAllFeatures();
    expect(map.getOverlays().getArray()).toHaveLength(0);

    plot.importGeoJSON(JSON.parse(JSON.stringify(metaFc)), { preservePlotMeta: true });
    const restoredOverlays = map.getOverlays().getArray();
    expect(restoredOverlays).toHaveLength(1);
    const restored = restoredOverlays[0] as PlotTextBox;
    expect(restored).toBeInstanceOf(PlotTextBox);
    expect(restored.getId()).toBe('tb-roundtrip');
    expect(restored.getValue()).toBe('前线指挥所');
    expect(restored.getWidth()).toBe(185);
    expect(restored.getHeight()).toBe(95);
    const restoredPos = restored.getPosition()!;
    expect(restoredPos[0]).toBeCloseTo(120000, 1);
    expect(restoredPos[1]).toBeCloseTo(240000, 1);
    // Vector store was NOT polluted with a Point feature
    expect(plot.store.getAll()).toHaveLength(0);
  });
});
