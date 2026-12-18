import type Map from 'ol/Map.js';

// Wait for the current OL frame. Slow or unavailable tiles should not block an offline export.
export async function exportMap(map: Map, ratio = 1, signal?: AbortSignal) {
  if (signal?.aborted) return false;
  const frame = new Promise<boolean>((resolve) => {
    function finish(ok: boolean) {
      clearTimeout(timer);
      map.un('rendercomplete', done);
      signal?.removeEventListener('abort', cancel);
      resolve(ok);
    }
    const done = () => finish(true);
    const cancel = () => finish(false);
    const timer = setTimeout(cancel, 2500);
    map.on('rendercomplete', done);
    signal?.addEventListener('abort', cancel);
    map.render();
  });
  if (signal?.aborted) return false;
  const [complete] = await Promise.all([
    frame,
    Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 2500))]),
  ]);
  if (signal?.aborted) return false;
  const viewport = map.getViewport();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = map.getSize()!.map((n) => n * ratio);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(ratio, ratio);
  viewport.querySelectorAll<HTMLCanvasElement>('.ol-layer canvas, canvas.ol-layer').forEach((layer) => {
    if (!layer.width) return;
    ctx.save();
    ctx.globalAlpha = Number(layer.parentElement?.style.opacity || layer.style.opacity || 1);
    if (layer.style.transform)
      ctx.setTransform(new DOMMatrix().scale(ratio).multiply(new DOMMatrix(layer.style.transform)));
    else ctx.scale(layer.clientWidth / layer.width, layer.clientHeight / layer.height);
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  });
  const origin = viewport.getBoundingClientRect();
  viewport.querySelectorAll<HTMLTextAreaElement>('textarea.ol-plot-text-editor').forEach((el) => {
    const rect = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    ctx.save();
    ctx.translate(rect.left - origin.left, rect.top - origin.top);
    ctx.fillStyle = css.backgroundColor;
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.beginPath();
    ctx.rect(0, 0, rect.width, rect.height);
    ctx.clip();
    ctx.font = css.font || css.fontSize + ' ' + css.fontFamily;
    ctx.textBaseline = 'top';
    ctx.fillStyle = css.color;
    const leading = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.2;
    const left = el.clientLeft + parseFloat(css.paddingLeft);
    const width = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    let y = el.clientTop + parseFloat(css.paddingTop) - el.scrollTop + (leading - parseFloat(css.fontSize)) / 2;
    ctx.direction = css.direction === 'rtl' ? 'rtl' : 'ltr';
    ctx.textAlign = css.textAlign as CanvasTextAlign;
    const x =
      left +
      (css.textAlign === 'center' ? width / 2 : css.textAlign === 'right' || css.textAlign === 'end' ? width : 0);

    function write(line: string) {
      ctx.fillText(line, x - el.scrollLeft, y);
      y += leading;
    }
    for (const paragraph of el.value.split('\n')) {
      let line = '';
      for (const ch of paragraph) {
        if (line && ctx.measureText(line + ch).width > width) {
          write(line);
          line = '';
        }
        line += ch;
      }
      write(line);
    }
    ctx.restore();
  });
  const link = document.createElement('a');
  link.download = 'plot.png';
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  if (signal?.aborted) return false;
  if (!blob) throw new Error('PNG encoding failed');
  link.href = URL.createObjectURL(blob);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  return complete;
}
