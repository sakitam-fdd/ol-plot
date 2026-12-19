import type Map from 'ol/Map';
import { querySnap } from './snapIndex';
import type { Coordinate, PlotSnapOptions } from '../types';
import { segmentIntersection } from './gis';
import { squaredDistance } from '../utils/utils';

/** Rank nearby control points before edges. Generated curve samples are never editable vertices. */
export function resolveCoordinate(
  map: Map,
  coordinate: Coordinate,
  points: Coordinate[],
  snap?: PlotSnapOptions,
  angleStep?: number,
  report?: (kind: string) => void,
  exclude?: object,
  avoidAxisCollapse = false,
): Coordinate {
  if (!snap && !angleStep) return coordinate;
  const pixel = map.getPixelFromCoordinate(coordinate) as Coordinate;
  const last = points[points.length - 1];
  if (snap) {
    const radius = Math.max(0, snap.pixelTolerance ?? 10);
    const at = (x: number, y: number) => map.getCoordinateFromPixel([pixel[0] + x, pixel[1] + y]);
    const corners = [at(-radius, -radius), at(radius, -radius), at(radius, radius), at(-radius, radius)];
    const xs = corners.map((p) => p[0]);
    const ys = corners.map((p) => p[1]);
    const extent = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    let best: Coordinate | undefined;
    let distance = radius ** 2;
    let kind = '';
    const hit = () => {
      report?.(kind);
      return best!;
    };
    const segments: [Coordinate, Coordinate][] = [];
    const consider = (p: number[], label: string) => {
      const d = squaredDistance(pixel, map.getPixelFromCoordinate(p) as Coordinate);
      if (d < distance || (d === distance && (!best || (label === '顶点' && kind === '中点')))) {
        kind = label;
        best = [p[0], p[1]];
        distance = d;
      }
    };
    if (snap.closure && points.length >= 3) consider(points[0], '闭合');
    if (best) return hit();
    const candidates = (snap.sources || []).flatMap((source) => source.getFeaturesInExtent(extent));
    candidates.forEach((feature) => {
      if (feature === exclude) return;
      const geometry = feature.getGeometry();
      if (!geometry) return;
      querySnap(geometry, extent, ({ a, b, control }) => {
        if (control) {
          if (!b && snap.vertex !== false) consider(a, '顶点');
          if (b && snap.midpoint) consider(a, '中点');
        } else if (snap.intersection && b && segments.length < 64) segments.push([a, b]);
      });
    });
    if (!best && segments.length)
      segments.forEach(([a, b], i) => {
        for (let j = 0; j < i; j++) {
          const cross = segmentIntersection(a, b, segments[j][0], segments[j][1]);
          if (cross) consider(cross, '交点');
        }
      });
    if (!best && snap.edge)
      candidates.forEach((feature) => {
        if (feature === exclude) return;
        const geometry = feature.getGeometry();
        if (geometry) consider(geometry.getClosestPoint(coordinate), '边');
      });
    if (best) return hit();
    if (last && snap.axis && !avoidAxisCollapse) {
      const [x, y] = map.getPixelFromCoordinate(last);
      consider(map.getCoordinateFromPixel([pixel[0], y]), '水平');
      consider(map.getCoordinateFromPixel([x, pixel[1]]), '垂直');
    }
    if (snap.extension && points.length >= 2) {
      const prev = points[points.length - 2];
      const dx = last[0] - prev[0];
      const dy = last[1] - prev[1];
      const t = ((coordinate[0] - last[0]) * dx + (coordinate[1] - last[1]) * dy) / (dx * dx + dy * dy);
      if (t > 0) consider([last[0] + dx * t, last[1] + dy * t], '延长线');
    }
    if (best) return hit();
  }
  if (last && angleStep && angleStep > 0 && Number.isFinite(angleStep)) {
    const step = (angleStep * Math.PI) / 180;
    const dx = coordinate[0] - last[0];
    const dy = coordinate[1] - last[1];
    const angle = Math.round(Math.atan2(dy, dx) / step) * step;
    if (avoidAxisCollapse && (Math.abs(Math.cos(angle)) < 1e-6 || Math.abs(Math.sin(angle)) < 1e-6)) {
      return coordinate;
    }
    const length = Math.hypot(dx, dy);
    return [last[0] + Math.cos(angle) * length, last[1] + Math.sin(angle) * length];
  }
  return coordinate;
}

/** Drag mode consumes one primary pointer only. Leave the host interaction collection untouched. */
export function dragMode(
  map: Map,
  start: (event: any) => void,
  move: (event: any) => void,
  end: (event: any) => void,
  cancel: () => void,
  hybrid = false,
) {
  let pointer: number | undefined;
  let downPixel: number[] | undefined;
  let dragged = false;
  let clickStarted = false;
  const down = (event: any) => {
    if (event.originalEvent.isPrimary === false || event.originalEvent.button !== 0) {
      if (pointer !== undefined || clickStarted) cancel();
      return true;
    }
    if (hybrid && clickStarted) {
      clickStarted = false;
      event.preventDefault?.();
      const finishingId = event.originalEvent?.pointerId;
      let guarded = true;
      let suppressFinishingUp: (upEvent: any) => boolean;
      const cleanupFinishGuard = () => {
        if (!guarded) return;
        guarded = false;
        map.removeEventListener('pointerup', suppressFinishingUp);
        map.removeEventListener('pointercancel', suppressFinishingUp);
        if (typeof window !== 'undefined') {
          window.removeEventListener('blur', cleanupFinishGuard);
        }
      };
      suppressFinishingUp = (upEvent: any) => {
        const upId = upEvent?.originalEvent?.pointerId;
        if (finishingId !== undefined && upId !== undefined && upId !== finishingId) return true;
        cleanupFinishGuard();
        upEvent?.preventDefault?.();
        return false;
      };
      map.addEventListener('pointerup', suppressFinishingUp);
      map.addEventListener('pointercancel', suppressFinishingUp);
      if (typeof window !== 'undefined') {
        window.addEventListener('blur', cleanupFinishGuard);
      }
      end(event);
      return false;
    }
    pointer = event.originalEvent.pointerId;
    downPixel = event.pixel ?? map.getPixelFromCoordinate(event.coordinate);
    dragged = false;
    start(event);
    return false;
  };
  const drag = (event: any) => {
    if (pointer === undefined || event.originalEvent.pointerId !== pointer) return true;
    if (hybrid && !dragged && downPixel) {
      const px = event.pixel ?? map.getPixelFromCoordinate(event.coordinate);
      if (px && Math.hypot(px[0] - downPixel[0], px[1] - downPixel[1]) >= 6) dragged = true;
    }
    move(event);
    return false;
  };
  const hover = (event: any) => {
    if (clickStarted) move(event);
  };
  const up = (event: any) => {
    if (pointer === undefined || event.originalEvent.pointerId !== pointer) return true;
    pointer = undefined;
    event.preventDefault();
    if (event.originalEvent.type === 'pointercancel') {
      cancel();
      return false;
    }
    if (hybrid && !dragged) {
      clickStarted = true;
      return false;
    }
    end(event);
    return false;
  };
  const abort = () => {
    if (pointer !== undefined || clickStarted) cancel();
  };
  map.addEventListener('pointerdown', down);
  map.addEventListener('pointerdrag', drag);
  map.addEventListener('pointerup', up);
  if (hybrid) map.on('pointermove', hover);
  window.addEventListener('blur', abort);
  window.addEventListener('pointercancel', abort, true);
  return () => {
    map.removeEventListener('pointerdown', down);
    map.removeEventListener('pointerdrag', drag);
    map.removeEventListener('pointerup', up);
    if (hybrid) map.un('pointermove', hover);
    window.removeEventListener('blur', abort);
    window.removeEventListener('pointercancel', abort, true);
  };
}
