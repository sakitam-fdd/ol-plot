import { editingTools } from './editing-tools';
import { benchmark } from './render-benchmark';
import { createShapeIconElement } from './shape-icons';
import { exportMap } from 'ol-plot/export-map';
import { installExample } from '../grid-plugin/src/index';
import { selfIntersections, type Coordinate } from 'ol-plot';
import VectorSource from 'ol/source/Vector.js';
import Point from 'ol/geom/Point.js';
import Feature from 'ol/Feature.js';
import { PlotTypes } from 'ol-plot';
import './workbench.css';
import type Map from 'ol/Map.js';
import type Plot from 'ol-plot';

export function workbench(
  map: Map,
  plot: Plot,
  root: HTMLElement,
  reset: () => void,
  getFeature: () => Feature | null | undefined,
  gridStarted: (diamond?: boolean | 'dimension' | 'hole' | 'part') => void,
) {
  const panel = document.createElement('section');
  panel.className = 'plot-actions';
  root.prepend(panel);
  const output = document.createElement('output');
  output.setAttribute('aria-live', 'polite');
  panel.append(output);
  function action(label: string, run: () => void, iconType?: string) {
    const button = document.createElement('button');
    button.type = 'button';
    if (iconType) {
      const iconWrap = document.createElement('span');
      iconWrap.className = 'plot-action-icon';
      iconWrap.setAttribute('aria-hidden', 'true');
      iconWrap.appendChild(createShapeIconElement(iconType, 15));
      const text = document.createElement('span');
      text.textContent = label;
      button.append(iconWrap, text);
    } else {
      button.textContent = label;
    }
    button.onclick = run;
    panel.insertBefore(button, output);
    return button;
  }
  const selected = () => plot.store.getSelected().filter((f) => !f.get('locked'));
  let mode: 'extent' | 'contains' | 'intersects' = 'extent';
  let restricted = false;
  const events = document.createElement('output');
  events.className = 'plot-events';
  panel.append(events);
  const attach = () =>
    plot.attachEditControl({
      selectionMode: mode,
      color: restricted ? '#c2410c' : undefined,
      size: restricted ? 44 : undefined,
      rotationRange: restricted ? [-45, 45] : undefined,
      sizeRange: restricted ? [32, 600] : undefined,
      scaleAxis: restricted ? 'x' : 'both',
      onEvent: (e) => {
        events.dataset.lastEvent = e.type;
        if (e.type === 'transformCancel') events.dataset.cancelled = 'true';
        events.value =
          e.type + ' · ' + e.features.length + (e.type === 'selectionChange' ? '' : ' · ' + e.value.toFixed(2));
      },

      onReset: reset,
      onStatus: (text) => {
        output.value = text;
      },
      onSelection: (available) => {
        remove.disabled = !available;
      },
    });
  let control: ReturnType<typeof attach> | undefined;
  const clear = () => control?.clear();
  const start = action('框选', () => control?.start());
  const remove = action('删除选中', () => control?.removeSelected());
  remove.disabled = true;
  const exit = action('退出框选', clear);
  control = attach();
  const toggle = action('卸载编辑控件', () => {
    if (control) {
      control.destroy();
      control = undefined;
    } else control = attach();
    start.disabled = exit.disabled = !control;
    toggle.textContent = control ? '卸载编辑控件' : '启用编辑控件';
  });
  function reload() {
    if (control) {
      control.destroy();
      control = attach();
    }
  }
  const strategy = action('范围框选', () => {
    mode = mode === 'extent' ? 'intersects' : mode === 'intersects' ? 'contains' : 'extent';
    strategy.textContent = { extent: '范围框选', intersects: '精确相交', contains: '全包含' }[mode];
    reload();
  });
  const limits = action('启用约束', () => {
    restricted = !restricted;
    limits.textContent = restricted ? '关闭约束' : '启用约束';
    reload();
  });
  action('锁定或解锁首点', () => {
    const f = getFeature();
    if (!f) return;
    const locked = f.get('lockedVertices')?.includes(0);
    const prior = f.get('lockedVertices') || [];
    plot.store.update(f.getId()!, { lockedVertices: locked ? prior.filter((i: number) => i !== 0) : [...prior, 0] });
    output.value = locked ? '首点已解锁' : '首点已锁定';
  });
  for (const key of ['undo', 'redo'] as const)
    action(key === 'undo' ? '撤销' : '重做', () => {
      clear();
      reset();
      output.value = plot.history[key]() ? '已执行' : '没有可用记录';
      reset();
    });
  const lifecycle = new AbortController();
  for (const ratio of [1, 2]) {
    const button = action(ratio === 1 ? '导出 PNG' : '高清 PNG', async () => {
      button.disabled = true;
      output.value = '等待地图渲染…';
      try {
        const ready = await exportMap(map, ratio, lifecycle.signal);
        output.value = ready ? '已生成 PNG' : '等待超时，已导出当前画面';
      } catch (error) {
        output.value =
          error instanceof DOMException && error.name === 'SecurityError'
            ? '底图污染画布，请启用匿名跨域并配置瓦片 CORS'
            : 'PNG 编码失败，请检查画布尺寸';
      } finally {
        button.disabled = false;
      }
    });
  }
  for (const [label, op] of [
    ['修复面', 'repair'],
    ['合并面', 'union'],
    ['相交面', 'intersection'],
    ['面差集', 'difference'],
    ['对称差', 'xor'],
  ] as const) {
    const button = action(label, async () => {
      const inputs = selected();
      button.disabled = true;
      try {
        const { combine } = await import('ol-plot/topology');
        if (
          lifecycle.signal.aborted ||
          inputs.length !== selected().length ||
          inputs.some((f, i) => selected()[i] !== f)
        )
          return;
        const count = combine(plot, inputs, op);
        if (count) {
          clear();
          reset();
        }
        output.value = count ? '已新增结果，含 ' + count + ' 个面部件' : '结果为空，保留原图';
      } catch (error) {
        output.value = error instanceof Error ? error.message : '运算失败';
      } finally {
        button.disabled = false;
      }
    });
  }
  let testing = false;
  for (const n of [1000, 10000]) {
    action(n + ' 点渲染', async () => {
      if (testing) return;
      testing = true;
      output.value = '测量 30 帧…';
      try {
        output.value = await benchmark(map, n, lifecycle.signal);
      } catch {
        output.value = '渲染测试中断';
      } finally {
        testing = false;
      }
    });
  }
  const uninstallExample = installExample(plot, 100000);
  action(
    '插件菱形',
    () => {
      clear();
      plot.plotEdit.deactivate();
      reset();
      plot.plotDraw.activate('GridDiamond', { showVertices: true });
      gridStarted(true);
      output.value = '依次选择中心、一个顶点';
    },
    'GridDiamond',
  );
  action(
    '网格折线',
    () => {
      clear();
      plot.plotEdit.deactivate();
      reset();
      plot.plotDraw.activate(PlotTypes.POLYLINE, { behaviors: ['grid'], showVertices: true });
      gridStarted();
    },
    'GridPolyline',
  );
  action('多边形挖孔', () => {
    const f = getFeature();
    if (!f || !plot.plotDraw.drawHole(f, { showVertices: true })) {
      output.value = '请先单击选择一个未锁定的面要素';
      return;
    }
    clear();
    gridStarted('hole');
    output.value = '在所选多边形内部绘制孔洞，双击结束';
  });
  action('追加部件', () => {
    const f = getFeature();
    if (!f || !plot.plotDraw.appendPart(f, { showVertices: true })) {
      output.value = '请先单击选择一个未锁定的线或面要素';
      return;
    }
    clear();
    gridStarted('part');
    output.value = '继续绘制新部件以合并到当前要素，双击结束';
  });
  action('检查自交', () => {
    const g = getFeature()?.getGeometry();
    if (!g || !['LineString', 'Polygon'].includes(g.getType())) {
      output.value = '请单击选择折线或面';
      return;
    }
    const path =
      g.getType() === 'Polygon'
        ? (g as import('ol/geom/Polygon.js').default).getCoordinates()[0]
        : (g as import('ol/geom/LineString.js').default).getCoordinates();
    output.value = '自交线段对 ' + selfIntersections(path as Coordinate[]).length;
  });
  for (const n of [1000, 10000])
    action(n + ' 点基准', () => {
      const start = performance.now();
      const source = new VectorSource({
        features: Array.from({ length: n }, (_, i) => new Feature(new Point([i % 100, Math.floor(i / 100)]))),
      });
      const built = performance.now();
      let hits = 0;
      for (let i = 0; i < 100; i++) hits += source.getFeaturesInExtent([i, 0, i + 5, 5]).length;
      output.value =
        '建点及索引 ' +
        (built - start).toFixed(1) +
        ' ms，100 次查询 ' +
        (performance.now() - built).toFixed(1) +
        ' ms，命中 ' +
        hits;
      source.clear(true);
    });
  const click = editingTools(map, plot, action, reset, getFeature, output, lifecycle.signal, () =>
    gridStarted('dimension'),
  );
  return {
    click,
    action,
    clear,
    output,
    destroy() {
      lifecycle.abort();
      uninstallExample();
      control?.destroy();
      panel.remove();
    },
  };
}
