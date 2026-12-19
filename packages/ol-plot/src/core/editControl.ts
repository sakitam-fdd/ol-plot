import type Feature from 'ol/Feature';
import { boundingExtent, containsExtent } from 'ol/extent';
import { Style } from 'ol/style';
import type Plot from '../base';
import type { Coordinate } from '../types';
import { isManagedStyle } from './managedParams';
import { UNIFORM_SCALE_PLOT_TYPES } from '../geometry/oriented';

export type EditControlEvent =
  | { type: 'selectionChange'; features: Feature[] }
  | {
      type: 'transformStart' | 'transformEnd' | 'transformCancel';
      operation: 'rotate' | 'scale';
      features: Feature[];
      value: number;
    };

export interface EditControlOptions {
  color?: string;
  size?: number;
  labels?: Partial<Record<'rotate' | 'scale' | 'pivot', string>>;
  renderHandle?: (button: HTMLButtonElement, role: 'rotate' | 'scale' | 'pivot') => void;
  formatStatus?: (message: string) => string;
  allow?: Partial<Record<'rotate' | 'scale' | 'remove' | 'pivot', boolean>>;
  selectionMode?: 'extent' | 'intersects' | 'contains';
  rotationRange?: [number, number];
  sizeRange?: [number, number];
  scaleAxis?: 'x' | 'y' | 'both';
  onEvent?: (event: EditControlEvent) => void;

  onStatus?: (text: string) => void;
  onSelection?: (available: boolean) => void;
  onReset?: () => void;
}

export function mountEditControl(plot: Plot, options: EditControlOptions, detach: () => void) {
  const map = plot.plotDraw.map;
  [options.rotationRange, options.sizeRange].forEach((range) => {
    if (range && (!range.every(Number.isFinite) || range[0] > range[1])) throw new RangeError('Invalid edit range');
  });
  if (options.sizeRange && options.sizeRange[0] <= 0) throw new RangeError('Positive dimensions required');
  let destroyed = false;
  let available = false;
  const status = {
    set value(text: string) {
      options.onStatus?.(options.formatStatus?.(text) ?? text);
    },
  };
  function updateSelection(next: boolean) {
    if (next !== available) {
      available = next;
      options.onSelection?.(next);
    }
  }
  const viewport = map.getViewport();
  const selected = () => plot.store.getSelected().filter((f) => !f.get('locked'));
  function layer(cls: string) {
    const el = document.createElement('div');
    el.className = cls;
    el.hidden = true;
    viewport.append(el);
    return el;
  }
  const box = layer('ol-plot-selection-frame');
  if (options.color) box.style.borderColor = options.color;
  let rotateHandle!: HTMLButtonElement;
  let scaleHandle!: HTMLButtonElement;
  function styleHandle(button: HTMLButtonElement, role: 'rotate' | 'scale' | 'pivot') {
    if (options.size && Number.isFinite(options.size)) {
      const size = Math.max(24, options.size);
      Object.assign(button.style, { width: `${size}px`, height: `${size}px` });
      if (role !== 'pivot') {
        button.style.right = `${-size / 2}px`;
        button.style[role === 'rotate' ? 'top' : 'bottom'] = `${-size - 3}px`;
      }
    }
    if (options.color) button.style.backgroundColor = options.color;
    button.title = options.labels?.[role] ?? button.title;
    button.setAttribute('aria-label', button.title);
    button.disabled = options.allow?.[role] === false;
    options.renderHandle?.(button, role);
  }
  const shield = layer('ol-plot-selection-mask');
  const outline = document.createElement('canvas');
  outline.style.cssText = 'position:absolute;pointer-events:none';
  outline.hidden = true;
  box.append(outline);
  function preview(rotate: boolean) {
    if (!outline.hidden) return;
    [outline.width, outline.height] = map.getSize()!;
    outline.style.left = `${-box.offsetLeft}px`;
    outline.style.top = `${-box.offsetTop}px`;
    const ctx = outline.getContext('2d')!;
    ctx.strokeStyle = options.color ?? '#116aff';
    ctx.lineWidth = 2;
    const path = (coords: number[][]) => {
      ctx.beginPath();
      coords.forEach((p, i) => {
        const [x, y] = map.getPixelFromCoordinate(p);
        if (i) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      });
      ctx.stroke();
    };
    selected().forEach((f) => {
      const g = f.getGeometry() as import('ol/geom/LineString.js').default & { getPlotType: () => string };
      if (rotate ? !isRotatable(f) : !isScalable(f)) return;
      const type: string = g.getType();
      const coords = g.getCoordinates();
      if (type === 'Point') {
        const [px, py] = map.getPixelFromCoordinate(coords as unknown as number[]);
        ctx.beginPath();
        ctx.arc(px, py, 9, 0, Math.PI * 2);
        ctx.moveTo(px, py - 9);
        ctx.lineTo(px, py - 16);
        ctx.stroke();
      } else if (type === 'LineString') path(coords);
      else if (type === 'Polygon' || type === 'MultiLineString') (coords as unknown as number[][][]).forEach(path);
      else if (type === 'MultiPolygon') (coords as unknown as number[][][][]).forEach((poly) => poly.forEach(path));
    });
    outline.hidden = false;
  }
  const pivot = document.createElement('button');
  pivot.className = 'ol-plot-pivot';
  pivot.type = 'button';
  pivot.textContent = '⊕';
  pivot.title = '拖动中心，键盘方向键微调，Enter 复位';
  styleHandle(pivot, 'pivot');
  box.append(pivot);
  let anchor: number[] | undefined;
  const centerPixel = () =>
    anchor
      ? map.getPixelFromCoordinate(anchor)
      : [box.offsetLeft + box.offsetWidth / 2, box.offsetTop + box.offsetHeight / 2];
  function positionPivot() {
    const [x, y] = centerPixel();
    pivot.style.left = `${x - box.offsetLeft}px`;
    pivot.style.top = `${y - box.offsetTop}px`;
  }
  drag(pivot, (_, b) => {
    anchor = map.getCoordinateFromPixel(b);
    positionPivot();
  });
  pivot.onkeydown = (e) => {
    const [x, y] = centerPixel();
    if (e.key === 'Enter') anchor = undefined;
    else if (e.key.startsWith('Arrow'))
      anchor = map.getCoordinateFromPixel([
        x + 5 * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')),
        y + 5 * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')),
      ]);
    else return;
    e.preventDefault();
    e.stopPropagation();
    positionPivot();
  };
  function frame(bounds: number[]) {
    let [left, top, right, bottom] = bounds;
    const w = right - left;
    const h = bottom - top;
    if (w < 28) {
      const cx = (left + right) / 2;
      left = cx - 14;
      right = cx + 14;
    }
    if (h < 28) {
      const cy = (top + bottom) / 2;
      top = cy - 14;
      bottom = cy + 14;
    }
    Object.assign(box.style, {
      left: `${left}px`,
      top: `${top}px`,
      width: `${right - left}px`,
      height: `${bottom - top}px`,
    });
    box.hidden = false;
  }
  function hasEditablePointStyle(f: Feature) {
    if (f.get('annotation')) return false;
    if (isManagedStyle(f)) return true;
    const style = f.getStyle() ?? plot.plotUtils.getBaseStyle(f);
    const list = Array.isArray(style) ? style : [style];
    return list.some((item) => {
      if (!(item instanceof Style)) return false;
      const hasRenderer =
        (typeof item.getRenderer === 'function' && Boolean(item.getRenderer())) ||
        (typeof item.getHitDetectionRenderer === 'function' && Boolean(item.getHitDetectionRenderer()));
      if (hasRenderer) return false;
      const image = item.getImage();
      return Boolean(image && typeof image.setRotation === 'function' && typeof image.setScale === 'function');
    });
  }
  function isRotatable(f: Feature) {
    const g = f.getGeometry() as import('ol/geom/LineString.js').default & { getPlotType?: () => string };
    const caps = g?.get?.('capabilities');
    if (caps?.rotatable === false) return false;
    if (g?.getType?.() === 'Point') {
      if (f.get('annotation')) return false;
      if (caps?.rotatable === true) return true;
      return hasEditablePointStyle(f);
    }
    return true;
  }
  function isScalable(f: Feature) {
    const g = f.getGeometry() as import('ol/geom/LineString.js').default & { getPlotType?: () => string };
    const caps = g?.get?.('capabilities');
    if (caps?.scalable === false) return false;
    if (g?.getType?.() === 'Point') {
      if (f.get('annotation')) return false;
      if (caps?.scalable === true) return true;
      return hasEditablePointStyle(f);
    }
    return true;
  }
  function isUniformScaleOnly(f: Feature) {
    const g = f.getGeometry() as import('ol/geom/LineString.js').default & { getPlotType?: () => string };
    if (!g) return false;
    return g.getType() === 'Point' || UNIFORM_SCALE_PLOT_TYPES.has(String(g.getPlotType?.() || ''));
  }
  function effectiveScaleAxis(): 'x' | 'y' | 'both' {
    const axis = options.scaleAxis ?? 'both';
    if (axis === 'both') return 'both';
    const items = selected();
    return items.length > 0 && items.every(isUniformScaleOnly) ? 'both' : axis;
  }
  function refresh() {
    if (!shield.hidden || destroyed || !map.isRendered()) return;
    const items = selected();
    const pixels = items.flatMap((f) => {
      const [x, y, X, Y] = f.getGeometry()!.getExtent();
      return [
        [x, y],
        [X, y],
        [x, Y],
        [X, Y],
      ].map((p) => map.getPixelFromCoordinate(p));
    });
    updateSelection(pixels.length > 0);
    if (!pixels.length) box.hidden = true;
    else {
      const canRotate = items.length > 1 || isRotatable(items[0]);
      const canScale = items.length > 1 || isScalable(items[0]);
      rotateHandle.hidden = !canRotate;
      scaleHandle.hidden = !canScale;
      pivot.hidden = !canRotate && !canScale;
      frame(boundingExtent(pixels));
      positionPivot();
    }
  }
  let pending: { operation: 'rotate' | 'scale'; features: Feature[]; value: number } | undefined;
  function begin(rotate: boolean, value: number) {
    if (pending) return;
    pending = { operation: rotate ? 'rotate' : 'scale', features: selected(), value };
    options.onEvent?.({ type: 'transformStart', ...pending });
  }
  function finish(cancel: boolean, value?: number) {
    const current = pending;
    pending = undefined;
    if (current)
      options.onEvent?.({
        ...current,
        type: cancel ? 'transformCancel' : 'transformEnd',
        value: value ?? current.value,
      });
  }
  let generation = 0;
  function clear() {
    generation++;
    finish(true);
    shield.hidden = true;
    anchor = undefined;
    outline.hidden = true;
    box.style.transform = '';
    plot.store.select([]);
    updateSelection(false);
    box.hidden = true;
    status.value = '';
  }
  function constrain(rotate: boolean, input: number) {
    let angle = ((((input + 180) % 360) + 360) % 360) - 180;
    if (input === 180) angle = 180;
    if (rotate)
      return options.rotationRange
        ? Math.max(options.rotationRange[0], Math.min(options.rotationRange[1], angle))
        : angle;
    if (!options.sizeRange) return input;
    const axis = effectiveScaleAxis();
    const dimensions = [box.offsetWidth, box.offsetHeight].filter((d, i) => d > 0 && axis !== (i ? 'x' : 'y'));
    const min = options.sizeRange[0] / Math.min(...dimensions);
    const max = options.sizeRange[1] / Math.max(...dimensions);
    return min > max ? 1 : Math.max(min, Math.min(max, input));
  }
  function transform(rotate: boolean, value: number) {
    refresh();
    if (
      box.hidden ||
      !shield.hidden ||
      options.allow?.[rotate ? 'rotate' : 'scale'] === false ||
      !Number.isFinite(value) ||
      (!rotate && value <= 0)
    ) {
      finish(true);
      return;
    }
    value = constrain(rotate, value);
    begin(rotate, value);
    if (!pending || destroyed) return;
    const center = map.getCoordinateFromPixel(centerPixel()) as Coordinate;
    let count = 0;
    plot.history.transaction(() => {
      selected().forEach((feature) => {
        plot.plotEdit.activate(feature);
        if (
          plot.plotEdit.activePlot === feature &&
          (rotate
            ? plot.plotEdit.rotate(value, center)
            : plot.plotEdit.scale(value, center, options.scaleAxis, map.getView().getRotation()))
        )
          count++;
        plot.plotEdit.deactivate();
      });
    });
    finish(count === 0, value);
    status.value = `已变换 ${count} / ${selected().length}`;
    refresh();
  }
  function drag(
    el: HTMLElement,
    move: (a: number[], b: number[], end: boolean, shift: boolean, toggle: boolean) => void,
  ) {
    let start: number[], id: number | undefined;
    let session = 0;
    el.onpointerdown = (e) => {
      e.stopPropagation();
      if ((el instanceof HTMLButtonElement && el.disabled) || !e.isPrimary || id !== undefined || e.button !== 0)
        return;
      session = generation;
      id = e.pointerId;
      el.setPointerCapture(id);
      start = map.getEventPixel(e);
    };
    const track = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      e.stopPropagation();
      const end = e.type === 'pointerup';
      if (end) id = undefined;
      if (session === generation && !el.hidden && (el === shield || !box.hidden))
        move(start, map.getEventPixel(e), end, e.shiftKey, e.ctrlKey || e.metaKey);
    };
    el.onpointermove = track;
    el.onpointerup = track;
    const cancel = () => {
      if (id !== undefined) {
        id = undefined;
        clear();
      }
    };
    el.onlostpointercapture = cancel;
    el.onpointercancel = cancel;
    el.onclick = (e) => e.stopPropagation();
  }
  [true, false].forEach((rotate) => {
    const handle = document.createElement('button');
    if (rotate) rotateHandle = handle;
    else scaleHandle = handle;
    handle.type = 'button';
    handle.textContent = rotate ? '↻' : '⤢';
    handle.title = rotate ? '旋转' : '缩放';
    handle.setAttribute('aria-label', handle.title);
    styleHandle(handle, rotate ? 'rotate' : 'scale');
    box.append(handle);
    drag(handle, (a, b, end, shift) => {
      const [x, y] = centerPixel();
      let value = rotate
        ? ((Math.atan2(y - b[1], b[0] - x) - Math.atan2(y - a[1], a[0] - x)) * 180) / Math.PI
        : Math.hypot(b[0] - x, b[1] - y) / Math.max(1, Math.hypot(a[0] - x, a[1] - y));
      if (shift && rotate) value = Math.round(value / 15) * 15;
      value = constrain(rotate, value);
      if (!end) {
        begin(rotate, value);
        if (!pending || destroyed) return;
        pending.value = value;
      }
      if (end) {
        box.style.transform = '';
        outline.hidden = true;
      } else {
        preview(rotate);
        const axis = effectiveScaleAxis();
        box.style.transformOrigin = `${x - box.offsetLeft}px ${y - box.offsetTop}px`;
        box.style.transform = rotate
          ? `rotate(${-value}deg)`
          : `scale(${axis === 'y' ? 1 : value},${axis === 'x' ? 1 : value})`;
      }
      if (end && Math.hypot(b[0] - a[0], b[1] - a[1]) < 1) {
        finish(true);
        return;
      }
      if (end) transform(rotate, value);
      else status.value = rotate ? `${value.toFixed(1)}°` : `${value.toFixed(2)} 倍`;
    });
    handle.addEventListener('click', (e) => {
      if (rotate && !e.detail) transform(true, e.shiftKey ? -15 : 15);
    });
    if (!rotate)
      handle.onclick = (e) => {
        e.stopPropagation();
        if (!e.detail) transform(false, e.shiftKey ? 0.8 : 1.25);
      };
  });
  function beginSelection() {
    plot.plotDraw.cancel();
    plot.plotEdit.deactivate();
    options.onReset?.();
    finish(true);
    box.hidden = true;
    anchor = undefined;
    shield.hidden = false;
    status.value = '拖框选择，Esc 退出';
  }
  drag(shield, (a, b, end, shift, toggle) => {
    frame(boundingExtent([a, b]));
    if (!end) return;
    shield.hidden = true;
    const extent = boundingExtent([a, b, [a[0], b[1]], [b[0], a[1]]].map((p) => map.getCoordinateFromPixel(p)));
    const bounds = boundingExtent([a, b]);
    const matches = plot.store.getByExtent(extent).filter((f) => {
      if (f.get('locked')) return false;
      if (!options.selectionMode || options.selectionMode === 'extent') return true;
      const shape = f.getGeometry()!.clone();
      shape.applyTransform((input, output, stride = 2) => {
        const result = output || input;
        for (let i = 0; i < input.length; i += stride) {
          const pixel = map.getPixelFromCoordinate([input[i], input[i + 1]]);
          result[i] = pixel[0];
          result[i + 1] = pixel[1];
        }
        return result;
      });
      return options.selectionMode === 'contains'
        ? containsExtent(bounds, shape.getExtent())
        : shape.intersectsExtent(bounds);
    });
    const next = new Set(shift || toggle ? selected() : []);
    matches.forEach((f) => {
      if (toggle && next.has(f)) next.delete(f);
      else next.add(f);
    });
    plot.store.select(Array.from(next));
    status.value = `已选 ${selected().length}`;
    refresh();
  });
  function removeSelected() {
    if (options.allow?.remove === false) return;
    plot.history.transaction(() => selected().forEach((f) => plot.store.remove(f.getId()!)));
    clear();
    options.onReset?.();
  }
  const escape = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && (!shield.hidden || !box.hidden)) clear();
  };
  window.addEventListener('keydown', escape);
  function selectionChanged() {
    if (pending) {
      generation++;
      finish(true);
      box.style.transform = '';
      outline.hidden = true;
    }
    refresh();
    options.onEvent?.({ type: 'selectionChange', features: selected() });
  }
  plot.store.addEventListener('selectionChange', selectionChanged);
  map.render();
  map.on('postrender', refresh);
  const mapClick = (e: any) => {
    const original = e.originalEvent;
    if (!original?.ctrlKey && !original?.metaKey && !original?.shiftKey) clear();
  };
  map.on('click', mapClick);

  return {
    start() {
      if (!destroyed) beginSelection();
    },
    clear() {
      if (!destroyed) clear();
    },
    removeSelected() {
      if (!destroyed) removeSelected();
    },
    rotate(degrees: number) {
      if (!destroyed) transform(true, degrees);
    },
    scale(factor: number) {
      if (!destroyed) transform(false, factor);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener('keydown', escape);
      plot.store.removeEventListener('selectionChange', selectionChanged);
      map.un('postrender', refresh);
      map.un('click', mapClick);
      box.remove();
      shield.remove();
      detach();
      clear();
    },
  };
}
export type PlotEditControl = ReturnType<typeof mountEditControl>;
