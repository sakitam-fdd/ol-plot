import { Point } from 'ol/geom';
import { Circle, Fill, Stroke, Style, Text } from 'ol/style';
import type { PlotAnnotation } from '../types';

/** Vector annotations are rendered into the layer canvas, including during export. */
export function annotationStyle(annotation: PlotAnnotation) {
  const color = annotation.color || '#2456b8';
  const fill = new Fill({ color });
  const white = new Fill({ color: '#fff' });
  const stroke = new Stroke({ color, width: 2 });
  const number = annotation.kind === 'number';
  const callout = annotation.kind === 'callout';
  const text = new Text({
    text: String(annotation.text ?? ''),
    font: 'bold 14px sans-serif',
    fill: number ? white : fill,
    stroke: number ? undefined : new Stroke({ color: '#fff', width: 3 }),
    backgroundFill: callout ? white : undefined,
    backgroundStroke: callout ? stroke : undefined,
    padding: [5, 8, 5, 8],
    offsetY: annotation.kind === 'dimension' ? -12 : 0,
  });
  const label = new Style({
    text,
    image: number ? new Circle({ radius: 14, fill, stroke: new Stroke({ color: '#fff', width: 2 }) }) : undefined,
  });
  const line = new Style({ stroke });
  if (callout) {
    label.setGeometry((feature: any) => new Point(feature.getGeometry().getLastCoordinate()));
    return [line, label];
  }
  if (annotation.kind === 'dimension') {
    label.setStroke(stroke);
    const perFeature = new WeakMap<object, Style>();
    return (feature: any) => {
      const length = feature.getGeometry().getLength();
      const formatted = length.toFixed(2) + (annotation.text ? ` ${annotation.text}` : '');
      if (feature && typeof feature === 'object') {
        let cached = perFeature.get(feature);
        if (!cached) {
          cached = label.clone();
          perFeature.set(feature, cached);
        }
        cached.getText()?.setText(formatted);
        return cached;
      }
      const fresh = label.clone();
      fresh.getText()?.setText(formatted);
      return fresh;
    };
  }
  return label;
}
