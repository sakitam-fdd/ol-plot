import { Map, Observable, Feature } from 'ol';
import { Style, Icon, Stroke, Fill, Circle as CircleStyle } from 'ol/style';

import { Vector as VectorSource } from 'ol/source';
import { Vector as VectorLayer } from 'ol/layer';
import { MultiPoint, Point as PointGeom } from 'ol/geom';
import { getUserProjection } from 'ol/proj';
import { getuuid, bindAll, squaredDistance } from '@/utils/utils';
import { BASE_LAYERNAME } from '@/constants';
import { createVectorLayer } from '@/utils/layerUtils';
import type { PlotTypesSource } from '@/utils/PlotTypes';
import { PlotTypes } from '@/utils/PlotTypes';
import type { Point } from '@/utils/utils';
import type { PlotFeatureParams, PlotOptions, PlotBehavior } from '@/types';
import RectAngle from '@/geometry/Polygon/RectAngle';
import PlotTextBox from '@/geometry/Text/PlotTextBox';
import { annotationStyle } from './annotations';
import type olPlot from '../base';
import PlotEvent from './PlotEvent';
import { getInteractionLease, type MapInteractionLease } from './InteractionLease';
import { addHoleToGeometry, appendPartToGeometry, createCompoundFromDraft } from './compound';
import { dragMode, resolveCoordinate } from './input';
import { cloneParamsRecord, syncFeatureShapeParams } from './managedParams';
import { ShapeRegistry, minimumPoints, validGeometry } from './shapes';

type Listener = (
  event: PlotEvent & { feature: Feature | PlotTextBox | null; plotType: string; originalEvent?: unknown },
) => void;

const DEFAULT_FREEHAND_SIMPLIFY_TOLERANCE_PX = 2.5;
const DEFAULT_CLICK_TOLERANCE_PX = 6;

let textareaSketchStyle: Style | null = null;
let textareaSketchStyleHasIcon = false;

function getTextAreaSketchStyle(): Style {
  const canUseIcon = typeof Image !== 'undefined';
  if (!textareaSketchStyle || (canUseIcon && !textareaSketchStyleHasIcon)) {
    textareaSketchStyleHasIcon = canUseIcon;
    textareaSketchStyle = new Style({
      fill: new Fill({
        color: 'rgba(255, 255, 255, 0.7)',
      }),
      stroke: new Stroke({
        color: 'rgba(0, 0, 0, 0.15)',
        width: 2,
      }),
      ...(canUseIcon
        ? {
            image: new Icon({
              anchor: [1, 1],
              anchorXUnits: 'fraction',
              anchorYUnits: 'fraction',
              opacity: 0.75,
              // eslint-disable-next-line max-len
              src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAABgklEQVQ4T41T0W3CQAy1lfwRqR0h/CE5UhkBJmiZADpB0wlKJwA2aDegE5QR+Igl/noj9OPuLydXPuXQEYUKS5FyPvvd87ONRDRFxEdr7c4Y8ws3WFmW90VRvIjIF1ZVtQaANxH59N6v8zwvRaQEgCMATDu88I+Ipm1bk2XZHhEfAOAdFW00Gh2YOQafOeidHoaYEdGHc65GDZhMJuXpdDJ99hqkPmZe9e9iTgCoqmrWNM0hDerq/FGftXbcZxFzAgARrZg5vBaNiGpE3OhZRF6Zedu7DzkRYMrMKlQKYBBRQVVgw8zj3n3IGWSg9ESkds6tiqJQbe4AYJ6WGVkPAqh4+romdP9LbXMqZh/gXIKqm+d5EK9vbduOY7d0AAdL6AYLmqbRAQtGRMc4ONF/wSC2RF/PsuwbABapqLEjKqb3fq4sLtoYh6Lbiydr7TbtuwYDgH5qB9XmPEjdKG+Y+Xmo7ms+Lcs5N0uX6ei9X9y4TGtEXIZlukb7PzbdmNcisv8DtQILak2vZsYAAAAASUVORK5CYII=',
            }),
          }
        : {}),
    });
  }
  return textareaSketchStyle;
}

let vertexCursorStyle: Style | null = null;

function getVertexCursorStyle(): Style {
  if (!vertexCursorStyle) {
    vertexCursorStyle = new Style({
      image: new CircleStyle({
        radius: 5,
        fill: new Fill({
          color: 'rgba(59, 130, 246, 0.78)',
        }),
        stroke: new Stroke({
          color: '#ffffff',
          width: 1.5,
        }),
      }),
    });
  }
  return vertexCursorStyle;
}

function sqSegDist(p: Point, a: Point, b: Point): number {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;
  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

function simplifyByPixels(points: Point[], pixels: Point[], tolerancePx: number): Point[] {
  const len = points.length;
  if (len <= 2 || pixels.length !== len) return points.slice();
  const sqTol = tolerancePx * tolerancePx;
  const keep = new Uint8Array(len);
  keep[0] = 1;
  keep[len - 1] = 1;
  const stack: Array<[number, number]> = [[0, len - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxDistSq = 0;
    let index = -1;
    for (let i = first + 1; i < last; i += 1) {
      const distSq = sqSegDist(pixels[i], pixels[first], pixels[last]);
      if (distSq > maxDistSq) {
        maxDistSq = distSq;
        index = i;
      }
    }
    if (maxDistSq > sqTol && index !== -1) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  const out: Point[] = [];
  for (let i = 0; i < len; i += 1) {
    if (keep[i]) out.push(points[i]);
  }
  return out;
}

class PlotDraw extends Observable {
  declare on: Observable['on'] &
    ((
      type: 'drawStart' | 'drawEnd' | 'drawCancel' | 'drawChange',
      listener: Listener,
    ) => import('ol/events').EventsKey);

  declare once: Observable['once'] &
    ((
      type: 'drawStart' | 'drawEnd' | 'drawCancel' | 'drawChange',
      listener: Listener,
    ) => import('ol/events').EventsKey);

  declare un: Observable['un'] &
    ((type: 'drawStart' | 'drawEnd' | 'drawCancel' | 'drawChange', listener: Listener) => void);

  public map: any;

  public ctx: olPlot;

  public options: PlotOptions;

  public feature: Feature | null;

  public points: any[];

  public plotType: PlotTypes | null;

  public plotParams: any;

  public mapViewport: HTMLElement;

  public layerName: string;

  public drawLayer: VectorLayer<any>;

  public plot: PlotTypesSource | null;

  private readonly leaseOwner = Symbol('PlotDraw');

  private readonly lease: MapInteractionLease;

  constructor(map: Map, params: PlotOptions | undefined, ctx: olPlot) {
    super();
    if (map && map instanceof Map) {
      this.map = map;
    } else {
      throw new Error('传入的不是地图对象！请确认传入的是原始 OpenLayers Map 实例且构建产物中未重复打包多份 ol 依赖。');
    }

    this.ctx = ctx;

    this.options = params || {};
    /**
     * 交互点
     */
    this.points = [];
    /**
     * 当前标绘工具
     * @type {null}
     */
    this.plot = null;
    /**
     * 当前要素
     * @type {null}
     */
    this.feature = null;
    /**
     * 标绘类型
     * @type {null}
     */
    this.plotType = null;
    /**
     * 当前标绘参数
     * @type {null}
     */
    this.plotParams = null;
    /**
     * 当前地图视图
     * @type {Element}
     */
    this.mapViewport = this.map.getViewport();
    this.lease = getInteractionLease(this.map);

    /**
     * 创建图层名称
     * @type {string}
     */
    this.layerName = this.options && this.options.layerName ? this.options.layerName : BASE_LAYERNAME;

    bindAll(
      [
        'textAreaDrawStart',
        'textAreaDrawEnd',
        'handleTextAreaMove',
        'handleTextAreaFirst',
        'handleTextAreaClick',
        'clickPointerDownHandler',
        'clickPointerDragHandler',
        'clickPointerUpHandler',
        'mapFirstClickHandler',
        'mapNextClickHandler',
        'mapDoubleClickHandler',
        'mapMouseMoveHandler',
      ],
      this,
    );

    /**
     * 当前矢量图层
     * @type {*}
     */
    this.drawLayer = createVectorLayer(this.map, this.layerName, {
      create: true,
      wrapX: Boolean(this.options.wrapX),
    }) as VectorLayer<any>;
    this.drawLayer.setZIndex(this.options.zIndex || 99);
    this.vertices.setStyle(getVertexCursorStyle());
    this.sketch = new VectorLayer({
      className: 'ol-layer ol-plot-sketch',
      updateWhileInteracting: true,
      source: new VectorSource({
        useSpatialIndex: false,
        wrapX: Boolean(this.options.wrapX),
      }),
    });
  }

  readonly registry = new ShapeRegistry(() =>
    (getUserProjection() || this.map.getView?.()?.getProjection?.())?.getCode(),
  );

  private compoundTarget?: { feature: Feature; action: 'hole' | 'part'; continuous?: boolean };

  private behaviors: PlotBehavior[] = [];

  private releaseDrag?: () => void;

  private vertices = new Feature(new MultiPoint([]));

  private textCursor = new Feature(new PointGeom([0, 0]));

  private sketch: VectorLayer<any>;

  private sketchMounted = false;

  private isExactDraw = false;

  private consumed = new WeakSet<object>();

  private redoPoints: Point[] = [];

  private generation = 0;

  private pendingTap?: { pointerId?: number; downPixel: Point; moved: boolean };

  private lastTap?: { time: number; pixel?: Point };

  private lastTextPreviewCoord?: Point;

  shouldIgnoreMapEvent(event: { originalEvent?: object }) {
    return this.isDrawing() || (!!event.originalEvent && this.consumed.has(event.originalEvent));
  }

  private keyTarget?: HTMLElement;

  private crosshair?: HTMLElement;

  private prevClickPixel?: Point;

  private lastClickPixel?: Point;

  private handlePointerLeave = () => {
    if (this.crosshair) this.crosshair.hidden = true;
    if (!this.plot && this.plotParams?.showVertices) {
      this.vertices.getGeometry()?.setCoordinates([]);
    }
    if (this.plotType === PlotTypes.TEXTAREA) {
      const source = this.sketch.getSource();
      if (source?.hasFeature(this.textCursor)) source.removeFeature(this.textCursor);
    }
  };

  private isStopClickEnabled(): boolean {
    return (this.plotParams?.stopClick ?? this.options.stopClick) !== false;
  }

  private isMousePointer(event: any): boolean {
    const pointerType = event?.originalEvent?.pointerType;
    return !pointerType || pointerType === 'mouse';
  }

  private mountSketchLayer(style?: any) {
    if (style !== undefined) this.sketch.setStyle(style);
    this.sketch.setZIndex(this.drawLayer.getZIndex() ?? 99);
    if (!this.sketchMounted) {
      this.sketchMounted = true;
      this.map.addLayer(this.sketch);
    }
  }

  private unmountSketchLayer() {
    this.sketch.getSource()?.clear();
    if (this.sketchMounted) {
      this.sketchMounted = false;
      this.map.removeLayer(this.sketch);
    }
  }

  private contextMenuHandler = (event: MouseEvent) => {
    if (!this.isDrawing()) return;
    event.preventDefault();
    event.stopPropagation();
    if ((this.plot || this.plotType === PlotTypes.TEXTAREA) && this.points.length > 0) this.undo();
    else this.cancel();
  };

  private keyHandler = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target?.isContentEditable || target?.closest?.('input, textarea, select, button')) return;
    if (event.key === 'Escape') this.cancel();
    else if (event.key === 'Enter' && this.plot) this.finish();
    else if (event.key === 'Backspace' && (this.plot || this.plotType === PlotTypes.TEXTAREA)) this.undo();
    else return;
    event.preventDefault();
  };

  public active(type: PlotTypes, params: PlotFeatureParams = {}) {
    this.activate(type, params);
    console.warn('[ol-plot]: active 方法即将废弃，请使用 activate');
  }

  /**
   * 激活工具
   * @param type
   * @param params
   */
  public activate(type: PlotTypes | string, params: PlotFeatureParams = {}) {
    const isSupportedType = this.registry.has(type);
    if (!isSupportedType) {
      console.warn('不存在的标绘类型！');
      return;
    }
    if (params.annotation) {
      const line = ['callout', 'dimension'].includes(params.annotation.kind);
      if (type !== (line ? PlotTypes.POLYLINE : PlotTypes.POINT)) throw new Error('Annotation geometry mismatch');
    }
    const { mode, behaviors } = this.registry.resolve(params);
    this.deactivate();
    this.behaviors = behaviors;
    const effectiveDrawMethod = type === PlotTypes.TEXTAREA ? (params.drawMethod ?? 'auto') : params.drawMethod;
    const usePointerDrag = effectiveDrawMethod === 'drag' || effectiveDrawMethod === 'auto';
    this.deactiveMapTools(usePointerDrag);
    this.plotType = type as PlotTypes;
    this.plotParams = { ...params };
    const target = this.map.getTargetElement?.();
    this.lease.setCursor(this.leaseOwner, 'crosshair');
    this.keyTarget = target || this.mapViewport;
    this.keyTarget?.addEventListener?.('keydown', this.keyHandler);
    this.mapViewport?.addEventListener?.('contextmenu', this.contextMenuHandler);
    if (params.showAnchor || params.showVertices || type === PlotTypes.TEXTAREA) {
      this.mapViewport?.addEventListener?.('pointerleave', this.handlePointerLeave);
    }
    if (type === PlotTypes.TEXTAREA) {
      this.activeInteraction(effectiveDrawMethod);
    } else if (mode) {
      const generation = this.generation;
      try {
        const release = mode({
          map: this.map,
          add: (coordinate, originalEvent) => {
            if (generation === this.generation) {
              const evt = originalEvent ? { coordinate, originalEvent } : { coordinate };
              if (this.plot) this.mapNextClickHandler(evt);
              else this.mapFirstClickHandler(evt);
            }
          },
          preview: (coordinate) => {
            if (generation === this.generation) this.mapMouseMoveHandler({ coordinate });
          },
          finish: () => generation === this.generation && this.finish(),
          cancel: () => {
            if (generation === this.generation) this.cancel();
          },
        });
        if (generation === this.generation) this.releaseDrag = release;
        else release();
      } catch (error) {
        if (generation === this.generation) this.deactivate();
        throw error;
      }
    } else if (usePointerDrag) {
      if (params.drawMethod === 'drag' && !this.supportsDragDraw(type)) {
        this.deactivate();
        throw new Error('Drag mode requires a 2-point or freehand shape');
      }
      this.map.on('pointermove', this.mapMouseMoveHandler);
      this.releaseDrag = dragMode(
        this.map,
        this.mapFirstClickHandler,
        this.mapMouseMoveHandler,
        (event) => {
          const generation = this.generation;
          this.mapNextClickHandler(event);
          if (generation === this.generation) this.cancel();
        },
        () => this.cancel(),
        params.drawMethod === 'auto',
      );
    } else {
      this.map.on('click', this.mapFirstClickHandler);
      this.map.on('pointermove', this.mapMouseMoveHandler);
      if (this.isStopClickEnabled()) {
        this.map.on('pointerdown', this.clickPointerDownHandler);
        this.map.on('pointerdrag', this.clickPointerDragHandler);
        this.map.on('pointerup', this.clickPointerUpHandler);
      }
    }
  }

  private supportsDragDraw(type: string): boolean {
    if (type === PlotTypes.TEXTAREA) return true;
    const def = this.registry.get(type);
    if (def) return def.maxPoints === 2;
    if (
      type === PlotTypes.CIRCLE ||
      type === PlotTypes.ELLIPSE ||
      type === PlotTypes.RECTANGLE ||
      type === PlotTypes.FREEHANDLINE ||
      type === PlotTypes.FREE_POLYGON
    ) {
      return true;
    }
    const probe = this.registry.create(type, [], {});
    return Boolean(probe && (probe.fixPointCount === 2 || probe.freehand));
  }

  drawHole(feature: Feature, params: PlotFeatureParams = {}) {
    return this.startCompound(feature, 'hole', params);
  }

  appendPart(feature: Feature, params: PlotFeatureParams = {}) {
    return this.startCompound(feature, 'part', params);
  }

  private startCompound(feature: Feature, action: 'hole' | 'part', params: PlotFeatureParams) {
    if (
      !(feature instanceof Feature) ||
      !feature.get('isPlot') ||
      feature.get('locked') ||
      !this.drawLayer.getSource()?.hasFeature(feature)
    )
      return false;
    const geom = feature.getGeometry();
    const plotType = String(
      feature.get('plotType') ?? (geom as { getPlotType?: () => string } | undefined)?.getPlotType?.() ?? '',
    );
    if (
      geom?.get('capabilities')?.compound === false ||
      this.registry.get(plotType)?.capabilities?.compound === false
    ) {
      return false;
    }
    const geomType = geom?.getType();
    const baseType =
      geomType === 'Polygon' || geomType === 'MultiPolygon'
        ? PlotTypes.POLYGON
        : action === 'part' && (geomType === 'LineString' || geomType === 'MultiLineString')
          ? PlotTypes.POLYLINE
          : null;
    if (!baseType) return false;
    this.ctx?.plotEdit?.deactivate();
    this.activate(baseType, { ...params, continuous: false });
    this.compoundTarget = { feature, action, continuous: !!params.continuous };
    return true;
  }

  /**
   * 激活交互工具（TextArea 统一接入 dragMode / click 绘制链路，不再依赖 ol/interaction/Draw）
   */
  activeInteraction(drawMethod: 'click' | 'drag' | 'auto' = 'auto') {
    this.map.on('pointermove', this.handleTextAreaMove);
    if (drawMethod === 'drag' || drawMethod === 'auto') {
      this.releaseDrag = dragMode(
        this.map,
        this.handleTextAreaFirst,
        this.handleTextAreaMove,
        (event) => this.handleTextAreaSecond(event, drawMethod === 'drag' || event?.type === 'pointerup'),
        () => this.cancel(),
        drawMethod === 'auto',
      );
    } else {
      this.map.on('click', this.handleTextAreaClick);
      if (this.isStopClickEnabled()) {
        this.map.on('pointerdown', this.clickPointerDownHandler);
        this.map.on('pointerdrag', this.clickPointerDragHandler);
        this.map.on('pointerup', this.clickPointerUpHandler);
      }
    }
  }

  private handleTextAreaMove(event: any) {
    this.updateCrosshair(event);
    if (!event?.coordinate?.every?.(Number.isFinite)) return;
    const coordinate = this.resolvePoint(event);
    if (!coordinate.every(Number.isFinite)) return;
    if (this.isMousePointer(event)) {
      this.mountSketchLayer(getTextAreaSketchStyle());
      this.textCursor.getGeometry()?.setCoordinates(coordinate);
      const source = this.sketch.getSource();
      if (source && !source.hasFeature(this.textCursor)) {
        source.addFeature(this.textCursor);
      }
    }
    if (this.points.length === 1 && this.feature) {
      const prev = this.lastTextPreviewCoord;
      if (prev && prev[0] === coordinate[0] && prev[1] === coordinate[1]) return;
      this.lastTextPreviewCoord = [coordinate[0], coordinate[1]];
      const geom = this.feature.getGeometry() as RectAngle | undefined;
      geom?.setPoints([this.points[0], coordinate]);
      this.mountSketchLayer(getTextAreaSketchStyle());
      const source = this.sketch.getSource();
      if (source && !source.hasFeature(this.feature)) {
        source.addFeature(this.feature);
      }
      this.dispatchEvent(new PlotEvent('drawChange', { feature: this.feature, plotType: PlotTypes.TEXTAREA }));
    }
  }

  private handleTextAreaFirst(event: any) {
    if (this.points.length > 0) {
      this.handleTextAreaSecond(event, false);
      return;
    }
    if (event?.originalEvent) this.consumed.add(event.originalEvent);
    if (!event?.coordinate?.every?.(Number.isFinite)) return;
    const first = this.resolvePoint(event);
    if (!first.every(Number.isFinite)) return;
    this.redoPoints = [];
    this.points = [first];
    this.lastTextPreviewCoord = [first[0], first[1]];
    const previewGeom = new RectAngle([], [first, first], { isFill: true });
    const previewFeature = new Feature(previewGeom);
    this.feature = previewFeature;
    this.mountSketchLayer(getTextAreaSketchStyle());
    const source = this.sketch.getSource();
    if (source && !source.hasFeature(previewFeature)) {
      source.addFeature(previewFeature);
    }
    this.textAreaDrawStart(event);
  }

  private handleTextAreaSecond(event: any, fromDrag: boolean) {
    if (event?.originalEvent) this.consumed.add(event.originalEvent);
    if (this.points.length < 1 || !this.feature || !event?.coordinate?.every?.(Number.isFinite)) {
      if (fromDrag) this.cancel();
      return;
    }
    const second = this.resolvePoint(event);
    if (!second.every(Number.isFinite)) {
      if (fromDrag) this.cancel();
      return;
    }
    if (fromDrag && this.isWithinPointTolerance(second, this.points[0])) {
      this.cancel();
      return;
    }
    const geom = this.feature.getGeometry() as RectAngle | undefined;
    geom?.setPoints([this.points[0], second]);
    const originalEvent = event?.originalEvent ?? event;
    this.textAreaDrawEnd({
      feature: this.feature,
      originalEvent,
      fromStopClick: Boolean(event?.fromStopClick || this.releaseDrag),
    });
  }

  private handleTextAreaClick(event: any) {
    if (this.points.length === 0) {
      this.handleTextAreaFirst(event);
    } else {
      if (event?.coordinate?.every?.(Number.isFinite)) {
        const second = this.resolvePoint(event);
        if (this.isWithinPointTolerance(second, this.points[0])) return;
      }
      this.handleTextAreaSecond(event, false);
    }
  }

  textAreaDrawStart(event) {
    const generation = this.generation;
    try {
      this.dispatchEvent(
        new PlotEvent('drawStart', { originalEvent: event, feature: null, plotType: PlotTypes.TEXTAREA }),
      );
    } catch (error) {
      if (generation === this.generation) this.deactivate();
      throw error;
    }
  }

  /**
   * 绘制结束
   * @param event
   */
  textAreaDrawEnd(event) {
    const params = this.plotParams;
    let _plotText;
    if (event && event.feature) {
      const extent = event.feature.getGeometry().getExtent();
      const _center: Point = [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2];
      const topLeft = this.map.getPixelFromCoordinate?.([extent[0], extent[1]]);
      const bottomRight = this.map.getPixelFromCoordinate?.([extent[2], extent[3]]);
      const hasPixels = Array.isArray(topLeft) && Array.isArray(bottomRight);
      const rawWidth = hasPixels ? Math.abs(topLeft[0] - bottomRight[0]) : 0;
      const rawHeight = hasPixels ? Math.abs(topLeft[1] - bottomRight[1]) : 0;
      const _width = Math.max(40, Number.isFinite(rawWidth) ? rawWidth : 0);
      const _height = Math.max(24, Number.isFinite(rawHeight) ? rawHeight : 0);
      _plotText = new PlotTextBox(
        {
          id: getuuid(),
          position: _center,
          value: '',
          width: _width,
          height: _height,
          style: {
            width: `${_width}px`,
            height: `${_height}px`,
          },
        },
        this.ctx,
      );
      if (this.map && this.map instanceof Map && _plotText) {
        this.map.addOverlay(_plotText);
        _plotText.recordPresence(true);
      } else {
        console.warn('未传入地图对象或者plotText创建失败！');
      }
    } else {
      console.info('未获取到要素！');
    }

    if (event?.originalEvent && !event?.fromStopClick) this.watchCompletion();
    this.deactivate();
    const generation = this.generation;
    this.dispatchEvent(
      new PlotEvent('drawEnd', {
        originalEvent: event,
        feature: _plotText,
        plotType: PlotTypes.TEXTAREA,
      }),
    );
    if (params?.continuous && this.generation === generation) this.activate(PlotTypes.TEXTAREA, params);
  }

  disActive() {
    this.deactivate();
    console.warn('[ol-plot]: disActive 方法即将废弃，请使用 deactivate');
  }

  /**
   * 取消激活状态
   */
  private snapMarker?: HTMLElement;

  private completionTimer?: ReturnType<typeof setTimeout>;

  // OL resolves a click into either singleclick or dblclick, even if the
  // second click was far away. Consume only the pair containing our click.
  private clearCompletion = () => {
    if (this.completionTimer === undefined) return;
    clearTimeout(this.completionTimer);
    this.completionTimer = undefined;
    this.map.un('singleclick', this.clearCompletion);
    this.map.un('dblclick', this.guardCompletion);
  };

  private guardCompletion = (event: Pick<Event, 'preventDefault' | 'stopPropagation'>) => {
    this.clearCompletion();
    event.preventDefault();
    event.stopPropagation();
    return false;
  };

  private watchCompletion() {
    this.clearCompletion();
    this.map.on('singleclick', this.clearCompletion);
    this.map.on('dblclick', this.guardCompletion);
    // A host listener may stop singleclick before our cleanup runs.
    this.completionTimer = setTimeout(this.clearCompletion, 300);
  }

  protected disposeInternal() {
    this.clearCompletion();
    this.deactivate();
    this.crosshair?.remove();
    this.crosshair = undefined;
    super.disposeInternal();
  }

  public deactivate() {
    this.resetDrawingState(false);
  }

  /** Reset drawing state and restore host interactions. */
  private resetDrawingState(deferMapToolsRestore: boolean) {
    this.compoundTarget = undefined;
    this.isExactDraw = false;
    this.pendingTap = undefined;
    this.lastTap = undefined;
    this.lastTextPreviewCoord = undefined;
    this.snapMarker?.remove();
    this.snapMarker = undefined;
    this.crosshair?.remove();
    this.crosshair = undefined;
    this.prevClickPixel = undefined;
    this.lastClickPixel = undefined;
    this.lease.setCursor(this.leaseOwner, null);
    this.generation += 1;
    const release = this.releaseDrag;
    this.releaseDrag = undefined;
    this.behaviors = [];
    this.keyTarget?.removeEventListener?.('keydown', this.keyHandler);
    this.keyTarget = undefined;
    this.mapViewport?.removeEventListener?.('contextmenu', this.contextMenuHandler);
    this.mapViewport?.removeEventListener?.('pointerleave', this.handlePointerLeave);
    this.redoPoints = [];
    this.unmountSketchLayer();
    this.removeEventHandlers();
    this.points = [];
    this.plot = null;
    this.feature = null;
    this.plotType = null;
    this.plotParams = null;
    if (deferMapToolsRestore) {
      this.scheduleMapToolsRestore();
    } else {
      this.activateMapTools();
    }
    release?.();
  }

  /**
   * PLOT是否处于激活状态
   * @returns {boolean}
   */
  public isDrawing(): boolean {
    return !!this.plotType;
  }

  /** Whether the active draft has enough confirmed points to finish. */
  public canFinish(): boolean {
    return Boolean(this.plot && this.feature && this.plotType && this.points.length >= minimumPoints(this.plot));
  }

  /** Whether the active draft has at least one confirmed point that can be undone. */
  public canUndo(): boolean {
    return Boolean((this.plot || this.plotType === PlotTypes.TEXTAREA) && this.points.length > 0);
  }

  /** Whether the active drawing session has undone points that can be redone. */
  public canRedo(): boolean {
    return this.isDrawing() && this.redoPoints.length > 0;
  }

  /**
   * 地图事件处理
   * 激活工具后第一次点击事件
   * @param event
   */
  private resolvePoint(event): Point {
    const { snap, angleStep } = this.plotParams;
    const options = snap && { sources: [this.drawLayer.getSource()], ...snap };
    let kind = '';
    const avoidAxisCollapse =
      this.points.length === 1 &&
      (this.plotType === PlotTypes.RECTANGLE ||
        this.plotType === PlotTypes.ELLIPSE ||
        this.plotType === PlotTypes.TEXTAREA ||
        (this.plotType as string) === 'RoundedRectangle');
    const resolved = resolveCoordinate(
      this.map,
      event.coordinate,
      this.points,
      options,
      angleStep,
      (label) => {
        kind = label;
      },
      undefined,
      avoidAxisCollapse,
    );
    if (kind) {
      const viewport = this.map.getViewport?.();
      if (!viewport) return this.behaviors.reduce((p, behavior) => behavior(p, this.points), resolved);
      if (!this.snapMarker) {
        this.snapMarker = document.createElement('div');
        this.snapMarker.className = 'ol-plot-snap';
        this.snapMarker.style.cssText =
          'position:absolute;pointer-events:none;border:3px solid #f97316;border-radius:50%;width:14px;height:14px;transform:translate(-50%,-50%);z-index:10';
        const label = document.createElement('span');
        label.style.cssText =
          'position:absolute;left:18px;top:8px;background:#713408;color:white;font:12px/20px sans-serif;white-space:nowrap;padding:0 5px;border-radius:4px';
        const guide = document.createElement('i');
        guide.style.cssText = 'position:absolute;left:50%;top:50%;transform-origin:left;border-top:1px dashed #f97316';
        this.snapMarker.append(label, guide);
        viewport.appendChild(this.snapMarker);
      }
      const [x, y] = this.map.getPixelFromCoordinate(resolved);
      Object.assign(this.snapMarker.style, { left: `${x}px`, top: `${y}px` });
      this.snapMarker.firstElementChild!.textContent = kind;
      const guide = this.snapMarker.lastElementChild as HTMLElement;
      guide.hidden = !['水平', '垂直', '延长线'].includes(kind);
      if (!guide.hidden) {
        const [a, b] = this.map.getPixelFromCoordinate(this.points[this.points.length - 1]);
        guide.style.width = `${Math.hypot(a - x, b - y)}px`;
        guide.style.transform = `rotate(${Math.atan2(b - y, a - x)}rad)`;
      }
      this.snapMarker.hidden = false;
    } else if (this.snapMarker) this.snapMarker.hidden = true;
    return this.behaviors.reduce((p, behavior) => behavior(p, this.points), resolved);
  }

  private recordClickPixel(event: any, resolved: Point) {
    const px = event?.pixel ?? this.map.getPixelFromCoordinate?.(resolved);
    if (Array.isArray(px) && px.length >= 2) {
      this.prevClickPixel = this.lastClickPixel;
      this.lastClickPixel = [px[0], px[1]];
    }
  }

  private clickPointerDownHandler(event: any) {
    const activeCount = Array.isArray(event?.activePointers) ? event.activePointers.length : 1;
    if (activeCount > 1) {
      this.pendingTap = undefined;
      this.lastTap = undefined;
      return;
    }
    const orig = event?.originalEvent;
    if ((orig?.button !== undefined && orig.button !== 0) || orig?.isPrimary === false) {
      this.pendingTap = undefined;
      this.lastTap = undefined;
      return;
    }
    const px =
      Array.isArray(event?.pixel) && event.pixel.length >= 2
        ? ([event.pixel[0], event.pixel[1]] as Point)
        : event?.coordinate?.every?.(Number.isFinite)
          ? (this.map.getPixelFromCoordinate?.(event.coordinate) as Point | undefined)
          : undefined;
    if (!px || px.length < 2) {
      this.pendingTap = undefined;
      return;
    }
    this.pendingTap = {
      pointerId: orig?.pointerId,
      downPixel: [px[0], px[1]],
      moved: false,
    };
  }

  private clickPointerDragHandler(event: any) {
    const tap = this.pendingTap;
    if (!tap) return;
    const orig = event?.originalEvent;
    if (tap.pointerId !== undefined && orig?.pointerId !== undefined && orig.pointerId !== tap.pointerId) return;
    const px =
      Array.isArray(event?.pixel) && event.pixel.length >= 2
        ? ([event.pixel[0], event.pixel[1]] as Point)
        : event?.coordinate?.every?.(Number.isFinite)
          ? (this.map.getPixelFromCoordinate?.(event.coordinate) as Point | undefined)
          : undefined;
    if (px && squaredDistance(px, tap.downPixel) > DEFAULT_CLICK_TOLERANCE_PX * DEFAULT_CLICK_TOLERANCE_PX) {
      tap.moved = true;
      this.lastTap = undefined;
    }
  }

  private clickPointerUpHandler(event: any) {
    const tap = this.pendingTap;
    if (!tap) return;
    const orig = event?.originalEvent;
    if (tap.pointerId !== undefined && orig?.pointerId !== undefined && orig.pointerId !== tap.pointerId) return;
    this.pendingTap = undefined;
    if (orig?.type === 'pointercancel' || tap.moved) {
      this.lastTap = undefined;
      return;
    }
    const px =
      Array.isArray(event?.pixel) && event.pixel.length >= 2
        ? ([event.pixel[0], event.pixel[1]] as Point)
        : event?.coordinate?.every?.(Number.isFinite)
          ? (this.map.getPixelFromCoordinate?.(event.coordinate) as Point | undefined)
          : undefined;
    if (px && squaredDistance(px, tap.downPixel) > DEFAULT_CLICK_TOLERANCE_PX * DEFAULT_CLICK_TOLERANCE_PX) {
      this.lastTap = undefined;
      return;
    }
    if (!event?.coordinate?.every?.(Number.isFinite)) return;
    event.preventDefault?.();

    const clickEvt = {
      type: 'click',
      coordinate: event.coordinate,
      pixel: px ?? event.pixel,
      originalEvent: orig,
      fromStopClick: true,
    };

    if (this.plotType === PlotTypes.TEXTAREA) {
      this.handleTextAreaClick(clickEvt);
      return;
    }

    const now = Date.now();
    const tapPixel = px ?? (Array.isArray(event.pixel) ? ([event.pixel[0], event.pixel[1]] as Point) : undefined);
    const withinTime = this.lastTap !== undefined && now - this.lastTap.time <= 250;
    const withinDist = !tapPixel || !this.lastTap?.pixel || squaredDistance(tapPixel, this.lastTap.pixel) <= 144;
    const wasPaired = withinTime && withinDist;
    this.lastTap = wasPaired ? undefined : { time: now, pixel: tapPixel };
    const gen = this.generation;

    if (this.plot) this.mapNextClickHandler(clickEvt);
    else this.mapFirstClickHandler(clickEvt);

    if (wasPaired && this.generation === gen && this.isDrawing() && this.plot && !this.plot.freehand) {
      this.mapDoubleClickHandler({
        type: 'dblclick',
        coordinate: event.coordinate,
        pixel: px ?? event.pixel,
        originalEvent: orig,
        fromStopClick: true,
      });
    }
  }

  private mapFirstClickHandler(event) {
    if (event.originalEvent) this.consumed.add(event.originalEvent);
    if (!event.coordinate.every(Number.isFinite)) return;
    this.map.un('click', this.mapFirstClickHandler);
    const generation = this.generation;
    try {
      this.redoPoints = [];
      const first = this.resolvePoint(event);
      this.recordClickPixel(event, first);
      this.points = [first];
      const createType =
        (this.plotType as string) === 'MultiPolygon'
          ? PlotTypes.POLYGON
          : (this.plotType as string) === 'MultiLineString'
            ? PlotTypes.POLYLINE
            : (this.plotType as PlotTypes);
      this.plot = this.registry.create(createType, this.points, this.plotParams);
      if (!this.plot) return;
      const feature = new Feature(this.plot);
      this.feature = feature;
      const properties: Record<string, unknown> = { ...this.plotParams, plotType: this.plotType, isPlot: true };
      [
        'geometry',
        'style',
        'continuous',
        'validate',
        'snap',
        'angleStep',
        'drawMethod',
        'stopClick',
        'simplifyTolerancePx',
        'showVertices',
        'showAnchor',
        'mode',
        'behaviors',
      ].forEach((key) => {
        delete properties[key];
      });
      let initialShapeParams = this.plotParams?.params;
      if (this.plotType === PlotTypes.RECTANGLE && this.plotParams?.isFill !== undefined) {
        if (initialShapeParams?.isFill === undefined) {
          initialShapeParams = { ...(initialShapeParams || {}), isFill: this.plotParams.isFill };
        }
        delete properties.isFill;
      }
      delete properties.params;
      feature.setProperties(properties);
      const mergedParams = syncFeatureShapeParams(feature, this.plot, initialShapeParams);
      if (this.plotParams.annotation) feature.setStyle(annotationStyle(this.plotParams.annotation));
      else if (this.plotParams.style) feature.setStyle(this.plotParams.style);
      else {
        const styleInput =
          mergedParams !== undefined
            ? { ...this.plotParams, params: cloneParamsRecord(mergedParams) }
            : this.plotParams;
        const resolvedStyle = this.registry.resolveStyle(this.plotType as string, styleInput);
        if (resolvedStyle) {
          feature.set('managedStyle', true);
          feature.setStyle(resolvedStyle);
        }
      }
      this.dispatchEvent(new PlotEvent('drawStart', { originalEvent: event, feature, plotType: this.plotType }));
      if (generation !== this.generation) return;
      if (event.exact) return;
      if (this.plot.fixPointCount === 1) {
        if (!this.finish(event) && generation === this.generation) this.undo();
        return;
      }
      this.mountSketchLayer(this.drawLayer.getStyleFunction());
      const sketchSource = this.sketch.getSource();
      if (sketchSource && !sketchSource.hasFeature(feature)) {
        sketchSource.addFeature(feature);
      }
      if (this.plotParams.showVertices) {
        this.vertices.getGeometry()?.setCoordinates(this.points);
        if (sketchSource && !sketchSource.hasFeature(this.vertices)) {
          sketchSource.addFeature(this.vertices);
        }
      }
      if (this.releaseDrag || this.plotParams.mode) return;
      this.map.on('click', this.mapNextClickHandler);
      if (!this.plot.freehand) this.map.on('dblclick', this.mapDoubleClickHandler);
      this.map.un('pointermove', this.mapMouseMoveHandler);
      this.map.on('pointermove', this.mapMouseMoveHandler);
    } catch (error) {
      if (generation === this.generation) this.deactivate();
      throw error;
    }
  }

  /** Feed exact map coordinates, bypassing pixel tolerance and snapping. */
  drawCoordinates(type: string, points: Point[], params: PlotFeatureParams = {}) {
    if (this.isDrawing() || !points.length || !points.every((p) => p.length === 2 && p.every(Number.isFinite)))
      return false;
    const shape = this.registry.create(type, points, params);
    const def = this.registry.get(type);
    if (
      !shape ||
      points.length < minimumPoints(shape) ||
      (shape.fixPointCount && points.length > shape.fixPointCount) ||
      !validGeometry(shape) ||
      def?.validate?.(points, params) === false
    )
      return false;
    this.activate(type, {
      ...params,
      drawMethod: 'click',
      mode: undefined,
      snap: undefined,
      behaviors: undefined,
      angleStep: undefined,
      continuous: false,
    });
    const generation = this.generation;
    this.isExactDraw = true;
    this.mapFirstClickHandler({ coordinate: points[0], exact: true });
    if (this.generation !== generation) return false;
    this.points = points.map((p) => p.slice());
    const committed = this.finish();
    if (!committed && this.generation === generation) this.cancel();
    return committed;
  }

  cancel() {
    const { plotType, feature } = this;
    this.deactivate();
    if (plotType) this.dispatchEvent(new PlotEvent('drawCancel', { plotType, feature }));
  }

  undo() {
    if ((!this.plot && this.plotType !== PlotTypes.TEXTAREA) || !this.points.length) return false;
    const removed = this.points.pop();
    if (!this.points.length) {
      const redo = this.redoPoints;
      const compound = this.compoundTarget;
      this.activate(this.plotType as PlotTypes, this.plotParams);
      this.compoundTarget = compound;
      this.redoPoints = redo;
    } else if (this.plot) {
      this.plot.setCoordinates([]);
      if (this.plotParams.showVertices) this.vertices.getGeometry()?.setCoordinates(this.points);
      this.plot.setPoints(this.points.slice());
    }
    this.redoPoints.push(removed);
    this.dispatchEvent(new PlotEvent('drawChange', { feature: this.feature, plotType: this.plotType || '' }));
    return true;
  }

  redo() {
    if (!this.redoPoints.length) return false;
    const coordinate = this.redoPoints.pop();
    const remaining = this.redoPoints.slice();
    const generation = this.generation;
    if (this.plotType === PlotTypes.TEXTAREA) {
      this.handleTextAreaClick({ coordinate });
    } else if (this.plot) {
      this.mapNextClickHandler({ coordinate });
    } else {
      this.mapFirstClickHandler({ coordinate });
    }
    if (generation === this.generation) {
      this.redoPoints = remaining;
      this.dispatchEvent(new PlotEvent('drawChange', { feature: this.feature, plotType: this.plotType || '' }));
    }
    return true;
  }

  private mapNextClickHandler(event) {
    if (event.originalEvent) this.consumed.add(event.originalEvent);
    if (!this.plot || !event.coordinate.every(Number.isFinite)) return;
    const coordinate = this.resolvePoint(event);
    if (!coordinate.every(Number.isFinite)) return;
    this.recordClickPixel(event, coordinate);
    if (
      this.plotParams.snap?.closure &&
      (this.plotType === PlotTypes.POLYGON || (this.plotType as string) === 'MultiPolygon') &&
      this.points.length >= 3 &&
      squaredDistance(coordinate, this.points[0]) === 0
    ) {
      this.finish(event);
      return;
    }
    const close = this.isWithinPointTolerance(coordinate, this.points[this.points.length - 1]);
    if (close && !this.plot.freehand) return;
    if (!close) {
      this.redoPoints = [];
      this.points.push(coordinate);
      if (this.plotParams.showVertices) this.vertices.getGeometry()?.setCoordinates(this.points);
    }
    this.plot.setPoints(this.points.slice());
    this.dispatchEvent(new PlotEvent('drawChange', { feature: this.feature, plotType: this.plotType || '' }));
    if (this.plot.fixPointCount === this.points.length || this.plot.freehand) {
      const fixed = this.plot.fixPointCount;
      const generation = this.generation;
      if (!this.finish(event) && fixed && generation === this.generation) this.undo();
    }
  }

  private mapDoubleClickHandler(event) {
    const isDoubleClick = event?.type === 'dblclick';
    if (isDoubleClick) {
      event.preventDefault?.();
      event.stopPropagation?.();
      if (event.coordinate?.every?.(Number.isFinite) && this.prevClickPixel && this.lastClickPixel) {
        const threshold = Math.max(12, (this.options.pointTolerance ?? 4) * 3);
        if (squaredDistance(this.prevClickPixel, this.lastClickPixel) > threshold * threshold) {
          return;
        }
      }
    }

    this.finish(event);
  }

  private simplifyFreehandPoints(points: Point[], plot: PlotTypesSource, plotParams: PlotFeatureParams): Point[] {
    if (!plot.freehand || this.isExactDraw || points.length <= 2) return points;
    const rawTol =
      typeof plotParams?.simplifyTolerancePx === 'number'
        ? plotParams.simplifyTolerancePx
        : typeof this.options.simplifyTolerancePx === 'number'
          ? this.options.simplifyTolerancePx
          : DEFAULT_FREEHAND_SIMPLIFY_TOLERANCE_PX;
    if (!Number.isFinite(rawTol) || rawTol <= 0) return points;
    const resolution = this.map.getView?.()?.getResolution?.() || 1;
    const pixels: Point[] = points.map((pt) => {
      const px = this.map.getPixelFromCoordinate?.(pt);
      if (Array.isArray(px) && px.length >= 2 && Number.isFinite(px[0]) && Number.isFinite(px[1])) {
        return [px[0], px[1]];
      }
      return [pt[0] / resolution, pt[1] / resolution];
    });
    const simplified = simplifyByPixels(points, pixels, rawTol);
    return simplified.length >= minimumPoints(plot) ? simplified : points;
  }

  /** Commit confirmed points only. Rejected drafts stay editable. */
  finish(event?: any): boolean {
    if (!this.plot || !this.feature || !this.plotType) return false;
    const { plot, feature, plotType, plotParams, generation, compoundTarget } = this;
    if (this.points.length < minimumPoints(plot)) return false;
    try {
      const candidatePoints = this.simplifyFreehandPoints(this.points, plot, plotParams);
      plot.setPoints(candidatePoints.slice());
      if (candidatePoints !== this.points) {
        if (validGeometry(plot)) {
          this.points = candidatePoints;
        } else {
          plot.setPoints(this.points.slice());
        }
      }
      const def = this.registry.get(plotType);
      if (
        !validGeometry(plot) ||
        def?.validate?.(plot.getPoints(), plotParams) === false ||
        plotParams.validate?.(plot.getPoints(), plotType) === false
      )
        return false;
      if (this.generation !== generation) return false;
      if (compoundTarget) {
        if (!this.drawLayer.getSource()?.hasFeature(compoundTarget.feature) || compoundTarget.feature.get('locked'))
          return false;
        const targetFeature = compoundTarget.feature;
        const targetGeom = targetFeature.getGeometry() as any;
        const targetType = String(targetFeature.get('plotType') ?? targetGeom?.getPlotType?.() ?? '');
        const targetDef = this.registry.get(targetType);
        const preserveCustom = Boolean(
          targetDef &&
          (targetDef.capabilities?.compound === true || targetGeom?.get?.('capabilities')?.compound === true),
        );
        const preserveOptions = preserveCustom
          ? {
              plotType: targetType,
              params: cloneParamsRecord(targetFeature.get('params') ?? targetGeom?.get?.('params')?.params),
              capabilities: targetDef?.capabilities ?? targetGeom?.get?.('capabilities'),
            }
          : undefined;
        const updated =
          compoundTarget.action === 'hole'
            ? addHoleToGeometry(targetGeom, this.points, preserveOptions)
            : appendPartToGeometry(targetGeom, this.points, preserveOptions);
        if (!updated) return false;
        if (preserveCustom && targetDef?.version !== undefined) {
          updated.geometry.set('shapeVersion', targetDef.version);
        }
        plot.finishDrawing();
        if ((event?.type === 'click' || event?.type === 'pointerup') && event.originalEvent && !event.fromStopClick)
          this.watchCompletion();
        this.resetDrawingState(event?.type === 'dblclick' && !event?.fromStopClick);
        const completed = this.generation;
        this.ctx?.store?.begin(targetFeature);
        targetFeature.setGeometry(updated.geometry);
        targetFeature.set('plotType', updated.plotType);
        syncFeatureShapeParams(targetFeature, updated.geometry);
        this.ctx?.store?.commit(targetFeature);
        this.dispatchEvent(
          new PlotEvent('drawEnd', {
            originalEvent: event,
            feature: targetFeature,
            plotType: updated.plotType,
          }),
        );
        if (compoundTarget.continuous && this.generation === completed)
          this.startCompound(targetFeature, compoundTarget.action, { ...plotParams, continuous: true });
        return true;
      }
      if ((plotType as string) === 'MultiPolygon' || (plotType as string) === 'MultiLineString') {
        const wrapped = createCompoundFromDraft(plotType as unknown as 'MultiPolygon' | 'MultiLineString', this.points);
        if (!wrapped) return false;
        feature.setGeometry(wrapped);
        syncFeatureShapeParams(feature, wrapped);
      }
      plot.finishDrawing();
      if ((event?.type === 'click' || event?.type === 'pointerup') && event.originalEvent && !event.fromStopClick)
        this.watchCompletion();
      this.resetDrawingState(event?.type === 'dblclick' && !event?.fromStopClick);
      const completed = this.generation;
      if (!this.options.isClear) this.drawLayer.getSource()?.addFeature(feature);
      this.dispatchEvent(new PlotEvent('drawEnd', { originalEvent: event, feature, plotType }));
      if (plotParams.continuous && this.generation === completed) this.activate(plotType, plotParams);
      return true;
    } catch (error) {
      if (this.generation === generation) this.deactivate();
      throw error;
    }
  }

  private updateCrosshair(event: any) {
    if (!this.plotParams?.showAnchor || !this.mapViewport?.appendChild) return;
    const px =
      event.pixel ??
      (event.coordinate?.every?.(Number.isFinite) ? this.map.getPixelFromCoordinate?.(event.coordinate) : undefined);
    if (!Array.isArray(px) || px.length < 2) return;
    if (!this.crosshair) {
      this.crosshair = document.createElement('div');
      this.crosshair.className = 'ol-plot-crosshair';
      this.mapViewport.appendChild(this.crosshair);
    }
    this.crosshair.hidden = false;
    this.crosshair.style.setProperty('--x', `${px[0]}px`);
    this.crosshair.style.setProperty('--y', `${px[1]}px`);
  }

  private mapMouseMoveHandler(event) {
    this.updateCrosshair(event);
    if (!event.coordinate?.every(Number.isFinite)) return;
    const coordinate = this.resolvePoint(event);
    if (!coordinate.every(Number.isFinite)) return;
    if (!this.plot) {
      if (this.plotParams?.showVertices && this.isMousePointer(event)) {
        this.mountSketchLayer(this.drawLayer.getStyleFunction());
        this.vertices.getGeometry()?.setCoordinates([coordinate]);
        const sketchSource = this.sketch.getSource();
        if (sketchSource && !sketchSource.hasFeature(this.vertices)) {
          sketchSource.addFeature(this.vertices);
        }
      }
      return;
    }
    if (this.plotParams.showVertices) this.vertices.getGeometry()?.setCoordinates([...this.points, coordinate]);
    if (this.isWithinPointTolerance(coordinate, this.points[this.points.length - 1])) {
      return false;
    }
    if (!this.plot.freehand) {
      const pnts = this.points.concat([coordinate]);
      this.plot.setPoints(pnts);
    } else {
      this.redoPoints = [];
      this.points.push(coordinate);
      this.plot.setPoints(this.points.slice());
    }
  }

  /**
   * 移除事件监听
   */
  private removeEventHandlers() {
    this.map.un('click', this.mapFirstClickHandler);
    this.map.un('click', this.mapNextClickHandler);
    this.map.un('click', this.handleTextAreaClick);
    this.map.un('pointermove', this.mapMouseMoveHandler);
    this.map.un('pointermove', this.handleTextAreaMove);
    this.map.un('dblclick', this.mapDoubleClickHandler);
    this.map.un('pointerdown', this.clickPointerDownHandler);
    this.map.un('pointerdrag', this.clickPointerDragHandler);
    this.map.un('pointerup', this.clickPointerUpHandler);
  }

  /**
   * Compare coordinates using a pixel-based tolerance. This keeps drawing
   * behaviour consistent across projections and zoom levels.
   */
  private isWithinPointTolerance(a: Point, b: Point): boolean {
    const first = this.map.getPixelFromCoordinate?.(a);
    const second = this.map.getPixelFromCoordinate?.(b);
    if (first && second) return squaredDistance(first, second) <= Math.max(0, this.options.pointTolerance ?? 4) ** 2;
    const resolution = this.map.getView().getResolution() || 1;
    const pixelTolerance = Math.max(0, this.options.pointTolerance ?? 4);
    const coordinateTolerance = pixelTolerance * resolution;
    return squaredDistance(a, b) <= coordinateTolerance * coordinateTolerance;
  }

  /**
   * 添加要素
   */
  public addFeature() {
    this.finish();
  }

  /**
   * 取消激活地图交互工具
   */
  private deactiveMapTools(disableDragPan = false) {
    this.lease.acquire(this.leaseOwner, disableDragPan ? ['doubleClickZoom', 'dragPan'] : 'doubleClickZoom');
  }

  /**
   * 激活已取消的地图工具
   * 还原之前状态
   */
  private activateMapTools() {
    this.lease.release(this.leaseOwner, ['doubleClickZoom', 'dragPan']);
  }

  /**
   * A map dblclick listener runs before interactions handle the same browser
   * event. Restoring DoubleClickZoom synchronously would let it consume the
   * finishing dblclick, so restore it on the next macrotask instead.
   */
  private scheduleMapToolsRestore() {
    this.lease.release(this.leaseOwner, ['doubleClickZoom', 'dragPan'], { defer: true });
  }
}

export default PlotDraw;
