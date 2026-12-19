import { Fill, Icon, Stroke, Style, Text } from 'ol/style.js';
import type { ShapeRegistry } from '../src/core/shapes';
import type { PlotShapeDefinition } from '../src/types';

export const SPECIAL_MARKER_TYPES = [
  'Marker',
  'Favorite',
  'WarningMarker',
  'TargetMarker',
  'FlagMarker',
] as const;

export interface MarkerStyleParams {
  color?: string;
  scale?: number;
  rotation?: number;
  label?: string;
  variant?: 'star' | 'heart';
}

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

const MARKERS: Record<string, [string, number, number, number, number]> = {
  Marker: ['#ef4444', 32, 40, 0.5, 1],
  Favorite: ['#f59e0b', 34, 34, 0.5, 0.5],
  WarningMarker: ['#ea580c', 34, 34, 0.5, 0.86],
  TargetMarker: ['#2563eb', 34, 34, 0.5, 0.5],
  FlagMarker: ['#059669', 34, 38, 0.22, 0.94],
  Pennant: ['#2563eb', 34, 38, 0.22, 0.94],
};

function markerBody(kind: string, c: string, variant?: unknown) {
  if (kind === 'Marker') {
    return `<path d="M16 2C9.4 2 4 7.4 4 14c0 9 12 24 12 24s12-15 12-24C28 7.4 22.6 2 16 2z"/><circle cx="16" cy="14" r="4.5" fill="#fff" stroke="none"/>`;
  }
  if (kind === 'Favorite') {
    return variant === 'heart'
      ? `<path d="M17 29.5S5 21.6 5 12.8C5 8.5 8.4 5 12.6 5c2.4 0 4.4 1.2 4.4 2.8C17 6.2 19 5 21.4 5 25.6 5 29 8.5 29 12.8c0 8.8-12 16.7-12 16.7z"/>`
      : `<path d="M17 3l4.1 8.4 9.2 1.3-6.6 6.5 1.6 9.2L17 24l-8.3 4.4 1.6-9.2L3.7 12.7l9.2-1.3z"/>`;
  }
  if (kind === 'WarningMarker') {
    return `<path d="M17 3L31 29H3z"/><path d="M17 11v8m0 5v.5" stroke-width="2.6"/>`;
  }
  if (kind === 'TargetMarker') {
    return `<circle cx="17" cy="17" r="11.5" fill-opacity=".2" stroke="${c}"/><circle cx="17" cy="17" r="4.5"/><path d="M17 2v5m0 20v5M2 17h5m20 0h5" stroke="${c}"/>`;
  }
  const flag = kind === 'Pennant' ? 'M8.5 5l21 6.5-21 6.5z' : 'M8.5 5h19L24 10.5l3.5 5.5h-19z';
  return `<path d="M7.5 35V4" stroke-width="4"/><path d="M7.5 35V4" stroke="#1e293b"/><path d="${flag}"/>`;
}

export function createMarkerStyle(kind: string, params: MarkerStyleParams & Record<string, unknown> = {}): Style {
  const [defColor, w, h, ax, ay] = MARKERS[kind] || MARKERS.Marker;
  const fallback = kind === 'Favorite' && params.variant === 'heart' ? '#e11d48' : defColor;
  const color =
    typeof params.color === 'string' && /^[#a-zA-Z0-9(),.\s%-]+$/.test(params.color.trim())
      ? params.color.trim()
      : fallback;
  const scale = clamp(Number(params.scale) || 1, 0.5, 2.5);
  const rotation = Number.isFinite(Number(params.rotation)) ? Number(params.rotation) : 0;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><g fill="${color}" stroke="#fff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${markerBody(kind, color, params.variant)}</g></svg>`;
  const label = typeof params.label === 'string' ? params.label.trim() : '';
  return new Style({
    image: new Icon({
      src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      anchor: [ax, ay],
      anchorXUnits: 'fraction',
      anchorYUnits: 'fraction',
      scale,
      rotation,
    }),
    text: label
      ? new Text({
          text: label,
          font: '600 12px sans-serif',
          offsetY: ay > 0.7 ? 12 : Math.round((h * scale) / 2 + 10),
          fill: new Fill({ color: '#0f172a' }),
          stroke: new Stroke({ color: '#fff', width: 3 }),
        })
      : undefined,
  });
}

const markerDefs: Array<[string, string, Record<string, unknown>]> = [
  ['Marker', '标记点', { color: '#ef4444', scale: 1, label: '' }],
  ['Favorite', '收藏点', { color: '#f59e0b', scale: 1, variant: 'star', label: '' }],
  ['WarningMarker', '告警点', { color: '#ea580c', scale: 1, label: '' }],
  ['TargetMarker', '目标靶点', { color: '#2563eb', scale: 1, label: '' }],
  ['FlagMarker', '旗标点', { color: '#059669', scale: 1, label: '' }],
];

/** Register special point markers (Marker, Favorite, WarningMarker, TargetMarker, FlagMarker) and Pennant SVG style. */
export function registerMarkerShapes(registry: ShapeRegistry) {
  const releases = markerDefs.map(([type, name, defaultParams]) => {
    const def: PlotShapeDefinition = {
      type,
      name,
      category: 'point',
      geometry: 'Point',
      minPoints: 1,
      maxPoints: 1,
      defaultParams,
      capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
      style: (merged) => createMarkerStyle(type, merged.params),
      generate: ([pt]) => pt,
    };
    return registry.register(def);
  });
  releases.push(registry.registerStyle('Pennant', (p) => createMarkerStyle('Pennant', p.params)));
  return () => releases.forEach((release) => release());
}
