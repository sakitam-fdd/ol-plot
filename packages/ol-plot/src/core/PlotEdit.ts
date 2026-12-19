import { Map, Overlay, Feature, Observable } from 'ol';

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
import { editableVertices, minimumPoints, validGeometry } from './shapes';
import * as htmlUtils from '../utils/domUtils';

type Listener = (event: PlotEvent & { feature: import('ol').Feature }) => void;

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

  private mountActiveRenderer(plot: Feature) {
    if (this._controlPointRenderer === 'canvas') {
      this.getOrCreateCanvasRenderer().mount(plot);
      return;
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
    const closed = this.activePlot.getGeometry().getType() === 'Polygon';
    points.forEach(([x, y], i) => {
      if (!closed && i === points.length - 1) return;
      const b = points[(i + 1) % points.length];
      const position: Point = [(x + b[0]) / 2, (y + b[1]) / 2];
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'ol-plot-midpoint';
      element.textContent = '+';
      element.title = `在顶点 ${i + 1} 后插入`;
      const overlay = new Overlay({ position, element, positioning: 'center-center' });
      element.onclick = (e) => {
        e.stopPropagation();
        this.insertVertex(i + 1, overlay.getPosition() as Point);
      };
      this.midpoints.push(overlay);
      this.map.addOverlay(overlay);
    });
  }

  private syncMidpoints() {
    const points = this.getControlPoints();
    this.midpoints.forEach((m, i) => {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      if (a && b) m.setPosition([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    });
  }

  private mouseOver: boolean;

  private readonly leaseOwner = Symbol('PlotEdit');

  private readonly lease: MapInteractionLease;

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
      throw new Error('传入的不是地图对象！');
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
      cPnts.forEach((item, index) => {
        const id = `${BASE_HELP_CONTROL_POINT_ID}-${this.helperId}-${index}`;
        this.elementTable[id] = index;
        const element = htmlUtils.getElement(id);
        if (element) {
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
          this.map.render();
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

  private replacePoints(points: Point[], change?: { index: number; delta: number }) {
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
    this.ctx?.store.begin(feature);
    shape.setPoints(points);
    const valid = validGeometry(shape);
    if (!valid) shape.setPoints(previous);
    else if (change && Array.isArray(feature.get('lockedVertices'))) {
      feature.set(
        'lockedVertices',
        feature.get('lockedVertices').map((i: number) => (i >= change.index ? i + change.delta : i)),
      );
    }
    this.ctx?.store.commit(feature);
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
    return this.replacePoints(points, { index, delta: 1 });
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
    points.splice(index, 1);
    return this.replacePoints(points, { index, delta: -1 });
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

  rotate(degrees: number, center?: Point) {
    if (!this.activePlot) return false;
    const geom = this.activePlot.getGeometry();
    const caps = geom.get('capabilities');
    if (
      caps?.rotatable === false ||
      (geom.getType() === 'Point' && caps?.rotatable !== true) ||
      ['RectAngle', 'Ellipse', 'Point', 'Pennant'].includes(geom.getPlotType())
    )
      return false;
    return this.transform(degrees, 1, center);
  }

  scale(factor: number, center?: Point, axis: 'x' | 'y' | 'both' = 'both', rotation = 0) {
    if (this.activePlot?.getGeometry().get('capabilities')?.scalable === false) return false;
    if (axis !== 'both') {
      const bounds = this.getBounds();
      if (!bounds || !Number.isFinite(factor) || factor <= 0) return false;
      const [cx, cy] = center ?? [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
      const angle = rotation + (axis === 'y' ? Math.PI / 2 : 0);
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      return this.replacePoints(
        this.getControlPoints().map(([x, y]) => {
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
  public deactivate() {
    this.canvasRenderer?.finishSequence();
    if (this.activePlot) this.ctx?.store.commit(this.activePlot);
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
