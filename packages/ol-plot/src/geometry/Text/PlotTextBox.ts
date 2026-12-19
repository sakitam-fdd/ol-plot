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
    return {
      ...this.options_,
      position: this.getPosition()?.slice() as Coordinate,
      width: this.getWidth(),
      height: this.getHeight(),
      value: this.getValue(),
      style: { ...this.getStyle(), width: `${this.getWidth()}px`, height: `${this.getHeight()}px` },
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

  private isFocus_: boolean;

  private options_: PlotTextBoxOptions;

  private _position: Coordinate | undefined;

  private handleTimer_: number | null;

  private currentPixel_: number[];

  private preCursor_ = '';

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
     * 当前气泡是否获取焦点
     * @type {boolean}
     * @private
     */
    this.isFocus_ = false;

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
    content.style.width = `${options.width}px`;
    content.style.height = `${options.height}px`;
    content.style.minHeight = `${options.minHeight}px`;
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
    if (pixel_.length < 1 || this.currentPixel_.length < 1 || !element_) return;
    const _offset = [pixel_[0] - this.currentPixel_[0], pixel_[1] - this.currentPixel_[1]];
    const _size = [element_.offsetWidth, element_.offsetHeight];
    const _width = _size[0] + _offset[0] * 2;
    const _height = _size[1] + _offset[1] * 2;
    setStyle(element_, 'width', `${_width}px`);
    setStyle(element_, 'height', `${_height}px`);
    this.currentPixel_ = pixel_;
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
    const nextWidth = Math.max(40, (element_.offsetWidth || parseFloat(element_.style.width) || 60) + dx);
    const nextHeight = Math.max(24, (element_.offsetHeight || parseFloat(element_.style.height) || 32) + dy);
    setStyle(element_, 'width', `${nextWidth}px`);
    setStyle(element_, 'height', `${nextHeight}px`);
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
    this.isFocus_ = true;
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
    this.isFocus_ = false;
    if (this.parent) {
      this.parent.dispatchEvent(
        new PlotEvent('deactivateTextArea', {
          overlay: this,
        }),
      );
    }
  }

  /**
   * 处理拖拽开始
   * @private
   */
  handleDragStart_() {
    if (!this.getMap()) return;
    if (!this.dragging_ && this.isMoveModel() && this.isFocus_) {
      this.handleTimer_ = window.setTimeout(() => {
        if (this.handleTimer_ !== null) window.clearTimeout(this.handleTimer_);
        this.handleTimer_ = null;
        if (!this.isClick_) {
          this.startLayout();
          this.dragging_ = true;
          this.disableMapDragPan();
          this.preCursor_ = this.element.style.cursor;
          on(window, 'mousemove', this.handleDragDrag_);
          on(this.element, 'mouseup', this.handleDragEnd_);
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
      this.element.style.cursor = 'move';
      this._position = map.getEventCoordinate(event) as Coordinate;
      this.setPosition(this._position);
    }
  }

  /**
   * 处理拖拽
   * @private
   */
  handleDragEnd_() {
    this.isClick_ = false;
    if (this.handleTimer_ !== null) window.clearTimeout(this.handleTimer_);
    this.handleTimer_ = null;
    if (this.dragging_) {
      this.finishLayout();
      this.dragging_ = false;
      this.enableMapDragPan();
      this.element.style.cursor = this.preCursor_;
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
    if (event.target === this.element) {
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
    if (typeof window === 'undefined') return false;
    try {
      const selection = window.getSelection();
      if (selection) {
        if (selection.rangeCount === 0) return false;
        const range = selection.getRangeAt(0);
        return range.collapsed;
      }

      return false;
    } catch (e) {
      console.error('[ol-plot]: PlotTextBox check move error', e);
    }
  }

  /**
   * 设置样式
   * @param style
   */
  setStyle(style = {}) {
    const _element = this.getTextAreaFromContent_();
    if (_element) {
      // eslint-disable-next-line no-restricted-syntax
      for (const key in style) {
        if (style[key]) {
          setStyle(_element, key, style[key]);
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
      _element.value = value;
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
    if (element_ && element_.offsetWidth) {
      return element_.offsetWidth;
    }
    return 0;
  }

  /**
   * 获取高度
   * @returns {number}
   */
  getHeight() {
    const element_ = this.getTextAreaFromContent_();
    if (element_ && element_.offsetHeight) {
      return element_.offsetHeight;
    }
    return 0;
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
      this.setStyle(merge({ ...DEF_TEXT_STYEL }, this.options_.style || {}));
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
