// Polyfill DOM image constructors checked with `instanceof` by OpenLayers (e.g. ol@8.2.0 IconImage)
// when unit tests run under Vitest's Node environment.
const g = globalThis as Record<string, unknown>;

if (typeof g.HTMLImageElement === 'undefined') {
  g.HTMLImageElement = function HTMLImageElement() {};
}
if (typeof g.HTMLCanvasElement === 'undefined') {
  g.HTMLCanvasElement = function HTMLCanvasElement() {};
}
if (typeof g.ImageBitmap === 'undefined') {
  g.ImageBitmap = function ImageBitmap() {};
}
