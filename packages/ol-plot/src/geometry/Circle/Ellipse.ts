/**
 * Created by FDD on 2017/5/22.
 * @desc 标绘画圆算法，继承面要素相关方法和属性
 */
import { Map } from 'ol';
import { Polygon } from 'ol/geom';
import type { Point as TPoint } from '@/utils/utils';
import { PlotTypes } from '@/utils/PlotTypes';
import { createOrientedFrame, readShapeRotation } from '@/geometry/oriented';
import * as Constants from '../../constants';
import * as PlotUtils from '../../utils/utils';

class Ellipse extends Polygon {
  type: PlotTypes;

  fixPointCount: number;

  map: any;

  points: TPoint[];

  freehand: boolean;

  constructor(coordinates, points, params) {
    super([]);
    this.type = PlotTypes.ELLIPSE;
    this.fixPointCount = 2;
    this.set('params', params);
    if (points && points.length > 0) {
      this.setPoints(points);
    } else if (coordinates && coordinates.length > 0) {
      this.setCoordinates(coordinates);
    }
  }

  /**
   * 获取标绘类型
   * @returns {*}
   */
  getPlotType() {
    return this.type;
  }

  generate() {
    if (this.getPointCount() < 2) {
      return false;
    }
    const [pnt1, pnt2] = [this.points[0], this.points[1]];
    const rotation = readShapeRotation(this.get('params'));
    const { du, dv } = createOrientedFrame(pnt1, pnt2, rotation);
    const center = PlotUtils.Mid(pnt1, pnt2);
    const majorRadius = Math.abs(du) / 2;
    const minorRadius = Math.abs(dv) / 2;
    const res = this.generatePoints(center, majorRadius, minorRadius, rotation);
    this.setCoordinates([res]);
  }

  /**
   * 对圆边线进行插值
   * @param center
   * @param majorRadius
   * @param minorRadius
   * @param rotation
   * @returns {*}
   */
  generatePoints(center, majorRadius, minorRadius, rotation = 0) {
    const cosR = Math.cos(rotation);
    const sinR = Math.sin(rotation);
    const points: TPoint[] = [];
    for (let i = 0; i <= Constants.FITTING_COUNT; i++) {
      const angle = (Math.PI * 2 * i) / Constants.FITTING_COUNT;
      const lx = majorRadius * Math.cos(angle);
      const ly = minorRadius * Math.sin(angle);
      points.push([center[0] + lx * cosR - ly * sinR, center[1] + lx * sinR + ly * cosR]);
    }
    return points;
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
   * @returns {{}|*}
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

export default Ellipse;
