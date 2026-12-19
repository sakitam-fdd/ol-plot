/**
 * Created by FDD on 2017/5/24.
 * @desc 规则矩形
 * @Inherits ol.geom.Polygon
 */
import { Map } from 'ol';
import { Polygon } from 'ol/geom';
import { PlotTypes } from '@/utils/PlotTypes';
import type { Point } from '@/utils/utils';
import { createOrientedFrame, readShapeRotation } from '@/geometry/oriented';

class RectAngle extends Polygon {
  type: PlotTypes;

  fixPointCount: number | undefined;

  map: any;

  points: Point[];

  freehand: boolean;

  isFill: boolean;

  constructor(coordinates, points, params) {
    super([]);
    this.type = PlotTypes.RECTANGLE;
    this.fixPointCount = 2;
    this.set('params', params);
    this.isFill = true;
    this.resolveIsFill();
    if (points && points.length > 0) {
      this.setPoints(points);
    } else if (coordinates && coordinates.length > 0) {
      this.setCoordinates(coordinates);
    }
  }

  private resolveIsFill(): boolean {
    const envelope = this.get('params') as
      { isFill?: unknown; params?: { isFill?: unknown }; attributes?: { isFill?: unknown } } | undefined;
    const raw = envelope?.params?.isFill ?? envelope?.isFill ?? envelope?.attributes?.isFill;
    const resolved = raw === false ? false : true;
    this.isFill = resolved;
    return resolved;
  }

  /**
   * 获取标绘类型
   * @returns {*}
   */
  getPlotType() {
    return this.type;
  }

  /**
   * 执行动作
   */
  generate() {
    const isFill = this.resolveIsFill();
    if (this.points.length === 2) {
      const start = this.points[0];
      const end = this.points[1];
      const { du, dv, toWorld } = createOrientedFrame(start, end, readShapeRotation(this.get('params')));
      let coordinates: Point[][];
      if (isFill) {
        const minU = Math.min(0, du);
        const maxU = Math.max(0, du);
        const minV = Math.min(0, dv);
        const maxV = Math.max(0, dv);
        const c0 = toWorld(minU, minV);
        const c1 = toWorld(minU, maxV);
        const c2 = toWorld(maxU, maxV);
        const c3 = toWorld(maxU, minV);
        coordinates = [[c0, c1, c2, c3, c0]];
      } else {
        // Polygon coordinates must be Coordinate[][] (closed ring wrapped in an array)
        coordinates = [[start, toWorld(0, dv), end, toWorld(du, 0), start]];
      }
      this.setCoordinates(coordinates);
    }
  }

  /**
   * 设置地图对象
   * @param map
   */
  setMap(map) {
    if (map && map instanceof Map) {
      this.map = map;
    } else {
      throw new Error('传入的不是地图对象！');
    }
  }

  /**
   * 获取当前地图对象
   * @returns {Map|*}
   */
  getMap() {
    return this.map;
  }

  /**
   * 判断是否是Plot
   * @returns {boolean}
   */
  isPlot() {
    return true;
  }

  /**
   * 设置坐标点
   * @param value
   */
  setPoints(value) {
    this.points = !value ? [] : value;
    if (this.points.length >= 1) {
      this.generate();
    }
  }

  /**
   * 获取坐标点
   * @returns {Array.<T>}
   */
  getPoints() {
    return this.points.slice(0);
  }

  /**
   * 获取点数量
   * @returns {Number}
   */
  getPointCount() {
    return this.points.length;
  }

  /**
   * 更新当前坐标
   * @param point
   * @param index
   */
  updatePoint(point, index) {
    if (index >= 0 && index < this.points.length) {
      this.points[index] = point;
      this.generate();
    }
  }

  /**
   * 更新最后一个坐标
   * @param point
   */
  updateLastPoint(point) {
    this.updatePoint(point, this.points.length - 1);
  }

  /**
   * 结束绘制
   */
  finishDrawing() {}
}

export default RectAngle;
