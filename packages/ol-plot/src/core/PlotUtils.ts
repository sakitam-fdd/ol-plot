import { Map, Feature } from 'ol';
import { Style, Icon, RegularShape, Circle } from 'ol/style';
import { Vector as VectorLayer } from 'ol/layer';
import { Vector as VectorSource } from 'ol/source';
import { asArray, asString } from 'ol/color';
import { Point } from 'ol/geom';
import { getSize, getBottomLeft, getTopRight, buffer } from 'ol/extent';

import { createVectorLayer, getLayerByLayerName } from '@/utils/layerUtils';
import { BASE_LAYERNAME } from '@/constants';
import type olPlot from '@/base';
import PlotTextBox from '@/geometry/Text/PlotTextBox';
import { annotationStyle } from './annotations';
import { cloneJsonValue, cloneParamsRecord, isManagedStyle, syncFeatureShapeParams } from './managedParams';
import StyleFactory from '../utils/factory';
import { createShape } from './shapes';

function hasCustomRenderer(style: unknown): boolean {
  if (!(style instanceof Style)) return false;
  const hasRenderer = typeof style.getRenderer === 'function' && Boolean(style.getRenderer());
  const hasHitRenderer =
    typeof style.getHitDetectionRenderer === 'function' && Boolean(style.getHitDetectionRenderer());
  return hasRenderer || hasHitRenderer;
}

class PlotUtils {
  public map: any;

  public ctx: olPlot;

  public options: any;

  public layerName: string;

  constructor(map, options, ctx) {
    if (map && map instanceof Map) {
      this.map = map;
    } else {
      throw new Error('传入的不是地图对象！请确认传入的是原始 OpenLayers Map 实例且构建产物中未重复打包多份 ol 依赖。');
    }

    this.ctx = ctx;

    this.options = options;
    this.layerName = this.options && this.options.layerName ? this.options.layerName : BASE_LAYERNAME;
  }

  /**
   * 获取样式信息
   * @param feature
   * @returns {boolean}
   */
  getBaseStyle(feature) {
    let style = feature.getStyle();
    if (!style) {
      const layer = getLayerByLayerName(this.map, this.layerName);
      if (layer && layer instanceof VectorLayer) {
        style = layer.getStyle();
      } else {
        return false;
      }
    }
    return style;
  }

  private getEditableStyle(feature: unknown): Style | null {
    if (!(feature instanceof Feature) || isManagedStyle(feature)) return null;
    const style = this.getBaseStyle(feature);
    if (!(style instanceof Style) || hasCustomRenderer(style)) return null;
    return style;
  }

  /**
   * 设置点类型的图标样式
   * @param feature
   * @param image
   */
  setIcon(feature, image) {
    try {
      const style = this.getEditableStyle(feature);
      if (!style) return;
      const tempStyle = style.clone();
      const _image = this.getImage_(image);
      if (_image) {
        tempStyle.setImage(_image);
        feature.setStyle(tempStyle);
      }
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 设置背景颜色
   * @param feature
   * @param backgroundColor
   * @returns {boolean}
   */
  setBackgroundColor(feature, backgroundColor) {
    try {
      const style = this.getEditableStyle(feature);
      if (!style) return;
      const tempStyle = style.clone();
      const fill = tempStyle.getFill();
      if (!fill) return;
      const color = fill.getColor();
      if (typeof color === 'string' || Array.isArray(color)) {
        const tempColor = asArray(color);
        const _color = asArray(backgroundColor);
        const currentColor = this.handleBackgroundColor(_color, tempColor[3]);
        if (currentColor) {
          fill.setColor(currentColor);
          feature.setStyle(tempStyle);
        }
      }
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 设置透明度
   * @param feature
   * @param opacity
   */
  setOpacity(feature, opacity) {
    try {
      const style = this.getEditableStyle(feature);
      if (!style) return;
      const tempStyle = style.clone();
      const fill = tempStyle.getFill();
      if (!fill) return;
      const color = fill.getColor();
      if (typeof color === 'string' || Array.isArray(color)) {
        const tempColor = asArray(color);
        tempColor[3] = opacity;
        const currentColor = `rgba(${tempColor.join(',')})`;
        fill.setColor(currentColor);
        feature.setStyle(tempStyle);
      }
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 设置边框颜色
   * @param feature
   * @param borderColor
   */
  setBorderColor(feature, borderColor) {
    try {
      const style = this.getEditableStyle(feature);
      if (!style) return;
      const tempStyle = style.clone();
      const stroke = tempStyle.getStroke();
      if (!stroke) return;
      stroke.setColor(borderColor);
      feature.setStyle(tempStyle);
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 设置边框宽度
   * @param feature
   * @param borderWidth
   */
  setBorderWidth(feature, borderWidth) {
    try {
      const style = this.getEditableStyle(feature);
      if (!style) return;
      const tempStyle = style.clone();
      const stroke = tempStyle.getStroke();
      if (!stroke) return;
      stroke.setWidth(borderWidth);
      feature.setStyle(tempStyle);
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 处理背景色
   * @param color
   * @param opacity
   * @returns {string}
   */
  handleBackgroundColor(color, opacity) {
    try {
      // eslint-disable-next-line no-param-reassign
      if (typeof opacity !== 'number') opacity = 1;
      const tempColor = asArray(color);
      tempColor[3] = opacity;
      return `rgba(${tempColor.join(',')})`;
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 获取颜色值
   * @param color
   * @returns {string}
   */
  getColor(color: unknown): string | undefined {
    if (typeof color !== 'string' && !Array.isArray(color)) return undefined;
    try {
      const colorTarget = asArray(color);
      return asString(colorTarget);
    } catch (e) {
      console.warn(e);
      return undefined;
    }
  }

  /**
   * 去除无值的字段
   * @param obj
   * @returns {*}
   */
  fixObject(obj) {
    if (obj && typeof obj === 'object') {
      // eslint-disable-next-line no-restricted-syntax
      for (const key in obj) {
        if (key && typeof obj[key] === 'undefined') {
          delete obj[key];
        }
      }
    }
    return obj;
  }

  /**
   * 获取stroke
   * @param style
   * @returns {*}
   */
  getStroke_(style) {
    let stroke;
    if (style) {
      const olStyle_ = style.getStroke();
      if (olStyle_) {
        stroke = {};
        stroke.strokeColor = this.getColor(olStyle_.getColor());
        stroke.strokeWidth = olStyle_.getWidth();
        stroke.strokeLineDash = olStyle_.getLineDash();
        stroke.lineDashOffset = olStyle_.getLineDashOffset();
        stroke.strokeLineCap = olStyle_.getLineCap();
        stroke.strokeLineJoin = olStyle_.getLineJoin();
        stroke.strokeMiterLimit = olStyle_.getMiterLimit();
      }
    }
    return this.fixObject(stroke);
  }

  /**
   * 获取填充色
   * @param style
   * @returns {*}
   * @private
   */
  getFill_(style) {
    let fill;
    if (style) {
      const olStyle_ = style.getFill();
      if (olStyle_) {
        const color = olStyle_.getColor();
        if (typeof color === 'string' || Array.isArray(color)) {
          const fillColor = this.getColor(color);
          if (fillColor) {
            fill = { fillColor };
          }
        }
      }
    }
    return this.fixObject(fill);
  }

  /**
   * 获取文本信息
   * @param style
   * @returns {*}
   * @private
   */
  getText_(style) {
    let text;
    if (style) {
      const olStyle_ = style.getText();
      if (olStyle_) {
        text = {};
        text.textFont = olStyle_.getFont();
        text.textOffsetX = olStyle_.getOffsetX();
        text.textOffsetY = olStyle_.getOffsetY();
        text.textScale = olStyle_.getScale();
        text.textRotation = olStyle_.getRotation();
        text.text = olStyle_.getText();
        text.textAlign = olStyle_.getTextAlign();
        text.textBaseline = olStyle_.getTextBaseline();
        text.rotateWithView = olStyle_.getRotateWithView();
        text.textFill = this.getFill_(olStyle_);
        text.textStroke = this.getStroke_(olStyle_);
      }
    }
    return this.fixObject(text);
  }

  /**
   * 获取图像信息
   * @param style
   * @returns {*}
   * @private
   */
  getImage_(style) {
    let image;
    if (style) {
      const olStyle_ = style.getImage();
      if (olStyle_) {
        image = {};
        if (olStyle_ instanceof Icon) {
          image.type = 'icon';
          image.image = {};
          const anchor = olStyle_.getAnchor();
          if (Array.isArray(anchor) && anchor.length === 2 && anchor.every(Number.isFinite)) {
            image.image.imageAnchor = anchor;
            image.image.imageAnchorXUnits = 'pixels';
            image.image.imageAnchorYUnits = 'pixels';
          }
          image.image.imageColor = olStyle_.getColor();
          image.image.imageSrc = olStyle_.getSrc();
          image.image.imgSize = olStyle_.getSize();
          image.image.scale = olStyle_.getScale();
          image.image.imageRotation = olStyle_.getRotation();
          image.image.rotateWithView = olStyle_.getRotateWithView();
          image.image.imageOpacity = olStyle_.getOpacity();
          image.image.offset = olStyle_.getOrigin();
        } else if (olStyle_ instanceof Circle) {
          image.type = 'circle';
          image.image = {};
          image.image.fill = this.getFill_(olStyle_);
          image.image.radius = olStyle_.getRadius();
          image.image.stroke = this.getStroke_(olStyle_);
          image.image.rotation = olStyle_.getRotation();
          image.image.rotateWithView = olStyle_.getRotateWithView();
          image.image.scale = olStyle_.getScale();
          image.image.declutterMode = olStyle_.getDeclutterMode();
          image.image.displacement = olStyle_.getDisplacement();
        } else if (olStyle_ instanceof RegularShape) {
          image.type = 'regularShape';
          image.image = {};
          image.image.fill = this.getFill_(olStyle_);
          image.image.points = olStyle_.getPoints();
          image.image.radius = olStyle_.getRadius();
          image.image.radius2 = olStyle_.getRadius2();
          image.image.angle = olStyle_.getAngle();
          image.image.stroke = this.getStroke_(olStyle_);
          image.image.rotateWithView = olStyle_.getRotateWithView();
          image.image.rotation = olStyle_.getRotation();
          image.image.scale = olStyle_.getScale();
          image.image.declutterMode = olStyle_.getDeclutterMode();
          image.image.displacement = olStyle_.getDisplacement();
        }
      }
    }
    return this.fixObject(image);
  }

  /**
   * 获取样式配置
   * @param feature
   * @returns {{fill: {fillColor: string, opacity: number}, stroke: *, image: *, text: *}}
   */
  getStyleCode(feature, override?: Style) {
    try {
      if (feature && feature instanceof Feature) {
        const style = override ?? this.getBaseStyle(feature);
        if (typeof style === 'function' || hasCustomRenderer(style)) return undefined;
        if (Array.isArray(style)) {
          if (style.some((item) => !(item instanceof Style) || hasCustomRenderer(item))) return undefined;
          return style.map((item) => this.getStyleCode(feature, item));
        }
        if (style && style instanceof Style) {
          // 填充颜色
          const fill = this.getFill_(style);
          let opacity = 1;
          let backgroundColor;
          if (fill && fill.fillColor) {
            const rgbaArray = asArray(fill.fillColor);
            opacity = parseFloat(String(rgbaArray[3]));
            if (rgbaArray && typeof opacity === 'number') {
              backgroundColor = this.handleBackgroundColor(asString(rgbaArray), opacity);
            }
          }
          // 边框线条
          const stroke = this.getStroke_(style);
          // 文本信息
          const text = this.getText_(style);
          // 获取icon
          const icon = this.getImage_(style);
          return {
            zIndex: style.getZIndex(),
            fill: fill
              ? {
                  fillColor: backgroundColor,
                  opacity,
                }
              : undefined,
            stroke,
            image: icon,
            text,
          };
        }
        console.warn('不是合法的 Style 实例');
      }
    } catch (e) {
      console.warn(e);
    }
  }

  /**
   * 移除图层上所有的数据
   */
  removeAllFeatures() {
    if (this.ctx.history) this.ctx.history.transaction(() => this.clearFeatures());
    else this.clearFeatures();
  }

  private clearFeatures() {
    const layer = getLayerByLayerName(this.map, this.layerName);
    const overlays_ = this.map.getOverlays().getArray().slice();
    if (layer) {
      const source = layer.getSource() as VectorSource;
      const clear = () =>
        source
          .getFeatures()
          .filter((feature) => feature.get('isPlot'))
          .forEach((feature) => source.removeFeature(feature));
      if (this.ctx.history) this.ctx.history.transaction(clear);
      else clear();
    }
    if (overlays_ && overlays_.length > 0) {
      for (let i = 0; i < overlays_.length; i += 1) {
        if (overlays_[i] && overlays_[i] instanceof PlotTextBox && overlays_[i].parent === this.ctx) {
          const overlay = overlays_[i] as PlotTextBox;
          overlay.recordPresence(false);
          this.map.removeOverlay(overlay);
          overlay.dispose();
        }
      }
    }
  }

  /** Dispose SDK text overlays without clearing vector feature data. */
  destroy() {
    this.map
      .getOverlays()
      .getArray()
      .slice()
      .forEach((overlay) => {
        if (overlay instanceof PlotTextBox && overlay.parent === this.ctx) {
          this.map.removeOverlay(overlay);
          overlay.dispose();
        }
      });
  }

  /**
   * 获取所有的要素包含样式信息的GeoJSON
   * @returns {Array}
   */
  getFeatures() {
    const rFeatures: any[] = [];
    const layer = getLayerByLayerName(this.map, this.layerName);
    if (layer) {
      const source = layer.getSource();
      if (source && source instanceof VectorSource) {
        const features = source.getFeatures();
        if (features && features.length > 0) {
          features.forEach((feature) => {
            if (feature?.get('isPlot') && feature.getGeometry) {
              const geom = feature.getGeometry();
              if (geom && geom.getCoordinates) {
                const type = geom.getType();
                const coordinates = geom.getCoordinates();
                const managed = isManagedStyle(feature);
                const rawParams = feature.get('params') ?? geom.get('params')?.params;
                const plotType = geom.getPlotType();
                const geomName = feature.getGeometryName();
                const reservedKeys = new Set([
                  geomName,
                  'isPlot',
                  'plotType',
                  'params',
                  'annotation',
                  'managedStyle',
                  'markerManagedStyle',
                  '__proto__',
                  'constructor',
                  'prototype',
                ]);
                const rawFeatureProps = feature.getProperties();
                const attributes: Record<string, unknown> = {};
                Object.keys(rawFeatureProps).forEach((key) => {
                  if (!reservedKeys.has(key) && rawFeatureProps[key] !== undefined) {
                    attributes[key] = cloneJsonValue(rawFeatureProps[key]);
                  }
                });
                const shapeVersion = geom.get('shapeVersion') ?? this.ctx.plotDraw?.registry?.get(plotType)?.version;
                const serializedProps: Record<string, unknown> = {
                  type: plotType,
                  annotation: cloneJsonValue(feature.get('annotation')),
                  style: feature.get('annotation') || managed ? undefined : this.getStyleCode(feature),
                  points: geom.getPoints(),
                  params: cloneParamsRecord(rawParams),
                };
                if (typeof shapeVersion === 'number' && Number.isFinite(shapeVersion)) {
                  serializedProps.version = shapeVersion;
                }
                if (Object.keys(attributes).length > 0) {
                  serializedProps.attributes = attributes;
                }
                rFeatures.push({
                  type: 'Feature',
                  id: feature.getId(),
                  geometry: {
                    type,
                    coordinates,
                  },
                  properties: serializedProps,
                });
              }
            }
          });
        }
      }
    }
    const overlays_ = this.map.getOverlays().getArray();
    overlays_.forEach((overlay) => {
      if (overlay instanceof PlotTextBox && overlay.parent === this.ctx) {
        const style_: Record<string, unknown> = overlay.getStyle();
        style_.width = `${overlay.getWidth()}px`;
        style_.height = `${overlay.getHeight()}px`;
        rFeatures.push({
          type: 'Feature',
          geometry: {
            type: 'PlotText',
            coordinates: overlay.getPosition(),
          },
          properties: {
            id: overlay.getId(),
            width: overlay.getWidth(),
            height: overlay.getHeight(),
            style: style_,
            value: overlay.getValue(),
          },
        });
      }
    });
    return rFeatures;
  }

  /**
   * 恢复相关标绘
   * @param features
   */
  addFeatures(features) {
    if (features && Array.isArray(features) && features.length > 0) {
      let layer = getLayerByLayerName(this.map, this.layerName) as any;
      if (!layer) {
        layer = createVectorLayer(this.map, this.layerName, {
          create: true,
          wrapX: Boolean(this.options?.wrapX),
        });
        layer.setZIndex(this.options.zIndex || 99);
      }
      if (layer) {
        const source = layer.getSource();
        if (source && source instanceof VectorSource) {
          const _extents: number[][] = [];
          features.forEach((feature) => {
            if (feature && feature.geometry && feature.geometry.type !== 'PlotText') {
              const props = feature.properties;
              const shape =
                this.ctx.plotDraw?.registry?.restore(props?.type, props?.points || [], props) ??
                createShape(props?.type, props?.points || [], props);
              if (shape) {
                const feat = new Feature(shape);
                if (feature.id !== undefined) feat.setId(feature.id);
                if (props.attributes && typeof props.attributes === 'object') {
                  Object.keys(props.attributes).forEach((key) => {
                    if (
                      !['geometry', 'isPlot', 'plotType', 'params', '__proto__', 'constructor', 'prototype'].includes(
                        key,
                      )
                    )
                      feat.set(key, cloneJsonValue(props.attributes[key]));
                  });
                }
                feat.set('plotType', props.type);
                feat.set('isPlot', true);
                const mergedParams = syncFeatureShapeParams(feat, shape, props?.params);
                const geometry = feat.getGeometry();
                if (geometry) _extents.push(geometry.getExtent());
                if (props.annotation) {
                  feat.set('annotation', props.annotation);
                  feat.setStyle(annotationStyle(props.annotation));
                } else if (feature.properties.style) {
                  /* eslint new-cap: 0 */
                  const style_ = Array.isArray(props.style)
                    ? props.style.map((item) => new StyleFactory(item).style)
                    : new StyleFactory(props.style).style;
                  if (style_) {
                    feat.setStyle(style_);
                  }
                } else {
                  const styleInput =
                    mergedParams !== undefined ? { ...props, params: cloneParamsRecord(mergedParams) } : props;
                  const resolvedStyle = this.ctx.plotDraw?.registry?.resolveStyle(props.type, styleInput);
                  if (resolvedStyle) {
                    feat.set('managedStyle', true);
                    feat.setStyle(resolvedStyle);
                  }
                }
                source.addFeature(feat);
              } else {
                console.warn('不存在的标绘类型！');
              }
            } else if (feature && feature.geometry && feature.geometry.type === 'PlotText') {
              _extents.push(new Point(feature.geometry.coordinates).getExtent());
              const _plotText = new PlotTextBox(
                {
                  id: feature.properties.id,
                  position: feature.geometry.coordinates,
                  width: feature.properties.width,
                  height: feature.properties.height,
                  value: feature.properties.value,
                  style: feature.properties.style,
                },
                this.ctx,
              );
              if (this.map && this.map instanceof Map && _plotText) {
                this.map.addOverlay(_plotText);
                _plotText.recordPresence(true);
              } else {
                console.warn('未传入地图对象或者plotText创建失败！');
              }
            }
          });
          if (this.options.zoomToExtent && _extents && _extents.length > 0) {
            const _extent = this._getExtent(_extents);
            const size = this.map.getSize();
            const _view = this.map.getView();
            _view.fit(_extent, {
              size,
              duration: 800,
              maxZoom: _view.getMaxZoom() || undefined,
            });
          }
        }
      }
    }
  }

  /**
   * get extent
   * @private
   */
  _getExtent(extents, params: any = {}) {
    const bbox = [
      Number.POSITIVE_INFINITY,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    let _extent = extents.reduce(
      (prev, coord) => [
        Math.min(coord[0], prev[0]),
        Math.min(coord[1], prev[1]),
        Math.max(coord[2], prev[2]),
        Math.max(coord[3], prev[3]),
      ],
      bbox,
    );
    const size = getSize(_extent);
    const adjust = typeof params.adjust === 'number' ? params.adjust : 0.2;
    const minWidth = typeof params.minWidth === 'number' ? params.minWidth : 0.05;
    const minHeight = typeof params.minHeight === 'number' ? params.minHeight : 0.05;
    if (size[0] <= minWidth || size[1] <= minHeight) {
      const bleft = getBottomLeft(_extent); // 获取xmin,ymin
      const tright = getTopRight(_extent); // 获取xmax,ymax
      const xmin = bleft[0] - adjust;
      const ymin = bleft[1] - adjust;
      const xmax = tright[0] + adjust;
      const ymax = tright[1] + adjust;
      _extent = buffer([xmin, ymin, xmax, ymax], adjust);
    }
    return _extent;
  }
}
export default PlotUtils;
