interface PathNode {
  d: string;
  fill?: string;
  fillOpacity?: number;
  fillRule?: 'nonzero' | 'evenodd';
  strokeWidth?: number;
  strokeDasharray?: string;
  strokeOpacity?: number;
}

interface CircleNode {
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  strokeWidth?: number;
}

interface IconSpec {
  paths: PathNode[];
  circles?: CircleNode[];
}

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS: Record<string, IconSpec> = {
  Point: {
    paths: [{ d: 'M12 2.5v2.8M12 18.7v2.8M2.5 12h2.8M18.7 12h2.8' }],
    circles: [
      { cx: 12, cy: 12, r: 6.5, fill: 'currentColor', fillOpacity: 0.14 },
      { cx: 12, cy: 12, r: 2.3, fill: 'currentColor', stroke: 'none' },
    ],
  },
  Pennant: {
    paths: [
      { d: 'M6 20.5V4' },
      { d: 'M6 4.8L19 8.8L6 12.8Z', fill: 'currentColor', fillOpacity: 0.22 },
    ],
    circles: [{ cx: 6, cy: 20, r: 1.5, fill: 'currentColor', stroke: 'none' }],
  },
  TextArea: {
    paths: [
      {
        d: 'M4.5 5.5h15a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17V7a1.5 1.5 0 0 1 1.5-1.5Z',
        strokeDasharray: '3 2',
      },
      { d: 'M8.5 9.5h7M12 9.5v5.5' },
    ],
  },
  Polyline: {
    paths: [{ d: 'M4 17.5L9 8.5L15 13.5L20 6.5' }],
    circles: [
      { cx: 4, cy: 17.5, r: 1.5, fill: 'currentColor', stroke: 'none' },
      { cx: 9, cy: 8.5, r: 1.5, fill: 'currentColor', stroke: 'none' },
      { cx: 15, cy: 13.5, r: 1.5, fill: 'currentColor', stroke: 'none' },
      { cx: 20, cy: 6.5, r: 1.5, fill: 'currentColor', stroke: 'none' },
    ],
  },
  Curve: {
    paths: [{ d: 'M4 17.5C6.5 6.5 11.5 6.5 12 12C12.5 17.5 17.5 17.5 20 6.5' }],
    circles: [
      { cx: 4, cy: 17.5, r: 1.4, fill: 'currentColor', stroke: 'none' },
      { cx: 20, cy: 6.5, r: 1.4, fill: 'currentColor', stroke: 'none' },
    ],
  },
  FreeHandLine: {
    paths: [{ d: 'M3.5 15.5C5.2 9.5 7.4 7.5 9.2 11C10.8 14.2 12 16.5 14 13.5C15.8 10.8 17.8 6.8 20.5 8' }],
  },
  Arc: {
    paths: [{ d: 'M4 17A9.2 9.2 0 0 1 20 17' }],
    circles: [
      { cx: 4, cy: 17, r: 1.4, fill: 'currentColor', stroke: 'none' },
      { cx: 12, cy: 8, r: 1.4, fill: 'currentColor', stroke: 'none' },
      { cx: 20, cy: 17, r: 1.4, fill: 'currentColor', stroke: 'none' },
    ],
  },
  Circle: {
    paths: [{ d: 'M12 12L17.3 6.7', strokeDasharray: '2 2', strokeOpacity: 0.75 }],
    circles: [
      { cx: 12, cy: 12, r: 7.8, fill: 'currentColor', fillOpacity: 0.16 },
      { cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' },
    ],
  },
  Ellipse: {
    paths: [{ d: 'M3 12a9 5.8 0 1 0 18 0a9 5.8 0 1 0-18 0Z', fill: 'currentColor', fillOpacity: 0.16 }],
    circles: [{ cx: 12, cy: 12, r: 1.3, fill: 'currentColor', stroke: 'none' }],
  },
  RectAngle: {
    paths: [{ d: 'M4 6.5h16v11H4Z', fill: 'currentColor', fillOpacity: 0.16 }],
  },
  RectInclined1: {
    paths: [
      { d: 'M5 16.2L13 5L19 9.2L11 20.4Z', fill: 'currentColor', fillOpacity: 0.16 },
      { d: 'M5 16.2L13 5', strokeWidth: 2.3 },
    ],
  },
  RectInclined2: {
    paths: [
      { d: 'M4.5 11L14.8 5.2L19.5 13.5L9.2 19.3Z', fill: 'currentColor', fillOpacity: 0.16 },
      { d: 'M4.5 11L19.5 13.5', strokeDasharray: '2.2 2', strokeOpacity: 0.75 },
    ],
  },
  Polygon: {
    paths: [{ d: 'M5 10L12 4L19.5 9L17 19.2L7 19.2Z', fill: 'currentColor', fillOpacity: 0.16 }],
  },
  FreePolygon: {
    paths: [
      {
        d: 'M6.5 7.5C9.5 4.2 15.5 4.6 18 7.5C20.2 10.2 19.8 14.5 17.5 16.8C15.2 19 12 19.8 8.5 18.8C5.2 17.8 4 15.2 4 12.5C4 10.5 5 9 6.5 7.5Z',
        fill: 'currentColor',
        fillOpacity: 0.16,
        strokeDasharray: '3 1.5',
      },
    ],
  },
  Lune: {
    paths: [{ d: 'M4.5 16.5A9 9 0 0 1 19.5 16.5Q12 12 4.5 16.5Z', fill: 'currentColor', fillOpacity: 0.2 }],
  },
  Sector: {
    paths: [{ d: 'M12 18.5L4.8 9.8A9.8 9.8 0 0 1 19.2 9.8Z', fill: 'currentColor', fillOpacity: 0.18 }],
  },
  ClosedCurve: {
    paths: [
      {
        d: 'M12 4.5C16.5 4.5 19.5 7.2 19.5 11.2C19.5 15.5 16.2 19.5 12 19.5C7.8 19.5 4.5 16.5 4.5 12.5C4.5 7.8 7.5 4.5 12 4.5Z',
        fill: 'currentColor',
        fillOpacity: 0.16,
      },
    ],
  },
  GatheringPlace: {
    paths: [
      {
        d: 'M7.5 6.8C9.8 4.8 14.4 4.8 16.6 6.8C19.2 9 19.5 13 17.6 15.8C16 18.4 13.4 19 11.8 17.6C11 16.9 10 16.9 9.2 17.6C7 19.2 4.4 17.2 4.5 14.2C4.6 11.2 5.4 8.6 7.5 6.8Z',
        fill: 'currentColor',
        fillOpacity: 0.18,
      },
    ],
  },
  StraightArrow: {
    paths: [{ d: 'M5 19L19 5' }, { d: 'M12.5 5H19V11.5' }],
  },
  FineArrow: {
    paths: [
      {
        d: 'M4.8 18.6L13.6 9.8L11.4 7.6L19.5 4.5L16.4 12.6L14.2 10.4L6.4 19.4Z',
        fill: 'currentColor',
        fillOpacity: 0.2,
      },
    ],
  },
  AssaultDirection: {
    paths: [
      {
        d: 'M4 17.4L11.6 9.8L9.6 7.8L19.5 4.5L16.2 14.4L14.2 12.4L7.4 19.6Z',
        fill: 'currentColor',
        fillOpacity: 0.28,
      },
    ],
  },
  AttackArrow: {
    paths: [
      {
        d: 'M4.5 18.6C6.4 13.6 9.8 10.4 14 9.2L12.6 7L20 5.8L16.2 12.8L15 10.8C11.8 12 9.4 14.8 8.4 19.4Z',
        fill: 'currentColor',
        fillOpacity: 0.2,
      },
    ],
  },
  TailedAttackArrow: {
    paths: [
      {
        d: 'M4.5 18.6C6.4 13.6 9.8 10.4 14 9.2L12.6 7L20 5.8L16.2 12.8L15 10.8C11.8 12 10 14.8 9.6 19.4L7.4 17.2Z',
        fill: 'currentColor',
        fillOpacity: 0.2,
      },
    ],
  },
  SquadCombat: {
    paths: [
      {
        d: 'M5 19.4C6.4 14 9.8 10.4 14.8 8.8L13.6 6.8L20 5.8L16.2 11.6L15.4 10C11.4 11.6 8.2 14.6 6.6 19.4Z',
        fill: 'currentColor',
        fillOpacity: 0.18,
      },
    ],
  },
  TailedSquadCombat: {
    paths: [
      {
        d: 'M4.5 19C6.2 13.8 9.8 10.4 14.8 8.8L13.6 6.8L20 5.8L16.2 11.6L15.4 10C11.4 11.6 9 14.8 8 19.4L6.4 17.5Z',
        fill: 'currentColor',
        fillOpacity: 0.18,
      },
    ],
  },
  DoubleArrow: {
    paths: [
      {
        d: 'M5.5 19C4.6 13.6 6.2 9.6 9.2 7.5L7.6 6.6L11.4 5.2L10.6 9L9.8 8.2C8.2 10.4 8 13.8 9.5 16.6H14.5C16 13.8 15.8 10.4 14.2 8.2L13.4 9L12.6 5.2L16.4 6.6L14.8 7.5C17.8 9.6 19.4 13.6 18.5 19Z',
        fill: 'currentColor',
        fillOpacity: 0.2,
      },
    ],
  },
  RectFlag: {
    paths: [
      { d: 'M6 20.5V4' },
      { d: 'M6 4.8H18.5V12.5H6Z', fill: 'currentColor', fillOpacity: 0.2 },
    ],
  },
  TriangleFlag: {
    paths: [
      { d: 'M6 20.5V4' },
      { d: 'M6 4.8L19 8.8L6 12.8Z', fill: 'currentColor', fillOpacity: 0.2 },
    ],
  },
  CurveFlag: {
    paths: [
      { d: 'M6 20.5V4' },
      { d: 'M6 5.2C9 3.8 12 6.8 18.5 5.2V12.6C12 14.2 9 11.2 6 12.6Z', fill: 'currentColor', fillOpacity: 0.2 },
    ],
  },
  RegularPolygon: {
    paths: [{ d: 'M12 3.8L19 7.9V16.1L12 20.2L5 16.1V7.9Z', fill: 'currentColor', fillOpacity: 0.16 }],
  },
  RoundedRectangle: {
    paths: [
      {
        d: 'M7.5 6H16.5A3.5 3.5 0 0 1 20 9.5V14.5A3.5 3.5 0 0 1 16.5 18H7.5A3.5 3.5 0 0 1 4 14.5V9.5A3.5 3.5 0 0 1 7.5 6Z',
        fill: 'currentColor',
        fillOpacity: 0.16,
      },
    ],
  },
  Star: {
    paths: [
      {
        d: 'M12 3.6L14.5 8.9L20.4 9.6L16 13.6L17.2 19.4L12 16.4L6.8 19.4L8 13.6L3.6 9.6L9.5 8.9Z',
        fill: 'currentColor',
        fillOpacity: 0.18,
      },
    ],
  },
  Annulus: {
    paths: [
      {
        d: 'M12 3.8a8.2 8.2 0 1 0 0 16.4a8.2 8.2 0 1 0 0-16.4ZM12 8.2a3.8 3.8 0 1 1 0 7.6a3.8 3.8 0 1 1 0-7.6Z',
        fill: 'currentColor',
        fillOpacity: 0.18,
        fillRule: 'evenodd',
      },
    ],
  },
  AnnularSector: {
    paths: [
      {
        d: 'M5.5 9.6A8.8 8.8 0 0 1 18.5 9.6L15.4 13.2A4.5 4.5 0 0 0 8.6 13.2Z',
        fill: 'currentColor',
        fillOpacity: 0.18,
      },
    ],
  },
  BezierCurve: {
    paths: [
      { d: 'M4 18C5.2 6.8 18.8 17.2 20 6' },
      { d: 'M4 18L7.2 8.2M20 6L16.8 15.8', strokeDasharray: '2 2', strokeOpacity: 0.65 },
    ],
    circles: [
      { cx: 7.2, cy: 8.2, r: 1.4, fill: 'currentColor', stroke: 'none' },
      { cx: 16.8, cy: 15.8, r: 1.4, fill: 'currentColor', stroke: 'none' },
    ],
  },
  GreatCircle: {
    paths: [
      { d: 'M4 16Q12 4.5 20 15' },
      { d: 'M4 16H20', strokeDasharray: '2 2', strokeOpacity: 0.55 },
    ],
    circles: [
      { cx: 4, cy: 16, r: 1.4, fill: 'currentColor', stroke: 'none' },
      { cx: 20, cy: 15, r: 1.4, fill: 'currentColor', stroke: 'none' },
    ],
  },
  MultiPolygon: {
    paths: [
      { d: 'M3.5 8.2L8.8 4.6L12 9.4L8.2 13.2L4.2 12Z', fill: 'currentColor', fillOpacity: 0.18 },
      { d: 'M13.2 13L18.4 11L20.5 16.4L16 19.4L12.5 16.8Z', fill: 'currentColor', fillOpacity: 0.18 },
    ],
  },
  MultiLineString: {
    paths: [{ d: 'M4 9.5L8 5.2L13 8.2' }, { d: 'M9 18.8L14 14L20 16.8' }],
    circles: [
      { cx: 4, cy: 9.5, r: 1.3, fill: 'currentColor', stroke: 'none' },
      { cx: 20, cy: 16.8, r: 1.3, fill: 'currentColor', stroke: 'none' },
    ],
  },
  GridDiamond: {
    paths: [
      { d: 'M12 3.8L20.2 12L12 20.2L3.8 12Z', fill: 'currentColor', fillOpacity: 0.16 },
      { d: 'M12 6.8v10.4M6.8 12h10.4', strokeDasharray: '2 2', strokeOpacity: 0.7 },
    ],
  },
  GridPolyline: {
    paths: [{ d: 'M4 18V11H11V6H20' }],
    circles: [
      { cx: 4, cy: 18, r: 1.4, fill: 'currentColor', stroke: 'none' },
      { cx: 20, cy: 6, r: 1.4, fill: 'currentColor', stroke: 'none' },
    ],
  },
  dimension: {
    paths: [{ d: 'M4 7v10M20 7v10M6.5 12h11M9 9.5L6.5 12L9 14.5M15 9.5L17.5 12L15 14.5' }],
  },
};

const FALLBACK_ICON: IconSpec = {
  paths: [{ d: 'M12 4L20 12L12 20L4 12Z', fill: 'currentColor', fillOpacity: 0.14 }],
  circles: [{ cx: 12, cy: 12, r: 1.8, fill: 'currentColor', stroke: 'none' }],
};

export function createShapeIconElement(type: string, size = 18): SVGSVGElement {
  const spec = ICONS[type] ?? FALLBACK_ICON;
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');

  for (const node of spec.paths) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', node.d);
    path.setAttribute('fill', node.fill ?? 'none');
    if (node.fillOpacity !== undefined) path.setAttribute('fill-opacity', String(node.fillOpacity));
    if (node.fillRule) path.setAttribute('fill-rule', node.fillRule);
    if (node.strokeWidth !== undefined) path.setAttribute('stroke-width', String(node.strokeWidth));
    if (node.strokeDasharray) path.setAttribute('stroke-dasharray', node.strokeDasharray);
    if (node.strokeOpacity !== undefined) path.setAttribute('stroke-opacity', String(node.strokeOpacity));
    svg.appendChild(path);
  }

  for (const node of spec.circles ?? []) {
    const circle = document.createElementNS(SVG_NS, 'circle');
    circle.setAttribute('cx', String(node.cx));
    circle.setAttribute('cy', String(node.cy));
    circle.setAttribute('r', String(node.r));
    circle.setAttribute('fill', node.fill ?? 'none');
    if (node.fillOpacity !== undefined) circle.setAttribute('fill-opacity', String(node.fillOpacity));
    if (node.stroke) circle.setAttribute('stroke', node.stroke);
    if (node.strokeWidth !== undefined) circle.setAttribute('stroke-width', String(node.strokeWidth));
    svg.appendChild(circle);
  }

  return svg;
}
