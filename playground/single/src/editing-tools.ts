import { editing } from 'ol-plot/workflow';
import type Plot from 'ol-plot';
import type Feature from 'ol/Feature.js';
import type Map from 'ol/Map.js';

export function editingTools(
  map: Map,
  plot: Plot,
  action: (label: string, run: () => void) => HTMLButtonElement,
  reset: () => void,
  current: () => Feature | null | undefined,
  output: HTMLOutputElement,
  signal: AbortSignal,
  dimensionStarted: () => void,
) {
  const workflow = editing(plot);
  const { plotEdit: edit, plotDraw: draw, history, store } = plot;
  edit.vertexTools = true;
  edit.snap = { vertex: true, edge: true, midpoint: true };
  const target = map.getTargetElement();
  const viewport = map.getViewport();
  if (!target || !viewport) throw new Error('请先将地图挂载到页面，再初始化编辑工具');
  const oldIndex = target.getAttribute('tabindex');
  target.tabIndex = 0;
  const interactive = (e: Event) =>
    e.target instanceof Element && e.target.closest('input,textarea,select,button,[contenteditable]');
  target.addEventListener(
    'pointerdown',
    (e) => {
      if (!interactive(e)) target.focus({ preventScroll: true });
    },
    { signal, capture: true },
  );
  function report(count: number | boolean) {
    reset();
    output.value = count ? '已执行 · 选中 ' + workflow.targets().length : '无可操作对象或记录';
  }
  target.addEventListener(
    'keydown',
    (e) => {
      if (interactive(e) || draw.isDrawing() || e.altKey || e.isComposing) return;
      const step = e.shiftKey ? 10 : 1;
      const shortcuts: Record<string, () => number | boolean> =
        e.ctrlKey || e.metaKey
          ? {
              a: () => workflow.select('all'),
              c: workflow.copy,
              v: workflow.paste,
              d: workflow.duplicate,
              z: () => (e.shiftKey ? history.redo() : history.undo()),
              y: () => history.redo(),
            }
          : {
              delete: workflow.remove,
              backspace: workflow.remove,
              escape: () => {
                history.cancelEdit();
                edit.deactivate();
                store.select([]);
                return true;
              },
              arrowup: () => workflow.nudge(0, -step),
              arrowdown: () => workflow.nudge(0, step),
              arrowleft: () => workflow.nudge(-step, 0),
              arrowright: () => workflow.nudge(step, 0),
            };
      const key = e.key.toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(shortcuts, key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (key === 'c') output.value = '已复制 ' + shortcuts[key]();
      else report(shortcuts[key]());
    },
    { signal, capture: true },
  );
  const dialog = document.createElement('dialog');
  dialog.className = 'plot-editor';
  dialog.setAttribute('aria-label', '编辑工作台');
  document.body.append(dialog);
  const field = (name: string, value: string, kind = 'text') => {
    const label = document.createElement('label');
    const title = document.createElement('span');
    title.className = 'plot-editor-label';
    title.textContent = name;
    const input = kind === 'textarea' ? document.createElement('textarea') : document.createElement('input');
    if (input instanceof HTMLInputElement) input.type = kind;
    input.value = value;
    label.append(title, input);
    dialog.append(label);
    return input;
  };
  function button(label: string, run: () => void, disabled = false) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.disabled = disabled;
    b.onclick = () => {
      try {
        run();
      } catch (error) {
        message.textContent = String(error);
      }
    };
    dialog.append(b);
  }
  const message = document.createElement('strong');
  message.setAttribute('role', 'status');
  function open() {
    if (draw.isDrawing()) {
      output.value = '请先结束绘制';
      return;
    }
    dialog.replaceChildren();
    message.textContent = '';
    const targets = workflow.targets();
    const feature = current() || targets[0] || store.getSelected()[0];
    const heading = document.createElement('b');
    heading.textContent = '已选 ' + targets.length + (history.inEdit ? ' · 事务中' : '');
    dialog.append(heading);
    button('关闭', () => dialog.close());
    function run(fn: () => number | boolean) {
      const result = fn();
      report(result);
      open();
      message.textContent = output.value;
    }
    button('全选', () => run(() => workflow.select('all')));
    button('反选', () => run(() => workflow.select('invert')));
    button('选择同类', () => run(() => workflow.select('type', feature?.get('plotType'))), !feature);
    button('复制', () => {
      message.textContent = '已复制 ' + workflow.copy();
    });
    button('粘贴', () => run(workflow.paste));
    button('创建副本', () => run(workflow.duplicate));
    const modes = {
      left: '左对齐',
      right: '右对齐',
      top: '顶对齐',
      bottom: '底对齐',
      centerX: '水平居中',
      centerY: '垂直居中',
      spaceX: '横向等距',
      spaceY: '纵向等距',
    };
    for (const mode of Object.keys(modes) as (keyof typeof modes)[])
      button(modes[mode], () => run(() => workflow.arrange(mode)), targets.length < (mode.startsWith('space') ? 3 : 2));
    button(
      '开始事务',
      () => {
        history.beginEdit();
        dialog.close();
        output.value = '事务中，可提交或回滚';
      },
      history.inEdit,
    );
    button(
      '提交事务',
      () =>
        run(() => {
          edit.deactivate();
          return history.commitEdit();
        }),
      !history.inEdit,
    );
    button('回滚事务', () => run(() => history.cancelEdit()), !history.inEdit);
    button('绘制尺寸线', () => {
      dialog.close();
      edit.deactivate();
      store.select([]);
      reset();
      draw.activate('Polyline', { annotation: { kind: 'dimension' } });
      dimensionStarted();
      map.getTargetElement()?.focus({ preventScroll: true });
    });
    dialog.append(message);
    if (feature && store.get(feature.getId()!) === feature && targets.length <= 1) {
      const id = feature.getId()!;
      const title = document.createElement('small');
      title.textContent = feature.get('plotType') + ' · ID ' + id;
      dialog.append(title);
      const locked = !!feature.get('locked');
      const name = field('名称', feature.get('name') ?? '');
      const group = field('分组', feature.get('group') ?? '');
      name.disabled = group.disabled = locked;
      button(
        '保存属性',
        () => {
          store.update(id, { name: name.value, group: group.value });
          message.textContent = '属性已保存';
        },
        locked,
      );
      button(locked ? '解锁' : '锁定', () => {
        store.update(id, { locked: !locked });
        open();
      });
      const points: number[][] = (feature.getGeometry() as any).getPoints();
      const coords = field('控制点 [X,Y] · 地图坐标', JSON.stringify(points), 'textarea');
      coords.disabled = locked;
      function apply() {
        const next = JSON.parse(coords.value);
        if (!Array.isArray(next) || !next.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))
          throw Error('请输入二维坐标数组');
        store.select([]);
        edit.activate(feature!);
        if (!edit.setControlPoints(next)) throw Error('请检查点数、锁定状态和几何有效性');
        dialog.close();
      }
      button('应用坐标', apply, locked);
      if (points.length >= 2) {
        const [[x, y], [u, v]] = points;
        const length = field(
          feature.get('plotType') === 'Circle' ? '半径' : '首段长度',
          String(Math.hypot(u - x, v - y)),
          'number',
        );
        const angle = field('角度 °', String((Math.atan2(v - y, u - x) * 180) / Math.PI), 'number');
        length.disabled = angle.disabled = locked;
        button(
          '应用极坐标',
          () => {
            const d = Number(length.value),
              a = (Number(angle.value) * Math.PI) / 180;
            if (!(d > 0) || !angle.value) throw Error('请输入正长度和角度');
            coords.value = JSON.stringify([points[0], [x + d * Math.cos(a), y + d * Math.sin(a)], ...points.slice(2)]);
            apply();
          },
          locked,
        );
      }
    }
    if (!dialog.open) dialog.showModal();
  }
  const launcher = action('编辑工作台', open);
  launcher.parentElement!.prepend(launcher);
  const stats = document.createElement('div');
  stats.className = 'plot-measures';
  viewport.append(stats);
  function measure() {
    const shape = draw.plot;
    const points = shape?.getPoints() || [];
    if (!shape || points.length < 2) {
      stats.textContent = '';
      return;
    }
    const [a, b] = points.slice(-2);
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const total =
      'getArea' in shape
        ? '面积 ' + Math.abs(shape.getArea()).toFixed(2)
        : 'getLength' in shape
        ? '总长 ' + shape.getLength().toFixed(2)
        : '';
    stats.textContent =
      total +
      ' · 末段 ' +
      Math.hypot(dx, dy).toFixed(2) +
      ' · ' +
      ((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1) +
      '°';
  }
  map.on('postrender', measure);
  signal.addEventListener('abort', () => {
    map.un('postrender', measure);
    stats.remove();
    dialog.remove();
    if (oldIndex === null) target.removeAttribute('tabindex');
    else target.setAttribute('tabindex', oldIndex);
  });
  return (feature: Feature | undefined, event: MouseEvent) => {
    if (workflow.click(feature, event)) {
      reset();
      return true;
    }
    if (store.getSelected().length) store.select([]);
    return false;
  };
}
