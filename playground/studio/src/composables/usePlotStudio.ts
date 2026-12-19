import { computed, onBeforeUnmount, reactive, ref, shallowRef, watch, type Ref } from 'vue';
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import OSM from 'ol/source/OSM.js';
import PointGeom from 'ol/geom/Point.js';
import PolygonGeom from 'ol/geom/Polygon.js';
import LineStringGeom from 'ol/geom/LineString.js';
import Feature, { type FeatureLike } from 'ol/Feature.js';
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { getArea } from 'ol/sphere.js';
import { asArray } from 'ol/color.js';
import { Circle as CircleStyle, Fill, Stroke, Style, Text as TextStyle } from 'ol/style.js';
import type { StyleLike } from 'ol/style/Style.js';
import Plot, {
  Geometry,
  PlotTypes,
  measurePath,
  registerDrawingShapes,
  selfIntersections,
  type Coordinate,
  type EditControlEvent,
  type PlotAnnotation,
  type PlotEditControl,
  type PlotScene,
} from 'ol-plot';
import { SPECIAL_MARKER_TYPES, createMarkerStyle, registerMarkerShapes } from 'ol-plot/markers';
import {
  DEFAULT_METEOROLOGICAL_THEME,
  METEOROLOGICAL_DIRECTIONAL_TYPES,
  METEOROLOGICAL_FRONT_TYPES,
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  hasMeteorologicalSelfIntersection,
  importMeteorologicalGeoJSON,
  isMeteorologicalType,
  registerMeteorologicalShapes,
  reverseMeteorologicalDirection,
  updateMeteorologicalParams,
  type MeteorologicalLevelType,
  type MeteorologicalLinePattern,
  type MeteorologicalParams,
  type MeteorologicalStatus,
  type MeteorologicalType,
} from 'ol-plot/meteorology';
import { editing } from 'ol-plot/workflow';
import {
  bufferGeometry,
  combine,
  computeSpatialMetrics,
  createBoundingBox,
  createCentroidPoint,
  explodePolygonParts,
  explodeToPoints,
  interpolatePoints,
  mergeLines,
  mergePointsToCentroid,
  mergePointsToLine,
  mergePointsToPolygon,
  polygonToLine,
  simplifyLine,
  splitLineAtRatio,
  splitLineByLine,
  splitLineToSegments,
  splitPolygonByLine,
  type Operation,
  type SpatialMetricsReport,
} from 'ol-plot/topology';
import { exportMap } from 'ol-plot/export-map';
import {
  ANNOTATION_CATALOG,
  PLOT_TOOL_CATALOG,
  SCENARIO_PRESETS,
  type AnnotationKind,
  type PlotToolDefinition,
  type ScenarioPreset,
} from '../data/catalog';

export interface StudioFeatureSummary {
  id: string;
  plotType: string;
  label: string;
  name: string;
  group: string;
  locked: boolean;
  isPoint: boolean;
  isLine: boolean;
  isPolygon: boolean;
  isSpecialMarker: boolean;
  isMeteorological: boolean;
  isFront: boolean;
  isDirectional: boolean;
  meteoType: MeteorologicalType | null;
  isTextBox: boolean;
  geometryType: string;
  areaKm2: number;
  lengthKm: number;
  pointCount: number;
  hasAnnotation: boolean;
  strokeColor: string;
  fillColor: string;
}

export interface BenchmarkMetric {
  label: string;
  targetCount: number;
  avgFps: number;
  p95Ms: number;
  avgMs: number;
  buildMs: number;
  queryHits: number;
}

export interface GuideState {
  phase: 'idle' | 'drawing' | 'editing' | 'box-select' | 'hole' | 'part' | 'split-line' | 'split-polygon';
  badge: string;
  tone: 'neutral' | 'info' | 'success' | 'warning';
  headline: string;
  detail: string;
  confirmedPoints: number;
  minPoints: number | null;
  maxPoints: number | null;
  supportsDrag: boolean;
  measureText: string;
}

const TOOL_BY_ID = new globalThis.Map(PLOT_TOOL_CATALOG.map((item) => [item.id, item]));
const TOOL_BY_TYPE = new globalThis.Map<string, PlotToolDefinition>();
for (const item of PLOT_TOOL_CATALOG) {
  if (!TOOL_BY_TYPE.has(String(item.drawType))) {
    TOOL_BY_TYPE.set(String(item.drawType), item);
  }
}

const FRONT_TYPE_SET = new Set<string>(METEOROLOGICAL_FRONT_TYPES);
const DIRECTIONAL_TYPE_SET = new Set<string>(METEOROLOGICAL_DIRECTIONAL_TYPES);
const METEO_SNAKE_TYPES = new Set<string>([
  'cold_front',
  'warm_front',
  'stationary_front',
  'occluded_front',
  'ridge_axis',
  'trough_axis',
  'shear_line',
  'convergence_line',
  'squall_line',
  'jet_axis',
  'streamline',
  'thunderstorm_area',
]);

function readFeatureShapeParams(feature: Feature): Record<string, unknown> {
  const fromFeature = feature.get('params');
  if (fromFeature && typeof fromFeature === 'object' && !Array.isArray(fromFeature)) {
    return fromFeature as Record<string, unknown>;
  }
  const geom = feature.getGeometry() as unknown as { get?: (k: string) => any } | undefined;
  const fromGeom = geom?.get?.('params')?.params;
  if (fromGeom && typeof fromGeom === 'object' && !Array.isArray(fromGeom)) {
    return fromGeom as Record<string, unknown>;
  }
  return {};
}

function isMeteorologicalFeatureCollection(data: { features: unknown[] }): boolean {
  return (
    data.features.length > 0 &&
    data.features.every((item) => {
      if (!item || typeof item !== 'object') return false;
      const props = (item as { properties?: Record<string, unknown> }).properties;
      const rawType = typeof props?.type === 'string' ? props.type.trim() : '';
      return isMeteorologicalType(rawType) || METEO_SNAKE_TYPES.has(rawType.toLowerCase());
    })
  );
}

function toHexColor(value: unknown, fallback: string): string {
  if (!value) return fallback;
  try {
    const [r, g, b] = asArray(value as string);
    return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return fallback;
  }
}

function buildAnnotationStyle(annotation: PlotAnnotation): StyleLike {
  const color = annotation.color || '#2456b8';
  const fill = new Fill({ color });
  const white = new Fill({ color: '#fff' });
  const stroke = new Stroke({ color, width: 2 });
  const isNumber = annotation.kind === 'number';
  const isCallout = annotation.kind === 'callout';
  const text = new TextStyle({
    text: String(annotation.text ?? ''),
    font: 'bold 14px sans-serif',
    fill: isNumber ? white : fill,
    stroke: isNumber ? undefined : new Stroke({ color: '#fff', width: 3 }),
    backgroundFill: isCallout ? white : undefined,
    backgroundStroke: isCallout ? stroke : undefined,
    padding: [5, 8, 5, 8],
    offsetY: annotation.kind === 'dimension' ? -12 : 0,
  });
  const label = new Style({
    text,
    image: isNumber
      ? new CircleStyle({ radius: 14, fill, stroke: new Stroke({ color: '#fff', width: 2 }) })
      : undefined,
  });
  const line = new Style({ stroke });
  if (isCallout) {
    label.setGeometry((feature) => {
      const geom = feature.getGeometry();
      return geom && 'getLastCoordinate' in geom
        ? new PointGeom((geom as LineStringGeom).getLastCoordinate())
        : geom;
    });
    return [line, label];
  }
  if (annotation.kind === 'dimension') {
    label.setStroke(stroke);
    return (feature: FeatureLike) => {
      const geom = feature.getGeometry();
      const length = geom && 'getLength' in geom ? (geom as LineStringGeom).getLength() : 0;
      text.setText(length.toFixed(2) + (annotation.text ? ` ${annotation.text}` : ''));
      return label;
    };
  }
  return label;
}

export function resolveToolLabel(plotType: string): string {
  return TOOL_BY_TYPE.get(plotType)?.label || plotType;
}

function installGridPlugin(plot: Plot, step: number): () => void {
  const registry = plot.plotDraw.registry;
  const offGrid = registry.registerBehavior('grid', ([x, y]) => [
    Math.round(x / step) * step,
    Math.round(y / step) * step,
  ]);
  const offDiamond = registry.register({
    type: 'GridDiamond',
    geometry: 'Polygon',
    minPoints: 2,
    maxPoints: 2,
    generate([[x, y], end]) {
      if (!end) return [[x, y]];
      const dx = end[0] - x;
      const dy = end[1] - y;
      return [
        [x + dx, y + dy],
        [x - dy, y + dx],
        [x - dx, y - dy],
        [x + dy, y - dx],
        [x + dx, y + dy],
      ];
    },
  });
  return () => {
    offDiamond();
    offGrid();
  };
}

export function usePlotStudio(mapTarget: Ref<HTMLElement | null>) {
  const mapRef = shallowRef<Map | null>(null);
  const plotRef = shallowRef<Plot | null>(null);
  const workflowRef = shallowRef<ReturnType<typeof editing> | null>(null);
  const editControlRef = shallowRef<PlotEditControl | null>(null);

  const activeScenarioId = ref<ScenarioPreset['id']>('flood');
  const activeToolId = ref<string | null>(null);
  const activeAnnotationKind = ref<AnnotationKind | null>(null);
  const drawingSubMode = ref<'none' | 'hole' | 'part' | 'split-line' | 'split-polygon'>('none');
  const pendingSplitTargetId = ref<string | null>(null);
  const boxSelectActive = ref(false);
  const walkthroughOpen = ref(false);

  const selectionMode = ref<'extent' | 'intersects' | 'contains'>('extent');
  const constraintsEnabled = ref(false);
  const editControlMounted = ref(true);

  const spatialReplaceOriginals = ref(true);
  const spatialBufferMeters = ref(500);
  const spatialSplitRatio = ref(0.5);
  const spatialInterpolateCount = ref(3);
  const spatialSimplifyTolerance = ref(50);

  const drawOptions = reactive({
    showVertices: true,
    showAnchor: false,
    vertexTools: true,
    snapEnabled: true,
    snapVertex: true,
    snapEdge: true,
    snapMidpoint: true,
    editRenderer: 'canvas' as 'canvas' | 'dom',
  });

  const extParams = reactive({
    sides: 6,
    innerRadiusRatio: 0.55,
    cornerRadiusRatio: 0.2,
    starPoints: 5,
    annotationText: '重点防汛区 #1',
    annotationColor: '#2563eb',
  });

  const markerPreset = reactive({
    color: '#ef4444',
    label: '',
    scale: 1,
    variant: 'star' as 'star' | 'heart',
  });

  const featuresList = ref<StudioFeatureSummary[]>([]);
  const selectedIds = ref<string[]>([]);
  const canUndo = ref(false);
  const canRedo = ref(false);
  const inHistoryEdit = ref(false);
  const liveMessage = ref('态势工作台已就绪，点击左侧符号开始标绘或直接单击地图要素编辑。');
  const cursorLonLat = ref<[number, number] | null>(null);
  const zoomLevel = ref(11);
  const confirmedDrawPoints = ref(0);
  const drawMeasureText = ref('');
  const lastControlEvent = ref('');
  const lastSelfIntersectionResult = ref<string>('');
  const isExporting = ref(false);
  const isBenchmarking = ref(false);
  const benchmarks = ref<BenchmarkMetric[]>([]);

  // Inspector state synced with single selected feature
  const inspectorDraft = reactive({
    name: '',
    group: '',
    strokeColor: '#2563eb',
    strokeWidth: 2,
    fillColor: 'rgba(37, 99, 235, 0.24)',
    dashed: false,
    pointsJson: '[]',
    polarLength: '0',
    polarAngle: '0',
    annotationText: '',
    markerColor: '#ef4444',
    markerLabel: '',
    markerScale: 1,
    markerVariant: 'star' as 'star' | 'heart',
    meteoSymbolSide: 'left' as 'left' | 'right',
    meteoFlowDirection: 'forward' as 'forward' | 'reverse',
    meteoPhase: 0 as 0 | 1,
    meteoSymbolSpacingPx: 38,
    meteoLinePattern: '' as '' | MeteorologicalLinePattern,
    meteoColor: '#2878c8',
    meteoLabel: '',
    meteoShowLabel: true,
    meteoLevel: '',
    meteoLevelType: '' as '' | MeteorologicalLevelType,
    meteoValue: '',
    meteoUnit: '',
    meteoIntensity: '',
    meteoStatus: '' as '' | MeteorologicalStatus,
    meteoValidTime: '',
    meteoShowConvergenceCue: true,
    meteoShowDecorations: true,
  });

  let uninstallExtensions: (() => void) | null = null;
  let uninstallMarkers: (() => void) | null = null;
  let uninstallMeteorology: (() => void) | null = null;
  let uninstallGridPlugin: (() => void) | null = null;
  let lifecycle = new AbortController();
  let cleanupListeners: Array<() => void> = [];

  const activeTool = computed<PlotToolDefinition | null>(() => {
    return activeToolId.value ? (TOOL_BY_ID.get(activeToolId.value) ?? null) : null;
  });

  const selectedFeatures = computed<Feature[]>(() => {
    const plot = plotRef.value;
    if (!plot) return [];
    return selectedIds.value
      .map((id) => plot.store.get(id))
      .filter((f): f is Feature => Boolean(f));
  });

  const primarySelectedSummary = computed<StudioFeatureSummary | null>(() => {
    if (selectedIds.value.length !== 1) return null;
    return featuresList.value.find((f) => f.id === selectedIds.value[0]) ?? null;
  });

  const canModifyPolygonSelected = computed(() => {
    const target = selectedFeatures.value[0];
    if (!target || selectedFeatures.value.length !== 1 || target.get('locked')) return false;
    const geom = target.getGeometry();
    const plotType = String(target.get('plotType') || '');
    if (geom?.get('capabilities')?.compound === false || isMeteorologicalType(plotType)) return false;
    const geomType = geom?.getType();
    return geomType === 'Polygon' || geomType === 'MultiPolygon';
  });

  const canAppendPartSelected = computed(() => {
    const target = selectedFeatures.value[0];
    if (!target || selectedFeatures.value.length !== 1 || target.get('locked')) return false;
    const geom = target.getGeometry();
    const plotType = String(target.get('plotType') || '');
    if (geom?.get('capabilities')?.compound === false || isMeteorologicalType(plotType)) return false;
    const geomType = geom?.getType();
    return (
      geomType === 'Polygon' ||
      geomType === 'MultiPolygon' ||
      geomType === 'LineString' ||
      geomType === 'MultiLineString'
    );
  });

  const guideState = computed<GuideState>(() => {
    if (drawingSubMode.value === 'hole') {
      return {
        phase: 'hole',
        badge: '挖孔模式',
        tone: 'warning',
        headline: '在选中多边形内部绘制安全岛孔洞',
        detail: '依次单击至少 3 个孔洞顶点，右键回退上一点，双击完成挖孔（Esc 取消）。',
        confirmedPoints: confirmedDrawPoints.value,
        minPoints: 3,
        maxPoints: null,
        supportsDrag: false,
        measureText: drawMeasureText.value,
      };
    }

    if (drawingSubMode.value === 'part') {
      return {
        phase: 'part',
        badge: '追加部件',
        tone: 'warning',
        headline: '继续绘制新部件以合并到当前要素',
        detail: '单击添加新几何部件控制点，双击结束后自动并入原有 Multi 几何。',
        confirmedPoints: confirmedDrawPoints.value,
        minPoints: 2,
        maxPoints: null,
        supportsDrag: false,
        measureText: drawMeasureText.value,
      };
    }

    if (drawingSubMode.value === 'split-line' || drawingSubMode.value === 'split-polygon') {
      return {
        phase: drawingSubMode.value,
        badge: drawingSubMode.value === 'split-line' ? '画线拆线' : '画线拆面',
        tone: 'warning',
        headline:
          drawingSubMode.value === 'split-line'
            ? '绘制一条穿过目标线的切割线'
            : '绘制一条完整穿透多边形的切割线',
        detail: '在地图连续点击至少 2 个点跨越目标图形，右键撤回，双击或点击“执行拆分”完成（Esc 取消）。',
        confirmedPoints: confirmedDrawPoints.value,
        minPoints: 2,
        maxPoints: null,
        supportsDrag: false,
        measureText: drawMeasureText.value,
      };
    }

    if (activeAnnotationKind.value) {
      const ann = ANNOTATION_CATALOG.find((a) => a.kind === activeAnnotationKind.value);
      return {
        phase: 'drawing',
        badge: `注记 · ${ann?.label ?? activeAnnotationKind.value}`,
        tone: 'info',
        headline: `正在标绘「${ann?.label ?? ''}」矢量注记`,
        detail: ann?.guideHint || '在地图上点击绘制矢量注记。',
        confirmedPoints: confirmedDrawPoints.value,
        minPoints: ann?.drawType === PlotTypes.POINT ? 1 : 2,
        maxPoints: ann?.drawType === PlotTypes.POINT ? 1 : null,
        supportsDrag: false,
        measureText: drawMeasureText.value,
      };
    }

    if (activeTool.value) {
      return {
        phase: 'drawing',
        badge: `标绘中 · ${activeTool.value.label}`,
        tone: 'info',
        headline: `${activeTool.value.label}（${activeTool.value.shortDesc}）`,
        detail: activeTool.value.guideHint,
        confirmedPoints: confirmedDrawPoints.value,
        minPoints: activeTool.value.minPoints,
        maxPoints: activeTool.value.maxPoints,
        supportsDrag: activeTool.value.supportsDrag,
        measureText: drawMeasureText.value,
      };
    }

    if (boxSelectActive.value) {
      return {
        phase: 'box-select',
        badge: '框选变换',
        tone: 'warning',
        headline: '在地图拖拽拉框选择要素，支持旋转、缩放与布尔运算',
        detail: `当前模式：${{ extent: '范围框选', intersects: '精确相交', contains: '完全包含' }[selectionMode.value]}。按 Esc 或点击“退出框选”结束。`,
        confirmedPoints: selectedIds.value.length,
        minPoints: null,
        maxPoints: null,
        supportsDrag: true,
        measureText: selectedIds.value.length ? `已选中 ${selectedIds.value.length} 个要素` : '',
      };
    }

    if (selectedIds.value.length > 0) {
      const summary = primarySelectedSummary.value;
      const singleDetail = !summary
        ? '可执行批量操作。'
        : summary.locked
          ? '当前要素已锁定保护，可在右侧解锁后编辑或删除。'
          : summary.isMeteorological
            ? summary.isFront
              ? '可拖拽控制点微调平滑锋面，或在右侧气象属性区一键翻转符号侧与调整间距。'
              : summary.isDirectional
                ? '可拖拽控制点微调平滑轨迹，或在右侧一键反向流向与编辑风速/高度层标签。'
                : summary.isPolygon
                  ? '可拖拽顶点或“+”插点调整闭合雷暴区，在右侧开关内部雷电装饰与强度标签。'
                  : '可拖拽顶点或“+”插点微调平滑天气线，在右侧编辑气象参数与标签。'
            : summary.isPoint
              ? '可直接在地图拖拽移动位置，或在右侧修改标记外观、名称与分组。'
              : summary.isLine
                ? '可拖拽顶点微调或“+”插点，右键顶点删除，或使用方向键微移（Shift 10x）。'
                : '支持拖拽顶点、“+”插点、方向键微移（Shift 10x），或执行“挖孔 / 追加部件 / 拆分”。';
      return {
        phase: 'editing',
        badge: selectedIds.value.length === 1 ? '单要素编辑' : `多选 (${selectedIds.value.length})`,
        tone: 'success',
        headline:
          selectedIds.value.length === 1 && summary
            ? summary.locked
              ? `已选中「${summary.name || summary.label}」（已锁定）`
              : summary.isPoint
                ? `已选中「${summary.name || summary.label}」· 拖拽可移动位置`
                : `已选中「${summary.name || summary.label}」· 拖拽顶点可直接调整`
            : `已同时选中 ${selectedIds.value.length} 个要素`,
        detail:
          selectedIds.value.length === 1
            ? singleDetail
            : '可执行批量对齐、分布、方向键微移，或在“空间运算 / 高级编辑”中合并、拆分与计算。',
        confirmedPoints: summary?.pointCount ?? 0,
        minPoints: null,
        maxPoints: null,
        supportsDrag: false,
        measureText: summary
          ? summary.isPolygon
            ? `面积 ${summary.areaKm2.toFixed(2)} km²`
            : summary.lengthKm > 0
              ? `里程 ${summary.lengthKm.toFixed(2)} km`
              : ''
          : '',
      };
    }

    return {
      phase: 'idle',
      badge: '待命状态',
      tone: 'neutral',
      headline: '从左侧选择标绘符号，或直接在地图上单击已有态势要素编辑',
      detail: '提示：按 Ctrl/Cmd+Z 撤销，Del 删除选中，Esc 取消绘制或清空选择。',
      confirmedPoints: 0,
      minPoints: null,
      maxPoints: null,
      supportsDrag: false,
      measureText: '',
    };
  });

  function syncHistoryAndSelection() {
    const plot = plotRef.value;
    if (!plot) return;
    canUndo.value = plot.history.canUndo();
    canRedo.value = plot.history.canRedo();
    inHistoryEdit.value = plot.history.inEdit;

    // Collect selected features across PlotStore & PlotEdit active element
    const fromStore = plot.store.getSelected();
    const activeEditFeature = plot.plotEdit.activePlot;
    const idSet = new Set<string>();
    for (const f of fromStore) {
      const id = f.getId();
      if (id !== undefined) idSet.add(String(id));
    }
    if (activeEditFeature && activeEditFeature.getId() !== undefined && idSet.size === 0) {
      idSet.add(String(activeEditFeature.getId()));
    }
    selectedIds.value = Array.from(idSet);
    syncInspectorDraft();
  }

  function syncFeatures() {
    const plot = plotRef.value;
    const map = mapRef.value;
    if (!plot || !map) return;
    const all = plot.store.getAll();
    const vectorItems = all.map((feature): StudioFeatureSummary => {
      const id = String(feature.getId() ?? '');
      const plotType = String(feature.get('plotType') || feature.getGeometry()?.getType() || 'Feature');
      const geom = feature.getGeometry();
      const geomType = geom?.getType() || 'Unknown';
      const isPoint = geomType === 'Point';
      const isLine = geomType === 'LineString' || geomType === 'MultiLineString';
      const isPolygon = geomType === 'Polygon' || geomType === 'MultiPolygon';
      const isSpecialMarker =
        SPECIAL_MARKER_TYPES.includes(plotType as (typeof SPECIAL_MARKER_TYPES)[number]) ||
        plotType === PlotTypes.PENNANT;
      const isMeteorological = isMeteorologicalType(plotType);
      const meteoType: MeteorologicalType | null = isMeteorological ? plotType : null;
      const isFront = isMeteorological && FRONT_TYPE_SET.has(plotType);
      const isDirectional = isMeteorological && DIRECTIONAL_TYPE_SET.has(plotType);

      let areaKm2 = 0;
      let lengthKm = 0;
      if (geom) {
        if (isPolygon) {
          areaKm2 = Math.abs(getArea(geom)) / 1_000_000;
        } else if (geom instanceof LineStringGeom) {
          const lonLatPts = geom.getCoordinates().map((c) => toLonLat(c) as Coordinate);
          lengthKm = measurePath(lonLatPts, true) / 1000;
        }
      }

      const geomObj = geom as unknown as { getPoints?: () => Coordinate[]; get?: (k: string) => any } | undefined;
      const rawPts = typeof geomObj?.getPoints === 'function' ? geomObj.getPoints() : [];
      const annotation = feature.get('annotation') as PlotAnnotation | undefined;
      const hasAnnotation = Boolean(annotation);
      const shapeParams = readFeatureShapeParams(feature);
      const meteoTheme = meteoType ? DEFAULT_METEOROLOGICAL_THEME[meteoType] : null;
      const rawStyle = feature.getStyle();
      const firstStyle = Array.isArray(rawStyle) ? rawStyle[0] : rawStyle;
      const resolvedStyle = firstStyle instanceof Style ? firstStyle : null;
      const strokeColor = toHexColor(
        shapeParams.color ||
          meteoTheme?.color ||
          annotation?.color ||
          resolvedStyle?.getStroke()?.getColor(),
        '#2563eb',
      );
      const fillColor = String(
        meteoTheme?.fillColor || resolvedStyle?.getFill()?.getColor() || 'rgba(37, 99, 235, 0.24)',
      );

      return {
        id,
        plotType,
        label: resolveToolLabel(plotType),
        name: String(feature.get('name') || ''),
        group: String(feature.get('group') || '默认图层'),
        locked: Boolean(feature.get('locked')),
        isPoint,
        isLine,
        isPolygon,
        isSpecialMarker,
        isMeteorological,
        isFront,
        isDirectional,
        meteoType,
        isTextBox: false,
        geometryType: geomType,
        areaKm2,
        lengthKm,
        pointCount: rawPts.length,
        hasAnnotation,
        strokeColor,
        fillColor,
      };
    });

    const textBoxes = map
      .getOverlays()
      .getArray()
      .filter(
        (ov): ov is InstanceType<typeof Geometry.PlotTextBox> =>
          ov instanceof Geometry.PlotTextBox && ov.parent === plot,
      )
      .map((ov): StudioFeatureSummary => {
        const val = String(ov.getValue() || '').trim();
        return {
          id: String(ov.getId() ?? ''),
          plotType: PlotTypes.TEXTAREA,
          label: '态势文本框',
          name: val ? `文本：${val.slice(0, 14)}` : '空白文本框',
          group: '文本注记',
          locked: false,
          isPoint: true,
          isLine: false,
          isPolygon: false,
          isSpecialMarker: false,
          isMeteorological: false,
          isFront: false,
          isDirectional: false,
          meteoType: null,
          isTextBox: true,
          geometryType: 'PlotText',
          areaKm2: 0,
          lengthKm: 0,
          pointCount: 1,
          hasAnnotation: false,
          strokeColor: '#0f172a',
          fillColor: '#ffffff',
        };
      });

    featuresList.value = [...vectorItems, ...textBoxes];
    syncHistoryAndSelection();
  }

  function syncInspectorDraft() {
    const plot = plotRef.value;
    if (!plot || selectedIds.value.length !== 1) return;
    const f = plot.store.get(selectedIds.value[0]);
    if (!f) return;
    inspectorDraft.name = String(f.get('name') || '');
    inspectorDraft.group = String(f.get('group') || '');
    const annotation = f.get('annotation') as PlotAnnotation | undefined;
    const rawStyle = f.getStyle();
    const firstStyle = Array.isArray(rawStyle) ? rawStyle[0] : rawStyle;
    const resolvedStyle = firstStyle instanceof Style ? firstStyle : null;
    const strokeObj = resolvedStyle?.getStroke();
    const fillObj = resolvedStyle?.getFill();
    inspectorDraft.strokeColor = toHexColor(
      annotation?.color || strokeObj?.getColor(),
      '#2563eb',
    );
    inspectorDraft.strokeWidth = Number(strokeObj?.getWidth() || 2);
    inspectorDraft.fillColor = String(fillObj?.getColor() || 'rgba(37, 99, 235, 0.24)');
    const dash = strokeObj?.getLineDash();
    inspectorDraft.dashed = Array.isArray(dash) && dash.length > 0;
    inspectorDraft.annotationText = String(annotation?.text ?? '');

    const geom = f.getGeometry() as unknown as { getPoints?: () => Coordinate[]; get?: (k: string) => any } | undefined;
    const shapeParams = readFeatureShapeParams(f);
    const defaultMarkerColors: Record<string, string> = {
      Marker: '#ef4444',
      Favorite: shapeParams.variant === 'heart' ? '#e11d48' : '#f59e0b',
      WarningMarker: '#ea580c',
      TargetMarker: '#2563eb',
      FlagMarker: '#059669',
      Pennant: '#2563eb',
    };
    const pType = String(f.get('plotType') || '');
    inspectorDraft.markerColor = toHexColor(shapeParams.color, defaultMarkerColors[pType] || '#ef4444');
    inspectorDraft.markerLabel = String(shapeParams.label ?? '');
    inspectorDraft.markerScale = Number(shapeParams.scale || 1);
    inspectorDraft.markerVariant = shapeParams.variant === 'heart' ? 'heart' : 'star';

    if (isMeteorologicalType(pType)) {
      const mp = shapeParams as MeteorologicalParams;
      const theme = DEFAULT_METEOROLOGICAL_THEME[pType];
      inspectorDraft.meteoSymbolSide = mp.symbolSide === 'right' ? 'right' : 'left';
      inspectorDraft.meteoFlowDirection = mp.flowDirection === 'reverse' ? 'reverse' : 'forward';
      inspectorDraft.meteoPhase = mp.phase === 1 ? 1 : 0;
      inspectorDraft.meteoSymbolSpacingPx =
        typeof mp.symbolSpacingPx === 'number' && Number.isFinite(mp.symbolSpacingPx)
          ? mp.symbolSpacingPx
          : (theme.symbolSpacingPx ?? 38);
      inspectorDraft.meteoLinePattern = mp.linePattern ?? '';
      inspectorDraft.meteoColor = toHexColor(mp.color, theme.color);
      inspectorDraft.meteoLabel = typeof mp.label === 'string' ? mp.label : '';
      inspectorDraft.meteoShowLabel = mp.showLabel !== false;
      inspectorDraft.meteoLevel =
        typeof mp.level === 'number' && Number.isFinite(mp.level) ? String(mp.level) : '';
      inspectorDraft.meteoLevelType = mp.levelType ?? '';
      inspectorDraft.meteoValue =
        typeof mp.value === 'number' && Number.isFinite(mp.value) ? String(mp.value) : '';
      inspectorDraft.meteoUnit = typeof mp.unit === 'string' ? mp.unit : '';
      inspectorDraft.meteoIntensity =
        mp.intensity !== undefined && mp.intensity !== null ? String(mp.intensity) : '';
      inspectorDraft.meteoStatus = mp.status ?? '';
      inspectorDraft.meteoValidTime = typeof mp.validTime === 'string' ? mp.validTime : '';
      inspectorDraft.meteoShowConvergenceCue = mp.showConvergenceCue !== false;
      inspectorDraft.meteoShowDecorations = mp.showDecorations !== false;
    }

    const pts = typeof geom?.getPoints === 'function' ? geom.getPoints() : [];
    inspectorDraft.pointsJson = JSON.stringify(pts.map((p) => [Math.round(p[0]), Math.round(p[1])]));
    if (pts.length >= 2) {
      const [[x, y], [u, v]] = pts;
      inspectorDraft.polarLength = Math.hypot(u - x, v - y).toFixed(1);
      inspectorDraft.polarAngle = ((Math.atan2(v - y, u - x) * 180) / Math.PI).toFixed(1);
    } else {
      inspectorDraft.polarLength = '0';
      inspectorDraft.polarAngle = '0';
    }
  }

  function updateDrawLiveStats() {
    const plot = plotRef.value;
    if (!plot || !plot.plotDraw.isDrawing()) {
      confirmedDrawPoints.value = 0;
      drawMeasureText.value = '';
      return;
    }
    const shape = plot.plotDraw.plot;
    const confirmed = plot.plotDraw.points ?? [];
    confirmedDrawPoints.value =
      plot.plotDraw.plotType === PlotTypes.TEXTAREA
        ? confirmedDrawPoints.value
        : confirmed.length;

    const previewPts = shape?.getPoints?.() ?? confirmed;
    if (previewPts.length >= 2) {
      const lonLatPts = previewPts.map((c) => toLonLat(c) as Coordinate);
      const distKm = measurePath(lonLatPts, true) / 1000;
      if (shape instanceof PolygonGeom) {
        const areaKm2 = Math.abs(getArea(shape)) / 1_000_000;
        drawMeasureText.value = `周长约 ${distKm.toFixed(2)} km · 面积约 ${areaKm2.toFixed(2)} km²`;
      } else {
        drawMeasureText.value = `当前路径长度 ${distKm.toFixed(2)} km`;
      }
    } else if (previewPts.length === 1) {
      const [lon, lat] = toLonLat(previewPts[0]);
      drawMeasureText.value = `起点 ${lon.toFixed(4)}°, ${lat.toFixed(4)}°`;
    } else {
      drawMeasureText.value = '';
    }
  }

  function applyEditSettings() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotEdit.controlPointRenderer = drawOptions.editRenderer;
    plot.plotEdit.vertexTools = drawOptions.vertexTools;
    plot.plotEdit.snap = drawOptions.snapEnabled
      ? {
          vertex: drawOptions.snapVertex,
          edge: drawOptions.snapEdge,
          midpoint: drawOptions.snapMidpoint,
        }
      : undefined;
  }

  function mountEditControl() {
    const plot = plotRef.value;
    if (!plot) return;
    editControlRef.value?.destroy();
    editControlRef.value = plot.attachEditControl({
      selectionMode: selectionMode.value,
      color: constraintsEnabled.value ? '#ea580c' : undefined,
      size: constraintsEnabled.value ? 40 : undefined,
      rotationRange: constraintsEnabled.value ? [-45, 45] : undefined,
      sizeRange: constraintsEnabled.value ? [32, 600] : undefined,
      scaleAxis: constraintsEnabled.value ? 'x' : 'both',
      onEvent: (event: EditControlEvent) => {
        lastControlEvent.value =
          event.type + ' · ' + event.features.length + (event.type === 'selectionChange' ? '' : ' · ' + event.value.toFixed(2));
        syncHistoryAndSelection();
      },
      onStatus: (text: string) => {
        if (text) liveMessage.value = text;
      },
      onSelection: () => {
        syncHistoryAndSelection();
      },
      onReset: () => {
        boxSelectActive.value = false;
        syncFeatures();
      },
    });
    editControlMounted.value = true;
  }

  function toggleEditControlMount() {
    if (editControlRef.value) {
      editControlRef.value.destroy();
      editControlRef.value = null;
      editControlMounted.value = false;
      boxSelectActive.value = false;
      liveMessage.value = '已卸载旋转/框选编辑控件。';
    } else {
      mountEditControl();
      liveMessage.value = '已重新挂载旋转/框选编辑控件。';
    }
  }

  function setSelectionMode(mode: 'extent' | 'intersects' | 'contains') {
    selectionMode.value = mode;
    if (editControlMounted.value) {
      mountEditControl();
    }
    liveMessage.value = `框选策略已切换为「${{ extent: '范围框选', intersects: '精确相交', contains: '完全包含' }[mode]}」。`;
  }

  function toggleConstraints() {
    constraintsEnabled.value = !constraintsEnabled.value;
    if (editControlMounted.value) {
      mountEditControl();
    }
    liveMessage.value = constraintsEnabled.value
      ? '已启用变换约束（旋转限 ±45°、仅 X 轴缩放）。'
      : '已解除自由变换约束。';
  }

  function startBoxSelect() {
    const plot = plotRef.value;
    if (!plot) return;
    if (!editControlRef.value) mountEditControl();
    activeToolId.value = null;
    activeAnnotationKind.value = null;
    drawingSubMode.value = 'none';
    plot.plotDraw.deactivate();
    plot.plotEdit.deactivate();
    editControlRef.value?.start();
    boxSelectActive.value = true;
    liveMessage.value = '已开启框选模式，在地图上拖框选取多个要素。';
  }

  function exitBoxSelect() {
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    liveMessage.value = '已退出框选模式。';
  }

  function buildDrawSnap() {
    return drawOptions.snapEnabled
      ? {
          vertex: drawOptions.snapVertex,
          edge: drawOptions.snapEdge,
          midpoint: drawOptions.snapMidpoint,
          closure: true,
        }
      : undefined;
  }

  function buildToolParams(tool: PlotToolDefinition) {
    const params: Record<string, unknown> = {
      showVertices: drawOptions.showVertices,
      showAnchor: drawOptions.showAnchor,
    };
    if (!tool.behaviors?.includes('grid')) {
      const snap = buildDrawSnap();
      if (snap) params.snap = snap;
    }
    if (tool.id === 'FreeHandLine' || tool.id === 'FreePolygon') {
      params.drawMethod = 'drag';
    } else if (tool.supportsDrag && tool.maxPoints === 2 && tool.drawType !== PlotTypes.TEXTAREA) {
      params.drawMethod = 'auto';
    }
    if (tool.behaviors?.length) {
      params.behaviors = [...tool.behaviors];
    }
    if (tool.markerKind) {
      params.params = {
        color: markerPreset.color,
        scale: markerPreset.scale,
        label: markerPreset.label,
        ...(tool.markerKind === 'Favorite' ? { variant: tool.variant ?? markerPreset.variant } : {}),
      };
    } else if (tool.paramPreset === 'sides') {
      params.params = { sides: extParams.sides };
    } else if (tool.paramPreset === 'annulus') {
      params.params = { innerRatio: extParams.innerRadiusRatio };
    } else if (tool.paramPreset === 'rounded') {
      params.params = { cornerRatio: extParams.cornerRadiusRatio };
    } else if (tool.paramPreset === 'star') {
      params.params = { points: extParams.starPoints, innerRatio: extParams.innerRadiusRatio };
    }
    return params;
  }

  function activateTool(toolId: string) {
    const plot = plotRef.value;
    const tool = TOOL_BY_ID.get(toolId);
    if (!plot || !tool) return;
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    plot.plotDraw.options.isClear = false;
    pendingSplitTargetId.value = null;
    plot.plotEdit.deactivate();
    plot.store.select([]);
    activeAnnotationKind.value = null;
    drawingSubMode.value = 'none';
    activeToolId.value = tool.id;
    confirmedDrawPoints.value = 0;
    drawMeasureText.value = '';
    if (tool.markerKind) {
      if (tool.defaultColor) markerPreset.color = tool.defaultColor;
      if (tool.variant) markerPreset.variant = tool.variant;
    }
    plot.plotDraw.activate(tool.drawType as PlotTypes, buildToolParams(tool));
    liveMessage.value = `已激活「${tool.label}」：${tool.guideHint}`;
    mapRef.value?.getTargetElement()?.focus({ preventScroll: true });
  }

  function activateAnnotation(kind: AnnotationKind) {
    const plot = plotRef.value;
    const ann = ANNOTATION_CATALOG.find((item) => item.kind === kind);
    if (!plot || !ann) return;
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    plot.plotDraw.options.isClear = false;
    pendingSplitTargetId.value = null;
    plot.plotEdit.deactivate();
    plot.store.select([]);
    activeToolId.value = null;
    drawingSubMode.value = 'none';
    activeAnnotationKind.value = kind;
    confirmedDrawPoints.value = 0;
    drawMeasureText.value = '';
    plot.plotDraw.activate(ann.drawType, {
      showVertices: drawOptions.showVertices,
      showAnchor: drawOptions.showAnchor,
      snap: buildDrawSnap(),
      annotation: {
        kind,
        text: kind === 'dimension' ? 'm' : extParams.annotationText || ann.defaultText,
        color: extParams.annotationColor,
      },
    });
    liveMessage.value = `已激活「${ann.label}」：${ann.guideHint}`;
    mapRef.value?.getTargetElement()?.focus({ preventScroll: true });
  }

  function startDrawHole() {
    const plot = plotRef.value;
    const target = selectedFeatures.value[0];
    if (!plot || !target) {
      liveMessage.value = '请先单击选择一个未锁定的多边形，再执行挖孔。';
      return false;
    }
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    plot.plotDraw.options.isClear = false;
    pendingSplitTargetId.value = null;
    const started = plot.plotDraw.drawHole(target, {
      showVertices: drawOptions.showVertices,
      showAnchor: drawOptions.showAnchor,
      snap: buildDrawSnap(),
    });
    if (!started) {
      liveMessage.value = '所选要素当前不支持挖孔（请确保是未锁定的多边形）。';
      return false;
    }
    activeToolId.value = null;
    activeAnnotationKind.value = null;
    drawingSubMode.value = 'hole';
    confirmedDrawPoints.value = 0;
    liveMessage.value = '进入挖孔模式：在选中多边形内部点击围合孔洞区域，双击完成。';
    return true;
  }

  function startAppendPart() {
    const plot = plotRef.value;
    const target = selectedFeatures.value[0];
    if (!plot || !target) {
      liveMessage.value = '请先单击选择一个未锁定的线或面要素，再追加部件。';
      return false;
    }
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    plot.plotDraw.options.isClear = false;
    pendingSplitTargetId.value = null;
    const started = plot.plotDraw.appendPart(target, {
      showVertices: drawOptions.showVertices,
      showAnchor: drawOptions.showAnchor,
      snap: buildDrawSnap(),
    });
    if (!started) {
      liveMessage.value = '所选要素不支持追加部件（请解除锁定或选择线/面要素）。';
      return false;
    }
    activeToolId.value = null;
    activeAnnotationKind.value = null;
    drawingSubMode.value = 'part';
    confirmedDrawPoints.value = 0;
    liveMessage.value = '进入追加部件模式：绘制新部件后双击，自动合并到当前要素。';
    return true;
  }

  function startSplitByLine(kind: 'line' | 'polygon') {
    const plot = plotRef.value;
    const target = selectedFeatures.value.find((f) => {
      const t = f.getGeometry()?.getType();
      return !f.get('locked') && (kind === 'line' ? t === 'LineString' || t === 'MultiLineString' : t === 'Polygon' || t === 'MultiPolygon');
    });
    if (!plot || !target || target.getId() === undefined) {
      liveMessage.value = kind === 'line' ? '请先选中一条未锁定的线要素。' : '请先选中一个未锁定的面要素。';
      return false;
    }
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    plot.plotEdit.deactivate();
    pendingSplitTargetId.value = String(target.getId());
    activeToolId.value = null;
    activeAnnotationKind.value = null;
    drawingSubMode.value = kind === 'line' ? 'split-line' : 'split-polygon';
    confirmedDrawPoints.value = 0;
    drawMeasureText.value = '';
    plot.plotDraw.options.isClear = true;
    plot.plotDraw.activate(PlotTypes.POLYLINE, {
      showVertices: drawOptions.showVertices,
      showAnchor: drawOptions.showAnchor,
      snap: buildDrawSnap(),
      style: new Style({
        stroke: new Stroke({ color: '#f97316', width: 2.5, lineDash: [6, 4] }),
      }),
    });
    liveMessage.value =
      kind === 'line'
        ? '画线拆线模式：在地图绘制一条穿过目标线的切割线，双击完成拆分。'
        : '画线拆面模式：在地图绘制一条从外部穿透目标多边形至另一侧的切割线，双击完成拆分。';
    mapRef.value?.getTargetElement()?.focus({ preventScroll: true });
    return true;
  }

  function finishDrawing() {
    const plot = plotRef.value;
    if (!plot || !plot.plotDraw.isDrawing()) return;
    plot.plotDraw.finish();
  }

  function undoDrawingPoint() {
    const plot = plotRef.value;
    if (!plot || !plot.plotDraw.isDrawing()) return;
    plot.plotDraw.undo();
    updateDrawLiveStats();
  }

  function redoDrawingPoint() {
    const plot = plotRef.value;
    if (!plot || !plot.plotDraw.isDrawing()) return;
    plot.plotDraw.redo();
    updateDrawLiveStats();
  }

  function cancelActiveMode() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotDraw.options.isClear = false;
    pendingSplitTargetId.value = null;
    if (plot.plotDraw.isDrawing()) {
      plot.plotDraw.cancel();
    }
    activeToolId.value = null;
    activeAnnotationKind.value = null;
    drawingSubMode.value = 'none';
    confirmedDrawPoints.value = 0;
    drawMeasureText.value = '';
    if (boxSelectActive.value) {
      exitBoxSelect();
    }
    plot.history.cancelEdit();
    plot.plotEdit.deactivate();
    plot.store.select([]);
    syncFeatures();
    liveMessage.value = '已取消当前操作并回到待命状态。';
  }

  function loadScenario(id: ScenarioPreset['id'], resetView = true) {
    const plot = plotRef.value;
    const map = mapRef.value;
    const preset = SCENARIO_PRESETS.find((item) => item.id === id);
    if (!plot || !map || !preset) return;
    cancelActiveMode();
    plot.plotUtils.removeAllFeatures();
    if (preset.scene.features.length > 0) {
      plot.importScene(preset.scene);
    }
    plot.history.clear();
    activeScenarioId.value = id;
    if (resetView) {
      map.getView().animate({
        center: fromLonLat(preset.centerLonLat),
        zoom: preset.zoom,
        duration: 280,
      });
    }
    syncFeatures();
    liveMessage.value = `已加载场景「${preset.name}」，共 ${preset.scene.features.length} 个态势要素。`;
  }

  function selectFeatureById(id: string, focusFeature = false) {
    const plot = plotRef.value;
    const map = mapRef.value;
    if (!plot || !map) return;
    const textBox = map
      .getOverlays()
      .getArray()
      .find(
        (ov): ov is InstanceType<typeof Geometry.PlotTextBox> =>
          ov instanceof Geometry.PlotTextBox && ov.parent === plot && String(ov.getId()) === id,
      );
    if (textBox) {
      const pos = textBox.getPosition();
      if (pos && focusFeature) {
        map.getView().animate({ center: pos, zoom: Math.max(map.getView().getZoom() || 11, 13), duration: 260 });
      }
      liveMessage.value = `已定位文本框「${textBox.getValue() || '空白文本框'}」，可直接双击/输入编辑或拖动移动。`;
      return;
    }
    const f = plot.store.get(id);
    if (!f) return;
    editControlRef.value?.clear();
    boxSelectActive.value = false;
    activeToolId.value = null;
    activeAnnotationKind.value = null;
    drawingSubMode.value = 'none';
    plot.plotDraw.deactivate();
    plot.store.select([f]);
    if (!f.get('locked')) {
      plot.plotEdit.activate(f);
    } else {
      plot.plotEdit.deactivate();
    }
    if (focusFeature) {
      const extent = f.getGeometry()?.getExtent();
      if (extent) {
        map.getView().fit(extent, { duration: 260, padding: [70, 70, 70, 70], maxZoom: 14 });
      }
    }
    syncHistoryAndSelection();
    liveMessage.value = `已选中「${f.get('name') || resolveToolLabel(String(f.get('plotType') || ''))}」。`;
  }

  function toggleLockById(id: string) {
    const plot = plotRef.value;
    if (!plot) return;
    const f = plot.store.get(id);
    if (!f) return;
    const next = !f.get('locked');
    plot.store.update(id, { locked: next });
    if (next && plot.plotEdit.activePlot === f) {
      plot.plotEdit.deactivate();
    }
    syncFeatures();
    liveMessage.value = next ? '已锁定要素，防止误拖拽或删除。' : '已解锁要素。';
  }

  function toggleFirstVertexLock() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f) return;
    const id = f.getId();
    if (id === undefined) return;
    const prior: number[] = f.get('lockedVertices') || [];
    const hasZero = prior.includes(0);
    const next = hasZero ? prior.filter((idx) => idx !== 0) : [...prior, 0];
    plot.store.update(id, { lockedVertices: next });
    syncFeatures();
    liveMessage.value = hasZero ? '已解除首控制点锁定。' : '已锁定首控制点（[0]），其余节点仍可编辑。';
  }

  function removeFeatureById(id: string) {
    const plot = plotRef.value;
    const map = mapRef.value;
    if (!plot || !map) return;
    const textBox = map
      .getOverlays()
      .getArray()
      .find(
        (ov): ov is InstanceType<typeof Geometry.PlotTextBox> =>
          ov instanceof Geometry.PlotTextBox && ov.parent === plot && String(ov.getId()) === id,
      );
    if (textBox) {
      textBox.recordPresence(false);
      map.removeOverlay(textBox);
      textBox.dispose();
      syncFeatures();
      liveMessage.value = '已删除文本框。';
      return;
    }
    const f = plot.store.get(id);
    if (!f || f.get('locked')) {
      liveMessage.value = '该要素已锁定，解锁后方可删除。';
      return;
    }
    if (plot.plotEdit.activePlot === f) {
      plot.plotEdit.deactivate();
    }
    plot.store.remove(id);
    syncFeatures();
    liveMessage.value = '已删除要素。';
  }

  function applyInspectorMetadata() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const id = f.getId();
    if (id === undefined) return;
    const patch: Record<string, unknown> = {
      name: inspectorDraft.name,
      group: inspectorDraft.group,
    };
    const existingAnnotation = f.get('annotation') as PlotAnnotation | undefined;
    let nextAnnotation: PlotAnnotation | undefined;
    if (existingAnnotation) {
      nextAnnotation = {
        ...existingAnnotation,
        text: inspectorDraft.annotationText,
        color: inspectorDraft.strokeColor,
      };
      patch.annotation = nextAnnotation;
    }
    plot.store.update(id, patch);
    if (nextAnnotation) {
      plot.store.setStyle(f, buildAnnotationStyle(nextAnnotation));
    }
    syncFeatures();
    liveMessage.value = '属性与元数据已保存。';
  }

  function applyInspectorStyle() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const plotType = String(f.get('plotType') || '');
    if (isMeteorologicalType(plotType) || f.get('managedStyle') || f.get('markerManagedStyle')) {
      liveMessage.value = '气象/托管样式要素请通过专属属性区修改参数，不支持通用静态样式覆盖。';
      return;
    }
    const id = f.getId();
    const existingAnnotation = f.get('annotation') as PlotAnnotation | undefined;
    if (existingAnnotation && id !== undefined) {
      const nextAnnotation: PlotAnnotation = {
        ...existingAnnotation,
        text: inspectorDraft.annotationText,
        color: inspectorDraft.strokeColor,
      };
      plot.store.update(id, { annotation: nextAnnotation });
      plot.store.setStyle(f, buildAnnotationStyle(nextAnnotation), 150);
      syncFeatures();
      liveMessage.value = '已应用矢量注记样式。';
      return;
    }

    const width = Math.max(1, Math.min(10, Number(inspectorDraft.strokeWidth) || 2));
    const stroke = new Stroke({
      color: inspectorDraft.strokeColor,
      width,
      lineDash: inspectorDraft.dashed ? [8, 5] : undefined,
    });
    const fill = new Fill({ color: inspectorDraft.fillColor });
    const isPoint = f.getGeometry()?.getType() === 'Point';
    plot.store.setStyle(
      f,
      new Style({
        stroke,
        fill,
        image: isPoint
          ? new CircleStyle({
              radius: Math.max(5, width * 3),
              fill,
              stroke,
            })
          : undefined,
      }),
      150,
    );
    syncFeatures();
    liveMessage.value = '已应用要素样式。';
  }

  function applyInspectorMarker() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const geom = f.getGeometry() as unknown as {
      getPlotType?: () => string;
      get?: (k: string) => any;
      set?: (k: string, v: unknown) => void;
    };
    const plotType = String(geom?.getPlotType?.() || f.get('plotType') || 'Marker');
    const prevRaw = geom?.get?.('params');
    const prevParams = { ...(prevRaw?.params || {}) };
    const nextParams: Record<string, unknown> = {
      ...prevParams,
      color: inspectorDraft.markerColor,
      label: inspectorDraft.markerLabel,
      scale: Math.max(0.5, Math.min(2.5, Number(inspectorDraft.markerScale) || 1)),
      ...(plotType === 'Favorite' ? { variant: inspectorDraft.markerVariant } : {}),
    };
    const prevStyle = f.getStyle();
    const nextStyle = createMarkerStyle(plotType, nextParams);
    const apply = (params: Record<string, unknown>, style: ReturnType<Feature['getStyle']>) => {
      geom?.set?.('params', { ...(prevRaw || {}), params });
      f.set('markerManagedStyle', true);
      f.setStyle(style);
      syncFeatures();
    };
    plot.history.record({
      undo: () => apply(prevParams, prevStyle),
      redo: () => apply(nextParams, nextStyle),
    });
    apply(nextParams, nextStyle);
    liveMessage.value = '已更新特殊标记外观与标注文本。';
  }

  function applyInspectorMeteorology() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const id = f.getId();
    const plotType = String(f.get('plotType') || '');
    if (id === undefined || !isMeteorologicalType(plotType)) return;

    const theme = DEFAULT_METEOROLOGICAL_THEME[plotType];
    const patch: Partial<MeteorologicalParams> = {};

    const isFront = FRONT_TYPE_SET.has(plotType);
    const isDirectional = DIRECTIONAL_TYPE_SET.has(plotType);
    const hasPhase = plotType === 'StationaryFront' || plotType === 'OccludedFront';
    const hasSpacing =
      isFront || isDirectional || plotType === 'ShearLine' || plotType === 'ConvergenceLine';
    const hasLinePattern =
      plotType === 'RidgeAxis' ||
      plotType === 'TroughAxis' ||
      plotType === 'ShearLine' ||
      plotType === 'SquallLine';

    if (hasPhase) {
      patch.phase = inspectorDraft.meteoPhase === 1 ? 1 : 0;
    }
    if (hasSpacing) {
      const spacing = Number(inspectorDraft.meteoSymbolSpacingPx);
      if (Number.isFinite(spacing) && spacing > 0) {
        patch.symbolSpacingPx = Math.max(16, Math.min(160, Math.round(spacing)));
      }
    }
    if (hasLinePattern) {
      patch.linePattern = inspectorDraft.meteoLinePattern || undefined;
    }
    if (plotType === 'ConvergenceLine') {
      patch.showConvergenceCue = Boolean(inspectorDraft.meteoShowConvergenceCue);
    }
    if (plotType === 'ThunderstormArea') {
      patch.showDecorations = Boolean(inspectorDraft.meteoShowDecorations);
      const intensityText = inspectorDraft.meteoIntensity.trim();
      patch.intensity = intensityText ? intensityText : undefined;
    }

    const normalizedColor = toHexColor(inspectorDraft.meteoColor, theme.color).toLowerCase();
    patch.color = normalizedColor === theme.color.toLowerCase() ? undefined : normalizedColor;

    const labelText = inspectorDraft.meteoLabel.trim();
    patch.label = labelText ? labelText : undefined;
    patch.showLabel = Boolean(inspectorDraft.meteoShowLabel);

    const levelStr = String(inspectorDraft.meteoLevel ?? '').trim();
    const parsedLevel = levelStr === '' ? Number.NaN : Number(levelStr);
    patch.level = Number.isFinite(parsedLevel) ? parsedLevel : undefined;
    patch.levelType = inspectorDraft.meteoLevelType || undefined;

    if (plotType === 'JetAxis') {
      const valStr = String(inspectorDraft.meteoValue ?? '').trim();
      const parsedVal = valStr === '' ? Number.NaN : Number(valStr);
      patch.value = Number.isFinite(parsedVal) ? parsedVal : undefined;
      const unitText = inspectorDraft.meteoUnit.trim();
      patch.unit = unitText ? unitText : undefined;
    }

    patch.status = inspectorDraft.meteoStatus || undefined;
    const validTimeText = inspectorDraft.meteoValidTime.trim();
    patch.validTime = validTimeText ? validTimeText : undefined;

    const ok = updateMeteorologicalParams(plot, id, patch);
    syncFeatures();
    liveMessage.value = ok ? '已更新气象标绘参数并实时重绘。' : '气象参数未能更新（要素可能已锁定）。';
  }

  function flipSelectedFrontSide() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const id = f.getId();
    if (id === undefined) return;
    const ok = flipMeteorologicalSide(plot, id);
    syncFeatures();
    if (ok) {
      const nextSide = inspectorDraft.meteoSymbolSide === 'right' ? '右侧' : '左侧';
      const plotType = String(f.get('plotType') || '');
      liveMessage.value =
        plotType === 'StationaryFront'
          ? `静止锋暖锋半圆侧已切换至${nextSide}（冷锋三角已同步至对侧，支持撤销）。`
          : `锋面符号侧已翻转至${nextSide}（支持撤销）。`;
    } else {
      liveMessage.value = '当前要素不支持翻转符号侧或已锁定。';
    }
  }

  function reverseSelectedFlowDirection() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const id = f.getId();
    if (id === undefined) return;
    const ok = reverseMeteorologicalDirection(plot, id);
    syncFeatures();
    if (ok) {
      const nextDir = inspectorDraft.meteoFlowDirection === 'reverse' ? '反向' : '正向';
      liveMessage.value = `流向箭头已切换为${nextDir}（控制点顺序保持不变，支持撤销）。`;
    } else {
      liveMessage.value = '当前要素不支持反向流向或已锁定。';
    }
  }

  function applyControlPointsJson() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    try {
      const parsed = JSON.parse(inspectorDraft.pointsJson);
      if (
        !Array.isArray(parsed) ||
        !parsed.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))
      ) {
        liveMessage.value = '坐标格式无效：请传入 [[x, y], ...] 二维数值数组。';
        return;
      }
      plot.store.select([]);
      plot.plotEdit.activate(f);
      if (!plot.plotEdit.setControlPoints(parsed as Coordinate[])) {
        liveMessage.value = '控制点数量或锁定规则限制，未能应用。';
        return;
      }
      syncFeatures();
      liveMessage.value = '已精确更新要素控制点坐标。';
    } catch {
      liveMessage.value = 'JSON 解析失败，请检查括号与逗号格式。';
    }
  }

  function applyPolarAdjustment() {
    const plot = plotRef.value;
    const f = selectedFeatures.value[0];
    if (!plot || !f || f.get('locked')) return;
    const geom = f.getGeometry() as unknown as { getPoints?: () => Coordinate[] } | undefined;
    const pts = typeof geom?.getPoints === 'function' ? geom.getPoints() : [];
    if (pts.length < 2) {
      liveMessage.value = '当前要素至少需要 2 个控制点才可使用极坐标微调。';
      return;
    }
    const distance = Number(inspectorDraft.polarLength);
    const angleRad = (Number(inspectorDraft.polarAngle) * Math.PI) / 180;
    if (!(distance > 0) || !Number.isFinite(angleRad)) {
      liveMessage.value = '请输入大于 0 的长度与有效角度。';
      return;
    }
    const [x, y] = pts[0];
    const nextPts: Coordinate[] = [
      pts[0],
      [x + distance * Math.cos(angleRad), y + distance * Math.sin(angleRad)],
      ...pts.slice(2),
    ];
    plot.store.select([]);
    plot.plotEdit.activate(f);
    if (!plot.plotEdit.setControlPoints(nextPts)) {
      liveMessage.value = '极坐标控制点更新失败。';
      return;
    }
    syncFeatures();
    liveMessage.value = '已按极坐标更新首段方向与长度。';
  }

  function checkSelectedSelfIntersections() {
    const f = selectedFeatures.value[0];
    if (f && isMeteorologicalType(String(f.get('plotType') || ''))) {
      const hasSelf = hasMeteorologicalSelfIntersection(f);
      lastSelfIntersectionResult.value = hasSelf
        ? '检测到气象曲线/区域存在自相交（软提示，可继续编辑调整）'
        : '气象曲线/区域拓扑洁净（0 处自相交）';
      liveMessage.value = lastSelfIntersectionResult.value;
      return;
    }
    const g = f?.getGeometry();
    if (!g || (g.getType() !== 'Polygon' && g.getType() !== 'LineString')) {
      lastSelfIntersectionResult.value = '请先选中单个单折线或单多边形要素。';
      liveMessage.value = lastSelfIntersectionResult.value;
      return;
    }
    const path =
      g instanceof PolygonGeom
        ? g.getCoordinates()[0]
        : (g as LineStringGeom).getCoordinates();
    const pairs = selfIntersections(path as Coordinate[]).length;
    lastSelfIntersectionResult.value = pairs === 0 ? '几何拓扑洁净（0 处自相交）' : `检测到 ${pairs} 对自相交线段`;
    liveMessage.value = lastSelfIntersectionResult.value;
  }

  function runUndo() {
    const plot = plotRef.value;
    if (!plot) return;
    const prevSelectedId = selectedIds.value.length === 1 ? selectedIds.value[0] : null;
    editControlRef.value?.clear();
    const ok = plot.history.undo();
    if (ok && prevSelectedId) {
      const stillExists = plot.store.get(prevSelectedId);
      if (stillExists) {
        plot.store.select([stillExists]);
        if (!stillExists.get('locked')) {
          plot.plotEdit.activate(stillExists);
        }
      }
    }
    syncFeatures();
    liveMessage.value = ok ? '已撤销上一步操作。' : '没有可撤销的历史记录。';
  }

  function runRedo() {
    const plot = plotRef.value;
    if (!plot) return;
    const prevSelectedId = selectedIds.value.length === 1 ? selectedIds.value[0] : null;
    editControlRef.value?.clear();
    const ok = plot.history.redo();
    if (ok && prevSelectedId) {
      const stillExists = plot.store.get(prevSelectedId);
      if (stillExists) {
        plot.store.select([stillExists]);
        if (!stillExists.get('locked')) {
          plot.plotEdit.activate(stillExists);
        }
      }
    }
    syncFeatures();
    liveMessage.value = ok ? '已重做操作。' : '没有可重做的历史记录。';
  }

  function beginHistoryTransaction() {
    const plot = plotRef.value;
    if (!plot) return;
    const ok = plot.history.beginEdit();
    syncHistoryAndSelection();
    liveMessage.value = ok ? '已开启编辑事务，后续多个变动可一键提交或回滚。' : '事务已处于开启状态。';
  }

  function commitHistoryTransaction() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotEdit.deactivate();
    const ok = plot.history.commitEdit();
    syncFeatures();
    liveMessage.value = ok ? '已提交事务为一条撤销记录。' : '当前没有待提交事务。';
  }

  function rollbackHistoryTransaction() {
    const plot = plotRef.value;
    if (!plot) return;
    const ok = plot.history.cancelEdit();
    syncFeatures();
    liveMessage.value = ok ? '已回滚事务内的全部变更。' : '没有可回滚的事务。';
  }

  function runWorkflowCommand(
    action: 'selectAll' | 'clearSelect' | 'copy' | 'paste' | 'duplicate' | 'remove' | 'nudgeUp' | 'nudgeDown' | 'nudgeLeft' | 'nudgeRight' | 'alignLeft' | 'alignCenter' | 'alignTop' | 'distributeX' | 'distributeY',
  ) {
    const wf = workflowRef.value;
    const plot = plotRef.value;
    if (!wf || !plot) return;

    let result: number | boolean = false;
    switch (action) {
      case 'selectAll':
        result = wf.select('all');
        break;
      case 'clearSelect':
        editControlRef.value?.clear();
        plot.plotEdit.deactivate();
        plot.store.select([]);
        result = true;
        break;
      case 'copy':
        result = wf.copy();
        liveMessage.value = result ? `已复制 ${result} 个要素到工作台剪贴板。` : '请先选中要复制的要素。';
        syncHistoryAndSelection();
        return;
      case 'paste':
        result = wf.paste();
        break;
      case 'duplicate':
        result = wf.duplicate();
        break;
      case 'remove':
        result = wf.remove();
        break;
      case 'nudgeUp':
        result = wf.nudge(0, -10);
        break;
      case 'nudgeDown':
        result = wf.nudge(0, 10);
        break;
      case 'nudgeLeft':
        result = wf.nudge(-10, 0);
        break;
      case 'nudgeRight':
        result = wf.nudge(10, 0);
        break;
      case 'alignLeft':
        result = wf.arrange('left');
        break;
      case 'alignCenter':
        result = wf.arrange('centerX');
        break;
      case 'alignTop':
        result = wf.arrange('top');
        break;
      case 'distributeX':
        result = wf.arrange('spaceX');
        break;
      case 'distributeY':
        result = wf.arrange('spaceY');
        break;
    }
    syncFeatures();
    liveMessage.value = result ? '工作流批量操作已执行。' : '当前无可操作的选中要素（或已锁定）。';
  }

  const spatialMetrics = computed<SpatialMetricsReport>(() => {
    const plot = plotRef.value;
    // Touch reactive deps so metrics update on geometry edits & selection changes
    void featuresList.value;
    if (!plot) {
      return {
        kind: 'empty',
        featureCount: 0,
        counts: { points: 0, lines: 0, polygons: 0 },
        totalAreaM2: 0,
        totalAreaKm2: 0,
        totalAreaHa: 0,
        holeAreaKm2: 0,
        totalLengthM: 0,
        totalLengthKm: 0,
        straightDistanceM: 0,
        sinuosity: 1,
        bearingDeg: null,
        bearingLabel: '—',
        perimeterM: 0,
        perimeterKm: 0,
        vertexCount: 0,
        partCount: 0,
        holeCount: 0,
        selfIntersectionCount: 0,
        intersectionPoints: [],
      };
    }
    return computeSpatialMetrics(plot, selectedFeatures.value);
  });

  function execSpatialAction<T>(fn: () => T, formatMsg: (result: T) => string) {
    const plot = plotRef.value;
    if (!plot) return;
    try {
      plot.plotEdit.deactivate();
      const result = fn();
      editControlRef.value?.clear();
      boxSelectActive.value = false;
      syncFeatures();
      const selected = plot.store.getSelected();
      if (selected.length === 1 && !selected[0].get('locked')) {
        plot.plotEdit.activate(selected[0]);
      }
      liveMessage.value = formatMsg(result);
    } catch (error) {
      liveMessage.value = error instanceof Error ? error.message : '空间操作失败，请检查所选要素类型或锁定状态。';
    }
  }

  function runPointSpatialOp(action: 'centroid' | 'toLine' | 'toPolygon' | 'interpolate' | 'explode') {
    const plot = plotRef.value;
    if (!plot) return;
    const targets = selectedFeatures.value;
    const opts = { replace: spatialReplaceOriginals.value };
    if (action === 'centroid') {
      execSpatialAction(() => mergePointsToCentroid(plot, targets, opts), () => '已合并为几何中心点。');
    } else if (action === 'toLine') {
      execSpatialAction(() => mergePointsToLine(plot, targets, opts), () => '已按选中顺序连接为折线。');
    } else if (action === 'toPolygon') {
      execSpatialAction(() => mergePointsToPolygon(plot, targets, opts), () => '已生成点集凸包多边形。');
    } else if (action === 'interpolate') {
      execSpatialAction(
        () => interpolatePoints(plot, targets, spatialInterpolateCount.value, { replace: false }),
        (res) => `已在线段间等分生成 ${res.length} 个插值点。`,
      );
    } else if (action === 'explode') {
      execSpatialAction(
        () => explodeToPoints(plot, targets, { replace: false }),
        (res) => `已拆出 ${res.length} 个顶点要素。`,
      );
    }
  }

  function runLineSpatialOp(action: 'splitRatio' | 'splitSegments' | 'mergeConnect' | 'mergeMulti' | 'simplify') {
    const plot = plotRef.value;
    if (!plot) return;
    const targets = selectedFeatures.value;
    const opts = { replace: spatialReplaceOriginals.value };
    if (action === 'splitRatio') {
      if (targets.length !== 1) {
        liveMessage.value = '按比例拆分请先选中恰好 1 条折线要素。';
        return;
      }
      execSpatialAction(
        () => splitLineAtRatio(plot, targets[0], spatialSplitRatio.value, opts),
        () => `已按 ${Math.round(spatialSplitRatio.value * 100)}% 比例拆分为 2 段折线。`,
      );
    } else if (action === 'splitSegments') {
      if (targets.length !== 1) {
        liveMessage.value = '打断为线段请先选中恰好 1 条线要素。';
        return;
      }
      execSpatialAction(
        () => splitLineToSegments(plot, targets[0], opts),
        (res) => `已将线要素打断为 ${res.length} 条独立线段。`,
      );
    } else if (action === 'mergeConnect') {
      execSpatialAction(() => mergeLines(plot, targets, 'connect', opts), () => '已端接合并为单条折线。');
    } else if (action === 'mergeMulti') {
      execSpatialAction(() => mergeLines(plot, targets, 'multi', opts), () => '已合并为复合多线集 (MultiLineString)。');
    } else if (action === 'simplify') {
      if (targets.length !== 1) {
        liveMessage.value = '线抽稀简化请先选中恰好 1 条线要素。';
        return;
      }
      execSpatialAction(
        () => simplifyLine(plot, targets[0], spatialSimplifyTolerance.value, opts),
        () => `已完成线要素抽稀简化（容差 ${spatialSimplifyTolerance.value}m）。`,
      );
    }
  }

  function runPolygonSpatialOp(action: 'explodeParts' | 'toLine') {
    const plot = plotRef.value;
    if (!plot) return;
    const targets = selectedFeatures.value;
    const opts = { replace: spatialReplaceOriginals.value };
    if (action === 'explodeParts') {
      if (targets.length !== 1) {
        liveMessage.value = '拆离部件/孔洞请先选中恰好 1 个多边形或复合面。';
        return;
      }
      execSpatialAction(
        () => explodePolygonParts(plot, targets[0], opts),
        (res) => `已拆离为 ${res.length} 个独立面要素。`,
      );
    } else if (action === 'toLine') {
      execSpatialAction(
        () => polygonToLine(plot, targets, { replace: false }),
        (res) => `已提取 ${res.length} 条面边界线。`,
      );
    }
  }

  function runBufferOp(radius = spatialBufferMeters.value) {
    const plot = plotRef.value;
    if (!plot) return;
    execSpatialAction(
      () => bufferGeometry(plot, selectedFeatures.value, radius, { replace: false }),
      (res) => `已生成 ${res.length} 个缓冲区面（半径 ${radius}m）。`,
    );
  }

  function runCreateBBox() {
    const plot = plotRef.value;
    if (!plot) return;
    execSpatialAction(() => createBoundingBox(plot, selectedFeatures.value), () => '已生成选中要素外接矩形框。');
  }

  function runCreateCentroid() {
    const plot = plotRef.value;
    if (!plot) return;
    execSpatialAction(() => createCentroidPoint(plot, selectedFeatures.value), () => '已生成几何质心标记点。');
  }

  function materializeComputedPoints(coords: Coordinate[], prefix: string) {
    const plot = plotRef.value;
    if (!plot || !coords.length) return;
    execSpatialAction(() => {
      const created: Feature[] = [];
      plot.history.transaction(() => {
        coords.forEach((pt, idx) => {
          const shape = plot.plotDraw.registry.restore('Marker', [pt], { params: { color: '#2563eb', label: coords.length > 1 ? `${prefix}${idx + 1}` : prefix } });
          if (!shape) return;
          const feat = new Feature(shape);
          feat.set('isPlot', true);
          feat.set('plotType', 'Marker');
          feat.set('markerManagedStyle', true);
          feat.set('group', '空间计算');
          feat.set('name', coords.length > 1 ? `${prefix} #${idx + 1}` : prefix);
          const resolved = plot.plotDraw.registry.resolveStyle('Marker', { params: { color: '#2563eb', label: coords.length > 1 ? `${prefix}${idx + 1}` : prefix } });
          if (resolved) feat.setStyle(resolved);
          plot.plotDraw.drawLayer.getSource()?.addFeature(feat);
          created.push(feat);
        });
        if (created.length) plot.store.select(created);
      });
      return created;
    }, (res) => `已在地图生成 ${res.length} 个计算结果点。`);
  }

  function runTopology(op: Operation) {
    const plot = plotRef.value;
    if (!plot) return;
    const targets = selectedFeatures.value.filter((f) => !f.get('locked'));
    if (targets.length === 0) {
      liveMessage.value = '请先选中至少 1 个（布尔交并差需 2 个）未锁定的面要素。';
      return;
    }
    try {
      const count = combine(plot, targets, op, { replace: spatialReplaceOriginals.value });
      if (count) {
        editControlRef.value?.clear();
        boxSelectActive.value = false;
        syncFeatures();
        liveMessage.value = `布尔运算完成，生成 ${count} 个新面部件。`;
      } else {
        liveMessage.value = '运算结果为空，已保留原有图形。';
      }
    } catch (error) {
      liveMessage.value = error instanceof Error ? error.message : '拓扑运算失败，请确认所选要素为有效多边形。';
    }
  }

  function exportJsonFile(kind: 'scene' | 'geojson' | 'meteo-geojson') {
    const plot = plotRef.value;
    if (!plot) return;
    const payload =
      kind === 'scene'
        ? plot.exportScene(['group', 'name', 'locked', 'lockedVertices'])
        : kind === 'meteo-geojson'
          ? exportMeteorologicalGeoJSON(plot)
          : plot.exportGeoJSON(['group', 'name']);
    if (kind === 'meteo-geojson' && payload.features.length === 0) {
      liveMessage.value = '当前画布暂无气象要素可导出。';
      return;
    }
    const text = JSON.stringify(payload, null, 2);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      kind === 'scene'
        ? `ol-plot-scene-${Date.now()}.json`
        : kind === 'meteo-geojson'
          ? `ol-plot-meteorology-${Date.now()}.geojson`
          : `ol-plot-geojson-${Date.now()}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
    liveMessage.value =
      kind === 'scene'
        ? '已导出 PlotScene 文件。'
        : kind === 'meteo-geojson'
          ? `已导出气象 GeoJSON（${payload.features.length} 个要素）。`
          : '已导出 GeoJSON 文件。';
  }

  function importJsonString(raw: string) {
    const plot = plotRef.value;
    if (!plot) return;
    try {
      const data = JSON.parse(raw);
      if (data && data.type === 'FeatureCollection' && Array.isArray(data.features)) {
        if (isMeteorologicalFeatureCollection(data)) {
          const imported = importMeteorologicalGeoJSON(plot, data);
          syncFeatures();
          liveMessage.value = `已导入气象 GeoJSON（${imported.length} 个要素）。`;
        } else {
          plot.importGeoJSON(data);
          syncFeatures();
          liveMessage.value = '已增量导入 GeoJSON 要素集。';
        }
      } else if (data && typeof data.schemaVersion === 'number' && Array.isArray(data.features)) {
        plot.importScene(data as PlotScene);
        syncFeatures();
        liveMessage.value = `已导入 PlotScene 场景（${data.features.length} 个要素）。`;
      } else {
        liveMessage.value = '无法识别的文件结构：请上传 PlotScene JSON 或 GeoJSON FeatureCollection。';
      }
    } catch (error) {
      liveMessage.value =
        error instanceof Error && error.message
          ? `导入失败：${error.message}`
          : 'JSON 文件解析失败。';
    }
  }

  async function runExportPng(ratio: 1 | 2) {
    const map = mapRef.value;
    if (!map || isExporting.value) return;
    isExporting.value = true;
    liveMessage.value = `正在渲染并导出 ${ratio}x 分辨率 PNG 态势图…`;
    try {
      const ready = await exportMap(map, ratio, lifecycle.signal);
      liveMessage.value = ready ? `已触发 ${ratio}x PNG 下载。` : '瓦片等待超时，已导出当前可用画布画面。';
    } catch (error) {
      liveMessage.value =
        error instanceof DOMException && error.name === 'SecurityError'
          ? '底图瓦片触发跨域污染（Tainted Canvas），当前 OSM 瓦片已启用 crossOrigin="anonymous"，若被拦截请切换在线瓦片策略。'
          : 'PNG 导出失败，请检查画布状态。';
    } finally {
      isExporting.value = false;
    }
  }

  async function runBenchmarkSuite() {
    const map = mapRef.value;
    if (!map || isBenchmarking.value) return;
    isBenchmarking.value = true;
    const results: BenchmarkMetric[] = [];
    const view = map.getView();

    for (const count of [1000, 10000]) {
      liveMessage.value = `正在运行 ${count} 要素实时渲染基准测试（30 帧）…`;
      const [cx, cy] = view.getCenter() ?? fromLonLat([104.0668, 30.5728]);
      const cols = Math.ceil(Math.sqrt(count));
      const span = view.getResolution()! * 4;
      const startBuild = performance.now();
      const feats = Array.from({ length: count }, (_, i) => {
        const x = cx + ((i % cols) - cols / 2) * span;
        const y = cy + (Math.floor(i / cols) - cols / 2) * span;
        return new Feature(new PointGeom([x, y]));
      });
      const source = new VectorSource({ features: feats });
      const buildMs = performance.now() - startBuild;

      let queryHits = 0;
      const extentWidth = span * 8;
      for (let i = 0; i < 100; i++) {
        const ox = cx + ((i % 10) - 5) * span * 2;
        queryHits += source.getFeaturesInExtent([ox, cy - extentWidth, ox + extentWidth, cy + extentWidth]).length;
      }

      const layer = new VectorLayer({ source });
      map.addLayer(layer);
      const frameTimes: number[] = [];

      await new Promise<void>((resolve) => {
        let last = performance.now();
        const step = (now: number) => {
          if (lifecycle.signal.aborted) {
            resolve();
            return;
          }
          frameTimes.push(now - last);
          last = now;
          if (frameTimes.length >= 30) {
            resolve();
            return;
          }
          map.renderSync();
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });

      map.removeLayer(layer);
      source.clear(true);

      if (lifecycle.signal.aborted) break;

      const sorted = frameTimes.slice(1).sort((a, b) => a - b);
      const total = sorted.reduce((acc, v) => acc + v, 0);
      const avgMs = sorted.length ? total / sorted.length : 16.7;
      const avgFps = 1000 / Math.max(1, avgMs);
      const p95Ms = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : avgMs;
      results.push({
        label: `${count === 1000 ? '1K' : '10K'} 要素`,
        targetCount: count,
        avgFps: Number(avgFps.toFixed(1)),
        p95Ms: Number(p95Ms.toFixed(1)),
        avgMs: Number(avgMs.toFixed(1)),
        buildMs: Number(buildMs.toFixed(1)),
        queryHits,
      });
    }

    benchmarks.value = results;
    isBenchmarking.value = false;
    if (results.length) {
      liveMessage.value = results
        .map((r) => `${r.label}: ${r.avgFps} FPS (P95 ${r.p95Ms} ms)`)
        .join(' · ');
    }
  }

  function runWalkthroughAction(stepIndex: number) {
    const step = [
      { type: 'tool' as const, toolId: 'AttackArrow' },
      { type: 'select' as const },
      { type: 'hole' as const },
      { type: 'topology' as const },
      { type: 'export' as const },
    ][stepIndex];
    if (!step) return;
    if (step.type === 'tool' && step.toolId) {
      activateTool(step.toolId);
    } else if (step.type === 'select') {
      startBoxSelect();
    } else if (step.type === 'hole') {
      const polygonItem = featuresList.value.find(
        (item) => item.isPolygon && !item.locked && !item.isMeteorological,
      );
      if (polygonItem) {
        selectFeatureById(polygonItem.id, false);
        startDrawHole();
      } else {
        activateTool('Polygon');
      }
    } else if (step.type === 'topology') {
      setSelectionMode('intersects');
      startBoxSelect();
    } else if (step.type === 'export') {
      runExportPng(1);
    }
  }

  watch(
    () => [
      drawOptions.editRenderer,
      drawOptions.vertexTools,
      drawOptions.snapEnabled,
      drawOptions.snapVertex,
      drawOptions.snapEdge,
      drawOptions.snapMidpoint,
    ],
    () => {
      applyEditSettings();
    },
  );

  function mount() {
    const el = mapTarget.value;
    if (!el || mapRef.value) return;

    lifecycle = new AbortController();

    const map = new Map({
      target: el,
      interactions: defaultInteractions({ doubleClickZoom: false }),
      layers: [
        new TileLayer({
          source: new OSM({ crossOrigin: 'anonymous' }),
        }),
      ],
      view: new View({
        center: fromLonLat(SCENARIO_PRESETS[0].centerLonLat),
        zoom: SCENARIO_PRESETS[0].zoom,
      }),
    });

    const plot = new Plot(map, {
      zoomToExtent: false,
      historyLimit: 80,
      editRenderer: drawOptions.editRenderer,
    });

    uninstallExtensions = registerDrawingShapes(plot.plotDraw.registry);
    uninstallMarkers = registerMarkerShapes(plot.plotDraw.registry);
    uninstallMeteorology = registerMeteorologicalShapes(plot.plotDraw.registry);
    uninstallGridPlugin = installGridPlugin(plot, 25000);

    mapRef.value = map;
    plotRef.value = plot;
    workflowRef.value = editing(plot);

    applyEditSettings();
    mountEditControl();
    loadScenario('flood', false);

    // Event bindings
    const onStoreChange = () => syncFeatures();
    const onOverlayChange = (evt: { element?: unknown }) => {
      if (evt?.element instanceof Geometry.PlotTextBox) syncFeatures();
    };
    const onSelectionChange = () => syncHistoryAndSelection();
    plot.store.on('change', onStoreChange);
    plot.store.on('selectionChange' as never, onSelectionChange);
    map.getOverlays().on('add', onOverlayChange as never);
    map.getOverlays().on('remove', onOverlayChange as never);

    const onDrawStart = (event: { plotType?: string }) => {
      if (event?.plotType === PlotTypes.TEXTAREA) confirmedDrawPoints.value = 1;
      updateDrawLiveStats();
    };
    const onDrawChange = () => {
      updateDrawLiveStats();
    };
    const onDrawEnd = (event: { feature?: unknown }) => {
      plot.plotDraw.options.isClear = false;
      const subMode = drawingSubMode.value;
      const splitTargetId = pendingSplitTargetId.value;
      activeToolId.value = null;
      activeAnnotationKind.value = null;
      drawingSubMode.value = 'none';
      pendingSplitTargetId.value = null;
      confirmedDrawPoints.value = 0;
      drawMeasureText.value = '';

      if ((subMode === 'split-line' || subMode === 'split-polygon') && splitTargetId) {
        const cutterPts =
          event?.feature instanceof Feature
            ? ((event.feature.getGeometry() as unknown as { getPoints?: () => Coordinate[] })?.getPoints?.() ?? [])
            : [];
        const target = plot.store.get(splitTargetId);
        if (target && cutterPts.length >= 2) {
          try {
            const pieces =
              subMode === 'split-line'
                ? splitLineByLine(plot, target, cutterPts, { replace: spatialReplaceOriginals.value })
                : splitPolygonByLine(plot, target, cutterPts, { replace: spatialReplaceOriginals.value });
            if (pieces.length === 1 && !pieces[0].get('locked')) plot.plotEdit.activate(pieces[0]);
            syncFeatures();
            liveMessage.value = `已成功拆分为 ${pieces.length} 个独立要素。`;
          } catch (error) {
            syncFeatures();
            liveMessage.value = error instanceof Error ? error.message : '画线拆分失败。';
          }
          return;
        }
      }

      if (event?.feature instanceof Feature) {
        plot.store.select([event.feature]);
        if (!event.feature.get('locked')) {
          plot.plotEdit.activate(event.feature);
        }
      }
      syncFeatures();
      liveMessage.value = '绘制完成，要素已入库并支持单击微调。';
    };
    const onDrawCancel = () => {
      plot.plotDraw.options.isClear = false;
      pendingSplitTargetId.value = null;
      activeToolId.value = null;
      activeAnnotationKind.value = null;
      drawingSubMode.value = 'none';
      confirmedDrawPoints.value = 0;
      drawMeasureText.value = '';
      syncFeatures();
    };

    plot.plotDraw.on('drawStart', onDrawStart);
    plot.plotDraw.on('drawChange', onDrawChange);
    plot.plotDraw.on('drawEnd', onDrawEnd);
    plot.plotDraw.on('drawCancel', onDrawCancel);

    // Edit activate/deactivate listeners
    const onEditActivate = () => {
      syncHistoryAndSelection();
    };
    const onEditDeactivate = () => {
      syncHistoryAndSelection();
    };
    plot.plotEdit.on('activePlotChange', onEditActivate);
    plot.plotEdit.on('deactivatePlot', onEditDeactivate);

    // Map click/pointer listeners for coordinates, selection, and live draw readout
    const onPointerMove = (evt: { coordinate: Coordinate }) => {
      const [lon, lat] = toLonLat(evt.coordinate);
      cursorLonLat.value = [lon, lat];
      if (plot.plotDraw.isDrawing()) {
        updateDrawLiveStats();
      }
    };
    const onPostRender = () => {
      const z = map.getView().getZoom();
      if (typeof z === 'number') zoomLevel.value = Number(z.toFixed(1));
      if (plot.plotDraw.isDrawing()) {
        updateDrawLiveStats();
      }
    };
    const onMapClick = (evt: { pixel: number[]; originalEvent?: MouseEvent }) => {
      if (plot.plotDraw.shouldIgnoreMapEvent(evt as never) || boxSelectActive.value) return;
      const hit = map.forEachFeatureAtPixel(
        evt.pixel,
        (candidate) => {
          if (candidate instanceof Feature && plot.store.get(candidate.getId()!)) {
            return candidate;
          }
          return undefined;
        },
        { hitTolerance: 6 },
      );
      if (evt.originalEvent && workflowRef.value?.click(hit, evt.originalEvent)) {
        syncHistoryAndSelection();
        return;
      }
      if (hit) {
        plot.store.select([hit]);
        if (!hit.get('locked')) {
          plot.plotEdit.activate(hit);
        } else {
          plot.plotEdit.deactivate();
        }
      } else {
        plot.plotEdit.deactivate();
        plot.store.select([]);
      }
      syncHistoryAndSelection();
    };

    map.on('pointermove', onPointerMove as never);
    map.on('postrender', onPostRender);
    map.on('singleclick', onMapClick as never);

    // Keyboard shortcuts guarded against interactive inputs & IME composition
    const isInputElement = (target: EventTarget | null) =>
      target instanceof Element && Boolean(target.closest('input, textarea, select, [contenteditable]'));

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || isInputElement(e.target) || e.altKey || e.isComposing) return;
      if (e.target instanceof Element && e.target.closest('.ol-plot-pivot')) return;
      const key = e.key.toLowerCase();
      if ((key === 'enter' || key === ' ') && e.target instanceof Element && e.target.closest('button, a, [role="button"], [role="tab"]')) {
        return;
      }

      if (key === 'escape') {
        e.preventDefault();
        cancelActiveMode();
        return;
      }

      if (plot.plotDraw.isDrawing()) {
        if (key === 'enter') {
          e.preventDefault();
          finishDrawing();
        } else if (key === 'backspace') {
          e.preventDefault();
          undoDrawingPoint();
        } else if ((e.ctrlKey || e.metaKey) && key === 'z') {
          e.preventDefault();
          if (e.shiftKey) redoDrawingPoint();
          else undoDrawingPoint();
        }
        return;
      }

      const wf = workflowRef.value;
      if (!wf) return;

      const step = e.shiftKey ? 10 : 1;
      if (e.ctrlKey || e.metaKey) {
        if (key === 'a') {
          e.preventDefault();
          wf.select('all');
          syncFeatures();
        } else if (key === 'c') {
          e.preventDefault();
          runWorkflowCommand('copy');
        } else if (key === 'v') {
          e.preventDefault();
          runWorkflowCommand('paste');
        } else if (key === 'd') {
          e.preventDefault();
          runWorkflowCommand('duplicate');
        } else if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) runRedo();
          else runUndo();
        } else if (key === 'y') {
          e.preventDefault();
          runRedo();
        }
      } else if (key === 'delete' || key === 'backspace') {
        e.preventDefault();
        runWorkflowCommand('remove');
      } else if (key === 'arrowup') {
        e.preventDefault();
        wf.nudge(0, -step);
        syncFeatures();
      } else if (key === 'arrowdown') {
        e.preventDefault();
        wf.nudge(0, step);
        syncFeatures();
      } else if (key === 'arrowleft') {
        e.preventDefault();
        wf.nudge(-step, 0);
        syncFeatures();
      } else if (key === 'arrowright') {
        e.preventDefault();
        wf.nudge(step, 0);
        syncFeatures();
      }
    };

    const onTextEditorInput = (e: Event) => {
      if (e.target instanceof Element && e.target.classList.contains('ol-plot-text-editor')) {
        syncFeatures();
      }
    };
    el.addEventListener('input', onTextEditorInput, { signal: lifecycle.signal });
    el.addEventListener('focusout', onTextEditorInput, { signal: lifecycle.signal });

    window.addEventListener('keydown', handleKeyDown, { signal: lifecycle.signal });

    cleanupListeners = [
      () => plot.store.un('change', onStoreChange),
      () => plot.store.un('selectionChange' as never, onSelectionChange),
      () => map.getOverlays().un('add', onOverlayChange as never),
      () => map.getOverlays().un('remove', onOverlayChange as never),
      () => plot.plotDraw.un('drawStart', onDrawStart),
      () => plot.plotDraw.un('drawChange', onDrawChange),
      () => plot.plotDraw.un('drawEnd', onDrawEnd),
      () => plot.plotDraw.un('drawCancel', onDrawCancel),
      () => plot.plotEdit.un('activePlotChange', onEditActivate),
      () => plot.plotEdit.un('deactivatePlot', onEditDeactivate),
      () => map.un('pointermove', onPointerMove as never),
      () => map.un('postrender', onPostRender),
      () => map.un('singleclick', onMapClick as never),
    ];
  }

  function destroy() {
    lifecycle.abort();
    cleanupListeners.forEach((off) => off());
    cleanupListeners = [];
    editControlRef.value?.destroy();
    editControlRef.value = null;
    uninstallGridPlugin?.();
    uninstallGridPlugin = null;
    uninstallMeteorology?.();
    uninstallMeteorology = null;
    uninstallMarkers?.();
    uninstallMarkers = null;
    uninstallExtensions?.();
    uninstallExtensions = null;
    plotRef.value?.destroy();
    plotRef.value = null;
    mapRef.value?.setTarget(undefined);
    mapRef.value = null;
  }

  onBeforeUnmount(destroy);

  return {
    // State
    activeScenarioId,
    activeToolId,
    activeTool,
    activeAnnotationKind,
    drawingSubMode,
    boxSelectActive,
    walkthroughOpen,
    selectionMode,
    constraintsEnabled,
    editControlMounted,
    drawOptions,
    extParams,
    markerPreset,
    spatialReplaceOriginals,
    spatialBufferMeters,
    spatialSplitRatio,
    spatialInterpolateCount,
    spatialSimplifyTolerance,
    spatialMetrics,
    featuresList,
    selectedIds,
    selectedFeatures,
    primarySelectedSummary,
    canModifyPolygonSelected,
    canAppendPartSelected,
    canUndo,
    canRedo,
    inHistoryEdit,
    liveMessage,
    cursorLonLat,
    zoomLevel,
    lastControlEvent,
    lastSelfIntersectionResult,
    isExporting,
    isBenchmarking,
    benchmarks,
    inspectorDraft,
    guideState,

    // Actions
    mount,
    destroy,
    loadScenario,
    activateTool,
    activateAnnotation,
    startDrawHole,
    startAppendPart,
    startSplitByLine,
    finishDrawing,
    undoDrawingPoint,
    redoDrawingPoint,
    cancelActiveMode,
    startBoxSelect,
    exitBoxSelect,
    toggleEditControlMount,
    setSelectionMode,
    toggleConstraints,
    selectFeatureById,
    toggleLockById,
    toggleFirstVertexLock,
    removeFeatureById,
    applyInspectorMetadata,
    applyInspectorStyle,
    applyInspectorMarker,
    applyInspectorMeteorology,
    flipSelectedFrontSide,
    reverseSelectedFlowDirection,
    applyControlPointsJson,
    applyPolarAdjustment,
    checkSelectedSelfIntersections,
    runUndo,
    runRedo,
    beginHistoryTransaction,
    commitHistoryTransaction,
    rollbackHistoryTransaction,
    runWorkflowCommand,
    runPointSpatialOp,
    runLineSpatialOp,
    runPolygonSpatialOp,
    runBufferOp,
    runCreateBBox,
    runCreateCentroid,
    materializeComputedPoints,
    runTopology,
    exportJsonFile,
    importJsonString,
    runExportPng,
    runBenchmarkSuite,
    runWalkthroughAction,
  };
}

export type PlotStudioController = ReturnType<typeof usePlotStudio>;
