import { Map, Overlay } from 'ol';
import autosize from 'autosize';
import { DEF_TEXT_STYEL } from '@/constants';
import { merge, bindAll } from '@/utils/utils';
import { on, off, hasClass, setStyle, getStyle } from '@/utils/domUtils';
import PlotEvent from '@/core/PlotEvent';
import { getInteractionLease } from '@/core/InteractionLease';
import type olPlot from '@/base';
import type { Coordinate } from '@/types';
import { touchDrag } from '../../core/touch';

const MIN_TEXTBOX_WIDTH = 40;
const MIN_TEXTBOX_HEIGHT = 24;
const EDGE_DRAG_BAND_PX = 6;
const EDGE_DRAG_THRESHOLD_PX = 4;

function parsePixelSize(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = parseFloat(value);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

interface PlotTextBoxOptions {
  id?: string;
  element?: HTMLElement;
  offset?: number[];
  stopEvent?: boolean;
  positioning?: any;
  insertFirst?: boolean;
  autoPan?: boolean | Record<string, unknown>;
  autoPanAnimation?: Record<string, unknown>;
  autoPanMargin?: number;
  className?: string;
  position?: Coordinate;
  width?: number;
  height?: number;
  minHeight?: number;
  value?: string;
  style?: Record<string, unknown>;
}

class PlotTextBox extends Overlay {
  public parent: olPlot;

  public freehand: boolean;

  // History follows the replacement overlay when a disposed note is restored.
  private reference: { current?: PlotTextBox } = { current: this };

  private initialLayout?: PlotTextBoxOptions;

  private layout(): PlotTextBoxOptions {
    const width = this.getWidth();
    const height = this.getHeight();
    const element = this.getTextAreaFromContent_();
    const minHeight = parsePixelSize(element?.style?.minHeight) ?? height;
    return {
      ...this.options_,
      position: this.getPosition()?.slice() as Coordinate,
      width,
      height,
      minHeight,
      value: this.getValue(),
      style: {
        ...this.getStyle(),
        width: `${width}px`,
        height: `${height}px`,
        minHeight: `${minHeight}px`,
      },
    };
  }

  private startLayout() {
    if (this.parent?.history?.enabled) this.initialLayout = this.layout();
  }

  private finishLayout() {
    const before = this.initialLayout;
    this.initialLayout = undefined;
    if (!before || !this.getMap()) return;
    const after = this.layout();
    const ref = this.reference;
    const apply = (state: PlotTextBoxOptions) => {
      ref.current?.setPosition(state.position);
      ref.current?.setStyle(state.style);
    };
    if (
      String(before.position) !== String(after.position) ||
      before.width !== after.width ||
      before.height !== after.height
    )
      this.parent.history.record({ undo: () => apply(before), redo: () => apply(after) });
  }

  recordPresence(added: boolean) {
    const map = this.getMap();
    const parent = this.parent;
    if (!map || !parent?.history?.enabled) return;
    const options = this.layout();
    const ref = this.reference;
    const restore = () => {
      const note = new PlotTextBox(options, parent);
      note.reference = ref;
      ref.current = note;
      map.addOverlay(note);
    };
    const remove = () => {
      const note = ref.current;
      if (!note) return;
      map.removeOverlay(note);
      note.dispose();
      ref.current = undefined;
    };
    parent.history.record(added ? { undo: remove, redo: restore } : { undo: restore, redo: remove });
    if (!added) ref.current = undefined;
  }

  private readonly leaseOwner = Symbol('PlotTextBox');

  private leasedMap: Map | null = null;

  private isClick_: boolean;

  private dragging_: boolean;

  private options_: PlotTextBoxOptions;

  private _position: Coordinate | undefined;

  private handleTimer_: number | null;

  private currentPixel_: number[];

  private preCursor_ = '';

  private preTextCursor_ = '';

  private dragOffsetPixel_: number[] | null = null;

  private edgeDragStart_: { x: number; y: number } | null = null;

  private edgeDragDownEvent_: MouseEvent | null = null;

  // eslint-disable-next-line default-param-last
  constructor(options: PlotTextBoxOptions = {}, parent: olPlot) {
    const [
      id,
      element,
      offset,
      stopEvent,
      positioning,
      insertFirst,
      autoPan,
      autoPanAnimation,
      autoPanMargin,
      className,
    ] = [
      options.id,
      options.element,
      options.offset,
      options.stopEvent,
      options.positioning,
      options.insertFirst,
      options.autoPan,
      options.autoPanAnimation,
      options.autoPanMargin,
      options.className ? options.className : 'ol-plot-text-editor',
    ];
    super({
      id,
      element,
      stopEvent,
      insertFirst,
      autoPan,
      autoPanAnimation,
      autoPanMargin,
      className,
    } as any);

    this.parent = parent;

    this.setOffset(offset !== undefined ? offset : [0, 0]);
    this.setPositioning(positioning !== undefined ? positioning : 'center-center');

    /**
     * is click
     * @type {boolean}
     * @private
     */
    this.isClick_ = false;

    /**
     * 是否处于拖拽状态
     * @type {boolean}
     * @private
     */
    this.dragging_ = false;

    /**
     * 当前配置信息
     * @type {{}}
     * @private
     */
    this.options_ = options;

    /**
     * 当前气泡位置
     * @type {Array}
     * @private
     */
    this._position = options.position && options.position.length > 0 ? options.position : undefined;

    /**
     * 防抖延时
     * @type {null}
     * @private
     */
    this.handleTimer_ = null;

    /**
     * 每次鼠标按下的位置
     * @type {Array}
     * @private
     */
    this.currentPixel_ = [];

    this.freehand = false;

    bindAll(
      [
        'handleFocus_',
        'handleBlur_',
        'handleClick_',
        'handleDragStart_',
        'handleEdgeDragCheck_',
        'handleDragEnd_',
        'handleDragDrag_',
        'closeCurrentPlotText',
        'handleResizeMouseDown_',
        'handleResizeMouseMove_',
        'handleResizeMouseUp_',
        'handleResizeKeyDown_',
        'resizeButtonMoveHandler_',
      ],
      this,
    );

    /**
     * 创建text content
     */
    this.createTextContent(options);
  }

  /**
   * 创建文本框父容器
   * @param options
   */
  createTextContent(options: PlotTextBoxOptions) {
    const _className = options.className || 'ol-plot-text-editor';
    const content = document.createElement('textarea');
    content.className = _className;
    const initialWidth = parsePixelSize(options.width ?? options.style?.width);
    const initialHeight = parsePixelSize(options.height ?? options.style?.height);
    const initialMinHeight = parsePixelSize(options.minHeight ?? options.style?.minHeight) ?? initialHeight;
    if (initialWidth !== undefined) content.style.width = `${initialWidth}px`;
    if (initialHeight !== undefined) content.style.height = `${initialHeight}px`;
    if (initialMinHeight !== undefined) content.style.minHeight = `${initialMinHeight}px`;
    if (options.id) content.setAttribute('id', options.id);
    content.setAttribute('autofocus', 'true');
    autosize(content);
    let previous = '';
    content.addEventListener('focus', () => {
      previous = content.value;
    });
    content.addEventListener('change', () => {
      const before = previous;
      const after = content.value;
      previous = after;
      const ref = this.reference;
      if (before !== after)
        this.parent?.history?.record({
          undo: () => ref.current?.setValue(before),
          redo: () => ref.current?.setValue(after),
        });
    });
    on(content, 'focus', this.handleFocus_);
    on(content, 'blur', this.handleBlur_);
    on(content, 'click', this.handleClick_);
    on(content, 'mousedown', this.handleDragStart_);
    on(window, 'mouseup', this.handleDragEnd_);
    on(window, 'blur', this.handleDragEnd_);
    this.set('isPlotText', true);
    this.setElement(content);
    this.createCloseButton(options);
    this.createResizeButton(options);
    this.setPosition(this._position);
    this.dispatchEvent(
      new PlotEvent('textBoxDrawEnd', {
        overlay: this,
        element: content,
        uuid: options.id,
      }),
    );
  }

  /**
   * 获取文本框
   * @returns {string}
   * @private
   */
  getTextAreaFromContent_(): HTMLTextAreaElement | null {
    let _node: HTMLTextAreaElement | null = null;
    const childrens_ = Array.prototype.slice.call(this.element && this.element.children, 0);
    if (childrens_.length > 0) {
      childrens_.every((ele) => {
        if (ele.nodeType === 1 && ele.nodeName.toLowerCase() === 'textarea') {
          _node = ele as HTMLTextAreaElement;
          return false;
        }
        return true;
      });
    }
    return _node;
  }

  /**
   * 创建关闭按钮
   * @param options
   */
  createCloseButton(options: PlotTextBoxOptions) {
    const _closeBtn = document.createElement('button');
    _closeBtn.type = 'button';
    _closeBtn.className = 'ol-plot-text-editor-close';
    _closeBtn.setAttribute('aria-label', '关闭文本框');
    _closeBtn.title = '关闭文本框';
    if (options.id) _closeBtn.setAttribute('data-id', options.id);
    off(_closeBtn, 'click', this.closeCurrentPlotText);
    on(_closeBtn, 'click', this.closeCurrentPlotText);
    this.element.appendChild(_closeBtn);
  }

  /**
   * 创建文本框大小调整按钮
   * @param options
   */
  createResizeButton(options: PlotTextBoxOptions) {
    const _resizeBtn = document.createElement('button');
    _resizeBtn.type = 'button';
    _resizeBtn.className = 'ol-plot-text-editor-resize';
    _resizeBtn.setAttribute('aria-label', '调整文本框大小');
    _resizeBtn.title = '调整文本框大小';
    if (options.id) _resizeBtn.setAttribute('data-id', options.id);
    off(_resizeBtn, 'mousedown', this.handleResizeMouseDown_);
    off(_resizeBtn, 'mousemove', this.handleResizeMouseMove_);
    off(_resizeBtn, 'keydown', this.handleResizeKeyDown_);
    on(_resizeBtn, 'mousedown', this.handleResizeMouseDown_);
    on(_resizeBtn, 'mousemove', this.handleResizeMouseMove_);
    on(_resizeBtn, 'keydown', this.handleResizeKeyDown_);
    this.element.appendChild(_resizeBtn);
    touchDrag(
      _resizeBtn,
      (e) => {
        this.startLayout();
        this.currentPixel_ = this.getMap()!.getEventPixel(e);
      },
      (e) => {
        if (this.getMap()) this.resizeButtonMoveHandler_({ pixel: this.getMap()!.getEventPixel(e) });
      },
      () => this.handleResizeMouseUp_(),
    );
    const grip = document.createElement('button');
    grip.type = 'button';
    grip.textContent = '✥';
    grip.title = '移动文本';
    grip.setAttribute('aria-label', '移动文本');
    grip.style.cssText = 'position:absolute;top:0;left:0;background:white;color:#2458ac;padding:4px;border:0';
    if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) this.element.appendChild(grip);
    touchDrag(
      grip,
      () => this.startLayout(),
      (e) => {
        const map = this.getMap();
        if (map) this.setPosition(map.getEventCoordinate(e));
      },
      () => this.finishLayout(),
    );
  }

  /**
   * 调整大小
   * @param event
   * @private
   */
  resizeButtonMoveHandler_(event) {
    const pixel_ = event.pixel;
    const element_ = this.getTextAreaFromContent_();
    if (!pixel_ || pixel_.length < 2 || this.currentPixel_.length < 2 || !element_) return;
    const _offset = [pixel_[0] - this.currentPixel_[0], pixel_[1] - this.currentPixel_[1]];
    const curWidth = element_.offsetWidth || parsePixelSize(element_.style?.width) || MIN_TEXTBOX_WIDTH;
    const curHeight = element_.offsetHeight || parsePixelSize(element_.style?.height) || MIN_TEXTBOX_HEIGHT;
    const _width = Math.max(MIN_TEXTBOX_WIDTH, Math.round(curWidth + _offset[0] * 2));
    const _height = Math.max(MIN_TEXTBOX_HEIGHT, Math.round(curHeight + _offset[1] * 2));
    setStyle(element_, 'width', `${_width}px`);
    setStyle(element_, 'height', `${_height}px`);
    setStyle(element_, 'minHeight', `${_height}px`);
    this.currentPixel_ = [pixel_[0], pixel_[1]];
    this.getMap()?.render();
  }

  /**
   * 处理移动事件
   * @param event
   * @private
   */
  handleResizeMouseMove_(event) {
    event.stopImmediatePropagation();
  }

  /**
   * 处理鼠标按下事件
   * @param event
   * @private
   */
  handleResizeMouseDown_(event) {
    const map = this.getMap();
    if (!map) return;
    this.startLayout();
    this.currentPixel_ = map.getEventPixel(event);
    on(window, 'blur', this.handleResizeMouseUp_);
    map.on('pointermove', this.resizeButtonMoveHandler_);
    on(window, 'mouseup', this.handleResizeMouseUp_);
  }

  /**
   * 处理鼠标抬起事件，移除所有事件监听
   * @private
   */
  handleResizeMouseUp_() {
    const map = this.getMap();
    if (!map) return;
    this.finishLayout();
    map.un('pointermove', this.resizeButtonMoveHandler_);
    off(window, 'mouseup', this.handleResizeMouseUp_);
    off(window, 'blur', this.handleResizeMouseUp_);
    this.currentPixel_ = [];
  }

  handleResizeKeyDown_(event: KeyboardEvent) {
    const step = event.shiftKey ? 24 : 10;
    let dx = 0;
    let dy = 0;
    if (event.key === 'ArrowRight') dx = step;
    else if (event.key === 'ArrowLeft') dx = -step;
    else if (event.key === 'ArrowDown') dy = step;
    else if (event.key === 'ArrowUp') dy = -step;
    else return;
    const element_ = this.getTextAreaFromContent_();
    if (!element_) return;
    event.preventDefault();
    event.stopPropagation();
    this.startLayout();
    const nextWidth = Math.max(
      MIN_TEXTBOX_WIDTH,
      (element_.offsetWidth || parseFloat(element_.style.width) || 60) + dx,
    );
    const nextHeight = Math.max(
      MIN_TEXTBOX_HEIGHT,
      (element_.offsetHeight || parseFloat(element_.style.height) || 32) + dy,
    );
    setStyle(element_, 'width', `${nextWidth}px`);
    setStyle(element_, 'height', `${nextHeight}px`);
    setStyle(element_, 'minHeight', `${nextHeight}px`);
    this.finishLayout();
    this.getMap()?.render();
  }

  /**
   * 处理关闭事件
   * @param event
   */
  closeCurrentPlotText(event) {
    const map = this.getMap();
    if (!map) return;
    const target = event?.currentTarget || event?.target;
    if (
      event &&
      (hasClass(target, 'ol-plot-text-editor-close') || hasClass(event.target, 'ol-plot-text-editor-close'))
    ) {
      this.recordPresence(false);
      map.removeOverlay(this);
      this.dispose();
    }
  }

  /**
   * 处理获取焦点事件
   * @private
   */
  handleFocus_() {
    if (this.parent) {
      this.parent.dispatchEvent(
        new PlotEvent('activeTextArea', {
          overlay: this,
        }),
      );
    }
  }

  /**
   * 处理失去焦点事件
   * @private
   */
  handleBlur_() {
    this.handleDragEnd_();
    if (this.parent) {
      this.parent.dispatchEvent(
        new PlotEvent('deactivateTextArea', {
          overlay: this,
        }),
      );
    }
  }

  private clearPendingDrag_() {
    if (this.handleTimer_ !== null) window.clearTimeout(this.handleTimer_);
    this.handleTimer_ = null;
    this.edgeDragStart_ = null;
    this.edgeDragDownEvent_ = null;
    if (typeof window !== 'undefined') {
      off(window, 'mousemove', this.handleEdgeDragCheck_);
    }
  }

  private isNearEdge_(event: MouseEvent | undefined, textarea: HTMLTextAreaElement | null): boolean {
    if (!event || !textarea || typeof textarea.getBoundingClientRect !== 'function') return false;
    if (typeof event.clientX !== 'number' || typeof event.clientY !== 'number') return false;
    const rect = textarea.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return false;
    return (
      event.clientX - rect.left <= EDGE_DRAG_BAND_PX ||
      rect.right - event.clientX <= EDGE_DRAG_BAND_PX ||
      event.clientY - rect.top <= EDGE_DRAG_BAND_PX ||
      rect.bottom - event.clientY <= EDGE_DRAG_BAND_PX
    );
  }

  private beginDrag_(event?: MouseEvent) {
    const map = this.getMap();
    if (this.dragging_ || !map) return;
    this.clearPendingDrag_();
    this.startLayout();
    this.dragging_ = true;
    this.disableMapDragPan();
    this.preCursor_ = this.element.style.cursor;
    const textarea = this.getTextAreaFromContent_();
    this.preTextCursor_ = textarea?.style?.cursor || '';
    this.element.style.cursor = 'move';
    if (textarea) textarea.style.cursor = 'move';
    const downPx = event && typeof map.getEventPixel === 'function' ? map.getEventPixel(event) : null;
    const pos = this.getPosition() || this._position;
    const posPx = pos && typeof map.getPixelFromCoordinate === 'function' ? map.getPixelFromCoordinate(pos) : null;
    if (
      Array.isArray(downPx) &&
      downPx.length >= 2 &&
      Array.isArray(posPx) &&
      posPx.length >= 2 &&
      downPx.every(Number.isFinite) &&
      posPx.every(Number.isFinite)
    ) {
      this.dragOffsetPixel_ = [posPx[0] - downPx[0], posPx[1] - downPx[1]];
    } else {
      this.dragOffsetPixel_ = null;
    }
    on(window, 'mousemove', this.handleDragDrag_);
    on(this.element, 'mouseup', this.handleDragEnd_);
  }

  private handleEdgeDragCheck_(event: MouseEvent) {
    if (!this.edgeDragStart_ || this.dragging_) return;
    if (!this.isMoveModel()) {
      this.clearPendingDrag_();
      return;
    }
    const distance = Math.hypot(event.clientX - this.edgeDragStart_.x, event.clientY - this.edgeDragStart_.y);
    if (distance >= EDGE_DRAG_THRESHOLD_PX) {
      const downEvent = this.edgeDragDownEvent_ ?? event;
      event.preventDefault?.();
      this.beginDrag_(downEvent);
      this.handleDragDrag_(event);
    }
  }

  /**
   * 处理拖拽开始
   * @private
   */
  handleDragStart_(event?: MouseEvent) {
    if (!this.getMap()) return;
    if (event && typeof event.button === 'number' && event.button !== 0) return;
    const target = event?.target as HTMLElement | undefined;
    if (target && (hasClass(target, 'ol-plot-text-editor-close') || hasClass(target, 'ol-plot-text-editor-resize'))) {
      return;
    }
    this.clearPendingDrag_();
    this.isClick_ = false;
    if (!this.dragging_ && this.isMoveModel()) {
      const textarea = this.getTextAreaFromContent_();
      if (event && this.isNearEdge_(event, textarea)) {
        this.edgeDragStart_ = { x: event.clientX, y: event.clientY };
        this.edgeDragDownEvent_ = event;
        on(window, 'mousemove', this.handleEdgeDragCheck_);
      }
      this.handleTimer_ = window.setTimeout(() => {
        this.handleTimer_ = null;
        if (!this.isClick_ && !this.dragging_ && this.isMoveModel()) {
          this.beginDrag_(event);
        }
      }, 300);
    }
  }

  /**
   * 处理拖拽
   * @param event
   * @private
   */
  handleDragDrag_(event) {
    const map = this.getMap();
    if (this.dragging_ && map) {
      event?.preventDefault?.();
      this.element.style.cursor = 'move';
      const textarea = this.getTextAreaFromContent_();
      if (textarea) textarea.style.cursor = 'move';
      const eventPixel = typeof map.getEventPixel === 'function' ? map.getEventPixel(event) : null;
      if (
        Array.isArray(eventPixel) &&
        eventPixel.length >= 2 &&
        eventPixel.every(Number.isFinite) &&
        this.dragOffsetPixel_ &&
        typeof map.getCoordinateFromPixel === 'function'
      ) {
        this._position = map.getCoordinateFromPixel([
          eventPixel[0] + this.dragOffsetPixel_[0],
          eventPixel[1] + this.dragOffsetPixel_[1],
        ]) as Coordinate;
      } else {
        this._position = map.getEventCoordinate(event) as Coordinate;
      }
      this.setPosition(this._position);
    }
  }

  /**
   * 处理拖拽
   * @private
   */
  handleDragEnd_() {
    this.isClick_ = false;
    this.clearPendingDrag_();
    if (this.dragging_) {
      this.finishLayout();
      this.dragging_ = false;
      this.dragOffsetPixel_ = null;
      this.enableMapDragPan();
      this.element.style.cursor = this.preCursor_;
      const textarea = this.getTextAreaFromContent_();
      if (textarea) textarea.style.cursor = this.preTextCursor_;
      off(window, 'mousemove', this.handleDragDrag_);
      off(this.element, 'mouseup', this.handleDragEnd_);
    }
  }

  /**
   * 处理点击事件
   * @param event
   * @private
   */
  handleClick_(event) {
    const textarea = this.getTextAreaFromContent_();
    if (event.target === this.element || (textarea && event.target === textarea)) {
      this.isClick_ = true;
    } else {
      this.isClick_ = false;
    }
  }

  /**
   * 是否处于选择模式
   * @returns {boolean}
   */
  isMoveModel() {
    const textarea = this.getTextAreaFromContent_();
    if (textarea && typeof textarea.selectionStart === 'number' && typeof textarea.selectionEnd === 'number') {
      return textarea.selectionStart === textarea.selectionEnd;
    }
    if (typeof window === 'undefined') return false;
    try {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return true;
      const range = selection.getRangeAt(0);
      return range.collapsed;
    } catch (e) {
      console.error('[ol-plot]: PlotTextBox check move error', e);
      return false;
    }
  }

  /**
   * 设置样式
   * @param style
   */
  setStyle(style: Record<string, any> = {}) {
    const _element = this.getTextAreaFromContent_();
    if (_element) {
      const hasExplicitMinHeight = Object.prototype.hasOwnProperty.call(style, 'minHeight') && Boolean(style.minHeight);
      // eslint-disable-next-line no-restricted-syntax
      for (const key in style) {
        if (style[key]) {
          setStyle(_element, key, style[key]);
        }
      }
      if (!hasExplicitMinHeight && style.height) {
        const parsedHeight = parsePixelSize(style.height);
        if (parsedHeight !== undefined) {
          setStyle(_element, 'minHeight', `${parsedHeight}px`);
        }
      }
    }
  }

  /**
   * 获取当前样式
   * @returns {CSSStyleDeclaration}
   */
  getStyle() {
    const _style = {};
    const _element = this.getTextAreaFromContent_();
    if (_element) {
      // eslint-disable-next-line no-restricted-syntax
      for (const key in DEF_TEXT_STYEL) {
        _style[key] = getStyle(_element, key);
      }
    }
    return _style;
  }

  /**
   * set value
   * @param value
   */
  setValue(value) {
    const _element = this.getTextAreaFromContent_();
    if (_element) {
      _element.value = value ?? '';
      if (value) {
        autosize.update(_element);
      }
      this.getMap()?.render();
    }
  }

  /**
   * get value
   * @returns {*}
   */
  getValue() {
    const _element = this.getTextAreaFromContent_();
    if (_element) {
      return _element.value;
    }
    return '';
  }

  /**
   * 获取宽度
   * @returns {number}
   */
  getWidth() {
    const element_ = this.getTextAreaFromContent_();
    if (element_) {
      if (element_.offsetWidth) {
        return element_.offsetWidth;
      }
      const styleWidth = parsePixelSize(element_.style?.width);
      if (styleWidth !== undefined) {
        return styleWidth;
      }
    }
    return parsePixelSize(this.options_.width ?? this.options_.style?.width) ?? 0;
  }

  /**
   * 获取高度
   * @returns {number}
   */
  getHeight() {
    const element_ = this.getTextAreaFromContent_();
    if (element_) {
      if (element_.offsetHeight) {
        return element_.offsetHeight;
      }
      const styleHeight = parsePixelSize(element_.style?.height);
      if (styleHeight !== undefined) {
        return styleHeight;
      }
    }
    return parsePixelSize(this.options_.height ?? this.options_.style?.height) ?? 0;
  }

  /**
   * 激活地图的拖拽平移
   */
  enableMapDragPan() {
    if (!this.leasedMap) return;
    const map = this.leasedMap;
    this.leasedMap = null;
    getInteractionLease(map).release(this.leaseOwner, 'dragPan');
  }

  /**
   * 禁止地图的拖拽平移
   */
  disableMapDragPan() {
    const _map = this.getMap();
    if (!_map) return;
    if (this.leasedMap && this.leasedMap !== _map) {
      getInteractionLease(this.leasedMap).releaseAll(this.leaseOwner);
    }
    this.leasedMap = _map;
    getInteractionLease(_map).acquire(this.leaseOwner, 'dragPan');
  }

  /**
   * set map
   * @param map
   */
  setMap(map: Map | null) {
    if ((this.getMap() && this.getMap() !== map) || (this.leasedMap && this.leasedMap !== map)) {
      this.handleResizeMouseUp_();
      this.handleDragEnd_();
      this.enableMapDragPan();
    }
    super.setMap(map);
    if (map && map instanceof Map) {
      const w = parsePixelSize(this.options_.width ?? this.options_.style?.width);
      const h = parsePixelSize(this.options_.height ?? this.options_.style?.height);
      const mh = parsePixelSize(this.options_.minHeight ?? this.options_.style?.minHeight) ?? h;
      const sizeDefaults: Record<string, unknown> = {};
      if (w !== undefined) sizeDefaults.width = `${w}px`;
      if (h !== undefined) sizeDefaults.height = `${h}px`;
      if (mh !== undefined) sizeDefaults.minHeight = `${mh}px`;
      this.setStyle(merge({ ...DEF_TEXT_STYEL, ...sizeDefaults }, this.options_.style || {}));
      this.setValue(this.options_.value);
    }
  }

  protected disposeInternal() {
    const element = this.getTextAreaFromContent_();
    if (element) {
      off(element, 'focus', this.handleFocus_);
      off(element, 'blur', this.handleBlur_);
      off(element, 'click', this.handleClick_);
      off(element, 'mousedown', this.handleDragStart_);
      autosize.destroy(element);
    }
    off(window, 'mouseup', this.handleDragEnd_);
    off(window, 'blur', this.handleDragEnd_);
    this.handleResizeMouseUp_();
    this.handleDragEnd_();
    this.enableMapDragPan();
    super.disposeInternal();
  }

  finishDrawing() {}
}

export default PlotTextBox;
