import { intersects, boundingExtent } from 'ol/extent';
import type { Coordinate } from '../types';

interface Item {
  bounds: number[];
  a: Coordinate;
  b?: Coordinate;
  control: boolean;
}
interface Node {
  bounds: number[];
  items?: Item[];
  children?: Node[];
}
const cache = new WeakMap<object, { revision: number; root: Node }>();

function build(items: Item[]): Node {
  const bounds = [Infinity, Infinity, -Infinity, -Infinity];
  items.forEach(({ bounds: b }) => {
    bounds[0] = Math.min(bounds[0], b[0]);
    bounds[1] = Math.min(bounds[1], b[1]);
    bounds[2] = Math.max(bounds[2], b[2]);
    bounds[3] = Math.max(bounds[3], b[3]);
  });
  if (items.length <= 16) return { bounds, items };
  const axis = bounds[2] - bounds[0] > bounds[3] - bounds[1] ? 0 : 1;
  items.sort((a, b) => a.bounds[axis] - b.bounds[axis]);
  const mid = Math.floor(items.length / 2);
  return { bounds, children: [build(items.slice(0, mid)), build(items.slice(mid))] };
}

function indexGeometry(geometry: any) {
  const items: Item[] = [];
  function line(points: Coordinate[], control: boolean, actual: boolean) {
    points.forEach((a, i) => {
      if (control) items.push({ a, control: true, bounds: boundingExtent([a]) });
      if (!i) return;
      const b = points[i - 1];
      if (control) {
        const mid: Coordinate = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        items.push({ a: mid, b, control: true, bounds: boundingExtent([mid]) });
      }
      if (actual) items.push({ a, b, control: false, bounds: boundingExtent([a, b]) });
    });
  }
  const type = geometry.getType();
  const simple = geometry.getPoints && !type.startsWith('Multi') && geometry.getPlotType?.() !== 'PolygonWithHoles';
  if (simple) line(geometry.getPoints(), true, false);
  const visit = (points: Coordinate[]) => line(points, !simple, true);
  if (type === 'Point' && !simple) visit([geometry.getCoordinates()]);
  else if (type === 'LineString') visit(geometry.getCoordinates());
  else if (type === 'Polygon' || type === 'MultiLineString') geometry.getCoordinates().forEach(visit);
  else if (type === 'MultiPolygon') geometry.getCoordinates().forEach((part: Coordinate[][]) => part.forEach(visit));
  return build(items);
}

/** Only the changed geometry is rebuilt. Detached geometries remain collectible. */
export function querySnap(geometry: any, extent: number[], accept: (item: Item) => void) {
  const revision = geometry.getRevision();
  let entry = cache.get(geometry);
  if (!entry || entry.revision !== revision) {
    entry = { revision, root: indexGeometry(geometry) };
    cache.set(geometry, entry);
  }
  function scan(node: Node) {
    if (!intersects(node.bounds, extent)) return;
    node.children?.forEach(scan);
    node.items?.forEach((item) => {
      if (intersects(item.bounds, extent)) accept(item);
    });
  }
  scan(entry.root);
}
