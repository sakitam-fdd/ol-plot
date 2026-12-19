import { workbench } from './workbench';
import { createShapeIconElement } from './shape-icons';
import 'ol/ol.css';
import 'ol-plot/style.css';
import './style.css';

import Map from 'ol/Map.js';
import View from 'ol/View.js';
import Feature from 'ol/Feature.js';
import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import { fromLonLat } from 'ol/proj.js';
import { asArray } from 'ol/color.js';
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style.js';
import Plot, { PlotTypes, registerDrawingShapes, type PlotSerializedFeature } from 'ol-plot';

type GeometryKind = 'point' | 'line' | 'area';
type FinishRule = 'auto-1' | 'auto-2' | 'auto-3' | 'auto-4' | 'dblclick' | 'drag';

interface ShapeGuide {
  minPoints: number;
  maxPoints?: number;
  finishRule: FinishRule;
  pointPrompts: string[];
}

interface DemoStyle {
  fillColor: string;
  fillOpacity: number;
  strokeColor: string;
  strokeWidth: number;
  pointSize: number;
}

const toolGroups = [
  {
    label: '点线',
    items: [
      [PlotTypes.POINT, '点'],
      [PlotTypes.PENNANT, '旗标点'],
      [PlotTypes.POLYLINE, '折线'],
      [PlotTypes.CURVE, '曲线'],
      [PlotTypes.FREEHANDLINE, '自由线'],
      [PlotTypes.ARC, '圆弧'],
    ],
  },
  {
    label: '面域',
    items: [
      [PlotTypes.CIRCLE, '圆'],
      [PlotTypes.ELLIPSE, '椭圆'],
      [PlotTypes.RECTANGLE, '矩形'],
      [PlotTypes.RECTINCLINED1, '斜矩形1'],
      [PlotTypes.RECTINCLINED2, '斜矩形2'],
      [PlotTypes.POLYGON, '多边形'],
      [PlotTypes.FREE_POLYGON, '自由面'],
      [PlotTypes.LUNE, '弓形'],
      [PlotTypes.SECTOR, '扇形'],
      [PlotTypes.CLOSED_CURVE, '闭合曲面'],
      [PlotTypes.GATHERING_PLACE, '集结地'],
    ],
  },
  {
    label: '战术箭头',
    items: [
      [PlotTypes.STRAIGHT_ARROW, '直箭头'],
      [PlotTypes.FINE_ARROW, '细箭头'],
      [PlotTypes.ASSAULT_DIRECTION, '突击方向'],
      [PlotTypes.ATTACK_ARROW, '进攻箭头'],
      [PlotTypes.TAILED_ATTACK_ARROW, '燕尾进攻箭头'],
      [PlotTypes.DOUBLE_ARROW, '双箭头'],
      [PlotTypes.SQUAD_COMBAT, '分队战斗'],
      [PlotTypes.TAILED_SQUAD_COMBAT, '燕尾分队战斗'],
    ],
  },
  {
    label: '旗标与文本',
    items: [
      [PlotTypes.RECTFLAG, '矩形旗'],
      [PlotTypes.TRIANGLEFLAG, '三角旗'],
      [PlotTypes.CURVEFLAG, '曲线旗'],
      [PlotTypes.TEXTAREA, '文本框'],
    ],
  },
  {
    label: '绘制扩展',
    items: [
      ['RegularPolygon', '正六边形'],
      ['RoundedRectangle', '圆角矩形'],
      ['Star', '星形'],
      ['Annulus', '圆环'],
      ['AnnularSector', '环形扇区'],
      ['BezierCurve', '贝塞尔曲线'],
      ['GreatCircle', '大圆弧线'],
      ['MultiPolygon', '多部件面'],
      ['MultiLineString', '多部件线'],
    ],
  },
] as const;

const SHAPE_GUIDES: Record<string, ShapeGuide> = {
  [PlotTypes.POINT]: {
    minPoints: 1,
    maxPoints: 1,
    finishRule: 'auto-1',
    pointPrompts: ['第 1 步：单击地图落点，单击即自动完成'],
  },
  [PlotTypes.PENNANT]: {
    minPoints: 1,
    maxPoints: 1,
    finishRule: 'auto-1',
    pointPrompts: ['第 1 步：单击地图放置旗标点，单击即自动完成'],
  },
  [PlotTypes.POLYLINE]: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定折线起点',
      '第 2 步：单击确定下一点（至少 2 点）',
      '继续单击加点，双击或点“完成绘制”结束',
    ],
  },
  [PlotTypes.CURVE]: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定曲线起点',
      '第 2 步：单击确定控制点（至少 2 点）',
      '继续单击延伸曲线，双击或点“完成绘制”结束',
    ],
  },
  [PlotTypes.FREEHANDLINE]: {
    minPoints: 2,
    finishRule: 'drag',
    pointPrompts: ['第 1 步：单击开始自由线轨迹', '移动指针描绘轨迹，再次单击即可结束'],
  },
  [PlotTypes.ARC]: {
    minPoints: 3,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定圆弧起点',
      '第 2 步：单击确定圆弧终点',
      '第 3 步：单击确定弧上经过点（自动完成）',
    ],
  },
  [PlotTypes.CIRCLE]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定圆心', '第 2 步：单击确定半径边界点（自动完成）'],
  },
  [PlotTypes.ELLIPSE]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定椭圆角点 1', '第 2 步：单击确定对角点（自动完成）'],
  },
  [PlotTypes.RECTANGLE]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定矩形起点角', '第 2 步：单击确定对角点（自动完成）'],
  },
  [PlotTypes.RECTINCLINED1]: {
    minPoints: 3,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定底边起点',
      '第 2 步：单击确定底边终点（定方向与宽）',
      '第 3 步：单击确定高度点（自动完成）',
    ],
  },
  [PlotTypes.RECTINCLINED2]: {
    minPoints: 3,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定底边起点',
      '第 2 步：单击确定底边终点',
      '第 3 步：单击确定对角点（自动完成）',
    ],
  },
  [PlotTypes.POLYGON]: {
    minPoints: 3,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定多边形顶点 1',
      '第 2 步：单击确定顶点 2',
      '第 3 步：单击确定顶点 3（至少 3 点）',
      '继续加点，点击首点闭合或双击/点“完成绘制”结束',
    ],
  },
  [PlotTypes.FREE_POLYGON]: {
    minPoints: 3,
    finishRule: 'drag',
    pointPrompts: ['第 1 步：单击开始自由面轮廓', '移动指针勾勒边界，再次单击自动闭合结束'],
  },
  [PlotTypes.LUNE]: {
    minPoints: 3,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定弓形弦端点 1',
      '第 2 步：单击确定弦端点 2',
      '第 3 步：单击确定弧顶经过点（自动完成）',
    ],
  },
  [PlotTypes.SECTOR]: {
    minPoints: 3,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定扇形圆心',
      '第 2 步：单击确定起始半径点',
      '第 3 步：单击确定终止方向点（自动完成）',
    ],
  },
  [PlotTypes.CLOSED_CURVE]: {
    minPoints: 3,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定闭合曲面控制点 1',
      '第 2 步：单击确定控制点 2',
      '第 3 步：单击确定控制点 3（至少 3 点）',
      '继续加点，双击或点“完成绘制”平滑闭合',
    ],
  },
  [PlotTypes.GATHERING_PLACE]: {
    minPoints: 2,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定集结地起点',
      '第 2 步：单击确定中段控制点（可完成或继续第 3 点）',
      '第 3 步：单击确定第三控制点（自动完成）',
    ],
  },
  [PlotTypes.STRAIGHT_ARROW]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定直箭头起点', '第 2 步：单击确定箭尖终点（自动完成）'],
  },
  [PlotTypes.FINE_ARROW]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定箭尾起点', '第 2 步：单击确定箭尖终点（自动完成）'],
  },
  [PlotTypes.ASSAULT_DIRECTION]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定突击起点', '第 2 步：单击确定突击指向终点（自动完成）'],
  },
  [PlotTypes.ATTACK_ARROW]: {
    minPoints: 3,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定【箭尾左端点】',
      '第 2 步：单击确定【箭尾右端点】（定箭尾宽）',
      '第 3 步：沿进攻方向点击主轴点（至少 3 点）',
      '继续沿进攻主轴点击，双击或点“完成绘制”结束',
    ],
  },
  [PlotTypes.TAILED_ATTACK_ARROW]: {
    minPoints: 3,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定【燕尾左端点】',
      '第 2 步：单击确定【燕尾右端点】（定箭尾宽）',
      '第 3 步：沿进攻方向点击主轴点（至少 3 点）',
      '继续沿进攻主轴点击，双击或点“完成绘制”结束',
    ],
  },
  [PlotTypes.SQUAD_COMBAT]: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定分队出发起点',
      '第 2 步：沿行进方向点击下一点（至少 2 点）',
      '继续沿主轴点击，双击或点“完成绘制”结束',
    ],
  },
  [PlotTypes.TAILED_SQUAD_COMBAT]: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定燕尾出发起点',
      '第 2 步：沿行进方向点击下一点（至少 2 点）',
      '继续沿主轴点击，双击或点“完成绘制”结束',
    ],
  },
  [PlotTypes.DOUBLE_ARROW]: {
    minPoints: 3,
    maxPoints: 4,
    finishRule: 'auto-4',
    pointPrompts: [
      '第 1 步：单击确定【左箭尾角】',
      '第 2 步：单击确定【右箭尾角】（定钳击基线）',
      '第 3 步：单击确定【左钳尖】（可提前完成或继续第 4 点）',
      '第 4 步：单击确定【右钳尖】（第 4 点自动完成）',
    ],
  },
  [PlotTypes.RECTFLAG]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定旗杆顶部起点', '第 2 步：单击确定旗面对角点（自动完成）'],
  },
  [PlotTypes.TRIANGLEFLAG]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定旗杆顶部起点', '第 2 步：单击确定旗面对角点（自动完成）'],
  },
  [PlotTypes.CURVEFLAG]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定旗杆顶部起点', '第 2 步：单击确定旗面对角点（自动完成）'],
  },
  [PlotTypes.TEXTAREA]: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'drag',
    pointPrompts: ['按住并拖拽框选文本区域，松开即可输入文字'],
  },
  RegularPolygon: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定正六边形中心', '第 2 步：单击确定外接顶点（自动完成）'],
  },
  RoundedRectangle: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定圆角矩形角点 1', '第 2 步：单击确定对角点（自动完成）'],
  },
  Star: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定星形中心', '第 2 步：单击确定外顶点（自动完成）'],
  },
  Annulus: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定圆环中心', '第 2 步：单击确定外半径点（自动完成）'],
  },
  AnnularSector: {
    minPoints: 3,
    maxPoints: 3,
    finishRule: 'auto-3',
    pointPrompts: [
      '第 1 步：单击确定环形扇区圆心',
      '第 2 步：单击确定起始外半径点',
      '第 3 步：单击确定终止方向点（自动完成）',
    ],
  },
  BezierCurve: {
    minPoints: 3,
    maxPoints: 4,
    finishRule: 'auto-4',
    pointPrompts: [
      '第 1 步：单击确定贝塞尔起点',
      '第 2 步：单击确定控制点 1',
      '第 3 步：单击确定控制点 2（3 点可完成或继续第 4 点）',
      '第 4 步：单击确定终点（第 4 点自动完成）',
    ],
  },
  GreatCircle: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定大圆航线起点', '第 2 步：单击确定大圆航线终点（自动完成）'],
  },
  MultiPolygon: {
    minPoints: 3,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定首个面顶点 1',
      '第 2 步：单击确定顶点 2',
      '第 3 步：单击确定顶点 3（至少 3 点）',
      '继续加点，双击或点“完成绘制”结束；之后可追加部件或挖孔',
    ],
  },
  MultiLineString: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定首条线起点',
      '第 2 步：单击确定下一点（至少 2 点）',
      '继续加点，双击或点“完成绘制”结束；之后可追加部件',
    ],
  },
  GridDiamond: {
    minPoints: 2,
    maxPoints: 2,
    finishRule: 'auto-2',
    pointPrompts: ['第 1 步：单击确定菱形中心', '第 2 步：单击确定顶点（自动完成）'],
  },
  GridPolyline: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定网格折线起点（按 100000 单位取整）',
      '第 2 步：单击确定下一点（至少 2 点）',
      '继续加点，双击或点“完成绘制”结束',
    ],
  },
  dimension: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定尺寸线起点',
      '第 2 步：单击确定测量终点（至少 2 点）',
      '继续加点或双击/点“完成绘制”标注长度',
    ],
  },
  hole: {
    minPoints: 3,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：在所选多边形内部单击孔洞顶点 1',
      '第 2 步：单击孔洞顶点 2',
      '第 3 步：单击孔洞顶点 3（至少 3 点）',
      '继续加点，双击或点“完成绘制”挖出孔洞',
    ],
  },
  part: {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: [
      '第 1 步：单击确定追加部件起点',
      '第 2 步：单击确定下一点',
      '继续加点，双击或点“完成绘制”合并到当前要素',
    ],
  },
};

const DEFAULT_GUIDE: ShapeGuide = {
  minPoints: 2,
  finishRule: 'dblclick',
  pointPrompts: ['依次点击地图确认控制点，双击或点“完成绘制”结束'],
};

const FINISH_RULE_LABELS: Record<FinishRule, string> = {
  'auto-1': '单击即成',
  'auto-2': '固定 2 点自动完成',
  'auto-3': '固定 3 点自动完成',
  'auto-4': '4 点自动完成',
  dblclick: '多点双击 / 按钮结束',
  drag: '自由拖绘',
};

const map = new Map({
  target: 'map',
  layers: [new TileLayer({ source: new OSM({ crossOrigin: 'anonymous' }) })],
  view: new View({ center: fromLonLat([105, 35]), zoom: 4.5 }),
});

const plot = new Plot(map, { historyLimit: 100, pointTolerance: 5, zIndex: 30 });
registerDrawingShapes(plot.plotDraw.registry);
const toolRoot = document.querySelector<HTMLElement>('#tools');
const activeTool = document.querySelector<HTMLElement>('#active-tool');
const featureCount = document.querySelector<HTMLElement>('#feature-count');
const notice = document.querySelector<HTMLElement>('#notice');
const guideMode = document.querySelector<HTMLElement>('#guide-mode');
const guideRule = document.querySelector<HTMLElement>('#guide-rule');
const guidePoints = document.querySelector<HTMLElement>('#guide-points');
const guideHint = document.querySelector<HTMLElement>('#guide-hint');
const stylePanel = document.querySelector<HTMLElement>('#style-panel');
const styleKind = document.querySelector<HTMLElement>('#style-kind');
const fillControls = document.querySelector<HTMLFieldSetElement>('#fill-controls');
const pointControls = document.querySelector<HTMLFieldSetElement>('#point-controls');
const fillColorInput = document.querySelector<HTMLInputElement>('#fill-color');
const fillOpacityInput = document.querySelector<HTMLInputElement>('#fill-opacity');
const strokeColorInput = document.querySelector<HTMLInputElement>('#stroke-color');
const strokeWidthInput = document.querySelector<HTMLInputElement>('#stroke-width');
const pointSizeInput = document.querySelector<HTMLInputElement>('#point-size');
const undoPointButton = document.querySelector<HTMLButtonElement>('#undo-point');
const finishDrawButton = document.querySelector<HTMLButtonElement>('#finish-draw');
const cancelDrawButton = document.querySelector<HTMLButtonElement>('#cancel-draw');
const saveButton = document.querySelector<HTMLButtonElement>('#save');
const restoreButton = document.querySelector<HTMLButtonElement>('#restore');
const activateEditButton = document.querySelector<HTMLButtonElement>('#activate-edit');
const deactivateEditButton = document.querySelector<HTMLButtonElement>('#deactivate-edit');
const editBadge = document.querySelector<HTMLElement>('#edit-badge');
let selectedFeature: Feature | null = null;
let selectedKind: GeometryKind | null = null;
let isEditing = false;
let activeDrawType: string | null = null;
let activeDrawLabel = '未选择';
let placedPoints = 0;
let savedScene: PlotSerializedFeature[] = [];
const storageKey = 'ol-plot:native-playground:scene';
const styleState: DemoStyle = {
  fillColor: '#635bff',
  fillOpacity: 0.28,
  strokeColor: '#4338ca',
  strokeWidth: 2,
  pointSize: 8,
};

const coarseMedia =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)')
    : null;
const isCoarsePointer = () => Boolean(coarseMedia?.matches);

function colorToHex(color: unknown, fallback: string) {
  if (!color) return fallback;
  try {
    const [red, green, blue] = asArray(color as string);
    return `#${[red, green, blue].map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return fallback;
  }
}

function colorOpacity(color: unknown, fallback: number) {
  if (!color) return fallback;
  try {
    return Number(asArray(color as string)[3] ?? fallback);
  } catch {
    return fallback;
  }
}

function resolveStyle(feature: Feature) {
  const featureStyle = feature.getStyle();
  if (featureStyle instanceof Style) return featureStyle;
  const baseStyle = plot.plotUtils.getBaseStyle(feature);
  return baseStyle instanceof Style ? baseStyle : null;
}

function getGeometryKind(feature: Feature): GeometryKind | null {
  const type = feature.getGeometry()?.getType();
  if (type === 'Point') return 'point';
  if (type === 'LineString' || type === 'MultiLineString') return 'line';
  if (type === 'Polygon' || type === 'MultiPolygon') return 'area';
  return null;
}

function readStyle(feature: Feature) {
  const style = resolveStyle(feature);
  if (!style) return;
  const image = style.getImage();
  const fill = image instanceof CircleStyle ? image.getFill() : style.getFill();
  const stroke = image instanceof CircleStyle ? image.getStroke() : style.getStroke();
  styleState.fillColor = colorToHex(fill?.getColor(), styleState.fillColor);
  styleState.fillOpacity = colorOpacity(fill?.getColor(), styleState.fillOpacity);
  styleState.strokeColor = colorToHex(stroke?.getColor(), styleState.strokeColor);
  styleState.strokeWidth = stroke?.getWidth() ?? styleState.strokeWidth;
  if (image instanceof CircleStyle) styleState.pointSize = image.getRadius();
}

function syncStyleControls() {
  if (styleKind) {
    styleKind.textContent =
      selectedKind === 'point'
        ? '点样式'
        : selectedKind === 'line'
        ? '线样式'
        : selectedKind === 'area'
        ? '面样式'
        : '未选择';
  }
  if (fillControls) fillControls.hidden = selectedKind === 'line';
  if (pointControls) pointControls.hidden = selectedKind !== 'point';
  if (fillColorInput) fillColorInput.value = styleState.fillColor;
  if (fillOpacityInput) fillOpacityInput.value = String(styleState.fillOpacity);
  if (strokeColorInput) strokeColorInput.value = styleState.strokeColor;
  if (strokeWidthInput) strokeWidthInput.value = String(styleState.strokeWidth);
  if (pointSizeInput) pointSizeInput.value = String(styleState.pointSize);
  document.querySelectorAll<HTMLOutputElement>('[data-output]').forEach((output) => {
    const key = output.dataset.output as keyof DemoStyle;
    const value = styleState[key];
    output.textContent = key === 'fillOpacity' ? `${Math.round(Number(value) * 100)}%` : `${value} px`;
  });
  document.querySelectorAll<HTMLElement>('[data-color-output]').forEach((code) => {
    const key = code.dataset.colorOutput as 'fillColor' | 'strokeColor';
    code.textContent = styleState[key].toUpperCase();
  });
}

function syncDrawGuide() {
  const isDrawing = Boolean(activeDrawType);
  const guide = activeDrawType ? SHAPE_GUIDES[activeDrawType] ?? DEFAULT_GUIDE : DEFAULT_GUIDE;
  const isTextArea = activeDrawType === PlotTypes.TEXTAREA;

  if (cancelDrawButton) cancelDrawButton.disabled = !isDrawing;
  if (undoPointButton) undoPointButton.disabled = !isDrawing || isTextArea || placedPoints <= 0;
  if (finishDrawButton) finishDrawButton.disabled = !isDrawing || isTextArea || placedPoints < guide.minPoints;

  if (isDrawing && activeDrawType) {
    const promptIndex = Math.min(placedPoints, guide.pointPrompts.length - 1);
    const prompt = guide.pointPrompts[promptIndex] ?? DEFAULT_GUIDE.pointPrompts[0];
    if (guideMode) {
      guideMode.textContent = `标绘中 · ${activeDrawLabel}`;
      guideMode.dataset.tone = 'info';
    }
    if (guideRule) {
      guideRule.textContent = FINISH_RULE_LABELS[guide.finishRule];
      guideRule.hidden = false;
    }
    if (guidePoints) {
      guidePoints.textContent = isTextArea
        ? '拖拽框选'
        : guide.maxPoints
        ? `已采点 ${placedPoints} / ${guide.maxPoints}`
        : `已采点 ${placedPoints}（≥ ${guide.minPoints} 点可完成）`;
      guidePoints.hidden = false;
    }
    if (activeTool) activeTool.textContent = activeDrawLabel;
    if (notice) notice.textContent = prompt;
    if (guideHint) {
      guideHint.textContent = isCoarsePointer()
        ? '可点击左侧“回退一点”撤回，满足点数后点“完成绘制”收尾'
        : '右键 / Backspace 撤点 · 双击 / Enter 结束 · Esc 取消（也可使用左侧按钮）';
    }
    return;
  }

  if (guideRule) guideRule.hidden = true;
  if (guidePoints) guidePoints.hidden = true;
  if (guideMode) {
    if (isEditing || selectedFeature) {
      guideMode.textContent = isEditing ? '顶点编辑中' : '已选中图形';
      guideMode.dataset.tone = 'success';
    } else {
      guideMode.textContent = '待命就绪';
      guideMode.dataset.tone = 'neutral';
    }
  }
  if (guideHint) {
    guideHint.textContent =
      isEditing || selectedFeature
        ? isCoarsePointer()
          ? '拖动主体或控制点微调，点击中点“+”插点，在样式面板改色'
          : '拖顶点改形 · 中点“+”插点 · 右键顶点删点 · 方向键微移 · 右侧面板调样式'
        : isCoarsePointer()
        ? '点上方符号开始标绘，轻点地图已有图形进入编辑'
        : '选择左侧工具开始标绘，或单击地图已有图形编辑与调色';
  }
}

function setDrawingSession(type: string | null, label = '未选择') {
  activeDrawType = type;
  activeDrawLabel = label;
  placedPoints = type ? plot.plotDraw.points?.length ?? 0 : 0;
  syncDrawGuide();
}

function setEditing(active: boolean) {
  isEditing = active;
  if (activateEditButton) activateEditButton.disabled = !selectedFeature || active;
  if (deactivateEditButton) deactivateEditButton.disabled = !active;
  if (editBadge) {
    editBadge.textContent = active ? 'EDITING' : 'SELECTED';
    editBadge.classList.toggle('editing', active);
  }
  syncDrawGuide();
}

function selectFeature(feature: Feature | null) {
  selectedFeature = feature;
  selectedKind = feature ? getGeometryKind(feature) : null;
  if (feature) readStyle(feature);
  stylePanel?.classList.toggle('visible', !!feature && !!selectedKind);
  stylePanel?.setAttribute('aria-hidden', feature && selectedKind ? 'false' : 'true');
  syncStyleControls();
  setEditing(feature ? isEditing : false);
}

function rgba(hex: string, opacity: number) {
  const [red, green, blue] = asArray(hex);
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function applyStyle() {
  if (!selectedFeature || !selectedKind) return;
  const fill = new Fill({ color: rgba(styleState.fillColor, styleState.fillOpacity) });
  const stroke = new Stroke({ color: styleState.strokeColor, width: styleState.strokeWidth });
  plot.store.setStyle(
    selectedFeature,
    new Style(
      selectedKind === 'point'
        ? { image: new CircleStyle({ radius: styleState.pointSize, fill, stroke }) }
        : { fill: selectedKind === 'area' ? fill : undefined, stroke },
    ),
    300,
  );
  syncStyleControls();
  setStatus('样式编辑', '颜色、边框与大小已更新，并会随场景快照保存');
}

function updateCount() {
  if (featureCount) featureCount.textContent = String(plot.plotUtils.getFeatures().length);
}

function setStatus(label: string, message: string) {
  if (activeTool) activeTool.textContent = label;
  if (notice) notice.textContent = message;
}

const bench = workbench(
  map,
  plot,
  document.querySelector('#tools')!,
  () => {
    selectFeature(null);
    updateCount();
  },
  () => selectedFeature,
  (diamond) => {
    document.querySelectorAll('.tools button').forEach((item) => item.classList.remove('active'));
    if (diamond === 'dimension') setDrawingSession('dimension', '尺寸线');
    else if (diamond === 'hole') setDrawingSession('hole', '多边形挖孔');
    else if (diamond === 'part') setDrawingSession('part', '追加部件');
    else if (diamond) setDrawingSession('GridDiamond', '插件菱形');
    else setDrawingSession('GridPolyline', '网格折线');
  },
);

toolGroups.forEach((group) => {
  const section = document.createElement('section');
  const heading = document.createElement('h2');
  heading.textContent = group.label;
  section.appendChild(heading);
  group.items.forEach(([type, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.type = type;
    const iconWrap = document.createElement('span');
    iconWrap.className = 'tool-icon';
    iconWrap.setAttribute('aria-hidden', 'true');
    iconWrap.appendChild(createShapeIconElement(type, 18));
    const text = document.createElement('span');
    text.className = 'tool-label';
    text.textContent = label;
    button.append(iconWrap, text);
    button.addEventListener('click', () => {
      plot.plotEdit.deactivate();
      bench.clear();
      plot.plotDraw.activate(type, {
        showVertices: true,
        snap: {
          intersection: true,
          axis: true,
          extension: true,
          vertex: true,
          edge: true,
          midpoint: true,
          closure: type === PlotTypes.POLYGON || type === 'MultiPolygon',
        },
      });
      selectFeature(null);
      document.querySelectorAll('.tools button').forEach((item) => item.classList.toggle('active', item === button));
      setDrawingSession(type, label);
    });
    section.appendChild(button);
  });
  toolRoot?.appendChild(section);
});

const syncDrawProgress = () => {
  if (!activeDrawType) return;
  placedPoints = plot.plotDraw.points?.length ?? 0;
  syncDrawGuide();
};

plot.plotDraw.on('drawStart', syncDrawProgress);
plot.plotDraw.on('drawChange', syncDrawProgress);

plot.plotDraw.on('drawEnd', (event: any) => {
  document.querySelectorAll('.tools button').forEach((item) => item.classList.remove('active'));
  setDrawingSession(null);
  setStatus('未选择', '绘制完成。点击图形可拖动控制点、点“+”插点或右键删点');
  if (event.feature instanceof Feature) {
    selectFeature(event.feature);
    plot.plotEdit.activate(event.feature);
    setEditing(true);
  }
  updateCount();
});

plot.plotEdit.on('activePlotChange', () => setEditing(true));
plot.plotEdit.on('deactivatePlot', () => setEditing(false));

map.on('singleclick', (event) => {
  if (plot.plotDraw.shouldIgnoreMapEvent(event)) return;
  const feature = map.forEachFeatureAtPixel(event.pixel, (candidate) => candidate);
  if (bench?.click(feature instanceof Feature ? feature : undefined, event.originalEvent as MouseEvent)) return;
  if (feature?.get('isPlot') && feature instanceof Feature) {
    if (feature.get('locked')) plot.plotEdit.deactivate();
    selectFeature(feature);
    plot.plotEdit.activate(feature);
    setEditing(plot.plotEdit.activePlot === feature);
  } else {
    selectFeature(null);
    plot.plotEdit.deactivate();
  }
});

undoPointButton?.addEventListener('click', () => {
  if (!activeDrawType || placedPoints <= 0) return;
  plot.plotDraw.undo();
  syncDrawProgress();
});

finishDrawButton?.addEventListener('click', () => {
  if (!activeDrawType || !plot.plotDraw.isDrawing()) return;
  plot.plotDraw.finish();
});

cancelDrawButton?.addEventListener('click', () => plot.plotDraw.cancel());

plot.plotDraw.on('drawCancel', () => {
  document.querySelectorAll('.tools button').forEach((item) => item.classList.remove('active'));
  setDrawingSession(null);
  setStatus('未选择', '已取消当前绘制，地图交互已恢复');
});

activateEditButton?.addEventListener('click', () => {
  if (!selectedFeature || isEditing) return;
  plot.plotDraw.deactivate();
  setDrawingSession(null);
  plot.plotEdit.activate(selectedFeature);
  setEditing(true);
  setStatus('编辑中', '拖动主体可平移，拖动控制点可修改几何');
});

deactivateEditButton?.addEventListener('click', () => {
  if (!isEditing) return;
  plot.plotEdit.deactivate();
  setEditing(false);
  setStatus('已选择', '图形已取消激活，仍可修改样式或再次激活');
});

const styleInputs: [HTMLInputElement | null, keyof DemoStyle, (value: string) => string | number][] = [
  [fillColorInput, 'fillColor', String],
  [fillOpacityInput, 'fillOpacity', Number],
  [strokeColorInput, 'strokeColor', String],
  [strokeWidthInput, 'strokeWidth', Number],
  [pointSizeInput, 'pointSize', Number],
];

styleInputs.forEach(([input, key, parse]) => {
  input?.addEventListener('input', () => {
    (styleState as unknown as Record<keyof DemoStyle, string | number>)[key] = parse(input.value);
    applyStyle();
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((button) => {
  button.addEventListener('click', () => {
    styleState.fillColor = button.dataset.fill || styleState.fillColor;
    styleState.strokeColor = button.dataset.stroke || styleState.strokeColor;
    applyStyle();
  });
});

document.querySelector('#clear')?.addEventListener('click', () => {
  plot.plotDraw.deactivate();
  plot.plotEdit.deactivate();
  bench.clear();
  plot.plotUtils.removeAllFeatures();
  selectFeature(null);
  document.querySelectorAll('.tools button').forEach((item) => item.classList.remove('active'));
  setDrawingSession(null);
  setStatus('未选择', '画布已清空');
  updateCount();
});

saveButton?.addEventListener('click', () => {
  savedScene = plot.exportScene(['name', 'group', 'locked', 'lockedVertices']).features as PlotSerializedFeature[];
  try {
    localStorage.setItem(storageKey, JSON.stringify(savedScene));
  } catch {
    // The in-memory snapshot remains available when storage is blocked.
  }
  if (restoreButton) restoreButton.disabled = savedScene.length === 0;
  setStatus('场景已保存', `已保存 ${savedScene.length} 个图形及其样式`);
});

restoreButton?.addEventListener('click', () => {
  let snapshot = savedScene;
  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) snapshot = JSON.parse(stored) as PlotSerializedFeature[];
  } catch {
    // Fall back to the in-memory snapshot.
  }
  if (!Array.isArray(snapshot) || snapshot.length === 0) {
    setStatus('未选择', '暂无可恢复的场景，请先保存至少一个图形');
    return;
  }
  plot.plotDraw.deactivate();
  plot.plotEdit.deactivate();
  bench.clear();
  plot.history.transaction(() => {
    plot.plotUtils.removeAllFeatures();
    plot.plotUtils.addFeatures(snapshot);
  });
  selectFeature(null);
  document.querySelectorAll('.tools button').forEach((item) => item.classList.remove('active'));
  setDrawingSession(null);
  setStatus('场景已恢复', `已恢复 ${snapshot.length} 个图形及其样式`);
  updateCount();
});

document.querySelector('#export')?.addEventListener('click', async () => {
  const snapshot = plot.plotUtils.getFeatures();
  try {
    await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
    setStatus('未选择', `已复制 ${snapshot.length} 个标绘要素的 JSON`);
  } catch {
    setStatus('未选择', '浏览器未开放剪贴板权限');
  }
});

try {
  const stored = localStorage.getItem(storageKey);
  savedScene = stored ? (JSON.parse(stored) as PlotSerializedFeature[]) : [];
  if (restoreButton) restoreButton.disabled = savedScene.length === 0;
} catch {
  savedScene = [];
}

syncStyleControls();
syncDrawGuide();

window.addEventListener(
  'beforeunload',
  () => {
    bench.destroy();
    plot.destroy();
  },
  { once: true },
);
