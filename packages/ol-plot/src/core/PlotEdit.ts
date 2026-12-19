import { Map, Overlay, Feature, Observable } from 'ol';
import { Style } from 'ol/style';

import type { Point } from '@/utils/utils';
import { bindAll, getuuid } from '@/utils/utils';

import { BASE_HELP_CONTROL_POINT_ID, BASE_HELP_HIDDEN } from '@/constants';
import PlotEvent from '@/core/PlotEvent';
import { CanvasControlPointRenderer } from './CanvasControlPointRenderer';
import { getInteractionLease, type MapInteractionLease } from './InteractionLease';
import { touchDrag } from './touch';
import type { PlotControlPointRenderer, PlotControlPointStyle, PlotEditOptions, PlotSnapOptions } from '../types';
import { resolveCoordinate } from './input';
import type Plot from '../base';
import {
  cloneGeomEnvelope,
  cloneJsonValue,
  cloneParamsRecord,
  isManagedStyle,
  syncFeatureShapeParams,
  valuesEqual,
} from './managedParams';
import { getControlPointMidpoints, isValidPartsMatrix, spliceCompoundParts } from './compound';
import {
  normalizeRadians,
  ORIENTED_TWO_POINT_TYPES,
  readShapeRotation,
  UNIFORM_SCALE_PLOT_TYPES,
} from '../geometry/oriented';
import { editableVertices, minimumPoints, validGeometry } from './shapes';
import * as htmlUtils from '../utils/domUtils';

type Listener = (event: PlotEvent & { feature: import('ol').Feature }) => void;

const RADIAL_CENTER_FIRST_TYPES = new Set<string>([
  'Circle',
  'RegularPolygon',
  'Star',
  'Annulus',
  'Sector',
  'AnnularSector',
]);

function hasCustomStyleRenderer(style: unknown): boolean {
  if (!(style instanceof Style)) return false;
  const hasRenderer = typeof style.getRenderer === 'function' && Boolean(style.getRenderer());
  const hasHitRenderer =
    typeof style.getHitDetectionRenderer === 'function' && Boolean(style.getHitDetectionRenderer());
  return hasRenderer || hasHitRenderer;
}

function cloneStyleForImageTransform(
  rawStyle: unknown,
  mutate: (image: NonNullable<ReturnType<Style['getImage']>>) => boolean,
): Style | Style[] | null {
  if (rawStyle instanceof Style) {
    if (hasCustomStyleRenderer(rawStyle)) return null;
    const cloned = rawStyle.clone();
    const image = cloned.getImage();
    return image && mutate(image) ? cloned : null;
  }
  if (Array.isArray(rawStyle)) {
    let updated = false;
    const clonedList = rawStyle.map((item) => {
      if (item instanceof Style && !hasCustomStyleRenderer(item)) {
        const cloned = item.clone();
        const image = cloned.getImage();
        if (image && mutate(image)) {
          updated = true;
          return cloned;
        }
      }
      return item;
    });
    return updated ? (clonedList as Style[]) : null;
  }
  return null;
}

function readStyleImageRotation(rawStyle: unknown): number {
  const styles = Array.isArray(rawStyle) ? rawStyle : [rawStyle];
  for (let i = 0; i < styles.length; i += 1) {
    const item = styles[i];
    if (item instanceof Style) {
      const image = item.getImage();
      if (image && typeof image.getRotation === 'function') {
        const rot = Number(image.getRotation());
        if (Number.isFinite(rot)) return rot;
      }
    }
  }
  return 0;
}

function readStyleImageScale(rawStyle: unknown): number {
  const styles = Array.isArray(rawStyle) ? rawStyle : [rawStyle];
  for (let i = 0; i < styles.length; i += 1) {
    const item = styles[i];
    if (item instanceof Style) {
      const image = item.getImage();
      if (image && typeof image.getScale === 'function') {
        const raw = image.getScale();
        const value = Array.isArray(raw) ? Number(raw[0]) : Number(raw);
        if (Number.isFinite(value) && value > 0) return value;
      }
    }
  }
  return 1;
}

class PlotEdit extends Observable {
  declare on: Observable['on'] &
    ((type: 'activePlotChange' | 'deactivatePlot', listener: Listener) => import('ol/events').EventsKey);

  declare once: Observable['once'] &
    ((type: 'activePlotChange' | 'deactivatePlot', listener: Listener) => import('ol/events').EventsKey);

  declare un: Observable['un'] & ((type: 'activePlotChange' | 'deactivatePlot', listener: Listener) => void);

  private readonly helperId = getuuid();

  private activeTimer?: number;

  public map: any;

  public mapViewport: HTMLElement;

  public activePlot: any | null;

  private startPoint: Point | null;

  private controlPoints: Overlay[];

  private midpoints: Overlay[] = [];

  private menu?: HTMLElement;

  private menuCleanup?: () => void;

  private _vertexTools = false;

  private _controlPointRenderer: PlotControlPointRenderer = 'dom';

  private _controlPointStyle?: PlotControlPointStyle;

  private canvasRenderer?: CanvasControlPointRenderer;

  private domBoundFeature: Feature | null = null;

  private suppressDomSync = false;

  snap?: PlotSnapOptions;

  get vertexTools(): boolean {
    return this._vertexTools;
  }

  set vertexTools(value: boolean) {
    const next = !!value;
    if (next === this._vertexTools) return;
    this._vertexTools = next;
    if (!this.activePlot) return;
    if (this._controlPointRenderer === 'canvas') {
      this.canvasRenderer?.requestRender();
    } else {
      this.rebuild();
    }
  }

  get controlPointRenderer(): PlotControlPointRenderer {
    return this._controlPointRenderer;
  }

  set controlPointRenderer(mode: PlotControlPointRenderer) {
    const next: PlotControlPointRenderer = mode === 'canvas' ? 'canvas' : 'dom';
    if (next === this._controlPointRenderer) return;
    const active = this.activePlot;
    if (active) {
      this.teardownActiveRenderer();
    }
    this._controlPointRenderer = next;
    if (active) {
      this.mountActiveRenderer(active);
    }
  }

  get controlPointStyle(): PlotControlPointStyle | undefined {
    return this._controlPointStyle;
  }

  set controlPointStyle(style: PlotControlPointStyle | undefined) {
    this._controlPointStyle = style;
    if (this._controlPointRenderer === 'canvas' && this.activePlot) {
      this.canvasRenderer?.requestRender();
    }
  }

  private resolve(point: Point) {
    if (!this.snap || !this.ctx) return point;
    return resolveCoordinate(
      this.map,
      point,
      [],
      { sources: [this.ctx.plotDraw.drawLayer.getSource()!], ...this.snap },
      undefined,
      undefined,
      this.activePlot,
    );
  }

  private closeVertexMenu() {
    this.menuCleanup?.();
    this.menuCleanup = undefined;
    this.menu?.remove();
    this.menu = undefined;
  }

  private openVertexMenu(index: number, clientX: number, clientY: number) {
    if (!this.activePlot || typeof document === 'undefined') return;
    this.closeVertexMenu();
    const cPnts = this.getControlPoints();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ol-plot-vertex-menu';
    button.textContent = `删除顶点 ${index + 1}`;
    button.style.left = `${clientX}px`;
    button.style.top = `${clientY}px`;
    button.disabled =
      !!this.activePlot.get('lockedVertices')?.includes(index) ||
      cPnts.length <= minimumPoints(this.activePlot.getGeometry());
    button.onclick = () => {
      this.closeVertexMenu();
      this.removeVertex(index);
    };
    button.onblur = () => queueMicrotask(() => this.closeVertexMenu());
    button.onkeydown = (key) => {
      if (key.key === 'Escape') this.closeVertexMenu();
    };
    this.menu = button;
    document.body.append(button);
    if (button.disabled) {
      const onKey = (key: KeyboardEvent) => {
        if (key.key === 'Escape') this.closeVertexMenu();
      };
      const onPointerDown = (ev: Event) => {
        if (ev.target !== button) this.closeVertexMenu();
      };
      document.addEventListener('keydown', onKey, true);
      document.addEventListener('pointerdown', onPointerDown, true);
      this.menuCleanup = () => {
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('pointerdown', onPointerDown, true);
      };
    } else {
      button.focus({ preventScroll: true });
    }
  }

  private getOrCreateCanvasRenderer(): CanvasControlPointRenderer {
    if (!this.canvasRenderer) {
      this.canvasRenderer = new CanvasControlPointRenderer({
        map: this.map,
        mapViewport: this.mapViewport,
        lease: this.lease,
        leaseOwner: this.leaseOwner,
        getActivePlot: () => this.activePlot,
        getControlPoints: () => this.getControlPoints(),
        getVertexTools: () => this._vertexTools,
        getStyle: () => this._controlPointStyle,
        resolvePoint: (point) => this.resolve(point),
        hasSnap: () => !!this.snap,
        beginTransaction: (feature) => this.ctx?.store.begin(feature),
        commitTransaction: (feature) => this.ctx?.store.commit(feature),
        insertVertex: (index, point) => this.insertVertex(index, point),
        removeVertex: (index) => this.removeVertex(index),
        openVertexMenu: (index, clientX, clientY) => this.openVertexMenu(index, clientX, clientY),
        closeVertexMenu: () => this.closeVertexMenu(),
      });
    }
    return this.canvasRenderer;
  }

  private onDomFeaturePropertyChange = () => {
    if (
      this._controlPointRenderer !== 'dom' ||
      !this.activePlot ||
      this.suppressDomSync ||
      this.activeControlPointId ||
      this.startPoint
    ) {
      return;
    }
    this.rebuild();
  };

  private unbindDomFeature() {
    if (this.domBoundFeature && typeof (this.domBoundFeature as any).un === 'function') {
      (this.domBoundFeature as any).un('propertychange', this.onDomFeaturePropertyChange);
    }
    this.domBoundFeature = null;
  }

  private mountActiveRenderer(plot: Feature) {
    if (this._controlPointRenderer === 'canvas') {
      this.getOrCreateCanvasRenderer().mount(plot);
      return;
    }
    this.unbindDomFeature();
    this.domBoundFeature = plot;
    if (typeof (plot as any).on === 'function') {
      (plot as any).on('propertychange', this.onDomFeaturePropertyChange);
    }
    this.map.on('pointermove', this.plotMouseOverOutHandler);
    this.initHelperDom();
    this.initControlPoints();
  }

  private teardownActiveRenderer() {
    this.closeVertexMenu();
    if (this._controlPointRenderer === 'canvas') {
      this.canvasRenderer?.unmount();
      return;
    }
    this.unbindDomFeature();
    if (this.activePlot && (this.activeControlPointId || this.startPoint)) {
      this.ctx?.store.commit(this.activePlot);
    }
    this.mouseOver = false;
    this.destroyHelperDom();
    this.disconnectEventHandlers();
    this.lease.releaseAll(this.leaseOwner);
    this.elementTable = {};
    this.activeControlPointId = null;
    this.startPoint = null;
    this.ghostControlPoints = [];
  }

  private rebuild() {
    this.closeVertexMenu();
    if (this._controlPointRenderer === 'canvas') {
      this.canvasRenderer?.requestRender();
      return;
    }
    this.destroyHelperDom();
    if (this.activePlot) {
      this.initHelperDom();
      this.initControlPoints();
    }
  }

  private handles(points: Point[]) {
    if (!this.vertexTools || !editableVertices(this.activePlot.getGeometry())) return;
    const midpoints = getControlPointMidpoints(points, this.activePlot.getGeometry());
    midpoints.forEach((mid) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'ol-plot-midpoint';
      element.textContent = '+';
      element.title = `在顶点 ${mid.index + 1} 后插入`;
      const overlay = new Overlay({ position: mid.coordinate, element, positioning: 'center-center' });
      element.onclick = (e) => {
        e.stopPropagation();
        this.insertVertex(mid.insertIndex, overlay.getPosition() as Point);
      };
      this.midpoints.push(overlay);
      this.map.addOverlay(overlay);
    });
  }

  private syncMidpoints() {
    const points = this.getControlPoints();
    const computed = getControlPointMidpoints(points, this.activePlot?.getGeometry());
    this.midpoints.forEach((m, i) => {
      const mid = computed[i];
      if (mid) m.setPosition(mid.coordinate);
    });
  }

  private mouseOver: boolean;

  private readonly leaseOwner = Symbol('PlotEdit');

  private readonly lease: MapInteractionLease;

  private consumed = new WeakSet<object>();

  private mouseStart?: number[];

  private activeControlPointId: string | null;

  private elementTable: { [key: string]: number };

  private ghostControlPoints: Point[];

  constructor(
    map,
    private ctx?: Plot,
    options?: PlotEditOptions,
  ) {
    super();
    if (map && map instanceof Map) {
      this.map = map;
    } else {
      throw new Error('传入的不是地图对象！请确认传入的是原始 OpenLayers Map 实例且构建产物中未重复打包多份 ol 依赖。');
    }
    if (options?.controlPointRenderer === 'canvas') {
      this._controlPointRenderer = 'canvas';
    }
    if (options?.controlPointStyle) {
      this._controlPointStyle = options.controlPointStyle;
    }
    /**
     * 当前地图容器
     * @type {Element}
     */
    this.mapViewport = this.map.getViewport();
    /**
     * 激活绘制工具
     * @type {null}
     */
    this.activePlot = null;
    /**
     * 开始点
     * @type {null}
     */
    this.startPoint = null;
    /**
     * clone的控制点
     * @type {null}
     */
    this.ghostControlPoints = [];
    /**
     * 控制点
     * @type {null}
     */
    this.controlPoints = [];
    /**
     * 鼠标移入
     * @type {boolean}
     */
    this.mouseOver = false;
    /**
     * 元素
     * @type {{}}
     */
    this.elementTable = {};
    /**
     * 当前激活的控制点的ID
     * @type {null}
     */
    this.activeControlPointId = null;
    this.lease = getInteractionLease(this.map);

    bindAll(
      [
        'controlPointMouseDownHandler',
        'controlPointMouseMoveHandler2',
        'controlPointMouseUpHandler',
        'controlPointMouseMoveHandler',
        'plotMouseOverOutHandler',
        'plotMouseDownHandler',
        'plotMouseUpHandler',
        'plotMouseMoveHandler',
        'handleContextmenu',
      ],
      this,
    );
  }

  /**
   * 初始化提示DOM
   * @returns {boolean}
   */
  private initHelperDom() {
    if (!this.map || !this.activePlot) {
      return false;
    }
    const parent = this.getMapParentElement();
    if (!parent) {
      return false;
    }
    const hiddenDiv = htmlUtils.createHidden('div', parent, BASE_HELP_HIDDEN + this.helperId);
    const cPnts = this.getControlPoints();
    if (cPnts && Array.isArray(cPnts) && cPnts.length > 0) {
      cPnts.forEach((item, index) => {
        const id = `${BASE_HELP_CONTROL_POINT_ID}-${this.helperId}-${index}`;
        htmlUtils.create('div', BASE_HELP_CONTROL_POINT_ID, hiddenDiv, id);
        this.elementTable[id] = index;
      });
    }
  }

  /**
   * 获取地图元素的父元素
   * @returns {*}
   */
  private getMapParentElement() {
    const mapElement = this.map.getTargetElement();
    if (!mapElement) {
      return false;
    }
    return mapElement.parentNode;
  }

  /**
   * 销毁帮助提示DOM
   */
  private destroyHelperDom() {
    this.closeVertexMenu();
    this.midpoints.forEach((m) => this.map.removeOverlay(m));
    this.midpoints = [];
    if (this.controlPoints && Array.isArray(this.controlPoints) && this.controlPoints.length > 0) {
      this.controlPoints.forEach((item, index) => {
        if (item && item instanceof Overlay) {
          this.map.removeOverlay(item);
        }
        const element = htmlUtils.getElement(`${BASE_HELP_CONTROL_POINT_ID}-${this.helperId}-${index}`);
        if (element) {
          element.onclick = null;
          htmlUtils.off(element, 'contextmenu', this.handleContextmenu);
          htmlUtils.off(element, 'mousedown', this.controlPointMouseDownHandler);
          htmlUtils.off(element, 'mousemove', this.controlPointMouseMoveHandler2);
        }
      });
      this.controlPoints = [];
    }
    const hiddenDiv = htmlUtils.getElement(BASE_HELP_HIDDEN + this.helperId);
    if (hiddenDiv) {
      htmlUtils.remove(hiddenDiv);
    }
  }

  /**
   * 初始化要素控制点
   */
  private initControlPoints() {
    this.controlPoints = [];
    const cPnts = this.getControlPoints();
    this.handles(cPnts);
    if (cPnts && Array.isArray(cPnts) && cPnts.length > 0) {
      const lockedVertices = Array.isArray(this.activePlot?.get('lockedVertices'))
        ? (this.activePlot.get('lockedVertices') as number[])
        : [];
      cPnts.forEach((item, index) => {
        const id = `${BASE_HELP_CONTROL_POINT_ID}-${this.helperId}-${index}`;
        this.elementTable[id] = index;
        const element = htmlUtils.getElement(id);
        if (element) {
          if (lockedVertices.includes(index)) {
            element.dataset.locked = 'true';
          }
          if (this.vertexTools) {
            element.dataset.vertex = String(index + 1);
            if (editableVertices(this.activePlot.getGeometry())) {
              element.ondblclick = (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.removeVertex(index);
              };
              element.oncontextmenu = (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.openVertexMenu(index, e.clientX, e.clientY);
              };
            }
          }
          const pnt = new Overlay({
            id,
            position: cPnts[index],
            positioning: 'center-center',
            element,
          });
          this.controlPoints.push(pnt);
          this.map.addOverlay(pnt);
          element.onclick = (e) => e.stopPropagation();
          htmlUtils.on(element, 'contextmenu', this.handleContextmenu);
          touchDrag(
            element,
            () => {
              this.ctx?.store.begin(this.activePlot);
              this.activeControlPointId = element.id;
            },
            (e) => this.controlPointMouseMoveHandler({ coordinate: this.map.getEventCoordinate(e) }),
            () => this.controlPointMouseUpHandler(),
          );
          htmlUtils.on(element, 'mousedown', this.controlPointMouseDownHandler);
          htmlUtils.on(element, 'mousemove', this.controlPointMouseMoveHandler2);
        }
      });
      this.map.render?.();
    }
  }

  private handleContextmenu(e) {
    e.preventDefault();
  }

  /**
   * 对控制点的移动事件
   * @param e
   */
  private controlPointMouseMoveHandler2(e) {
    e.stopImmediatePropagation();
  }

  /**
   * 对控制点的鼠标按下事件
   * @param e
   */
  private controlPointMouseDownHandler(e) {
    if (e.button !== 0) return;
    e.stopPropagation();
    this.mouseStart = [e.clientX, e.clientY];
    this.ctx?.store.begin(this.activePlot);
    this.activeControlPointId = e.target.id;
    this.map.un('pointermove', this.controlPointMouseMoveHandler);
    this.map.on('pointermove', this.controlPointMouseMoveHandler);
    htmlUtils.on(this.mapViewport, 'mouseup', this.controlPointMouseUpHandler);
    document.addEventListener('mouseup', this.controlPointMouseUpHandler, true);
  }

  /**
   * 对控制点的移动事件
   * @param event
   */
  private controlPointMouseMoveHandler(event) {
    const coordinate = this.resolve(event.coordinate);
    if (this.activeControlPointId) {
      const plot = this.activePlot.getGeometry();
      const index = this.elementTable[this.activeControlPointId];
      if (this.activePlot.get('lockedVertices')?.includes(index)) return;
      plot.updatePoint(coordinate, index);
      this.syncMidpoints();
      const overlay = this.map.getOverlayById(this.activeControlPointId);
      if (overlay) {
        overlay.setPosition(coordinate);
      }
    }
  }

  /**
   * 对控制点的鼠标抬起事件
   */
  private controlPointMouseUpHandler(event?: MouseEvent) {
    // An overlay can intercept the final pointermove before release.
    if (
      event &&
      this.mouseStart &&
      this.activeControlPointId &&
      (event.clientX !== this.mouseStart[0] || event.clientY !== this.mouseStart[1])
    ) {
      const rect = this.mapViewport.getBoundingClientRect();
      if (
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom
      )
        this.controlPointMouseMoveHandler({ coordinate: this.map.getEventCoordinate(event) });
    }
    this.mouseStart = undefined;
    if (this.activePlot) this.ctx?.store.commit(this.activePlot);
    this.map.un('pointermove', this.controlPointMouseMoveHandler);
    htmlUtils.off(this.mapViewport, 'mouseup', this.controlPointMouseUpHandler);
    document.removeEventListener('mouseup', this.controlPointMouseUpHandler, true);
    this.activeControlPointId = null;
  }

  /**
   * 激活工具
   * @param plot
   * @returns {boolean}
   */
  public activate(plot) {
    if (
      plot &&
      plot instanceof Feature &&
      plot.get('isPlot') &&
      !plot.get('locked') &&
      plot.getGeometry().isPlot &&
      plot !== this.activePlot
    ) {
      this.deactivate();
      this.activePlot = plot;
      this.activeTimer = window.setTimeout(() => {
        this.dispatchEvent(
          new PlotEvent('activePlotChange', {
            feature: this.activePlot,
          }),
        );
      }, 0);
      this.mountActiveRenderer(plot);
    }
  }

  /**
   * 当前几何在地图坐标系中的范围
   */
  getBounds(): number[] | undefined {
    return this.activePlot?.getGeometry().getExtent().slice();
  }

  setControlPoints(points: Point[]) {
    if (points.length !== this.getControlPoints().length || !points.every((p) => p.length === 2)) return false;
    return this.replacePoints(points.map(([x, y]) => [x, y]));
  }

  private replacePoints(
    points: Point[],
    change?: { index: number; delta: number; op?: 'insert' | 'remove'; point?: Point },
  ) {
    const feature = this.activePlot;
    if (!feature || feature.get('locked') || !points.every((p) => p.every(Number.isFinite))) return false;
    const shape = feature.getGeometry();
    if (points.length < minimumPoints(shape)) return false;
    const previous = shape.getPoints();
    if (
      !change &&
      previous.some(
        ([x, y]: Point, i: number) =>
          feature.get('lockedVertices')?.includes(i) && (points[i][0] !== x || points[i][1] !== y),
      )
    )
      return false;

    const plotType = String(shape.getPlotType?.() ?? feature.get('plotType') ?? '');
    const def = this.ctx?.plotDraw?.registry?.get(plotType);
    const geomType = shape.getType?.();
    const isLine = geomType !== 'Polygon' && geomType !== 'MultiPolygon';
    const prevFeatureHasParams = feature.get('params') !== undefined;
    const prevFeatureParams = cloneJsonValue(feature.get('params'));
    const prevGeomEnvelope = cloneGeomEnvelope(shape.get('params'));
    const currentParams = cloneParamsRecord(feature.get('params')) ?? cloneParamsRecord(shape.get('params')?.params);

    let nextParams: Record<string, unknown> | undefined;
    let paramsMutated = false;

    if (change?.op) {
      const workingParams: Record<string, unknown> = currentParams ? { ...currentParams } : {};
      if (isValidPartsMatrix(workingParams.parts, previous.length, isLine)) {
        const splicedParts = spliceCompoundParts(workingParams.parts, change.op, change.index, isLine);
        if (!splicedParts) return false;
        workingParams.parts = splicedParts;
        nextParams = workingParams;
        paramsMutated = true;
      }
      if (def?.onVertexSplice && change.point) {
        const beforeHook = cloneJsonValue(workingParams);
        const hookResult = def.onVertexSplice(
          change.op,
          change.index,
          [change.point[0], change.point[1]],
          workingParams,
        );
        if (hookResult && typeof hookResult === 'object' && !Array.isArray(hookResult)) {
          nextParams = cloneJsonValue(hookResult) as Record<string, unknown>;
          if (workingParams.parts && nextParams.parts === undefined) {
            nextParams.parts = cloneJsonValue(workingParams.parts);
          }
          paramsMutated = true;
        } else if (!valuesEqual(beforeHook, workingParams)) {
          nextParams = workingParams;
          paramsMutated = true;
        }
      }
    }

    this.suppressDomSync = true;
    let valid = false;
    try {
      this.ctx?.store.begin(feature);
      if (paramsMutated && nextParams !== undefined) {
        syncFeatureShapeParams(feature, shape, nextParams, true);
      }
      shape.setPoints(points);
      valid = validGeometry(shape);
      if (!valid) {
        if (paramsMutated) {
          if (prevFeatureHasParams) feature.set('params', prevFeatureParams);
          else feature.unset('params');
          if (prevGeomEnvelope !== undefined) shape.set('params', prevGeomEnvelope);
          else shape.unset('params');
        }
        shape.setPoints(previous);
      } else {
        if (change && Array.isArray(feature.get('lockedVertices'))) {
          feature.set(
            'lockedVertices',
            feature.get('lockedVertices').map((i: number) => (i >= change.index ? i + change.delta : i)),
          );
        }
        if (
          paramsMutated &&
          nextParams !== undefined &&
          isManagedStyle(feature) &&
          typeof feature.getStyle() !== 'function'
        ) {
          const resolved = this.ctx?.plotDraw?.registry?.resolveStyle(plotType, {
            params: cloneParamsRecord(nextParams),
          });
          if (resolved) feature.setStyle(resolved);
        }
      }
      this.ctx?.store.commit(feature);
    } finally {
      this.suppressDomSync = false;
    }
    this.rebuild();
    return valid;
  }

  insertVertex(index: number, point: Point) {
    const points = this.getControlPoints();
    if (
      !this.activePlot ||
      !editableVertices(this.activePlot.getGeometry()) ||
      !Number.isInteger(index) ||
      index < 0 ||
      index > points.length
    )
      return false;
    points.splice(index, 0, point);
    return this.replacePoints(points, { index, delta: 1, op: 'insert', point });
  }

  removeVertex(index: number) {
    const points = this.getControlPoints();
    if (
      !this.activePlot ||
      !editableVertices(this.activePlot.getGeometry()) ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= points.length
    )
      return false;
    if (this.activePlot.get('lockedVertices')?.includes(index)) return false;
    const removedPoint = points[index];
    points.splice(index, 1);
    return this.replacePoints(points, { index, delta: -1, op: 'remove', point: removedPoint });
  }

  private transform(degrees: number, factor: number, center?: Point) {
    const bounds = this.getBounds();
    if (!bounds || !Number.isFinite(degrees) || !Number.isFinite(factor) || factor <= 0) return false;
    const [cx, cy] = center || [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians) * factor;
    const sin = Math.sin(radians) * factor;
    return this.replacePoints(
      this.getControlPoints().map(([x, y]) => [
        cx + (x - cx) * cos - (y - cy) * sin,
        cy + (x - cx) * sin + (y - cy) * cos,
      ]),
    );
  }

  private replacePointsAndRotation(points: Point[], nextRotation: number) {
    const feature = this.activePlot;
    if (!feature || feature.get('locked') || !points.every((p) => p.every(Number.isFinite))) return false;
    const shape = feature.getGeometry();
    if (points.length < minimumPoints(shape)) return false;
    const previous = shape.getPoints();
    if (
      previous.some(
        ([x, y]: Point, i: number) =>
          feature.get('lockedVertices')?.includes(i) && (points[i][0] !== x || points[i][1] !== y),
      )
    )
      return false;

    const prevFeatureHasParams = feature.get('params') !== undefined;
    const prevFeatureParams = cloneJsonValue(feature.get('params'));
    const prevGeomEnvelope = cloneGeomEnvelope(shape.get('params'));
    const baseParams = cloneParamsRecord(feature.get('params')) ?? cloneParamsRecord(shape.get('params')?.params) ?? {};
    const nextParams = { ...baseParams, rotation: nextRotation };

    this.suppressDomSync = true;
    let valid = false;
    try {
      this.ctx?.store.begin(feature);
      syncFeatureShapeParams(feature, shape, nextParams, true);
      shape.setPoints(points);
      valid = validGeometry(shape);
      if (!valid) {
        if (prevFeatureHasParams) feature.set('params', prevFeatureParams);
        else feature.unset('params');
        if (prevGeomEnvelope !== undefined) shape.set('params', prevGeomEnvelope);
        else shape.unset('params');
        shape.setPoints(previous);
      }
      this.ctx?.store.commit(feature);
    } finally {
      this.suppressDomSync = false;
    }
    this.rebuild();
    return valid;
  }

  private rotatePointFeature(feature: Feature, geom: any, degrees: number, center?: Point) {
    const points = this.getControlPoints();
    if (points.length < 1 || !points.every((p) => p.every(Number.isFinite))) return false;
    const [px, py] = points[0];
    const [cx, cy] = center || [px, py];
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const nextPoint: Point = [cx + (px - cx) * cos - (py - cy) * sin, cy + (px - cx) * sin + (py - cy) * cos];
    const moved = nextPoint[0] !== px || nextPoint[1] !== py;
    if (moved && feature.get('lockedVertices')?.includes(0)) return false;

    if (feature.get('annotation')) {
      return moved ? this.replacePoints([nextPoint]) : false;
    }

    const plotType = String(geom.getPlotType?.() ?? feature.get('plotType') ?? '');
    if (isManagedStyle(feature)) {
      const baseParams =
        cloneParamsRecord(feature.get('params')) ?? cloneParamsRecord(geom.get('params')?.params) ?? {};
      const rawStyle = feature.getStyle();
      const prevRot =
        baseParams.rotation !== undefined && Number.isFinite(Number(baseParams.rotation))
          ? Number(baseParams.rotation)
          : readStyleImageRotation(rawStyle);
      // OpenLayers Icon/RegularShape rotation is positive clockwise, while PlotEdit.rotate(+deg) is CCW.
      const nextRot = normalizeRadians(prevRot - radians);
      const nextParams: Record<string, unknown> = { ...baseParams, rotation: nextRot };
      const resolved =
        typeof rawStyle !== 'function'
          ? this.ctx?.plotDraw.registry.resolveStyle(plotType, { params: cloneParamsRecord(nextParams) })
          : undefined;
      this.ctx?.store.begin(feature);
      syncFeatureShapeParams(feature, geom, nextParams, true);
      geom.setPoints([nextPoint]);
      if (resolved) feature.setStyle(resolved);
      feature.changed();
      this.ctx?.store.commit(feature);
      this.rebuild();
      return true;
    }

    const rawStyle = feature.getStyle() ?? this.ctx?.plotUtils.getBaseStyle(feature);
    const clonedStyle = cloneStyleForImageTransform(rawStyle, (image) => {
      if (typeof image.getRotation !== 'function' || typeof image.setRotation !== 'function') return false;
      const prev = Number(image.getRotation()) || 0;
      image.setRotation(normalizeRadians(prev - radians));
      return true;
    });

    if (!clonedStyle && !moved) return false;

    this.ctx?.store.begin(feature);
    geom.setPoints([nextPoint]);
    if (clonedStyle) feature.setStyle(clonedStyle);
    feature.changed();
    this.ctx?.store.commit(feature);
    this.rebuild();
    return true;
  }

  private scalePointFeature(
    feature: Feature,
    geom: any,
    factor: number,
    center?: Point,
    axis: 'x' | 'y' | 'both' = 'both',
    rotation = 0,
  ) {
    if (!Number.isFinite(factor) || factor <= 0) return false;
    const points = this.getControlPoints();
    if (points.length < 1 || !points.every((p) => p.every(Number.isFinite))) return false;
    const [px, py] = points[0];
    const [cx, cy] = center || [px, py];
    let nextPoint: Point;
    if (axis !== 'both') {
      const angle = rotation + (axis === 'y' ? Math.PI / 2 : 0);
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const shift = ((px - cx) * ux + (py - cy) * uy) * (factor - 1);
      nextPoint = [px + shift * ux, py + shift * uy];
    } else {
      nextPoint = [cx + (px - cx) * factor, cy + (py - cy) * factor];
    }
    const moved = nextPoint[0] !== px || nextPoint[1] !== py;
    if (moved && feature.get('lockedVertices')?.includes(0)) return false;

    if (feature.get('annotation')) {
      return moved ? this.replacePoints([nextPoint]) : false;
    }

    const plotType = String(geom.getPlotType?.() ?? feature.get('plotType') ?? '');
    if (isManagedStyle(feature)) {
      const baseParams =
        cloneParamsRecord(feature.get('params')) ?? cloneParamsRecord(geom.get('params')?.params) ?? {};
      const rawStyle = feature.getStyle();
      const prevScale =
        Number.isFinite(Number(baseParams.scale)) && Number(baseParams.scale) > 0
          ? Number(baseParams.scale)
          : readStyleImageScale(rawStyle);
      const rawNextScale = Math.max(0.1, Math.min(20, Number((prevScale * factor).toFixed(4))));
      let nextParams: Record<string, unknown> = { ...baseParams, scale: rawNextScale };
      const resolved =
        typeof rawStyle !== 'function'
          ? this.ctx?.plotDraw.registry.resolveStyle(plotType, { params: cloneParamsRecord(nextParams) })
          : undefined;
      if (resolved) {
        const appliedScale = readStyleImageScale(resolved);
        if (Number.isFinite(appliedScale) && appliedScale > 0) {
          nextParams = { ...baseParams, scale: appliedScale };
        }
      }
      this.ctx?.store.begin(feature);
      syncFeatureShapeParams(feature, geom, nextParams, true);
      geom.setPoints([nextPoint]);
      if (resolved) feature.setStyle(resolved);
      feature.changed();
      this.ctx?.store.commit(feature);
      this.rebuild();
      return true;
    }

    const rawStyle = feature.getStyle() ?? this.ctx?.plotUtils.getBaseStyle(feature);
    const clonedStyle = cloneStyleForImageTransform(rawStyle, (image) => {
      if (typeof image.getScale !== 'function' || typeof image.setScale !== 'function') return false;
      const raw = image.getScale();
      const current = Array.isArray(raw) ? Number(raw[0]) || 1 : Number(raw) || 1;
      const next = Math.max(0.1, Math.min(20, Number((current * factor).toFixed(4))));
      image.setScale(next);
      return true;
    });

    if (!clonedStyle && !moved) return false;

    this.ctx?.store.begin(feature);
    geom.setPoints([nextPoint]);
    if (clonedStyle) feature.setStyle(clonedStyle);
    feature.changed();
    this.ctx?.store.commit(feature);
    this.rebuild();
    return true;
  }

  rotate(degrees: number, center?: Point) {
    const feature = this.activePlot;
    if (!feature || feature.get('locked') || !Number.isFinite(degrees)) return false;
    const geom = feature.getGeometry();
    const caps = geom.get('capabilities');
    if (caps?.rotatable === false) return false;

    if (geom.getType() === 'Point') {
      return this.rotatePointFeature(feature, geom, degrees, center);
    }

    const plotType = String(geom.getPlotType?.() || '');
    if (ORIENTED_TWO_POINT_TYPES.has(plotType)) {
      const bounds = this.getBounds();
      if (!bounds) return false;
      const [cx, cy] = center || [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
      const radians = (degrees * Math.PI) / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      const nextPoints = this.getControlPoints().map(([x, y]): Point => [
        cx + (x - cx) * cos - (y - cy) * sin,
        cy + (x - cx) * sin + (y - cy) * cos,
      ]);
      const prevFeatureParams = cloneParamsRecord(feature.get('params'));
      const prevRotation =
        prevFeatureParams?.rotation !== undefined
          ? readShapeRotation(prevFeatureParams)
          : readShapeRotation(geom.get('params'));
      const nextRotation = normalizeRadians(prevRotation + radians);
      return this.replacePointsAndRotation(nextPoints, nextRotation);
    }

    return this.transform(degrees, 1, center);
  }

  scale(factor: number, center?: Point, axis: 'x' | 'y' | 'both' = 'both', rotation = 0) {
    const feature = this.activePlot;
    if (!feature || feature.get('locked')) return false;
    const geom = feature.getGeometry();
    if (geom.get('capabilities')?.scalable === false) return false;

    if (geom.getType() === 'Point') {
      return this.scalePointFeature(feature, geom, factor, center, axis, rotation);
    }

    if (axis !== 'both') {
      const bounds = this.getBounds();
      if (!bounds || !Number.isFinite(factor) || factor <= 0) return false;
      const [cx, cy] = center ?? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
      const worldAngle = rotation + (axis === 'y' ? Math.PI / 2 : 0);
      const ux = Math.cos(worldAngle);
      const uy = Math.sin(worldAngle);
      const plotType = String(geom.getPlotType?.() || '');
      const points = this.getControlPoints();

      // Scalar-radius and 3-point circumcircle shapes cannot shear along a single axis
      // without rotating randomly, warping sweep angles, or jumping their circumcenter.
      if (UNIFORM_SCALE_PLOT_TYPES.has(plotType) && points.length > 0) {
        const anchor: Point = RADIAL_CENTER_FIRST_TYPES.has(plotType)
          ? points[0]
          : [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
        const shift = ((anchor[0] - cx) * ux + (anchor[1] - cy) * uy) * (factor - 1);
        const nextAnchorX = anchor[0] + shift * ux;
        const nextAnchorY = anchor[1] + shift * uy;
        return this.replacePoints(
          points.map(([x, y]) => [nextAnchorX + (x - anchor[0]) * factor, nextAnchorY + (y - anchor[1]) * factor]),
        );
      }

      // Oriented 2-point shapes scale along their own rotated local axis to avoid area collapse.
      if (ORIENTED_TWO_POINT_TYPES.has(plotType) && points.length >= 2) {
        const featureParams = cloneParamsRecord(feature.get('params'));
        const shapeRotation =
          featureParams?.rotation !== undefined
            ? readShapeRotation(featureParams)
            : readShapeRotation(geom.get('params'));
        if (Math.abs(shapeRotation) > 1e-12) {
          const mx = (points[0][0] + points[1][0]) / 2;
          const my = (points[0][1] + points[1][1]) / 2;
          const shift = ((mx - cx) * ux + (my - cy) * uy) * (factor - 1);
          const nextMx = mx + shift * ux;
          const nextMy = my + shift * uy;
          const localAngle = shapeRotation + (axis === 'y' ? Math.PI / 2 : 0);
          const lux = Math.cos(localAngle);
          const luy = Math.sin(localAngle);
          return this.replacePoints(
            points.map(([x, y]) => {
              const dx = x - mx;
              const dy = y - my;
              const localShift = (dx * lux + dy * luy) * (factor - 1);
              return [nextMx + dx + localShift * lux, nextMy + dy + localShift * luy];
            }),
          );
        }
      }

      return this.replacePoints(
        points.map(([x, y]) => {
          const shift = ((x - cx) * ux + (y - cy) * uy) * (factor - 1);
          return [x + shift * ux, y + shift * uy];
        }),
      );
    }
    return this.transform(0, factor, center);
  }

  private getControlPoints() {
    let points: Point[] = [];
    if (this.activePlot) {
      const geom = this.activePlot.getGeometry();
      if (geom) {
        points = geom.getPoints().slice();
      }
    }
    return points;
  }

  /**
   * 鼠标移出要编辑的要素范围
   * @param e
   * @returns {T|undefined}
   */
  private plotMouseOverOutHandler(e) {
    const feature = this.map.forEachFeatureAtPixel(e.pixel, (f) => f);
    const draggable = this.activePlot?.getGeometry().get('capabilities')?.draggable !== false;
    if (feature && feature === this.activePlot && draggable) {
      if (!this.mouseOver) {
        this.mouseOver = true;
        this.lease.setCursor(this.leaseOwner, 'move');
        this.map.on('pointerdown', this.plotMouseDownHandler);
      }
    } else if (this.mouseOver) {
      this.mouseOver = false;
      this.lease.setCursor(this.leaseOwner, null);
      this.map.un('pointerdown', this.plotMouseDownHandler);
    }
    return feature;
  }

  /**
   * 在要编辑的要素按下鼠标按键
   * @param event
   */
  private plotMouseDownHandler(event) {
    if (
      (event.originalEvent?.button !== undefined && event.originalEvent.button !== 0) ||
      this.activePlot?.getGeometry().get('capabilities')?.draggable === false
    )
      return;
    this.ctx?.store.begin(this.activePlot);
    this.ghostControlPoints = this.getControlPoints();
    this.startPoint = event.coordinate;
    this.disableMapDragPan();
    this.map.on('pointerup', this.plotMouseUpHandler);
    this.map.on('pointerdrag', this.plotMouseMoveHandler);
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerup', this.plotMouseUpHandler, true);
      window.addEventListener('blur', this.plotMouseUpHandler);
    }
  }

  /**
   * 在要编辑的要素上移动鼠标
   * @param event
   */
  private plotMouseMoveHandler(event) {
    if (!this.startPoint) return;
    let deltaX = event.coordinate[0] - this.startPoint[0];
    let deltaY = event.coordinate[1] - this.startPoint[1];
    const newPoints: Point[] = [];
    if (this.snap && this.ghostControlPoints) {
      let best = Infinity;
      let shift: Point = [0, 0];
      this.ghostControlPoints.forEach(([x, y]) => {
        const p: Point = [x + deltaX, y + deltaY];
        const q = this.resolve(p);
        const distance = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (q !== p && distance < best) {
          best = distance;
          shift = [q[0] - p[0], q[1] - p[1]];
        }
      });
      deltaX += shift[0];
      deltaY += shift[1];
    }
    if (this.ghostControlPoints && Array.isArray(this.ghostControlPoints) && this.ghostControlPoints.length > 0) {
      for (let i = 0; i < this.ghostControlPoints.length; i++) {
        const coordinate = [this.ghostControlPoints[i][0] + deltaX, this.ghostControlPoints[i][1] + deltaY] as Point;
        newPoints.push(coordinate);
        const id = `${BASE_HELP_CONTROL_POINT_ID}-${this.helperId}-${i}`;
        const overlay = this.map.getOverlayById(id);
        if (overlay) {
          overlay.setPosition(coordinate);
          overlay.setPositioning('center-center');
        }
      }
    }
    const _geometry = this.activePlot.getGeometry();
    _geometry.setPoints(newPoints);
    this.syncMidpoints();
  }

  /**
   * 鼠标抬起事件
   */
  private plotMouseUpHandler() {
    this.startPoint = null;
    this.ghostControlPoints = [];
    if (this.activePlot) this.ctx?.store.commit(this.activePlot);
    this.enableMapDragPan();
    this.map.un('pointerup', this.plotMouseUpHandler);
    this.map.un('pointerdrag', this.plotMouseMoveHandler);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this.plotMouseUpHandler, true);
      window.removeEventListener('blur', this.plotMouseUpHandler);
    }
  }

  /**
   * 取消事件关联
   */
  private disconnectEventHandlers() {
    this.map.un('pointermove', this.plotMouseOverOutHandler);
    this.map.un('pointermove', this.controlPointMouseMoveHandler);
    document.removeEventListener('mouseup', this.controlPointMouseUpHandler, true);
    htmlUtils.off(this.mapViewport, 'mouseup', this.controlPointMouseUpHandler);
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerup', this.plotMouseUpHandler, true);
      window.removeEventListener('blur', this.plotMouseUpHandler);
    }
    this.map.un('pointerdown', this.plotMouseDownHandler);
    this.map.un('pointerup', this.plotMouseUpHandler);
    this.map.un('pointerdrag', this.plotMouseMoveHandler);
  }

  /**
   * 取消激活工具
   */
  public deactivate(event?: { originalEvent?: object }) {
    this.canvasRenderer?.finishSequence();
    if (this.activePlot) {
      if (event?.originalEvent) this.consumed.add(event.originalEvent);
      this.ctx?.store.commit(this.activePlot);
    }
    window.clearTimeout(this.activeTimer);
    if (this.activePlot) {
      this.dispatchEvent(
        new PlotEvent('deactivatePlot', {
          feature: this.activePlot,
        }),
      );
    }
    this.activePlot = null;
    this.mouseOver = false;
    this.unbindDomFeature();
    this.canvasRenderer?.unmount();
    this.closeVertexMenu();
    this.destroyHelperDom();
    this.disconnectEventHandlers();
    this.lease.releaseAll(this.leaseOwner);
    this.elementTable = {};
    this.activeControlPointId = null;
    this.startPoint = null;
    this.ghostControlPoints = [];
  }

  public shouldIgnoreMapEvent(event: { originalEvent?: object }): boolean {
    return Boolean(event?.originalEvent && this.consumed.has(event.originalEvent));
  }

  protected disposeInternal() {
    this.deactivate();
    this.lease.releaseAll(this.leaseOwner);
    super.disposeInternal();
  }

  /**
   * 禁止地图的拖拽平移
   */
  private disableMapDragPan() {
    this.lease.acquire(this.leaseOwner, 'dragPan');
  }

  /**
   * 激活地图的拖拽平移
   */
  private enableMapDragPan() {
    this.lease.release(this.leaseOwner, 'dragPan');
  }
}
export default PlotEdit;
