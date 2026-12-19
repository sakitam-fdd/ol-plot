import type Feature from 'ol/Feature';
import { Layer } from 'ol/layer';
import { fromUserCoordinate } from 'ol/proj';
import type { Point } from '@/utils/utils';
import type { PlotControlPointStyle } from '../types';
import type { MapInteractionLease } from './InteractionLease';
import { getControlPointMidpoints } from './compound';
import { editableVertices } from './shapes';

export const DEFAULT_CONTROL_POINT_STYLE: Required<PlotControlPointStyle> = {
  radius: 5,
  fill: 'rgba(255, 255, 255, 0.6)',
  stroke: '#000000',
  strokeWidth: 1,
  hoverFill: '#1b9de8',
  lockedFill: '#94a3b8',
  midpointRadius: 11,
  midpointFill: '#ffffff',
  midpointStroke: '#143ca3',
  labelColor: '#143ca3',
  labelBackground: '#ffffff',
  labelFont: '12px sans-serif',
};

export interface CanvasEditHost {
  map: any;
  mapViewport: HTMLElement;
  lease: MapInteractionLease;
  leaseOwner: symbol;
  getActivePlot: () => Feature | null;
  getControlPoints: () => Point[];
  getVertexTools: () => boolean;
  getStyle: () => PlotControlPointStyle | undefined;
  resolvePoint: (point: Point) => Point;
  hasSnap: () => boolean;
  beginTransaction: (feature: Feature) => void;
  commitTransaction: (feature: Feature) => void;
  insertVertex: (index: number, point: Point) => boolean;
  removeVertex: (index: number) => boolean;
  openVertexMenu: (index: number, clientX: number, clientY: number) => void;
  closeVertexMenu: () => void;
}

type HitTarget =
  | { kind: 'vertex'; index: number; pixel: [number, number] }
  | { kind: 'midpoint'; index: number; insertIndex: number; coordinate: Point; pixel: [number, number] }
  | { kind: 'body' }
  | null;

interface DragSequence {
  kind: 'vertex' | 'midpoint' | 'body';
  pointerId?: number;
  vertexIndex?: number;
  midpointIndex?: number;
  midpointInsertIndex?: number;
  midpointCoord?: Point;
  startPixel: [number, number];
  startCoordinate: Point;
  ghostPoints?: Point[];
  moved: boolean;
}

function sameHit(a: HitTarget, b: HitTarget): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'vertex' && b.kind === 'vertex') return a.index === b.index;
  if (a.kind === 'midpoint' && b.kind === 'midpoint') return a.index === b.index;
  return true;
}

function cursorForHit(hit: HitTarget): string | null {
  if (!hit) return null;
  if (hit.kind === 'midpoint') return 'pointer';
  return 'move';
}

function isVertexLocked(feature: Feature, index: number): boolean {
  const locked = feature.get('lockedVertices');
  return Array.isArray(locked) && locked.includes(index);
}

function resolveStyle(overrides?: PlotControlPointStyle): Required<PlotControlPointStyle> {
  if (!overrides) return DEFAULT_CONTROL_POINT_STYLE;
  return {
    radius: overrides.radius ?? DEFAULT_CONTROL_POINT_STYLE.radius,
    fill: overrides.fill ?? DEFAULT_CONTROL_POINT_STYLE.fill,
    stroke: overrides.stroke ?? DEFAULT_CONTROL_POINT_STYLE.stroke,
    strokeWidth: overrides.strokeWidth ?? DEFAULT_CONTROL_POINT_STYLE.strokeWidth,
    hoverFill: overrides.hoverFill ?? DEFAULT_CONTROL_POINT_STYLE.hoverFill,
    lockedFill: overrides.lockedFill ?? DEFAULT_CONTROL_POINT_STYLE.lockedFill,
    midpointRadius: overrides.midpointRadius ?? DEFAULT_CONTROL_POINT_STYLE.midpointRadius,
    midpointFill: overrides.midpointFill ?? DEFAULT_CONTROL_POINT_STYLE.midpointFill,
    midpointStroke: overrides.midpointStroke ?? DEFAULT_CONTROL_POINT_STYLE.midpointStroke,
    labelColor: overrides.labelColor ?? DEFAULT_CONTROL_POINT_STYLE.labelColor,
    labelBackground: overrides.labelBackground ?? DEFAULT_CONTROL_POINT_STYLE.labelBackground,
    labelFont: overrides.labelFont ?? DEFAULT_CONTROL_POINT_STYLE.labelFont,
  };
}

function getMidpoints(
  points: Point[],
  geometry: any,
): Array<{ index: number; insertIndex: number; coordinate: Point }> {
  if (!geometry || !editableVertices(geometry) || points.length < 2) return [];
  return getControlPointMidpoints(points, geometry);
}

export class CanvasControlPointRenderer {
  private layer: Layer<any> | null = null;

  private canvas: HTMLCanvasElement | null = null;

  private boundFeature: Feature | null = null;

  private sequence: DragSequence | null = null;

  private hover: HitTarget = null;

  private lastVertexTap: { index: number; time: number; pixel: [number, number] } | null = null;

  private windowListenersBound = false;

  private fallbackTimer?: ReturnType<typeof setTimeout>;

  private readonly host: CanvasEditHost;

  constructor(host: CanvasEditHost) {
    this.host = host;
  }

  mount(feature: Feature) {
    this.unmount();
    this.boundFeature = feature;
    this.hover = null;
    this.lastVertexTap = null;

    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const canvas = document.createElement('canvas');
      canvas.className = 'ol-plot-edit-layer';
      if (canvas.style) {
        canvas.style.position = 'absolute';
        canvas.style.top = '0';
        canvas.style.left = '0';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.pointerEvents = 'none';
      }
      this.canvas = canvas;
    }

    const layer = new Layer({
      render: (frameState) => this.renderFrame(frameState),
    });
    this.layer = layer;
    if (typeof (layer as any).setMap === 'function') {
      try {
        layer.setMap(this.host.map);
      } catch {
        // Lightweight unit-test mock maps may omit internal render listeners.
      }
    }

    if (typeof (feature as any).on === 'function') {
      (feature as any).on('propertychange', this.onFeaturePropertyChange);
    }

    this.host.map.on('pointermove', this.onPointerMove);
    this.host.map.on('pointerdown', this.onPointerDown);
    this.host.map.on('pointerdrag', this.onPointerDrag);
    this.host.map.on('pointerup', this.onPointerUp);
    this.host.mapViewport?.addEventListener?.('contextmenu', this.onContextMenu);
  }

  unmount() {
    this.finishSequence();
    this.host.lease.setCursor(this.host.leaseOwner, null);
    this.hover = null;
    this.lastVertexTap = null;

    if (this.boundFeature && typeof (this.boundFeature as any).un === 'function') {
      (this.boundFeature as any).un('propertychange', this.onFeaturePropertyChange);
    }
    this.boundFeature = null;

    this.host.map.un('pointermove', this.onPointerMove);
    this.host.map.un('pointerdown', this.onPointerDown);
    this.host.map.un('pointerdrag', this.onPointerDrag);
    this.host.map.un('pointerup', this.onPointerUp);
    this.host.mapViewport?.removeEventListener?.('contextmenu', this.onContextMenu);

    if (this.layer) {
      try {
        this.layer.setMap(null);
      } catch {
        // Ignore cleanup errors on lightweight mock maps.
      }
      this.layer = null;
    }
    this.canvas = null;
  }

  requestRender() {
    this.layer?.changed();
  }

  finishSequence() {
    if (this.fallbackTimer !== undefined) {
      clearTimeout(this.fallbackTimer);
      this.fallbackTimer = undefined;
    }
    const seq = this.sequence;
    if (!seq) return;
    this.sequence = null;
    this.detachWindowFallback();
    const feature = this.host.getActivePlot();
    if (feature && (seq.kind === 'vertex' || seq.kind === 'body')) {
      this.host.commitTransaction(feature);
    }
    this.host.lease.release(this.host.leaseOwner, 'dragPan');
  }

  private onFeaturePropertyChange = () => {
    this.requestRender();
  };

  private attachWindowFallback() {
    if (this.windowListenersBound || typeof window === 'undefined') return;
    this.windowListenersBound = true;
    window.addEventListener?.('pointerup', this.onWindowFallbackEnd, true);
    window.addEventListener?.('pointercancel', this.onWindowFallbackEnd, true);
    window.addEventListener?.('blur', this.onWindowBlur);
  }

  private detachWindowFallback() {
    if (!this.windowListenersBound || typeof window === 'undefined') return;
    this.windowListenersBound = false;
    window.removeEventListener?.('pointerup', this.onWindowFallbackEnd, true);
    window.removeEventListener?.('pointercancel', this.onWindowFallbackEnd, true);
    window.removeEventListener?.('blur', this.onWindowBlur);
  }

  private onWindowBlur = () => {
    if (!this.sequence) return;
    this.lastVertexTap = null;
    this.finishSequence();
    this.hover = null;
    this.host.lease.setCursor(this.host.leaseOwner, null);
    this.requestRender();
  };

  private onWindowFallbackEnd = (event: PointerEvent) => {
    const seq = this.sequence;
    if (!seq) return;
    if (seq.pointerId !== undefined && event?.pointerId !== undefined && event.pointerId !== seq.pointerId) {
      return;
    }
    if (event?.type === 'pointercancel') {
      this.lastVertexTap = null;
    }
    // Defer to a macrotask (NOT queueMicrotask, which browsers drain between
    // capture and bubble listeners during the same DOM event dispatch) so OL's
    // document bubble pointerup runs first; if OL skipped dispatch (e.g.
    // pointerup landed on a stopEvent overlay), clean up here.
    if (this.fallbackTimer !== undefined) {
      clearTimeout(this.fallbackTimer);
    }
    this.fallbackTimer = setTimeout(() => {
      this.fallbackTimer = undefined;
      if (this.sequence === seq) {
        this.finishSequence();
        this.hover = null;
        this.host.lease.setCursor(this.host.leaseOwner, null);
        this.requestRender();
      }
    }, 0);
  };

  private hitTest(pixel: number[], pointerType?: string): HitTarget {
    const feature = this.host.getActivePlot();
    if (!feature || !Array.isArray(pixel) || pixel.length < 2) return null;
    const geometry = feature.getGeometry() as any;
    if (!geometry) return null;

    const style = resolveStyle(this.host.getStyle());
    const isCoarse =
      pointerType === 'touch' ||
      pointerType === 'pen' ||
      (pointerType === undefined &&
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(pointer: coarse)')?.matches));
    const vertexTol = isCoarse ? Math.max(22, style.radius + 12) : Math.max(9, style.radius + 4);
    const midpointTol = isCoarse ? Math.max(22, style.midpointRadius + 11) : Math.max(11, style.midpointRadius);

    const points = this.host.getControlPoints();
    const getPixel = this.host.map.getPixelFromCoordinate?.bind(this.host.map);

    if (getPixel) {
      let bestVertex: { index: number; distSq: number; pixel: [number, number] } | null = null;
      const vertexTolSq = vertexTol * vertexTol;
      for (let i = 0; i < points.length; i += 1) {
        const ptPx = getPixel(points[i]);
        if (!ptPx || !Number.isFinite(ptPx[0]) || !Number.isFinite(ptPx[1])) continue;
        const dx = pixel[0] - ptPx[0];
        const dy = pixel[1] - ptPx[1];
        const distSq = dx * dx + dy * dy;
        if (distSq <= vertexTolSq && (!bestVertex || distSq < bestVertex.distSq)) {
          bestVertex = { index: i, distSq, pixel: [ptPx[0], ptPx[1]] };
        }
      }
      if (bestVertex) {
        return { kind: 'vertex', index: bestVertex.index, pixel: bestVertex.pixel };
      }

      if (this.host.getVertexTools()) {
        const midpoints = getMidpoints(points, geometry);
        let bestMid: {
          index: number;
          insertIndex: number;
          distSq: number;
          coordinate: Point;
          pixel: [number, number];
        } | null = null;
        const midTolSq = midpointTol * midpointTol;
        for (let i = 0; i < midpoints.length; i += 1) {
          const mid = midpoints[i];
          const midPx = getPixel(mid.coordinate);
          if (!midPx || !Number.isFinite(midPx[0]) || !Number.isFinite(midPx[1])) continue;
          const dx = pixel[0] - midPx[0];
          const dy = pixel[1] - midPx[1];
          const distSq = dx * dx + dy * dy;
          if (distSq <= midTolSq && (!bestMid || distSq < bestMid.distSq)) {
            bestMid = {
              index: mid.index,
              insertIndex: mid.insertIndex,
              distSq,
              coordinate: mid.coordinate,
              pixel: [midPx[0], midPx[1]],
            };
          }
        }
        if (bestMid) {
          return {
            kind: 'midpoint',
            index: bestMid.index,
            insertIndex: bestMid.insertIndex,
            coordinate: bestMid.coordinate,
            pixel: bestMid.pixel,
          };
        }
      }
    }

    const draggable = geometry.get?.('capabilities')?.draggable !== false;
    if (draggable && typeof this.host.map.forEachFeatureAtPixel === 'function') {
      const hitFeature = this.host.map.forEachFeatureAtPixel(pixel, (f: Feature) => f);
      if (hitFeature === feature) {
        return { kind: 'body' };
      }
    }

    return null;
  }

  private onPointerMove = (event: any) => {
    if (this.sequence || !event?.pixel) return;
    const next = this.hitTest(event.pixel, event.originalEvent?.pointerType);
    if (!sameHit(this.hover, next)) {
      const needsRedraw =
        this.hover?.kind === 'vertex' ||
        this.hover?.kind === 'midpoint' ||
        next?.kind === 'vertex' ||
        next?.kind === 'midpoint';
      this.hover = next;
      this.host.lease.setCursor(this.host.leaseOwner, cursorForHit(next));
      if (needsRedraw) this.requestRender();
    }
  };

  private onPointerDown = (event: any) => {
    const feature = this.host.getActivePlot();
    if (!feature) return;

    const pointerCount = Array.isArray(event?.activePointers) ? event.activePointers.length : 1;
    if (pointerCount > 1) {
      if (this.sequence) {
        this.lastVertexTap = null;
        this.finishSequence();
        this.requestRender();
      }
      return;
    }

    const orig = event?.originalEvent;
    if (orig?.button !== undefined && orig.button !== 0) return;
    if (orig?.isPrimary === false) return;

    if (this.sequence) {
      this.finishSequence();
    }

    const pixel: [number, number] | undefined =
      Array.isArray(event?.pixel) && event.pixel.length >= 2 ? [event.pixel[0], event.pixel[1]] : undefined;
    const hit = pixel ? this.hitTest(pixel, orig?.pointerType) : null;
    if (!hit) {
      this.lastVertexTap = null;
      return;
    }

    this.host.closeVertexMenu();
    this.host.lease.acquire(this.host.leaseOwner, 'dragPan');

    const startCoordinate: Point =
      Array.isArray(event?.coordinate) && event.coordinate.length >= 2
        ? [event.coordinate[0], event.coordinate[1]]
        : [0, 0];

    if (hit.kind === 'vertex') {
      if (!isVertexLocked(feature, hit.index)) {
        this.host.beginTransaction(feature);
      }
      this.sequence = {
        kind: 'vertex',
        pointerId: orig?.pointerId,
        vertexIndex: hit.index,
        startPixel: pixel!,
        startCoordinate,
        moved: false,
      };
    } else if (hit.kind === 'midpoint') {
      this.sequence = {
        kind: 'midpoint',
        pointerId: orig?.pointerId,
        midpointIndex: hit.index,
        midpointInsertIndex: hit.insertIndex,
        midpointCoord: hit.coordinate,
        startPixel: pixel!,
        startCoordinate,
        moved: false,
      };
    } else {
      this.host.beginTransaction(feature);
      this.sequence = {
        kind: 'body',
        pointerId: orig?.pointerId,
        startPixel: pixel!,
        startCoordinate,
        ghostPoints: this.host.getControlPoints(),
        moved: false,
      };
    }

    this.attachWindowFallback();
    return false;
  };

  private onPointerDrag = (event: any) => {
    const seq = this.sequence;
    if (!seq) return;

    if (Array.isArray(event?.activePointers) && event.activePointers.length > 1) {
      this.lastVertexTap = null;
      this.finishSequence();
      this.requestRender();
      return;
    }

    const orig = event?.originalEvent;
    if (seq.pointerId !== undefined && orig?.pointerId !== undefined && orig.pointerId !== seq.pointerId) {
      return;
    }

    orig?.preventDefault?.();
    seq.moved = true;
    this.lastVertexTap = null;

    if (seq.kind === 'midpoint') {
      return false;
    }

    const feature = this.host.getActivePlot();
    if (!feature || !Array.isArray(event?.coordinate) || event.coordinate.length < 2) {
      return false;
    }

    if (seq.kind === 'vertex') {
      const index = seq.vertexIndex!;
      if (!isVertexLocked(feature, index)) {
        const resolved = this.host.resolvePoint([event.coordinate[0], event.coordinate[1]]);
        (feature.getGeometry() as any).updatePoint(resolved, index);
        this.requestRender();
      }
      return false;
    }

    // Body drag
    let deltaX = event.coordinate[0] - seq.startCoordinate[0];
    let deltaY = event.coordinate[1] - seq.startCoordinate[1];
    const ghostPoints = seq.ghostPoints ?? [];
    if (this.host.hasSnap() && ghostPoints.length > 0) {
      let best = Infinity;
      let shift: Point = [0, 0];
      ghostPoints.forEach(([x, y]) => {
        const p: Point = [x + deltaX, y + deltaY];
        const q = this.host.resolvePoint(p);
        const distance = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (q !== p && distance < best) {
          best = distance;
          shift = [q[0] - p[0], q[1] - p[1]];
        }
      });
      deltaX += shift[0];
      deltaY += shift[1];
    }
    const newPoints: Point[] = ghostPoints.map(([x, y]) => [x + deltaX, y + deltaY]);
    (feature.getGeometry() as any).setPoints(newPoints);
    this.requestRender();
    return false;
  };

  private onPointerUp = (event: any) => {
    const seq = this.sequence;
    if (!seq) return;

    const orig = event?.originalEvent;
    if (seq.pointerId !== undefined && orig?.pointerId !== undefined && orig.pointerId !== seq.pointerId) {
      return;
    }

    const isCancel = orig?.type === 'pointercancel';
    if (seq.kind === 'vertex' || seq.kind === 'midpoint') {
      event?.preventDefault?.();
    }

    this.finishSequence();

    if (isCancel) {
      this.lastVertexTap = null;
      return false;
    }

    if (!seq.moved) {
      if (seq.kind === 'midpoint') {
        this.lastVertexTap = null;
        this.host.insertVertex(seq.midpointInsertIndex ?? seq.midpointIndex! + 1, seq.midpointCoord!);
        this.requestRender();
      } else if (seq.kind === 'vertex') {
        const feature = this.host.getActivePlot();
        const now = Date.now();
        const pixel: [number, number] =
          Array.isArray(event?.pixel) && event.pixel.length >= 2 ? [event.pixel[0], event.pixel[1]] : seq.startPixel;
        const prev = this.lastVertexTap;
        const geom = feature?.getGeometry() as any;
        if (
          feature &&
          geom &&
          this.host.getVertexTools() &&
          editableVertices(geom) &&
          prev &&
          prev.index === seq.vertexIndex &&
          now - prev.time <= 300 &&
          Math.hypot(pixel[0] - prev.pixel[0], pixel[1] - prev.pixel[1]) <= 6
        ) {
          this.lastVertexTap = null;
          this.host.removeVertex(seq.vertexIndex!);
          this.requestRender();
        } else {
          this.lastVertexTap = { index: seq.vertexIndex!, time: now, pixel };
        }
      }
    }

    return false;
  };

  private onContextMenu = (event: MouseEvent) => {
    const feature = this.host.getActivePlot();
    if (!feature) return;
    let pixel: number[] | null = null;
    if (typeof this.host.map.getEventPixel === 'function') {
      pixel = this.host.map.getEventPixel(event);
    } else if (this.host.mapViewport?.getBoundingClientRect) {
      const rect = this.host.mapViewport.getBoundingClientRect();
      pixel = [event.clientX - rect.left, event.clientY - rect.top];
    }
    if (!pixel) return;
    const hit = this.hitTest(pixel, 'mouse');
    if (hit?.kind !== 'vertex') return;

    event.preventDefault();
    event.stopPropagation();

    const geom = feature.getGeometry() as any;
    if (this.host.getVertexTools() && geom && editableVertices(geom)) {
      this.host.openVertexMenu(hit.index, event.clientX, event.clientY);
    }
  };

  private renderFrame(frameState: any): HTMLElement {
    const canvas = this.canvas;
    if (!canvas) {
      return document.createElement('canvas');
    }

    const size = frameState?.size;
    if (!Array.isArray(size) || size[0] <= 0 || size[1] <= 0) {
      return canvas;
    }

    const dpr = frameState.pixelRatio || 1;
    const width = Math.max(1, Math.round(size[0] * dpr));
    const height = Math.max(1, Math.round(size[1] * dpr));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const ctx = canvas.getContext?.('2d');
    if (!ctx) return canvas;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const feature = this.host.getActivePlot();
    if (!feature) return canvas;

    const geometry = feature.getGeometry() as any;
    const points = this.host.getControlPoints();
    const transform = frameState.coordinateToPixelTransform;
    if (!geometry || points.length === 0 || !transform) return canvas;

    const projection = frameState.viewState?.projection;
    const project = (coord: Point): [number, number] => {
      const viewCoord = projection ? fromUserCoordinate(coord, projection) : coord;
      return [
        transform[0] * viewCoord[0] + transform[2] * viewCoord[1] + transform[4],
        transform[1] * viewCoord[0] + transform[3] * viewCoord[1] + transform[5],
      ];
    };

    const style = resolveStyle(this.host.getStyle());
    const vertexTools = this.host.getVertexTools();
    const lockedList = feature.get('lockedVertices');
    const lockedSet = new Set<number>(Array.isArray(lockedList) ? lockedList : []);

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1. Midpoints ('+' handles)
    if (vertexTools) {
      const midpoints = getMidpoints(points, geometry);
      const plusHalf = Math.max(3, style.midpointRadius * 0.45);
      for (let i = 0; i < midpoints.length; i += 1) {
        const mid = midpoints[i];
        const [mx, my] = project(mid.coordinate);
        const hovered = this.hover?.kind === 'midpoint' && this.hover.index === mid.index;

        ctx.beginPath();
        ctx.arc(mx, my, style.midpointRadius, 0, Math.PI * 2);
        ctx.fillStyle = hovered ? style.hoverFill : style.midpointFill;
        ctx.fill();
        ctx.lineWidth = 1;
        ctx.strokeStyle = style.midpointStroke;
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(mx - plusHalf, my);
        ctx.lineTo(mx + plusHalf, my);
        ctx.moveTo(mx, my - plusHalf);
        ctx.lineTo(mx, my + plusHalf);
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = hovered ? '#ffffff' : style.midpointStroke;
        ctx.stroke();
      }
    }

    // 2. Control points
    const projectedPoints: Array<[number, number]> = [];
    for (let i = 0; i < points.length; i += 1) {
      const [px, py] = project(points[i]);
      projectedPoints.push([px, py]);
      const locked = lockedSet.has(i);
      const hovered = this.hover?.kind === 'vertex' && this.hover.index === i;
      const radius = hovered ? style.radius + 1 : style.radius;

      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fillStyle = locked ? style.lockedFill : hovered ? style.hoverFill : style.fill;
      ctx.fill();
      if (style.strokeWidth > 0) {
        ctx.lineWidth = style.strokeWidth;
        ctx.strokeStyle = style.stroke;
        ctx.stroke();
      }
      if (locked) {
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.5, radius * 0.35), 0, Math.PI * 2);
        ctx.fillStyle = style.stroke;
        ctx.fill();
      }
    }

    // 3. Vertex index labels
    if (vertexTools) {
      ctx.font = style.labelFont;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (let i = 0; i < projectedPoints.length; i += 1) {
        const [px, py] = projectedPoints[i];
        const text = String(i + 1);
        const textWidth = ctx.measureText(text).width;
        const boxW = textWidth + 6;
        const boxH = 16;
        const boxX = px;
        const boxY = py - 21;

        ctx.fillStyle = style.labelBackground;
        ctx.fillRect(boxX, boxY, boxW, boxH);
        ctx.fillStyle = style.labelColor;
        ctx.fillText(text, boxX + 3, boxY + boxH / 2);
      }
    }

    ctx.restore();
    return canvas;
  }
}
